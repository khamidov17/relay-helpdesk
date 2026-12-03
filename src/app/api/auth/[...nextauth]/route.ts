import type { NextRequest } from 'next/server'
import { handlers } from '@/auth'
import { clientIp, take, tooMany } from '@/lib/rate-limit'
import { policy } from '@/lib/rate-policy'

export const { GET } = handlers
export async function POST(req: NextRequest) {
  // Credential sign-in posted straight to the Auth.js endpoint gets a real 429.
  if (new URL(req.url).pathname.endsWith('/callback/credentials')) {
    const decision = await take('login:ip:' + clientIp(req.headers), policy.loginIp())
    if (!decision.ok) return tooMany(decision)
  }
  return handlers.POST(req)
}
