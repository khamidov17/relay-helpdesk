import { AccountShell, style } from '@/components/account-shell'
import { logoutAction } from '@/lib/auth-actions'
export default function Logout() {
  return (
    <AccountShell title="Sign out of Relay?">
      <form action={logoutAction} className={style.card}>
        <button>Sign out</button>
      </form>
    </AccountShell>
  )
}
