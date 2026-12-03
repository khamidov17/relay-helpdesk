import Link from 'next/link'
import {
  AccountShell,
  ErrorNotice,
  style,
  type PageQuery,
  queryValue,
} from '@/components/account-shell'
import { loginAction } from '@/lib/auth-actions'

export default async function Login({ searchParams }: { searchParams: PageQuery }) {
  const query = await searchParams
  const invite = queryValue(query.invite)
  return (
    <AccountShell title="Welcome back" subtitle="Sign in to your shared inbox.">
      <ErrorNotice text={queryValue(query.error)} />
      <section className={style.card}>
        <form action={loginAction} className={style.form}>
          <input type="hidden" name="invitation" value={invite} />
          <label>
            Email
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button type="submit">Sign in</button>
        </form>
      </section>
      <p>
        New to Relay?{' '}
        <Link href={'/signup' + (invite ? '?invite=' + encodeURIComponent(invite) : '')}>
          Create an account
        </Link>
      </p>
      {!invite && process.env.DEMO_LOGIN_ENABLED !== 'false' && (
        <form action={loginAction}>
          <input name="email" type="hidden" value="demo@relay.example" />
          <input name="password" type="hidden" value="Relay-demo-2026!" />
          <button className={style.secondary}>Open demo inbox</button>
        </form>
      )}
    </AccountShell>
  )
}
