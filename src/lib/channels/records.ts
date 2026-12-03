import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { auditLogs, channelJobs, messages, tickets } from '@/db/schema'
import { assertTicketCapacity } from '@/lib/billing/limits'

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Customer = { name: string; email: string }
export async function createTicket(
  tx: Transaction,
  orgId: string,
  customer: Customer,
  channel: 'chat' | 'email',
  subject: string,
) {
  await assertTicketCapacity(tx, orgId)
  const [ticket] = await tx
    .insert(tickets)
    .values({ orgId, customerName: customer.name, customerEmail: customer.email, channel, subject })
    .returning()
  await tx
    .insert(auditLogs)
    .values({ orgId, action: 'ticket.created', targetId: ticket.id, details: { channel } })
  return ticket
}
export async function addCustomerMessage(
  tx: Transaction,
  orgId: string,
  ticketId: string,
  name: string,
  body: string,
  externalId?: string,
  authResult?: unknown,
) {
  await tx
    .update(tickets)
    .set({ status: 'open', draft: null, updatedAt: new Date() })
    .where(and(eq(tickets.orgId, orgId), eq(tickets.id, ticketId)))
  const [message] = await tx
    .insert(messages)
    .values({
      orgId,
      ticketId,
      authorName: name,
      authorType: 'customer',
      body,
      externalId,
      authResult,
    })
    .returning()
  await tx.insert(channelJobs).values({ orgId, ticketId, messageId: message.id, kind: 'triage' })
  return message
}
