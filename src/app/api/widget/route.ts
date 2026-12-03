import { createHash } from 'node:crypto'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import { attachments, messages, organizations, widgetSessions } from '@/db/schema'
import { createTicket, addCustomerMessage } from '@/lib/channels/records'
import { notify } from '@/lib/channels/notify'
import { PlanLimitError } from '@/lib/billing/limits'
import { readBounded } from '@/lib/inbox-http'
import { InboxError } from '@/lib/inbox-input'
import { clientIp, take, takeAll } from '@/lib/rate-limit'
import { policy } from '@/lib/rate-policy'
import {
  originAllowed,
  originDenied,
  widgetJson,
  widgetLimited,
  widgetPreflight,
} from '@/lib/widget-http'

export const dynamic = 'force-dynamic'
const json = widgetJson
export function OPTIONS(req: Request) {
  return widgetPreflight(req)
}
const digest = (v: string) => createHash('sha256').update(v).digest('hex')
function tokenHash(req: Request) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('authorization') || '')?.[1]
  return token && digest(token)
}
export async function GET(req: Request) {
  const hash = tokenHash(req)
  if (!hash) return json(req, { error: 'Session required' }, 401)
  const ip = await take('widget:read:ip:' + clientIp(req.headers), policy.widgetReadIp())
  if (!ip.ok) return widgetLimited(req, ip)
  const [session] = await db.select().from(widgetSessions).where(eq(widgetSessions.tokenHash, hash))
  if (!session) return json(req, { messages: [] })
  const [org] = await db
    .select({ origins: organizations.widgetAllowedOrigins })
    .from(organizations)
    .where(eq(organizations.id, session.orgId))
  if (!org || !originAllowed(org.origins, req.headers.get('origin'))) return originDenied(req)
  const perKey = await take('widget:key:' + session.orgId, policy.widgetKey())
  if (!perKey.ok) return widgetLimited(req, perKey)
  const cursor = new URL(req.url).searchParams.get('after')
  let after
  if (cursor) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(cursor))
      return json(req, { error: 'Invalid cursor' }, 400)
    const [row] = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.orgId, session.orgId),
          eq(messages.ticketId, session.ticketId),
          eq(messages.id, cursor),
        ),
      )
    if (!row) return json(req, { error: 'Invalid cursor' }, 400)
    after = sql`(${messages.createdAt}, ${messages.id}) > (select created_at, id from messages where id = ${row.id} and org_id = ${session.orgId})`
  }
  const rows = await db
    .select({
      id: messages.id,
      body: messages.body,
      authorType: messages.authorType,
      authorName: messages.authorName,
    })
    .from(messages)
    .where(and(eq(messages.ticketId, session.ticketId), eq(messages.orgId, session.orgId), after))
    .orderBy(asc(messages.createdAt), asc(messages.id))
    .limit(100)
  const files = rows.length
    ? await db
        .select({
          id: attachments.id,
          messageId: attachments.messageId,
          filename: attachments.filename,
        })
        .from(attachments)
        .where(
          and(
            eq(attachments.orgId, session.orgId),
            inArray(
              attachments.messageId,
              rows.map((m) => m.id),
            ),
          ),
        )
    : []
  return json(req, {
    messages: rows.map((message) => ({
      ...message,
      attachments: files.filter((f) => f.messageId === message.id),
    })),
  })
}
export async function POST(req: Request) {
  const hash = tokenHash(req)
  if (!hash) return json(req, { error: 'Session required' }, 401)
  const ip = await take('widget:write:ip:' + clientIp(req.headers), policy.widgetWriteIp())
  if (!ip.ok) return widgetLimited(req, ip)
  let data
  try {
    data = await (await readBounded(req, 65536)).json()
  } catch (err) {
    return err instanceof InboxError
      ? json(req, { error: err.message }, err.status)
      : json(req, { error: 'Invalid JSON' }, 400)
  }
  if (!data || typeof data !== 'object') return json(req, { error: 'Expected a message' }, 400)
  const { key, email, name, body, requestId } = data
  if (
    typeof body !== 'string' ||
    !body.trim() ||
    body.length > 8000 ||
    typeof requestId !== 'string' ||
    !/^[\w-]{8,80}$/.test(requestId)
  )
    return json(req, { error: 'A message and a request ID are required' }, 400)
  try {
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${hash},0))`)
      let [session] = await tx
        .select()
        .from(widgetSessions)
        .where(eq(widgetSessions.tokenHash, hash))
      let created = false
      if (!session) {
        created = true
        if (
          typeof key !== 'string' ||
          !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key) ||
          typeof email !== 'string' ||
          email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          typeof name !== 'string' ||
          !name.trim() ||
          name.length > 120
        )
          return { error: 'Please provide a name, email and valid inbox key', status: 400 }
        const [org] = await tx.select().from(organizations).where(eq(organizations.widgetKey, key))
        if (!org) return { error: 'Inbox unavailable', status: 404 }
        if (!originAllowed(org.widgetAllowedOrigins, req.headers.get('origin')))
          return { denied: true as const }
        const gate = await takeAll([
          ['widget:key:' + org.id, policy.widgetKey()],
          ['widget:newsession:' + org.id, policy.newSessionsPerKey()],
        ])
        if (!gate.ok) return { limited: gate }
        const ticket = await createTicket(
          tx,
          org.id,
          { name: name.trim(), email: email.toLowerCase().trim() },
          'chat',
          body.trim().slice(0, 140),
        )
        ;[session] = await tx
          .insert(widgetSessions)
          .values({ orgId: org.id, ticketId: ticket.id, tokenHash: hash })
          .returning()
      }
      if (!created) {
        const [known] = await tx
          .select({ origins: organizations.widgetAllowedOrigins })
          .from(organizations)
          .where(eq(organizations.id, session.orgId))
        if (!known || !originAllowed(known.origins, req.headers.get('origin')))
          return { denied: true as const }
        const gate = await take('widget:key:' + session.orgId, policy.widgetKey())
        if (!gate.ok) return { limited: gate }
      }
      const externalId = 'widget:' + session.id + ':' + requestId
      const [old] = await tx
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.orgId, session.orgId), eq(messages.externalId, externalId)))
      if (!old) {
        const [first] = await tx
          .select({ name: messages.authorName })
          .from(messages)
          .where(
            and(
              eq(messages.ticketId, session.ticketId),
              eq(messages.orgId, session.orgId),
              eq(messages.authorType, 'customer'),
            ),
          )
          .orderBy(asc(messages.createdAt))
          .limit(1)
        await addCustomerMessage(
          tx,
          session.orgId,
          session.ticketId,
          first?.name || name.trim(),
          body.trim(),
          externalId,
        )
      }
      return { orgId: session.orgId, ticketId: session.ticketId }
    })
    if ('denied' in result) return originDenied(req)
    if ('limited' in result && result.limited) return widgetLimited(req, result.limited)
    if ('error' in result) return json(req, { error: result.error }, result.status)
    await notify(result.orgId, result.ticketId)
    return json(req, { ok: true })
  } catch (err) {
    if (err instanceof PlanLimitError)
      return json(req, { error: 'This inbox has reached its plan limit' }, 409)
    throw err
  }
}
