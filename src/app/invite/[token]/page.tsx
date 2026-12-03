import { createHash } from 'node:crypto'
import Link from 'next/link'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { auth } from '@/auth'
import { db } from '@/db'
import { invitations, organizations } from '@/db/schema'
import {
  AccountShell,
  ErrorNotice,
  style,
  type PageQuery,
  queryValue,
} from '@/components/account-shell'
import { acceptAction } from '@/lib/auth-actions'
export default async function Invitation({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams: PageQuery
}) {
  const { token } = await params
  const [inv] = /^[a-f0-9]{64}$/.test(token)
    ? await db
        .select({ email: invitations.email, role: invitations.role, name: organizations.name })
        .from(invitations)
        .innerJoin(organizations, eq(invitations.orgId, organizations.id))
        .where(
          and(
            eq(invitations.tokenHash, createHash('sha256').update(token).digest('hex')),
            isNull(invitations.acceptedAt),
            gt(invitations.expiresAt, new Date()),
          ),
        )
        .limit(1)
    : []
  if (!inv)
    return (
      <AccountShell
        title="Invitation unavailable"
        subtitle="Ask a workspace owner to send you a fresh invitation."
      >
        <Link href="/login">Go to sign in</Link>
      </AccountShell>
    )
  const user = (await auth())?.user
  return (
    <AccountShell
      title={'Join ' + inv.name}
      subtitle={'Invited as ' + inv.role + ' using ' + inv.email}
    >
      <ErrorNotice text={queryValue((await searchParams).error)} />
      <section className={style.card}>
        {user?.email === inv.email ? (
          <form action={acceptAction}>
            <input name="token" type="hidden" value={token} />
            <button>Accept invitation</button>
          </form>
        ) : (
          <div className={style.inline}>
            <Link className={style.buttonLink} href={'/login?invite=' + token}>
              Sign in to accept
            </Link>
            <Link href={'/signup?invite=' + token}>Create an account</Link>
          </div>
        )}
      </section>
    </AccountShell>
  )
}
