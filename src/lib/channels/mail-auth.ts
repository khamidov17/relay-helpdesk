import { authenticate } from 'mailauth'

/** Result of checking inbound mail against SPF, DKIM and DMARC. Stored on the message. */
export type MailAuth = {
  spf: string
  dkim: string
  dmarc: string
  /** True when the visible From domain is backed by an aligned SPF or DKIM pass, or DMARC pass. */
  authenticated: boolean
  fromDomain: string | null
  checkedAt: string
  error?: string
}

type Verdict = { status?: { result?: string; aligned?: string | false }; domain?: string }
// mailauth's result object is large; only the fields we read are typed.
type Raw = {
  spf?: Verdict | false
  dkim?: { results?: { status?: { result?: string; aligned?: string | false } }[] }
  dmarc?: { status?: { result?: string }; domain?: string } | false
  headers?: { from?: string[] }
}

const orgMatch = (a?: string, b?: string | null) => {
  if (!a || !b) return false
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  return x === y || x.endsWith('.' + y) || y.endsWith('.' + x)
}

/** Pure: turn mailauth output into our compact verdict. */
export function summarize(raw: Raw, now = new Date()): MailAuth {
  const dkimResults = raw.dkim?.results ?? []
  const dkimPass = dkimResults.some((r) => r.status?.result === 'pass')
  const dkimAligned = dkimResults.some((r) => r.status?.result === 'pass' && r.status?.aligned)
  const spf = raw.spf ? raw.spf.status?.result || 'none' : 'none'
  const dmarc = raw.dmarc ? raw.dmarc.status?.result || 'none' : 'none'
  const fromDomain = (raw.dmarc && raw.dmarc.domain) || null
  const spfAligned = spf === 'pass' && !!raw.spf && orgMatch(raw.spf.domain, fromDomain)
  return {
    spf,
    dkim: dkimPass ? 'pass' : dkimResults.length ? dkimResults[0].status?.result || 'fail' : 'none',
    dmarc,
    authenticated: dmarc === 'pass' || dkimAligned || spfAligned,
    fromDomain,
    checkedAt: now.toISOString(),
  }
}

export type SessionInfo = { ip: string; helo: string; sender: string }
/** Verify SPF/DKIM/DMARC for a raw message. Never throws: failures become unauthenticated. */
export async function verifyInbound(
  raw: Buffer,
  session: SessionInfo,
  options: { resolver?: (name: string, rr: string) => Promise<unknown>; timeoutMs?: number } = {},
): Promise<MailAuth> {
  const timeout = options.timeoutMs ?? 8000
  try {
    const result = await Promise.race([
      authenticate(raw, {
        ip: session.ip,
        helo: session.helo,
        sender: session.sender,
        mta: process.env.INBOUND_EMAIL_DOMAIN || 'inbox.relay.local',
        resolver: options.resolver as never,
        disableArc: true,
        disableBimi: true,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Authentication lookup timed out')), timeout).unref(),
      ),
    ])
    return summarize(result as unknown as Raw)
  } catch (err) {
    return {
      spf: 'temperror',
      dkim: 'temperror',
      dmarc: 'temperror',
      authenticated: false,
      fromDomain: null,
      checkedAt: new Date().toISOString(),
      error: (err as Error).message.slice(0, 200),
    }
  }
}
