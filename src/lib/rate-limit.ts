import Redis from 'ioredis'

/**
 * Token-bucket rate limiting backed by Redis (atomic Lua script) with an in-memory
 * fallback for tests. If Redis is unreachable the limiter fails open and logs once,
 * so an outage of the cache never takes the product down with it.
 */
export type Bucket = {
  /** Maximum burst size. */
  capacity: number
  /** Tokens added per second. */
  refillPerSec: number
}
export type Decision = {
  ok: boolean
  /** Whole seconds until a request of the same cost would be accepted. */
  retryAfter: number
  remaining: number
}
type State = { tokens: number; at: number }

/** Pure token-bucket step. `now` is in milliseconds. */
export function consume(
  state: State | undefined,
  bucket: Bucket,
  now: number,
  cost = 1,
): { state: State; decision: Decision } {
  const elapsed = state ? Math.max(0, now - state.at) / 1000 : 0
  const tokens = Math.min(
    bucket.capacity,
    (state ? state.tokens : bucket.capacity) + elapsed * bucket.refillPerSec,
  )
  if (tokens >= cost) {
    const left = tokens - cost
    return {
      state: { tokens: left, at: now },
      decision: { ok: true, retryAfter: 0, remaining: Math.floor(left) },
    }
  }
  const wait = Math.ceil((cost - tokens) / bucket.refillPerSec)
  return {
    state: { tokens, at: now },
    decision: { ok: false, retryAfter: Math.max(1, wait), remaining: 0 },
  }
}

const lua = `
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local cost = tonumber(ARGV[3])
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local data = redis.call('HMGET', KEYS[1], 'tokens', 'at')
local tokens = tonumber(data[1])
local at = tonumber(data[2])
if tokens == nil then tokens = capacity; at = now end
tokens = math.min(capacity, tokens + math.max(0, now - at) / 1000 * refill)
local ok = 0
local retry = 0
if tokens >= cost then tokens = tokens - cost; ok = 1
else retry = math.max(1, math.ceil((cost - tokens) / refill)) end
redis.call('HSET', KEYS[1], 'tokens', tostring(tokens), 'at', tostring(now))
redis.call('PEXPIRE', KEYS[1], math.ceil(capacity / refill * 1000) + 1000)
return {ok, retry, math.floor(tokens)}
`

export interface Store {
  take(key: string, bucket: Bucket, cost: number): Promise<Decision>
  incr(key: string, ttlSec: number): Promise<number>
  ttl(key: string): Promise<number>
  set(key: string, ttlSec: number): Promise<void>
  del(key: string): Promise<void>
}

export class MemoryStore implements Store {
  private buckets = new Map<string, State>()
  private counters = new Map<string, { n: number; until: number }>()
  constructor(private clock: () => number = Date.now) {}
  async take(key: string, bucket: Bucket, cost: number) {
    const { state, decision } = consume(this.buckets.get(key), bucket, this.clock(), cost)
    this.buckets.set(key, state)
    return decision
  }
  private live(key: string) {
    const entry = this.counters.get(key)
    if (entry && entry.until <= this.clock()) this.counters.delete(key)
    return this.counters.get(key)
  }
  async incr(key: string, ttlSec: number) {
    const entry = this.live(key)
    const n = (entry?.n ?? 0) + 1
    this.counters.set(key, { n, until: entry?.until ?? this.clock() + ttlSec * 1000 })
    return n
  }
  async ttl(key: string) {
    const entry = this.live(key)
    return entry ? Math.ceil((entry.until - this.clock()) / 1000) : 0
  }
  async set(key: string, ttlSec: number) {
    this.counters.set(key, { n: 1, until: this.clock() + ttlSec * 1000 })
  }
  async del(key: string) {
    this.counters.delete(key)
    this.buckets.delete(key)
  }
}

