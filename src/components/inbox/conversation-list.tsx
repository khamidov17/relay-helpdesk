import { Inbox as InboxIcon, Mail, MessageSquare, PanelLeft, Search, X } from 'lucide-react'
import { Avatar, stamp, views, type List } from './shared'
import type { TicketView } from '@/lib/inbox-input'

type Props = {
  list: List
  view: TicketView
  selected: string | null
  search: string
  query: string
  loading: boolean
  connected: boolean
  onSearch: (value: string) => void
  onSelect: (id: string) => void
  onLoadMore: (cursor: string) => void
  onOpenNav: () => void
}
export function ConversationList(p: Props) {
  const { list, selected, search, query, loading } = p
  return (
    <section className="ri-list" aria-label="Conversations">
      <header className="ri-title">
        <div>
          <button className="ri-mobile-button" aria-label="Open navigation" onClick={p.onOpenNav}>
            <PanelLeft size={20} />
          </button>
          <h1>{views.find((v) => v.id === p.view)?.label}</h1>
        </div>
        <span className={'ri-live ' + (p.connected ? 'on' : '')}>
          <i />
          {p.connected ? 'Live' : 'Syncing'}
        </span>
      </header>
      <label className="ri-search">
        <Search size={16} />
        <input
          placeholder="Search conversations"
          aria-label="Search conversations"
          maxLength={200}
          value={search}
          onChange={(e) => p.onSearch(e.target.value)}
        />
        {search && (
          <button aria-label="Clear search" onClick={() => p.onSearch('')}>
            <X size={14} />
          </button>
        )}
      </label>
      <div className="ri-list-bar">
        <span>Conversations</span>
        <span>Latest first</span>
      </div>
      <div className="ri-items">
        {list.items.map((t) => (
          <button
            className={'ri-item ' + (selected === t.id ? 'selected' : '')}
            key={t.id}
            onClick={() => p.onSelect(t.id)}
          >
            <span className="ri-item-first">
              <Avatar name={t.customerName} />
              <strong>{t.customerName}</strong>
              <time dateTime={t.updatedAt}>{stamp(t.updatedAt)}</time>
            </span>
            <span className="ri-item-subject">{t.subject}</span>
            <span className="ri-item-meta">
              {t.channel === 'email' ? <Mail size={13} /> : <MessageSquare size={13} />} {t.channel}
              <span className={'ri-status ' + t.status}>{t.status}</span>
              {(t.urgency === 'urgent' || t.urgency === 'high') && (
                <span className="ri-priority">{t.urgency}</span>
              )}
            </span>
          </button>
        ))}
        {!list.items.length && (
          <div className="ri-empty">
            <InboxIcon />
            <h3>{loading ? 'Searching…' : 'No conversations'}</h3>
            <p>{query ? 'Try another search term.' : 'New conversations will appear here.'}</p>
          </div>
        )}
        {list.nextCursor && (
          <button
            className="ri-load"
            disabled={loading}
            onClick={() => p.onLoadMore(list.nextCursor!)}
          >
            {loading ? 'Loading…' : 'Load more'}
          </button>
        )}
      </div>
    </section>
  )
}
