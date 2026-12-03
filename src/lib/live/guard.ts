/**
 * Confirms that a ticket belongs to an organization before a typing event is relayed.
 * Results are cached briefly so a burst of keystrokes costs one database lookup.
 */
export type TicketLookup = (ticketId: string, orgId: string) => Promise<boolean>

export function createTicketGuard(lookup: TicketLookup, ttlMs = 60_000, max = 5000) {
  const cache = new Map<string, { ok: boolean; until: number }>()
  return async function belongsToOrg(ticketId: string, orgId: string, now = Date.now()) {
    const key = orgId + ':' + ticketId
    const hit = cache.get(key)
    if (hit && hit.until > now) return hit.ok
    let ok: boolean
    try {
      ok = await lookup(ticketId, orgId)
    } catch {
      return false // fail closed, and do not cache a transient error
    }
    if (cache.size >= max) cache.delete(cache.keys().next().value as string)
    cache.set(key, { ok, until: now + ttlMs })
    return ok
  }
}
