import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'
import { AuthzError, requireOrg } from '@/lib/authz'
import { signLiveToken } from '@/lib/live/token'

export async function POST() {
  try {
    const { orgId, role, userId } = await requireOrg()
    const [user] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId))
    const token = signLiveToken(
      { orgId, role, userId, name: user?.name || 'Teammate' },
      process.env.AUTH_SECRET || '',
    )
    return Response.json({ token }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof AuthzError)
      return Response.json({ error: error.message }, { status: error.status })
    throw error
  }
}
