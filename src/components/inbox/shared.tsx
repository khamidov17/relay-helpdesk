import { CheckCheck, Inbox as InboxIcon, UserRound, UserRoundMinus } from 'lucide-react'
import type { getTeam, getTicket, listTickets } from '@/lib/inbox'

export type Detail = Awaited<ReturnType<typeof getTicket>>
export type List = Awaited<ReturnType<typeof listTickets>>
export type Team = Awaited<ReturnType<typeof getTeam>>
export type Actor = { userId: string; orgId: string; role: string }

export const views = [
  { id: 'all', label: 'All conversations', Icon: InboxIcon },
  { id: 'mine', label: 'Assigned to me', Icon: UserRound },
  { id: 'unassigned', label: 'Unassigned', Icon: UserRoundMinus },
  { id: 'closed', label: 'Closed', Icon: CheckCheck },
] as const

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
    .toUpperCase() || '?'
const palette = (name: string) =>
  ['plum', 'sage', 'ochre', 'sky', 'clay'][(name.codePointAt(0) || 0) % 5]

export function stamp(date: string) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(date),
  )
}
export async function read<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Request failed')
  return data as T
}
export function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className={'ri-avatar ' + palette(name)}>
      {initials(name)}
    </span>
  )
}
