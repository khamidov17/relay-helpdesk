import { requirePageOrg } from '@/lib/authz'
import { getTeam, listTickets, getTicket } from '@/lib/inbox'
import { Inbox } from '@/components/inbox'
export const dynamic = 'force-dynamic'
export default async function Home() {
  const actor = await requirePageOrg()
  const [team, list] = await Promise.all([
    getTeam(actor),
    listTickets(actor, new URLSearchParams()),
  ])
  const initial = list.items.length ? await getTicket(actor, list.items[0].id) : null
  return <Inbox actor={actor} team={team} initialList={list} initialDetail={initial} />
}
