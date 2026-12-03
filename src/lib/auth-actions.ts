'use server'

import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { hash } from 'bcryptjs'
import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import { AuthError } from 'next-auth'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { signIn, signOut } from '@/auth'
import { db } from '@/db'
import { users, organizations, memberships, invitations, auditLogs } from '@/db/schema'
import { requireOrg, requireUser, selectOrg, type Role } from './authz'
import { clientIp, lockedFor, take } from './rate-limit'
import { policy } from './rate-policy'
import { parseOriginList } from './widget-http'
import { assertSeatCapacity, PlanLimitError } from './billing/limits'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
const field = (data: FormData, key: string) => String(data.get(key) ?? '').trim()
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const validEmail = (email: string) =>
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
const validToken = (token: string) => /^[a-f0-9]{64}$/.test(token)
const tryRole = (role: string): Role | undefined =>
  ['owner', 'agent', 'viewer'].includes(role) ? (role as Role) : undefined
class FormIssue extends Error {}
const minutes = (seconds: number) => Math.max(1, Math.ceil(seconds / 60))
async function callerIp() {
  return clientIp(await headers())
}
function issue(path: string, message: string): never {
  redirect(path + (path.includes('?') ? '&' : '?') + 'error=' + encodeURIComponent(message))
}
function formError(error: unknown, path: string): never {
  if (error instanceof FormIssue || error instanceof PlanLimitError) issue(path, error.message)
  throw error
}
async function createWorkspace(tx: Tx, name: string, userId: string) {
  const slug =
    (name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'workspace') +
    '-' +
    randomUUID()
  const [org] = await tx.insert(organizations).values({ name, slug }).returning()
  await tx.insert(memberships).values({ orgId: org.id, userId, role: 'owner' })
  await tx
    .insert(auditLogs)
    .values({ orgId: org.id, actorId: userId, action: 'organization.created', targetId: org.id })
  return org.id
}
async function assertCurrentOwner(tx: Tx, orgId: string, userId: string) {
  await tx.execute(sql`select id from organizations where id = ${orgId} for update`)
  const [member] = await tx
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)))
  if (member?.role !== 'owner') throw new FormIssue('Only a workspace owner can do that.')
}
export async function loginAction(data: FormData) {
  const invitation = field(data, 'invitation')
  const suffix = validToken(invitation) ? '?invite=' + invitation : ''
  ;(await cookies()).delete('relay-org')
  try {
    await signIn('credentials', {
      email: field(data, 'email'),
      password: String(data.get('password') ?? ''),
      redirectTo: suffix ? '/invite/' + invitation : '/',
    })
  } catch (err) {
    if (err instanceof AuthError && err.type === 'CredentialsSignin') {
      const wait = await lockedFor('login:' + field(data, 'email').toLowerCase())
      if (wait > 0)
        issue(
          '/login' + suffix,
          'Too many failed attempts. Try again in ' + minutes(wait) + ' minutes.',
        )
      issue('/login' + suffix, 'The email or password is incorrect.')
    }
    throw err
  }
}
export async function logoutAction() {
  ;(await cookies()).delete('relay-org')
  await signOut({ redirectTo: '/login' })
}
export async function signupAction(data: FormData) {
  const name = field(data, 'name'),
    company = field(data, 'company'),
    email = field(data, 'email').toLowerCase()
  const password = String(data.get('password') ?? ''),
    token = field(data, 'invitation')
  const invited = validToken(token)
  const path = '/signup' + (invited ? '?invite=' + token : '')
  const signups = await take('signup:ip:' + (await callerIp()), policy.signupIp())
  if (!signups.ok)
    issue(
      path,
      'Too many sign-ups from this network. Try again in ' +
        minutes(signups.retryAfter) +
        ' minutes.',
    )
  if (
    !name ||
    name.length > 100 ||
    !validEmail(email) ||
    password.length < 10 ||
    Buffer.byteLength(password) > 72 ||
    (!invited && (!company || company.length > 100))
  ) {
    issue(
      path,
      'Enter a name and valid email. Use a password of at least 10 characters (maximum 72 bytes).',
    )
  }
  const passwordHash = await hash(password, 12)
  const orgId = await db
    .transaction(async (tx) => {
      if (invited) {
        const [inv] = await tx
          .select()
          .from(invitations)
          .where(
            and(
              eq(invitations.tokenHash, digest(token)),
              eq(invitations.email, email),
              isNull(invitations.acceptedAt),
              gt(invitations.expiresAt, new Date()),
            ),
          )
        if (!inv)
          throw new FormIssue('This invitation has expired or belongs to a different email.')
      }
      const [user] = await tx
        .insert(users)
        .values({ email, name, passwordHash })
        .onConflictDoNothing()
        .returning()
      if (!user) throw new FormIssue('This email is already registered. Sign in to continue.')
      return invited ? null : createWorkspace(tx, company, user.id)
    })
    .catch((err) => formError(err, path))
  if (orgId) await selectOrg(orgId)
  await signIn('credentials', { email, password, redirectTo: invited ? '/invite/' + token : '/' })
}
export async function createCompanyAction(data: FormData) {
  const user = await requireUser(),
    name = field(data, 'company')
  if (user.email === 'demo@relay.example')
    issue('/organizations', 'Create your own account to start another workspace.')
  if (!name || name.length > 100)
    issue('/organizations', 'Enter a company name under 101 characters.')
  const id = await db.transaction((tx) => createWorkspace(tx, name, user.id!))
  await selectOrg(id)
  redirect('/')
}
export async function switchCompanyAction(data: FormData) {
  const user = await requireUser(),
    id = field(data, 'organization')
  const [member] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.userId, user.id!), eq(memberships.orgId, id)))
  if (!member) issue('/organizations', 'Workspace access denied.')
  await selectOrg(id)
  redirect('/')
}
export async function inviteAction(data: FormData) {
  const { orgId, userId } = await requireOrg('owner')
  const email = field(data, 'email').toLowerCase(),
    role = tryRole(field(data, 'role'))
  if (!validEmail(email) || !role || email === 'demo@relay.example')
    issue('/team', 'Enter a teammate’s private email and choose a role.')
  const invites = await take('invite:user:' + userId, policy.inviteUser())
  if (!invites.ok)
    issue(
      '/team',
      'Too many invitations. Try again in ' + minutes(invites.retryAfter) + ' minutes.',
    )
  const token = randomBytes(32).toString('hex')
  await db
    .transaction(async (tx) => {
      await assertCurrentOwner(tx, orgId, userId)
      const [member] = await tx
        .select()
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(and(eq(memberships.orgId, orgId), eq(users.email, email)))
      if (member) throw new FormIssue('This teammate is already a member.')
      // Reissuing an invitation rotates the secret and releases its previous seat reservation.
      await tx
        .delete(invitations)
        .where(
          and(
            eq(invitations.orgId, orgId),
            eq(invitations.email, email),
            isNull(invitations.acceptedAt),
          ),
        )
      await assertSeatCapacity(tx, orgId)
      const [inv] = await tx
        .insert(invitations)
        .values({
          orgId,
          email,
          role,
          tokenHash: digest(token),
          expiresAt: new Date(Date.now() + 7 * 86400000),
        })
        .returning()
      await tx.insert(auditLogs).values({
        orgId,
        actorId: userId,
        action: 'invitation.created',
        targetId: inv.id,
        details: { email, role },
      })
    })
    .catch((err) => formError(err, '/team'))
  redirect('/team?created=' + token)
}
export async function acceptAction(data: FormData) {
  const user = await requireUser(),
    token = field(data, 'token'),
    path = '/invite/' + token
  if (!validToken(token)) issue('/organizations', 'Invalid invitation.')
  const orgId = await db
    .transaction(async (tx) => {
      const [inv] = await tx
        .select()
        .from(invitations)
        .where(eq(invitations.tokenHash, digest(token)))
      if (!inv || inv.email !== user.email || user.email === 'demo@relay.example')
        throw new FormIssue('Sign in with the invited email address.')
      await tx.execute(sql`select id from organizations where id = ${inv.orgId} for update`)
      const [accepted] = await tx
        .update(invitations)
        .set({ acceptedAt: new Date() })
        .where(
          and(
            eq(invitations.id, inv.id),
            isNull(invitations.acceptedAt),
            gt(invitations.expiresAt, new Date()),
          ),
        )
        .returning()
      if (!accepted) throw new FormIssue('This invitation is no longer active.')
      const [member] = await tx
        .select()
        .from(memberships)
        .where(and(eq(memberships.orgId, inv.orgId), eq(memberships.userId, user.id!)))
      if (!member) {
        await assertSeatCapacity(tx, inv.orgId)
        await tx.insert(memberships).values({ orgId: inv.orgId, userId: user.id!, role: inv.role })
      }
      await tx.insert(auditLogs).values({
        orgId: inv.orgId,
        actorId: user.id!,
        action: 'invitation.accepted',
        targetId: inv.id,
      })
      return inv.orgId
    })
    .catch((err) => formError(err, path))
  await selectOrg(orgId)
  redirect('/')
}
export async function roleAction(data: FormData) {
  const { orgId, userId } = await requireOrg('owner')
  const memberId = field(data, 'member'),
    role = tryRole(field(data, 'role'))
  if (!role) issue('/team', 'Invalid role.')
  await db
    .transaction(async (tx) => {
      await assertCurrentOwner(tx, orgId, userId)
      const [member] = await tx
        .select()
        .from(memberships)
        .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, memberId)))
      if (!member) throw new FormIssue('Member not found.')
      if (member.role === 'owner' && role !== 'owner') {
        const owners = await tx
          .select({ userId: memberships.userId })
          .from(memberships)
          .where(and(eq(memberships.orgId, orgId), eq(memberships.role, 'owner')))
          .limit(2)
        if (owners.length === 1)
          throw new FormIssue('Assign another owner before changing the last owner’s role.')
      }
      await tx
        .update(memberships)
        .set({ role })
        .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, memberId)))
      await tx.insert(auditLogs).values({
        orgId,
        actorId: userId,
        action: 'member.role_changed',
        targetId: memberId,
        details: { from: member.role, to: role },
      })
    })
    .catch((err) => formError(err, '/team'))
  redirect('/team')
}

export async function originsAction(data: FormData) {
  const { orgId, userId } = await requireOrg('owner')
  let origins: string[]
  try {
    origins = parseOriginList(String(data.get('origins') ?? ''))
  } catch (err) {
    issue('/team', (err as Error).message)
  }
  await db.transaction(async (tx) => {
    await assertCurrentOwner(tx, orgId, userId)
    await tx
      .update(organizations)
      .set({ widgetAllowedOrigins: origins })
      .where(eq(organizations.id, orgId))
    await tx.insert(auditLogs).values({
      orgId,
      actorId: userId,
      action: 'widget.origins_changed',
      targetId: orgId,
      details: { origins },
    })
  })
  redirect('/team?saved=origins')
}
