import assert from 'node:assert/strict'
import test from 'node:test'
import { createTicketGuard } from '../src/lib/live/guard'

test('typing is relayed only for tickets of the sender organization', async () => {
  const tickets = new Map([['t1', 'org-a']])
  let lookups = 0
  const guard = createTicketGuard(async (ticket, org) => {
    lookups++
    return tickets.get(ticket) === org
  })
  assert.equal(await guard('t1', 'org-a'), true)
  assert.equal(await guard('t1', 'org-b'), false, 'another organization is rejected')
  assert.equal(await guard('missing', 'org-a'), false)
  const before = lookups
  assert.equal(await guard('t1', 'org-a'), true)
  assert.equal(lookups, before, 'cached result avoids a second query')
})

test('cache entries expire and lookup errors fail closed without being cached', async () => {
  let ok = true
  let fail = false
  const guard = createTicketGuard(async () => {
    if (fail) throw new Error('db down')
    return ok
  }, 1000)
  assert.equal(await guard('t', 'o', 0), true)
  ok = false
  assert.equal(await guard('t', 'o', 500), true)
  assert.equal(await guard('t', 'o', 1500), false)
  fail = true
  assert.equal(await guard('x', 'o', 0), false)
  fail = false
  ok = true
  assert.equal(await guard('x', 'o', 1), true)
})
