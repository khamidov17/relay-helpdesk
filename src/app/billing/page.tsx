import Link from 'next/link'
import { eq } from 'drizzle-orm'
import { requirePageOrg } from '@/lib/authz'
import { db } from '@/db'
import { organizations } from '@/db/schema'
import { getUsage } from '@/lib/billing/limits'
import { plans } from '@/lib/billing/plans'
import { configured } from '@/lib/billing/stripe'
import { upgrade, manage } from './actions'
import styles from './billing.module.css'

export default async function Billing({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>
}) {
  const { orgId, role } = await requirePageOrg()
  const [[org], usage, query] = await Promise.all([
    db.select().from(organizations).where(eq(organizations.id, orgId)),
    getUsage(orgId),
    searchParams,
  ])
  const plan = plans[org.plan]
  const enabled = configured()
  return (
    <main className={styles.page}>
      <Link href="/">← Inbox</Link>
      <h1>Billing</h1>
      <p>{org.name} · Stripe test mode</p>
      {query.checkout === 'success' && (
        <p role="status">
          Checkout complete. Refresh to see your plan after Stripe confirms the subscription.
        </p>
      )}
      {query.checkout === 'unavailable' && (
        <p role="alert">Stripe couldn’t open this billing session. Please try again later.</p>
      )}
      {query.checkout === 'canceled' && <p role="status">Checkout canceled.</p>}
      <section className={styles.panel}>
        <h2>{plan.name} plan</h2>
        <div className={styles.usage}>
          <label>
            Team seats{' '}
            <b>
              {usage.seats} / {plan.seats}
            </b>
          </label>
          <progress max={plan.seats} value={usage.seats} />
          <small>Includes pending invitations.</small>
        </div>
        <div className={styles.usage}>
          <label>
            Tickets this month{' '}
            <b>
              {usage.tickets.toLocaleString('en-US')} / {plan.tickets.toLocaleString('en-US')}
            </b>
          </label>
          <progress max={plan.tickets} value={usage.tickets} />
          <small>Resets on the first of each month at 00:00 UTC.</small>
        </div>
      </section>
      <section className={styles.panel}>
        <h2>{org.plan === 'free' ? 'Upgrade to Pro' : 'Manage subscription'}</h2>
        <p>
          Pro includes 25 seats and 10,000 tickets per month. Stripe shows the test price before
          checkout.
        </p>
        {role !== 'owner' ? (
          <p>Only workspace owners can manage billing.</p>
        ) : enabled ? (
          <div className={styles.buttons}>
            {org.plan === 'free' && (
              <form action={upgrade}>
                <button>Upgrade in test mode</button>
              </form>
            )}
            {org.stripeCustomerId && (
              <form action={manage}>
                <button>Open billing portal</button>
              </form>
            )}
          </div>
        ) : (
          <p>Stripe test checkout is awaiting configuration.</p>
        )}
      </section>
    </main>
  )
}
