import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assertCapacity,
  plans,
  monthStartUtc,
  qualifiesForPro,
  PlanLimitError,
} from '../src/lib/billing/plans'

for (const plan of ['free', 'pro'] as const) {
  for (const resource of ['seats', 'tickets'] as const) {
    test(`${plan} ${resource} stops at the exact cap`, () => {
      const cap = plans[plan][resource]
      assert.doesNotThrow(() => assertCapacity(plan, resource, cap - 1))
      assert.throws(() => assertCapacity(plan, resource, cap), PlanLimitError)
      assert.throws(() => assertCapacity(plan, resource, cap + 1), PlanLimitError)
    })
  }
}
test('billing month follows UTC across a local date boundary', () => {
  assert.equal(
    monthStartUtc(new Date('2026-12-01T01:00:00+08:00')).toISOString(),
    '2026-11-01T00:00:00.000Z',
  )
})
test('subscription entitlement requires a current paid or trial subscription for the configured price', () => {
  for (const [status, price, expected] of [
    ['active', 'price_pro', true],
    ['trialing', 'price_pro', true],
    ['active', 'price_other', false],
    ['past_due', 'price_pro', false],
    ['canceled', 'price_pro', false],
  ] as const) {
    assert.equal(
      qualifiesForPro({ status, items: { data: [{ price: { id: price } }] } }, 'price_pro'),
      expected,
    )
  }
})
