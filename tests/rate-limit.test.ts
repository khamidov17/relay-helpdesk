import assert from 'node:assert/strict'
import test from 'node:test'
import Redis from 'ioredis'
import {
  MemoryStore,
  RedisStore,
  clientIp,
  clearFailures,
  consume,
  lockedFor,
  perHour,
  perMinute,
  recordFailure,
  take,
  takeAll,
  tooMany,
  useStore,
} from '../src/lib/rate-limit'

test('token bucket allows a burst, then refills at the configured rate', () => {
  const bucket = { capacity: 3, refillPerSec: 1 }
  let state: ReturnType<typeof consume>['state'] | undefined
  const results: boolean[] = []
  for (let i = 0; i < 4; i++) {
    const step = consume(state, bucket, 1000, 1)
    state = step.state
    results.push(step.decision.ok)
  }
  assert.deepEqual(results, [true, true, true, false])
  const denied = consume(state, bucket, 1000, 1)
  assert.equal(denied.decision.retryAfter, 1)
  assert.equal(consume(state, bucket, 2000, 1).decision.ok, true)
  // Never refills beyond capacity.
  assert.equal(consume(state, bucket, 1e9, 1).decision.remaining, 2)
})

test('retryAfter reflects the cost of the request', () => {
  const bucket = perMinute(6, 6) // 0.1 tokens per second
  const first = consume(undefined, bucket, 0, 6)
  assert.equal(first.decision.ok, true)
  assert.equal(consume(first.state, bucket, 0, 1).decision.retryAfter, 10)
})

test('perMinute and perHour express an even refill', () => {
  assert.deepEqual(perMinute(60, 10), { capacity: 10, refillPerSec: 1 })
  assert.equal(perHour(3600).refillPerSec, 1)
})

test('takeAll stops at the first exhausted bucket and tooMany returns 429 with Retry-After', async () => {
  let now = 0
  useStore(new MemoryStore(() => now))
  const tight = { capacity: 1, refillPerSec: 0.5 }
  const loose = { capacity: 100, refillPerSec: 10 }
  assert.equal(
    (
      await takeAll([
        ['a', loose],
        ['b', tight],
      ])
    ).ok,
    true,
  )
  const denied = await takeAll([
    ['a', loose],
    ['b', tight],
  ])
  assert.equal(denied.ok, false)
  assert.equal(denied.retryAfter, 2)
  const res = tooMany(denied)
  assert.equal(res.status, 429)
  assert.equal(res.headers.get('retry-after'), '2')
  now += 2000
  assert.equal((await take('b', tight)).ok, true)
})

test('repeated failures lock an identity temporarily and a success clears the counter', async () => {
  let now = 0
  useStore(new MemoryStore(() => now))
  const policy = { max: 3, windowSec: 60, lockSec: 120 }
  assert.equal(await recordFailure('email:a', policy), 0)
  assert.equal(await recordFailure('email:a', policy), 0)
  await clearFailures('email:a')
  assert.equal(await recordFailure('email:a', policy), 0)
  await recordFailure('email:a', policy)
  assert.equal(await recordFailure('email:a', policy), 120)
  assert.equal(await lockedFor('email:a'), 120)
  assert.equal(await lockedFor('email:b'), 0)
  now += 121_000
  assert.equal(await lockedFor('email:a'), 0)
})

test('the limiter fails open when the store throws', async () => {
  const broken = new MemoryStore()
  broken.take = async () => {
    throw new Error('redis down')
  }
  useStore(broken)
  const original = console.error
  console.error = () => {}
  try {
    assert.equal((await take('x', perMinute(1))).ok, true)
  } finally {
    console.error = original
  }
})

test('clientIp trusts the address appended by the gateway', () => {
  assert.equal(clientIp(new Headers({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' })), '203.0.113.9')
  assert.equal(clientIp(new Headers()), 'unknown')
})

const redisUrl = process.env.REDIS_URL
test('Redis store enforces the same bucket atomically', { skip: !redisUrl }, async (t) => {
  const probe = new Redis(redisUrl!, { lazyConnect: true, maxRetriesPerRequest: 0 })
  try {
    await probe.connect()
  } catch {
    t.skip('Redis not reachable')
    return
  } finally {
    probe.disconnect()
  }
  const store = new RedisStore(redisUrl!)
  const key = 'test:' + Date.now() + Math.random()
  const bucket = { capacity: 5, refillPerSec: 0.001 }
  const outcomes = await Promise.all(Array.from({ length: 12 }, () => store.take(key, bucket, 1)))
  assert.equal(outcomes.filter((o) => o.ok).length, 5)
  assert.ok(outcomes.find((o) => !o.ok)!.retryAfter >= 1)
  await store.del(key)
  await store.close()
})
