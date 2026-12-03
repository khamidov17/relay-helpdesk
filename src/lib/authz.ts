import { auth } from '@/auth'
import { db } from '@/db'
import { memberships } from '@/db/schema'
import { and, asc, eq } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'

export type Role = 'owner' | 'agent' | 'viewer'
const level: Record<Role, number> = { viewer: 0, agent: 1, owner: 2 }
export function hasRole(role: Role, minimum: Role) {
  return level[role] >= level[minimum]
}

export class AuthzError extends Error {
  constructor(
    public status: 401 | 403,
    message: string,
  ) {
    super(message)
  }
}

export async function requireUser() {
  const session = await auth()
  if (!session?.user?.id) throw new AuthzError(401, 'Please sign in.')
  return session.user
}

export async function requireOrg(minRole: Role = 'viewer') {
  const user = await requireUser()
  const selected = (await cookies()).get('relay-org')?.value
  if (selected && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(selected))
    throw new AuthzError(403, 'Choose a workspace.')
  const userId = user.id!
  const conditions = [eq(memberships.userId, userId)]
  if (selected) conditions.push(eq(memberships.orgId, selected))
  const [membership] = await db
    .select()
    .from(memberships)
    .where(and(...conditions))
    .orderBy(asc(memberships.orgId))
    .limit(1)
  if (!membership || !hasRole(membership.role, minRole))
    throw new AuthzError(403, 'Workspace access denied.')
  return { userId, orgId: membership.orgId, role: membership.role }
}
export async function requirePageOrg(minRole: Role = 'viewer') {
  try {
    return await requireOrg(minRole)
  } catch (err) {
    if (err instanceof AuthzError) redirect(err.status === 401 ? '/login' : '/organizations')
    throw err
  }
}
export async function selectOrg(orgId: string) {
  ;(await cookies()).set('relay-org', orgId, {
    httpOnly: true,
    sameSite: 'lax',
    secure:
      new URL(process.env.APP_URL || process.env.AUTH_URL || 'http://localhost').protocol ===
      'https:',
    path: '/',
  })
}