export class RedisStore implements Store {
  private client: Redis
  constructor(url: string) {
    this.client = new Redis(url, {
      maxRetriesPerRequest: 1,
      commandTimeout: 750,
      lazyConnect: false,
    })
    this.client.on('error', () => {})
  }
  async take(key: string, bucket: Bucket, cost: number) {
    const [ok, retry, remaining] = (await this.client.eval(
      lua,
      1,
      'rl:' + key,
      bucket.capacity,
      bucket.refillPerSec,
      cost,
    )) as [number, number, number]
    return { ok: ok === 1, retryAfter: retry, remaining }
  }
  async incr(key: string, ttlSec: number) {
    const k = 'rc:' + key
    const n = await this.client.incr(k)
    if (n === 1) await this.client.expire(k, ttlSec)
    return n
  }
  async ttl(key: string) {
    return Math.max(0, await this.client.ttl('rc:' + key))
  }
  async set(key: string, ttlSec: number) {
    await this.client.set('rc:' + key, '1', 'EX', ttlSec)
  }
  async del(key: string) {
    await this.client.del('rc:' + key, 'rl:' + key)
  }
  async close() {
    await this.client.quit().catch(() => {})
  }
}

const shared = globalThis as typeof globalThis & { relayLimiter?: Store }
let warned = false
export function limiterStore(): Store {
  if (shared.relayLimiter) return shared.relayLimiter
  shared.relayLimiter =
    process.env.RATE_LIMIT_STORE === 'memory' || !process.env.REDIS_URL
      ? new MemoryStore()
      : new RedisStore(process.env.REDIS_URL)
  return shared.relayLimiter
}
/** Replace the store (tests). */
export function useStore(store: Store) {
  shared.relayLimiter = store
}
function failOpen(err: unknown) {
  if (!warned) {
    warned = true
    console.error('Rate limiter unavailable, failing open:', (err as Error).message)
  }
}

export async function take(key: string, bucket: Bucket, cost = 1): Promise<Decision> {
  try {
    return await limiterStore().take(key, bucket, cost)
  } catch (err) {
    failOpen(err)
    return { ok: true, retryAfter: 0, remaining: bucket.capacity }
  }
}

/** Check several buckets; the first denial wins. Buckets are charged in order. */
export async function takeAll(checks: [string, Bucket][]): Promise<Decision> {
  let last: Decision = { ok: true, retryAfter: 0, remaining: 0 }
  for (const [key, bucket] of checks) {
    last = await take(key, bucket)
    if (!last.ok) return last
  }
  return last
}

/** N events per window as an evenly refilling bucket; the default burst is half the window. */
export const perMinute = (n: number, burst = Math.max(1, Math.ceil(n / 2))): Bucket => ({
  capacity: burst,
  refillPerSec: n / 60,
})
export const perHour = (n: number, burst = Math.max(1, Math.ceil(n / 2))): Bucket => ({
  capacity: burst,
  refillPerSec: n / 3600,
})

/** Best-effort client address. The gateway (Caddy) overwrites X-Forwarded-For. */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')
  const ip = forwarded?.split(',').at(-1)?.trim() || headers.get('x-real-ip') || 'unknown'
  return ip.slice(0, 64)
}

export function tooMany(decision: Decision, init: ResponseInit = {}) {
  return Response.json(
    { error: 'Too many requests. Please slow down.', retryAfter: decision.retryAfter },
    {
      ...init,
      status: 429,
      headers: {
        ...(init.headers as Record<string, string>),
        'Retry-After': String(decision.retryAfter),
      },
    },
  )
}

/** Failure counter with temporary lockout, e.g. repeated bad passwords. */
export type Lockout = { max: number; windowSec: number; lockSec: number }
export async function lockedFor(key: string): Promise<number> {
  try {
    return await limiterStore().ttl('lock:' + key)
  } catch (err) {
    failOpen(err)
    return 0
  }
}
export async function recordFailure(key: string, policy: Lockout): Promise<number> {
  try {
    const store = limiterStore()
    const n = await store.incr('fail:' + key, policy.windowSec)
    if (n >= policy.max) {
      await store.set('lock:' + key, policy.lockSec)
      await store.del('fail:' + key)
      return policy.lockSec
    }
  } catch (err) {
    failOpen(err)
  }
  return 0
}
export async function clearFailures(key: string) {
  try {
    await limiterStore().del('fail:' + key)
  } catch (err) {
    failOpen(err)
  }
}
