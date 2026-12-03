import Link from 'next/link'
import {
  AccountShell,
  ErrorNotice,
  style,
  type PageQuery,
  queryValue,
} from '@/components/account-shell'
import { signupAction } from '@/lib/auth-actions'
export default async function Signup({ searchParams }: { searchParams: PageQuery }) {
  const query = await searchParams,
    invite = queryValue(query.invite)
  return (
    <AccountShell
      title="Create your account"
      subtitle={
        invite ? 'Use the email address on your invitation.' : 'Start a shared inbox for your team.'
      }
    >
      <ErrorNotice text={queryValue(query.error)} />
      <section className={style.card}>
        <form action={signupAction} className={style.form}>
          <input type="hidden" name="invitation" value={invite} />
          <label>
            Full name
            <input name="name" autoComplete="name" maxLength={100} required />
          </label>
          <label>
            Email
            <input type="email" name="email" autoComplete="username" required />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              minLength={10}
              required
            />
          </label>
          {!invite && (
            <label>
              Company name
              <input name="company" autoComplete="organization" maxLength={100} required />
            </label>
          )}
          <button>Create account</button>
        </form>
      </section>
      <Link href={'/login' + (invite ? '?invite=' + encodeURIComponent(invite) : '')}>
        Sign in with an existing account
      </Link>
    </AccountShell>
  )
}
