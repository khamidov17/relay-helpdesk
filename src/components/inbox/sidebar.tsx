import { Activity, ChevronsUpDown, CreditCard, Layers3, LogOut, UsersRound } from 'lucide-react'
import type { TicketView } from '@/lib/inbox-input'
import { Avatar, initials, views, type Actor } from './shared'

type Props = {
  actor: Actor
  orgName: string
  user: string
  view: TicketView
  onPick: (view: TicketView) => void
}
export function Sidebar({ actor, orgName, user, view, onPick }: Props) {
  return (
    <aside className="ri-nav">
      <div className="ri-brand">
        <span className="ri-mark">
          <Layers3 size={22} />
        </span>
        Relay
      </div>
      <a className="ri-company" href="/organizations">
        <span className="ri-org-icon">{initials(orgName)}</span>
        <strong>{orgName}</strong>
        <ChevronsUpDown size={14} />
      </a>
      <div className="ri-sectionlabel">Inbox</div>
      <nav aria-label="Inbox folders">
        {views.map(({ id, label, Icon }) => (
          <button key={id} className={view === id ? 'ri-active' : ''} onClick={() => onPick(id)}>
            <Icon size={17} />
            {label}
          </button>
        ))}
      </nav>
      <div className="ri-sectionlabel">Workspace</div>
      <nav aria-label="Workspace">
        <a href="/team">
          <UsersRound size={17} />
          Team
        </a>
        <a href="/audit">
          <Activity size={17} />
          Audit log
        </a>
        {actor.role === 'owner' && (
          <a href="/billing">
            <CreditCard size={17} />
            Billing
          </a>
        )}
      </nav>
      <div className="ri-user">
        <Avatar name={user} />
        <div>
          <strong>{user}</strong>
          <small>{actor.role}</small>
        </div>
        <a title="Sign out" aria-label="Sign out" href="/logout">
          <LogOut size={17} />
        </a>
      </div>
    </aside>
  )
}
