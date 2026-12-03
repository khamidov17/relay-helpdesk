import { tooMany, type Decision } from '@/lib/rate-limit'

/** Parse one origin ("https://example.com[:port]") or return null. Paths are dropped. */
export function normalizeOrigin(input: string): string | null {
  try {
    const url = new URL(input.trim())
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) return null
    return url.origin
  } catch {
    return null
  }
}

/** Parse a textarea of origins (one per line or comma separated). Throws on invalid lines. */
export function parseOriginList(text: string): string[] {
  const lines = text
    .split(/[\s,]+/)
    .map((line) => line.trim())
    .filter(Boolean)
  const origins = new Set<string>()
  for (const line of lines) {
    const origin = normalizeOrigin(line)
    if (!origin)
      throw new Error(
        '"' + line.slice(0, 60) + '" is not a valid origin such as https://example.com',
      )
    origins.add(origin)
  }
  if (origins.size > 20) throw new Error('Add at most 20 origins')
  return [...origins]
}

/**
 * An empty allow-list accepts any origin. Requests without an Origin header come from
 * non-browser clients (browsers always send one on cross-origin fetches) and are not
 * covered by this control.
 */
export function originAllowed(allowed: readonly string[], origin: string | null) {
  if (!allowed.length || origin === null) return true
  return allowed.includes(origin)
}

const base = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '600',
  // Chrome's Private Network Access: lets public sites reach a widget host on a private network.
  'Access-Control-Allow-Private-Network': 'true',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Cache-Control': 'no-store',
  Vary: 'Origin',
}
/** Responses echo the caller's origin; credentials are never used (bearer token only). */
export function widgetHeaders(req: Request, methods = base['Access-Control-Allow-Methods']) {
  return {
    ...base,
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Origin': req.headers.get('origin') || '*',
  }
}
export const widgetJson = (req: Request, value: unknown, status = 200) =>
  Response.json(value, { status, headers: widgetHeaders(req) })
export const widgetLimited = (req: Request, decision: Decision) =>
  tooMany(decision, { headers: widgetHeaders(req) })
export const originDenied = (req: Request) =>
  widgetJson(req, { error: 'This website is not allowed to use this chat widget' }, 403)
export function widgetPreflight(req: Request, methods?: string) {
  return new Response(null, { status: 204, headers: widgetHeaders(req, methods) })
}
