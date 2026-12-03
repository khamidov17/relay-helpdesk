import { and, count, eq, gt, gte, isNull } from 'drizzle-orm'
import { db } from '@/db'
import { organizations, memberships, invitations, tickets } from '@/db/schema'
import { assertCapacity, monthStartUtc } from './plans'
export { PlanLimitError } from './plans'

export type OrgTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Reader = typeof db | OrgTransaction

export async function lockOrganization(tx: OrgTransaction, orgId: string) {
  const [org] = await tx
    .select()
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .for('update')
  if (!org) throw new Error('Organization does not exist')
  return org
}

async function seatCount(reader: Reader, orgId: string) {
  const [members] = await reader
    .select({ n: count() })
    .from(memberships)
    .where(eq(memberships.orgId, orgId))
  const [pending] = await reader
    .select({ n: count() })
    .from(invitations)
    .where(
      and(
        eq(invitations.orgId, orgId),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
  return members.n + pending.n
}

async function ticketCount(reader: Reader, orgId: string) {
  const [row] = await reader
    .select({ n: count() })
    .from(tickets)
    .where(and(eq(tickets.orgId, orgId), gte(tickets.createdAt, monthStartUtc())))
  return row.n
}

export async function assertTicketCapacity(tx: OrgTransaction, orgId: string) {
  const org = await lockOrganization(tx, orgId)
  assertCapacity(org.plan, 'tickets', await ticketCount(tx, orgId))
}

export async function assertSeatCapacity(tx: OrgTransaction, orgId: string) {
  const org = await lockOrganization(tx, orgId)
  assertCapacity(org.plan, 'seats', await seatCount(tx, orgId))
}

export async function getUsage(orgId: string) {
  const [seats, tickets] = await Promise.all([seatCount(db, orgId), ticketCount(db, orgId)])
  return { seats, tickets }
}
