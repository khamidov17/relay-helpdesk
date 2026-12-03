import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  tickets,
  messages,
  attachments,
  users,
  memberships,
  organizations,
  auditLogs,
  channelJobs,
} from '@/db/schema'
import { InboxError, isUuid, parseList, readUpdate } from './inbox-input'
import { publishTicket } from '@/lib/live/publish'

export type MailAuthView = {
  authenticated: boolean
  spf: string
  dkim: string
  dmarc: string
} | null
/**
 * Matches tickets by subject/customer fields or by any message body. Written as a semi-join
 * over two GIN-indexed branches so a rare term costs time proportional to its matches, not to
 * the size of the organization.
 */
export function searchPredicate(orgId: string, q: string) {
  const query = sql`websearch_to_tsquery('simple', ${q})`
  return sql`${tickets.id} in (
    select t.id from tickets t where t.org_id = ${orgId} and t.search_vector @@ ${query}
    union
    select m.ticket_id from messages m where m.org_id = ${orgId} and m.search_vector @@ ${query}
  )`
}
type Actor = { orgId: string; userId: string }
export async function listTickets(actor: Actor, params: URLSearchParams) {
  const { view, q, cursor } = parseList(params)
  const conditions = [eq(tickets.orgId, actor.orgId)]
  if (view === 'mine') conditions.push(eq(tickets.assigneeId, actor.userId))
  if (view === 'unassigned') conditions.push(isNull(tickets.assigneeId))
  if (view === 'closed') conditions.push(eq(tickets.status, 'closed'))
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q))
    conditions.push(sql`lower(${tickets.customerEmail}) = ${q.toLowerCase()}`)
  else if (q) conditions.push(searchPredicate(actor.orgId, q))
  if (cursor)
    conditions.push(
      sql`(${tickets.updatedAt}, ${tickets.id}) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)`,
    )
  const rows = await db
    .select({
      id: tickets.id,
      subject: tickets.subject,
      customerName: tickets.customerName,
      customerEmail: tickets.customerEmail,
      channel: tickets.channel,
      status: tickets.status,
      urgency: tickets.urgency,
      updatedAt: tickets.updatedAt,
      cursorAt: sql<string>`to_char(${tickets.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    })
    .from(tickets)
    .where(and(...conditions))
    .orderBy(desc(tickets.updatedAt), desc(tickets.id))
    .limit(31)
  const page = rows.slice(0, 30)
  const last = page.at(-1)
  return {
    items: page.map(({ cursorAt: _, ...row }) => ({
      ...row,
      updatedAt: row.updatedAt.toISOString(),
    })),
    nextCursor: rows.length > 30 && last ? last.cursorAt + '~' + last.id : null,
  }
}

export async function getTeam(actor: Actor) {
  const [members, [workspace]] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.orgId, actor.orgId))
      .orderBy(users.name),
    db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, actor.orgId)),
  ])
  return { members, orgName: workspace.name }
}

async function findTicket(actor: Actor, id: string) {
  if (!isUuid(id)) throw new InboxError(404, 'Ticket not found')
  const [row] = await db
    .select()
    .from(tickets)
    .where(and(eq(tickets.orgId, actor.orgId), eq(tickets.id, id)))
    .limit(1)
  if (!row) throw new InboxError(404, 'Ticket not found')
  return row
}

export async function getTicket(actor: Actor, id: string) {
  const t = await findTicket(actor, id)
  const thread = await db
    .select({
      id: messages.id,
      body: messages.body,
      authorType: messages.authorType,
      authorName: messages.authorName,
      createdAt: messages.createdAt,
      authResult: messages.authResult,
    })
    .from(messages)
    .where(and(eq(messages.orgId, actor.orgId), eq(messages.ticketId, id)))
    .orderBy(messages.createdAt, messages.id)
  const files = thread.length
    ? await db
        .select({
          id: attachments.id,
          filename: attachments.filename,
          messageId: attachments.messageId,
        })
        .from(attachments)
        .innerJoin(
          messages,
          and(eq(attachments.orgId, messages.orgId), eq(attachments.messageId, messages.id)),
        )
        .where(and(eq(messages.ticketId, id), eq(attachments.orgId, actor.orgId)))
    : []
  const grouped = new Map<string, typeof files>()
  for (const file of files)
    grouped.set(file.messageId, [...(grouped.get(file.messageId) ?? []), file])
  return {
    id: t.id,
    subject: t.subject,
    customerName: t.customerName,
    customerEmail: t.customerEmail,
    status: t.status,
    channel: t.channel,
    assigneeId: t.assigneeId,
    category: t.category,
    urgency: t.urgency,
    language: t.language,
    draft: t.draft,
    triageSource: t.triageSource,
    thread: thread.map((m) => ({
      ...m,
      createdAt: m.createdAt.toISOString(),
      authResult: m.authResult as MailAuthView,
      files: grouped.get(m.id) ?? [],
    })),
  }
}

export async function updateTicket(actor: Actor, id: string, input: unknown) {
  if (!isUuid(id)) throw new InboxError(404, 'Ticket not found')
  const patch = readUpdate(input)
  await db.transaction(async (tx) => {
    if (patch.assigneeId) {
      const [member] = await tx
        .select({ id: memberships.userId })
        .from(memberships)
        .where(
          and(
            eq(memberships.orgId, actor.orgId),
            eq(memberships.userId, patch.assigneeId),
            inArray(memberships.role, ['owner', 'agent']),
          ),
        )
      if (!member) throw new InboxError(400, 'Choose an agent in this workspace')
    }
    const [updated] = await tx
      .update(tickets)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(tickets.orgId, actor.orgId), eq(tickets.id, id)))
      .returning({ id: tickets.id })
    if (!updated) throw new InboxError(404, 'Ticket not found')
    await tx.insert(auditLogs).values({
      orgId: actor.orgId,
      actorId: actor.userId,
      action: 'ticket.updated',
      targetId: id,
      details: patch,
    })
  })
  await publishTicket(actor.orgId, id)
}

export type UploadedFile = {
  objectKey: string
  filename: string
  size: number
  contentType: string
}
export async function addReply(
  actor: Actor,
  id: string,
  body: string,
  file: UploadedFile | null,
  requestKey: string,
) {
  const t = await findTicket(actor, id)
  if (body.length > 30000 || (!body.trim() && !file))
    throw new InboxError(400, 'Enter a reply of up to 30,000 characters')
  const [author] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, actor.userId))
  const inserted = await db.transaction(async (tx) => {
    const externalId = 'reply:' + actor.userId + ':' + id + ':' + requestKey
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${externalId},0))`)
    const [prior] = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.orgId, actor.orgId), eq(messages.externalId, externalId)))
      .limit(1)
    if (prior) return false
    const [m] = await tx
      .insert(messages)
      .values({
        ticketId: id,
        orgId: actor.orgId,
        authorType: 'agent',
        authorName: author.name,
        authorId: actor.userId,
        body: body.trim(),
        externalId,
      })
      .returning({ id: messages.id })
    if (file) await tx.insert(attachments).values({ orgId: actor.orgId, messageId: m.id, ...file })
    if (t.channel === 'email')
      await tx
        .insert(channelJobs)
        .values({ orgId: actor.orgId, ticketId: id, messageId: m.id, kind: 'deliver' })
    await tx
      .update(tickets)
      .set({ updatedAt: new Date(), draft: null })
      .where(and(eq(tickets.orgId, actor.orgId), eq(tickets.id, id)))
    await tx.insert(auditLogs).values({
      orgId: actor.orgId,
      actorId: actor.userId,
      action: 'ticket.replied',
      targetId: id,
      details: { messageId: m.id },
    })
    return true
  })
  if (inserted) await publishTicket(actor.orgId, id)
  return inserted
}
