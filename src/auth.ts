import NextAuth from 'next-auth'
import Credentials from 'next-auth/providers/credentials'
import { compare } from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'
import { headers } from 'next/headers'
import { clearFailures, clientIp, lockedFor, recordFailure, take } from '@/lib/rate-limit'
import { policy } from '@/lib/rate-policy'

async function callerIp() {
  try {
    return clientIp(await headers())
  } catch {
    return 'unknown'
  }
}

// Used for unknown accounts to keep bcrypt work comparable.
const dummyHash = '$2b$12$XBl6OVJBvTDtNqIirHwN3O8iOYTwBbuiYxi3QXcnU9K7wVEAMh8um'

export const { auth, handlers, signIn, signOut } = NextAuth({
  pages: { signIn: '/login' },
  session: { strategy: 'jwt' },
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(credentials) {
        const email = String(credentials.email ?? '')
          .trim()
          .toLowerCase()
        const password = String(credentials.password ?? '')
        if (!email || !password || Buffer.byteLength(password) > 72) return null
        // Throttle per client address, and lock an email after repeated failures. Unknown
        // emails are counted too, so the lockout does not reveal which accounts exist.
        const throttle = await take('login:ip:' + (await callerIp()), policy.loginIp())
        if (!throttle.ok || (await lockedFor('login:' + email)) > 0) return null
        const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1)
        const valid = await compare(password, user?.passwordHash ?? dummyHash)
        if (!valid || !user) {
          await recordFailure('login:' + email, policy.loginEmail())
          return null
        }
        await clearFailures('login:' + email)
        return { id: user.id, email: user.email, name: user.name }
      },
    }),
  ],
  callbacks: {
    session({ session, token }) {
      if (session.user && token.sub) session.user.id = token.sub
      return session
    },
  },
})
