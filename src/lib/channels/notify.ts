import { publishTicket } from '@/lib/live/publish'
export async function notify(orgId: string, ticketId: string) {
  try {
    await publishTicket(orgId, ticketId)
  } catch {
    console.error('Live update unavailable for ticket', ticketId)
  }
}
