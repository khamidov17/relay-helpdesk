export const plans = {
  free: { name: 'Free', seats: 3, tickets: 100 },
  pro: { name: 'Pro', seats: 25, tickets: 10_000 },
} as const

export type Plan = keyof typeof plans

export class PlanLimitError extends Error {
  readonly status = 409
}

export function assertCapacity(plan: Plan, resource: 'seats' | 'tickets', used: number) {
  const limit = plans[plan][resource]
  if (used >= limit) {
    const label = resource === 'seats' ? 'reserved team seats' : 'tickets this month'
    throw new PlanLimitError(
      `Your ${plans[plan].name} plan allows ${limit.toLocaleString('en-US')} ${label}.`,
    )
  }
}

export function monthStartUtc(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

type SubscriptionSummary = {
  status: string
  items: { data: { price: { id: string } }[] }
}

export function qualifiesForPro(subscription: SubscriptionSummary, proPrice: string) {
  return (
    ['active', 'trialing'].includes(subscription.status) &&
    subscription.items.data.some((item) => item.price.id === proPrice)
  )
}
