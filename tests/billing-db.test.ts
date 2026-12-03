import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

// Opt in on a migrated integration database. The fixture has its own organization.
test(
  'concurrent ticket intake cannot spend the last monthly slot twice',
  {
    skip: !process.env.RELAY_TEST_DATABASE,
  },
  async () => {
    const { db, sqlClient } = await import('../src/db')
    const { tickets, organizations } = await import('../src/db/schema')
    const { assertTicketCapacity, PlanLimitError } = await import('../src/lib/billing/limits')
    const { eq } = await import('drizzle-orm')
    const orgId = randomUUID()
    try {
      await db.insert(organizations).values({ id: orgId, name: 'Quota test', slug: orgId })
      const base = {
        orgId,
        customerName: 'Reader',
        customerEmail: 'reader@example.com',
        channel: 'chat' as const,
      }
      await db
        .insert(tickets)
        .values(Array.from({ length: 99 }, (_, i) => ({ ...base, subject: `Fixture ${i}` })))
      const submit = () =>
        db.transaction(async (tx) => {
          await assertTicketCapacity(tx, orgId)
          await tx.insert(tickets).values({ ...base, subject: 'Concurrent arrival' })
        })
      const results = await Promise.allSettled([submit(), submit()])
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
      const rejected = results.find((r) => r.status === 'rejected')
      assert.ok(rejected?.reason instanceof PlanLimitError)
      const rows = await db.select({ id: tickets.id }).from(tickets).where(eq(tickets.orgId, orgId))
      assert.equal(rows.length, 100)
    } finally {
      await db.delete(organizations).where(eq(organizations.id, orgId))
      await sqlClient.end()
    }
  },
)
