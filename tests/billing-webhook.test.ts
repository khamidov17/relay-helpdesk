import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import Stripe from 'stripe'
import { POST } from '../src/app/api/billing/webhook/route'

// Node's test runner isolates each test file in its own process. No external Stripe calls are needed.
const signingSecret = 'whsec_' + randomUUID()
const signingClient = new Stripe('sk_test_local_fixture')
process.env.STRIPE_SECRET_KEY = 'sk_test_local_fixture'
process.env.STRIPE_WEBHOOK_SECRET = signingSecret
process.env.STRIPE_PRO_PRICE_ID = 'price_local_fixture'
process.env.AUTH_URL = 'http://localhost:3000'

function eventPayload(type: string, live = false, id = 'evt_' + randomUUID()) {
  return JSON.stringify({
    id,
    object: 'event',
    type,
    livemode: live,
    data: { object: { object: 'subscription', customer: 'cus_' + randomUUID() } },
  })
}

function signedRequest(body: string, signedBody = body, timestamp?: number) {
  const signature = signingClient.webhooks.generateTestHeaderString({
    payload: signedBody,
    secret: signingSecret,
    timestamp,
  })
  return new Request('http://localhost:3000/api/billing/webhook', {
    method: 'POST',
    body,
    headers: { 'stripe-signature': signature },
  })
}

test('valid signed test events outside billing are acknowledged', async () => {
  const response = await POST(signedRequest(eventPayload('invoice.created')))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { received: true })
})

test('altering a signed webhook body invalidates its signature', async () => {
  const original = eventPayload('invoice.created')
  const response = await POST(signedRequest(original + ' ', original))
  assert.equal(response.status, 400)
  assert.deepEqual(await response.json(), { error: 'Invalid webhook signature.' })
})

test('expired signed deliveries are rejected', async () => {
  const body = eventPayload('customer.subscription.created')
  const response = await POST(signedRequest(body, body, Math.floor(Date.now() / 1000) - 600))
  assert.equal(response.status, 400)
})

test('valid signatures cannot enable live-mode events', async () => {
  const response = await POST(signedRequest(eventPayload('customer.subscription.created', true)))
  assert.equal(response.status, 400)
  assert.deepEqual(await response.json(), { error: 'Test events only.' })
})

test(
  'concurrent delivery of the same signed subscription event is acknowledged only once in the event ledger',
  {
    skip: !process.env.RELAY_TEST_DATABASE,
  },
  async () => {
    const { db, sqlClient } = await import('../src/db')
    const { stripeEvents } = await import('../src/db/schema')
    const { eq } = await import('drizzle-orm')
    const eventId = 'evt_' + randomUUID()
    // An unmapped customer exercises the ledger without contacting the Stripe API.
    const body = eventPayload('customer.subscription.updated', false, eventId)
    try {
      const responses = await Promise.all([POST(signedRequest(body)), POST(signedRequest(body))])
      assert.deepEqual(
        responses.map((response) => response.status),
        [200, 200],
      )
      const rows = await db.select().from(stripeEvents).where(eq(stripeEvents.eventId, eventId))
      assert.equal(rows.length, 1)
    } finally {
      await db.delete(stripeEvents).where(eq(stripeEvents.eventId, eventId))
      await sqlClient.end()
    }
  },
)
