'use server'

import { redirect } from 'next/navigation'
import { requireOrg } from '@/lib/authz'
import { billingDestination } from '@/lib/billing/stripe'

async function openBilling(intent: 'checkout' | 'portal') {
  const { orgId, userId } = await requireOrg('owner')
  let destination: string
  try {
    destination = await billingDestination(orgId, userId, intent)
  } catch (error) {
    console.error(
      'Stripe test billing request failed',
      error instanceof Error ? error.name : 'Error',
    )
    redirect('/billing?checkout=unavailable')
  }
  redirect(destination)
}

export async function upgrade() {
  return openBilling('checkout')
}
export async function manage() {
  return openBilling('portal')
}
