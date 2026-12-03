import Stripe from 'stripe'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { memberships, organizations } from '@/db/schema'
import { lockOrganization } from './limits'
import { qualifiesForPro } from './plans'

export function configured() {
  return Boolean(
    process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_') &&
    process.env.STRIPE_PRO_PRICE_ID?.startsWith('price_') &&
    process.env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_') &&
    process.env.AUTH_URL,
  )
}

export function stripeClient() {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key?.startsWith('sk_test_')) throw new Error('Stripe test-mode credentials required.')
  return new Stripe(key, { timeout: 8000, maxNetworkRetries: 1 })
}

export function appUrl(path: string) {
  return new URL(path, process.env.AUTH_URL).toString()
}

export async function currentPro(stripe: Stripe, customerId: string) {
  const price = process.env.STRIPE_PRO_PRICE_ID
  if (!price) throw new Error('Configure the Pro price.')
  for await (const sub of stripe.subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: 100,
  })) {
    if (qualifiesForPro(sub, price)) return sub
  }
  return null
}

export async function billingDestination(
  orgId: string,
  userId: string,
  intent: 'checkout' | 'portal',
) {
  if (!configured()) throw new Error('Test billing is not configured.')
  const stripe = stripeClient()
  return db.transaction(async (tx) => {
    const org = await lockOrganization(tx, orgId)
    const [member] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)))
    if (member?.role !== 'owner') throw new Error('Workspace owner access required.')
    let customer = org.stripeCustomerId
    if (!customer) {
      if (intent === 'portal') throw new Error('No billing account yet.')
      const created = await stripe.customers.create(
        { name: org.name, metadata: { orgId } },
        { idempotencyKey: `relay-customer-${orgId}` },
      )
      customer = created.id
      await tx
        .update(organizations)
        .set({ stripeCustomerId: customer })
        .where(eq(organizations.id, orgId))
    }

    if (intent === 'portal' || (await currentPro(stripe, customer))) {
      const session = await stripe.billingPortal.sessions.create({
        customer,
        return_url: appUrl('/billing'),
      })
      return session.url
    }

    const price = process.env.STRIPE_PRO_PRICE_ID!
    const open = await stripe.checkout.sessions.list({ customer, status: 'open', limit: 100 })
    const existing = open.data.find(
      (s) => s.client_reference_id === orgId && s.metadata?.price === price,
    )
    if (existing?.url) return existing.url

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: orgId,
      metadata: { orgId, price },
      subscription_data: { metadata: { orgId } },
      line_items: [{ price, quantity: 1 }],
      success_url: appUrl('/billing?checkout=success'),
      cancel_url: appUrl('/billing?checkout=canceled'),
    })
    if (!session.url) throw new Error('Stripe did not return a checkout URL.')
    return session.url
  })
}
