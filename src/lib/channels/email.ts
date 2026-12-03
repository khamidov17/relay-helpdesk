import { createHash } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { simpleParser } from 'mailparser'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import nodemailer from 'nodemailer'
import { db } from '@/db'
import { attachments, messages, organizations, tickets } from '@/db/schema'
import { s3Bucket, s3Client } from '@/lib/inbox-storage'
import { addCustomerMessage, createTicket } from './records'
import { inboundDomain, parseRecipient, replyAddress, verifyReply } from './mail'
import { notify } from './notify'
import type { MailAuth } from './mail-auth'

export async function resolveRecipient(address: string) {
  const parsed = parseRecipient(address)
  if (!parsed) return null
  if (parsed.ticketId && parsed.signature) {
    const [ticket] = await db.select().from(tickets).where(eq(tickets.id, parsed.ticketId))
    if (ticket?.channel === 'email' && verifyReply(ticket.orgId, ticket.id, parsed.signature))
      return { orgId: ticket.orgId, ticket }
    return null
  }
  if (!parsed.slug) return null
  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, parsed.slug))
  return org ? { orgId: org.id, ticket: null } : null
}
export async function receiveEmail(address: string, raw: Buffer, auth?: MailAuth) {
  const target = await resolveRecipient(address)
  if (!target) throw new Error('Unknown recipient')
  const mail = await simpleParser(raw, { skipImageLinks: true, maxHtmlLengthToParse: 256000 })
  const from = mail.from?.value[0]
  if (!from?.address || /[\r\n]/.test(from.address) || from.address.length > 254)
    throw new Error('Missing or invalid customer address')
  const email = from.address.toLowerCase()
  const customer = { name: (from.name || email).slice(0, 120), email }
  if (target.ticket && target.ticket.customerEmail.toLowerCase() !== email)
    throw new Error('Reply sender does not match ticket')
  const orgId = target.orgId
  const externalId =
    'email:' +
    createHash('sha256')
      .update(email + '\n' + (mail.messageId || createHash('sha256').update(raw).digest('hex')))
      .digest('hex')
  const ticketId = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${orgId + externalId},0))`)
    const [duplicate] = await tx
      .select({ ticketId: messages.ticketId })
      .from(messages)
      .where(and(eq(messages.orgId, orgId), eq(messages.externalId, externalId)))
    if (duplicate) return duplicate.ticketId
    const ticket =
      target.ticket ||
      (await createTicket(
        tx,
        orgId,
        customer,
        'email',
        (mail.subject?.trim() || '(No subject)').slice(0, 300),
      ))
    const body =
      mail.text?.trim().slice(0, 65535) ||
      (mail.attachments.length ? '(Attachment)' : '(Empty email)')
    const message = await addCustomerMessage(
      tx,
      orgId,
      ticket.id,
      customer.name,
      body,
      externalId,
      auth,
    )
    for (const [i, file] of mail.attachments.entries()) {
      const objectKey = orgId + '/mail/' + externalId.slice(6) + '/' + i
      await s3Client().send(
        new PutObjectCommand({
          Bucket: s3Bucket(),
          Key: objectKey,
          Body: file.content,
          ContentType: file.contentType,
        }),
      )
      await tx.insert(attachments).values({
        orgId,
        messageId: message.id,
        objectKey,
        filename: (file.filename || 'attachment').replace(/[\r\n]/g, '').slice(0, 200),
        contentType: file.contentType,
        size: file.size,
      })
    }
    return ticket.id
  })
  await notify(orgId, ticketId)
}
export async function deliverEmail(orgId: string, ticketId: string, messageId: string) {
  const [ticket] = await db
    .select()
    .from(tickets)
    .where(and(eq(tickets.id, ticketId), eq(tickets.orgId, orgId)))
  const [msg] = await db
    .select()
    .from(messages)
    .where(
      and(eq(messages.id, messageId), eq(messages.orgId, orgId), eq(messages.ticketId, ticketId)),
    )
  if (!ticket || ticket.channel !== 'email' || msg?.authorType !== 'agent')
    throw new Error('Invalid outbound email')
  const files = await db
    .select()
    .from(attachments)
    .where(and(eq(attachments.orgId, orgId), eq(attachments.messageId, messageId)))
  const parts = await Promise.all(
    files.map(async (file) => {
      const result = await s3Client().send(
        new GetObjectCommand({ Bucket: s3Bucket(), Key: file.objectKey }),
      )
      if (!result.Body) throw new Error('Attachment unavailable')
      return {
        filename: file.filename,
        contentType: file.contentType,
        content: Buffer.from(await result.Body.transformToByteArray()),
      }
    }),
  )
  const transport = nodemailer.createTransport(process.env.SMTP_URL || 'smtp://mailpit:1025')
  await transport.sendMail({
    from: {
      name: msg.authorName || 'Support',
      address: process.env.MAIL_FROM || 'support@' + inboundDomain(),
    },
    to: { name: ticket.customerName, address: ticket.customerEmail },
    replyTo: replyAddress(orgId, ticketId),
    subject: ticket.subject.startsWith('Re: ') ? ticket.subject : 'Re: ' + ticket.subject,
    messageId: '<' + msg.id + '@' + inboundDomain() + '>',
    text: msg.body,
    attachments: parts,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
}
