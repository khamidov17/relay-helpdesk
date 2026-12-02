import { createHmac, timingSafeEqual } from 'node:crypto'

export const inboundDomain = () =>
  (process.env.INBOUND_EMAIL_DOMAIN || 'inbox.relay.local').toLowerCase()
function signature(orgId: string, ticketId: string) {
  if (!process.env.AUTH_SECRET) throw new Error('AUTH_SECRET is required for email replies')
  return createHmac('sha256', process.env.AUTH_SECRET)
    .update(orgId + ':' + ticketId)
    .digest('hex')
    .slice(0, 24)
}
export function replyAddress(orgId: string, ticketId: string) {
  return (
    'r+' + ticketId.replaceAll('-', '') + '+' + signature(orgId, ticketId) + '@' + inboundDomain()
  )
}
export function parseRecipient(address: string) {
  const parts = address.toLowerCase().split('@')
  if (parts.length !== 2 || parts[1] !== inboundDomain()) return null
  const match =
    /^r\+([a-f0-9]{8})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{12})\+([a-f0-9]{24})$/.exec(
      parts[0],
    )
  if (match) return { ticketId: match.slice(1, 6).join('-'), signature: match[6], slug: null }
  if (/^[a-z0-9][a-z0-9-]{0,62}$/.test(parts[0]))
    return { slug: parts[0], ticketId: null, signature: null }
  return null
}
export function verifyReply(orgId: string, ticketId: string, supplied: string) {
  const expected = Buffer.from(signature(orgId, ticketId))
  const given = Buffer.from(supplied)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
