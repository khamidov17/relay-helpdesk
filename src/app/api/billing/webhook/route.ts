import { eq } from 'drizzle-orm'
import type Stripe from 'stripe'
import { db } from '@/db'
import { organizations, stripeEvents, auditLogs } from '@/db/schema'
import { configured, stripeClient, currentPro } from '@/lib/billing/stripe'

const supported = new Set([
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
])

export async function POST(req: Request) {
  if (!configured())
    return Response.json({ error: 'Test billing is not configured.' }, { status: 503 })
  const stripe = stripeClient()
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(
      await req.text(),
      req.headers.get('stripe-signature') ?? '',
      process.env.STRIPE_WEBHOOK_SECRET!,
    )
  } catch {
    return Response.json({ error: 'Invalid webhook signature.' }, { status: 400 })
  }
  if (event.livemode) return Response.json({ error: 'Test events only.' }, { status: 400 })
  if (!supported.has(event.type)) return Response.json({ received: true })
  const subscription = event.data.object as Stripe.Subscription
  const customerId =
    typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
  // Reconcile current Stripe state under the same row lock as quota checks.
  // Stripe can deliver the same event more than once and in any order.
  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(stripeEvents)
      .values({ eventId: event.id })
      .onConflictDoNothing()
      .returning({ id: stripeEvents.eventId })
    if (!inserted.length) return
    const [org] = await tx
      .select()
      .from(organizations)
      .where(eq(organizations.stripeCustomerId, customerId))
      .for('update')
    if (!org) return
    const active = await currentPro(stripe, customerId)
    const plan = active ? 'pro' : 'free'
    if (plan === org.plan && org.stripeSubscriptionId === (active?.id ?? null)) return
    await tx
      .update(organizations)
      .set({ plan, stripeSubscriptionId: active?.id ?? null })
      .where(eq(organizations.id, org.id))
    await tx.insert(auditLogs).values({
      orgId: org.id,
      action: 'billing.plan_updated',
      targetId: org.id,
      details: { previous: org.plan, plan, eventId: event.id },
    })
  })
  return Response.json({ received: true })
}
