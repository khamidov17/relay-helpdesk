import { asc, eq } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import { db } from '@/db'
import { organizations, memberships } from '@/db/schema'
import { createCompanyAction, switchCompanyAction } from '@/lib/auth-actions'
import {
  AccountShell,
  ErrorNotice,
  style,
  type PageQuery,
  queryValue,
} from '@/components/account-shell'
export default async function Organizations({ searchParams }: { searchParams: PageQuery }) {
  const user = (await auth())?.user
  if (!user?.id) redirect('/login')
  const orgs = await db
    .select({ id: organizations.id, name: organizations.name, role: memberships.role })
    .from(memberships)
    .innerJoin(organizations, eq(memberships.orgId, organizations.id))
    .where(eq(memberships.userId, user.id))
    .orderBy(asc(organizations.name))
  return (
    <AccountShell workspace title="Your workspaces">
      <ErrorNotice text={queryValue((await searchParams).error)} />
      <section className={style.card}>
        <ul className={style.rows}>
          {orgs.map((org) => (
            <li key={org.id}>
              <div>
                <strong>{org.name}</strong>
                <small>{org.role}</small>
              </div>
              <form action={switchCompanyAction}>
                <input type="hidden" name="organization" value={org.id} />
                <button>Open workspace</button>
              </form>
            </li>
          ))}
        </ul>
        {!orgs.length && <p>Create a workspace or open a teammate’s invitation to join one.</p>}
      </section>
      {user.email !== 'demo@relay.example' && (
        <section className={style.card}>
          <h2>Create a workspace</h2>
          <form action={createCompanyAction} className={style.fields}>
            <label>
              Company name
              <input name="company" required maxLength={100} />
            </label>
            <button>Create workspace</button>
          </form>
        </section>
      )}
    </AccountShell>
  )
}
