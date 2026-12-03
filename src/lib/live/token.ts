import { createHmac, timingSafeEqual } from 'node:crypto'

export type LiveIdentity = {
  orgId: string
  userId: string
  name: string
  role: 'owner' | 'agent' | 'viewer'
}
export const tokenLifetimeMs = 60_000
const namespace = 'relay:inbox:ws:v1:'

function signature(body: string, secret: string) {
  if (!secret) throw new Error('AUTH_SECRET is required')
  return createHmac('sha256', secret)
    .update(namespace + body)
    .digest()
}

export function signLiveToken(identity: LiveIdentity, secret: string, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ ...identity, exp: now + tokenLifetimeMs })).toString(
    'base64url',
  )
  return body + '.' + signature(body, secret).toString('base64url')
}

export function readLiveToken(
  token: string,
  secret: string,
  now = Date.now(),
): (LiveIdentity & { exp: number }) | null {
  if (token.length > 4096) return null
  const [body, mac, ...rest] = token.split('.')
  if (!body || !mac || rest.length) return null
  const expected = signature(body, secret)
  const supplied = Buffer.from(mac, 'base64url')
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null
  try {
    const identity = JSON.parse(Buffer.from(body, 'base64url').toString())
    if (
      typeof identity.orgId !== 'string' ||
      typeof identity.userId !== 'string' ||
      typeof identity.name !== 'string' ||
      !['viewer', 'agent', 'owner'].includes(identity.role) ||
      !Number.isFinite(identity.exp) ||
      identity.exp <= now ||
      identity.exp > now + tokenLifetimeMs
    )
      return null
    return identity
  } catch {
    return null
  }
}
