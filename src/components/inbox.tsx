'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CheckCheck,
  ChevronDown,
  ChevronsUpDown,
  CircleDot,
  CreditCard,
  Inbox as InboxIcon,
  Layers3,
  LogOut,
  Mail,
  MessageSquare,
  PanelLeft,
  Paperclip,
  Search,
  Send,
  Sparkles,
  UserRound,
  UserRoundMinus,
  UsersRound,
  X,
} from 'lucide-react'
import type { getTeam, getTicket, listTickets } from '@/lib/inbox'
import type { TicketView } from '@/lib/inbox-input'
import { useInboxLive } from '@/lib/live/client'
import './inbox.css'

type Detail = Awaited<ReturnType<typeof getTicket>>
type List = Awaited<ReturnType<typeof listTickets>>
type Props = {
  actor: { userId: string; orgId: string; role: string }
  team: Awaited<ReturnType<typeof getTeam>>
  initialList: List
  initialDetail: Detail | null
}
const views = [
  { id: 'all', label: 'All conversations', Icon: InboxIcon },
  { id: 'mine', label: 'Assigned to me', Icon: UserRound },
  { id: 'unassigned', label: 'Unassigned', Icon: UserRoundMinus },
  { id: 'closed', label: 'Closed', Icon: CheckCheck },
] as const
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
    .toUpperCase() || '?'
const palette = (name: string) =>
  ['plum', 'sage', 'ochre', 'sky', 'clay'][(name.codePointAt(0) || 0) % 5]
function stamp(date: string) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(date),
  )
}
async function read<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Request failed')
  return data as T
}
function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className={'ri-avatar ' + palette(name)}>
      {initials(name)}
    </span>
  )
}

export function Inbox({ actor, team, initialList, initialDetail }: Props) {
  const [list, setList] = useState(initialList),
    [detail, setDetail] = useState(initialDetail)
  const [selected, setSelected] = useState<string | null>(initialDetail?.id ?? null)
  const [view, setView] = useState<TicketView>('all'),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState('')
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false)
  const [reply, setReply] = useState(''),
    [attachment, setAttachment] = useState<File | null>(null)
  const [mobileThread, setMobileThread] = useState(false),
    [drawer, setDrawer] = useState(false)
  const sendKeys = useRef(new Map<string, string>())
  const drafts = useRef(new Map<string, { reply: string; file: File | null }>())
  const fileInput = useRef<HTMLInputElement>(null),
    listVersion = useRef(0),
    detailVersion = useRef(0)
  const selectedRef = useRef(selected)
  const shownFilter = useRef(JSON.stringify(['all', '']))
  const loadedMore = useRef(false)
  const editable = actor.role !== 'viewer'
  const user = team.members.find((m) => m.id === actor.userId)?.name || 'You'
  const choose = useCallback((id: string | null) => {
    if (selectedRef.current === id) return
    selectedRef.current = id
    ++detailVersion.current
    setSelected(id)
    setDetail(null)
    setReply(id ? (drafts.current.get(id)?.reply ?? '') : '')
    setAttachment(id ? (drafts.current.get(id)?.file ?? null) : null)
    if (fileInput.current) fileInput.current.value = ''
  }, [])
  useEffect(() => {
    const handle = setTimeout(() => setQuery(search.trim()), 220)
    return () => clearTimeout(handle)
  }, [search])
  const fetchList = useCallback(
    async (cursor?: string) => {
      const version = ++listVersion.current
      setLoading(true)
      try {
        const params = new URLSearchParams({ view, q: query })
        if (cursor) params.set('cursor', cursor)
        const result = await read<List>('/api/tickets?' + params)
        if (version !== listVersion.current) return
        const filter = JSON.stringify([view, query])
        const changedFilter = shownFilter.current !== filter
        if (changedFilter) {
          loadedMore.current = false
          shownFilter.current = filter
          if (!result.items.some((item) => item.id === selectedRef.current))
            choose(result.items[0]?.id ?? null)
        }
        if (cursor) loadedMore.current = true
        setList((old) => {
          if (cursor)
            return {
              items: [
                ...old.items,
                ...result.items.filter((row) => !old.items.some((item) => item.id === row.id)),
              ],
              nextCursor: result.nextCursor,
            }
          if (
            loadedMore.current &&
            !changedFilter &&
            view === 'all' &&
            !query &&
            result.nextCursor
          ) {
            const newIds = new Set(result.items.map((item) => item.id))
            return {
              items: [...result.items, ...old.items.filter((item) => !newIds.has(item.id))],
              nextCursor: old.nextCursor,
            }
          }
          return result
        })
      } catch (e) {
        if (version === listVersion.current) setError((e as Error).message)
      } finally {
        if (version === listVersion.current) setLoading(false)
      }
    },
    [query, view, choose],
  )
  const fetchDetail = useCallback(async (id: string) => {
    const version = ++detailVersion.current
    try {
      const result = await read<Detail>('/api/tickets/' + id)
      if (version === detailVersion.current && selectedRef.current === id) setDetail(result)
    } catch (e) {
      if (version === detailVersion.current) setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void fetchList()
  }, [fetchList])
  useEffect(() => {
    if (selected) void fetchDetail(selected)
  }, [selected, fetchDetail])
  useEffect(() => {
    if (!selectedRef.current && list.items.length) choose(list.items[0].id)
  }, [list, choose])
  const refresh = useCallback(
    (id: string) => {
      void fetchList()
      if (selectedRef.current === id) void fetchDetail(id)
    },
    [fetchList, fetchDetail],
  )
  const { typingNames, sendTyping, connected } = useInboxLive(selected, refresh)
  function changeDraft(text: string, file: File | null) {
    if (!selected) return
    sendKeys.current.delete(selected)
    setReply(text)
    setAttachment(file)
    drafts.current.set(selected, { reply: text, file })
  }
  async function update(fields: object) {
    if (!selected || busy) return
    const id = selected
    setBusy(true)
    setError('')
    try {
      await read('/api/tickets/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(fields),
      })
      refresh(id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function send(e: FormEvent) {
    e.preventDefault()
    if (!selected || busy || (!reply.trim() && !attachment)) return
    const id = selected
    const key = sendKeys.current.get(id) ?? crypto.randomUUID()
    sendKeys.current.set(id, key)
    const form = new FormData()
    form.set('body', reply)
    if (attachment) form.set('file', attachment)
    setBusy(true)
    setError('')
    try {
      await read('/api/tickets/' + id + '/reply', {
        method: 'POST',
        headers: { 'idempotency-key': key },
        body: form,
      })
      drafts.current.delete(id)
      sendKeys.current.delete(id)
      if (selectedRef.current === id) {
        setReply('')
        setAttachment(null)
        if (fileInput.current) fileInput.current.value = ''
        sendTyping(false)
      }
      refresh(id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function pickView(next: TicketView) {
    setView(next)
    setSearch('')
    setQuery('')
    setDrawer(false)
    setMobileThread(false)
  }
  return (
    <main
      className={
        'ri-shell ' + (mobileThread ? 'ri-show-thread ' : '') + (drawer ? 'ri-show-nav' : '')
      }
    >
      {drawer && (
        <button
          aria-label="Close navigation"
          className="ri-scrim"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside className="ri-nav">
        <div className="ri-brand">
          <span className="ri-mark">
            <Layers3 size={22} />
          </span>
          Relay
        </div>
        <a className="ri-company" href="/organizations">
          <span className="ri-org-icon">{initials(team.orgName)}</span>
          <strong>{team.orgName}</strong>
          <ChevronsUpDown size={14} />
        </a>
        <div className="ri-sectionlabel">Inbox</div>
        <nav aria-label="Inbox folders">
          {views.map(({ id, label, Icon }) => (
            <button
              key={id}
              className={view === id ? 'ri-active' : ''}
              onClick={() => pickView(id)}
            >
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
      <section className="ri-list" aria-label="Conversations">
        <header className="ri-title">
          <div>
            <button
              className="ri-mobile-button"
              aria-label="Open navigation"
              onClick={() => setDrawer(true)}
            >
              <PanelLeft size={20} />
            </button>
            <h1>{views.find((v) => v.id === view)?.label}</h1>
          </div>
          <span className={'ri-live ' + (connected ? 'on' : '')}>
            <i />
            {connected ? 'Live' : 'Syncing'}
          </span>
        </header>
        <label className="ri-search">
          <Search size={16} />
          <input
            placeholder="Search conversations"
            aria-label="Search conversations"
            maxLength={200}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button aria-label="Clear search" onClick={() => setSearch('')}>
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
              onClick={() => {
                choose(t.id)
                setMobileThread(true)
              }}
            >
              <span className="ri-item-first">
                <Avatar name={t.customerName} />
                <strong>{t.customerName}</strong>
                <time dateTime={t.updatedAt}>{stamp(t.updatedAt)}</time>
              </span>
              <span className="ri-item-subject">{t.subject}</span>
              <span className="ri-item-meta">
                {t.channel === 'email' ? <Mail size={13} /> : <MessageSquare size={13} />}{' '}
                {t.channel}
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
              onClick={() => void fetchList(list.nextCursor!)}
            >
              {loading ? 'Loading…' : 'Load more'}
            </button>
          )}
        </div>
      </section>
      <section className="ri-thread" aria-label="Selected conversation">
        <div className="ri-crumb">
          <button className="ri-back" onClick={() => setMobileThread(false)}>
            <ArrowLeft size={15} /> Inbox
          </button>
          <span className="ri-desktop-crumb">Inbox</span>
          <span>/</span> Conversation {detail && <code>#{detail.id.slice(0, 8)}</code>}
        </div>
        {error && (
          <div role="alert" className="ri-error">
            {error}
            <button aria-label="Dismiss error" onClick={() => setError('')}>
              <X size={14} />
            </button>
          </div>
        )}
        {detail ? (
          <>
            <div className="ri-detail-head">
              <div className="ri-kicker">
                {detail.channel === 'email' ? <Mail size={14} /> : <MessageSquare size={14} />}{' '}
                {detail.channel} conversation
              </div>
              <h2>{detail.subject}</h2>
              <div className="ri-controls">
                <label>
                  <CircleDot size={15} />
                  <select
                    aria-label="Status"
                    value={detail.status}
                    disabled={!editable || busy}
                    onChange={(e) => void update({ status: e.target.value })}
                  >
                    <option value="open">Open</option>
                    <option value="pending">Pending</option>
                    <option value="closed">Closed</option>
                  </select>
                  <ChevronDown size={12} />
                </label>
                <label>
                  <UserRound size={15} />
                  <select
                    aria-label="Assignee"
                    disabled={!editable || busy}
                    value={detail.assigneeId ?? ''}
                    onChange={(e) => void update({ assigneeId: e.target.value || null })}
                  >
                    <option value="">Unassigned</option>
                    {team.members
                      .filter((m) => m.role !== 'viewer')
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                  <ChevronDown size={12} />
                </label>
              </div>
              <div className="ri-insights">
                <Sparkles size={14} />
                <strong>Triage</strong>
                {[detail.category, detail.urgency && detail.urgency + ' priority', detail.language]
                  .filter(Boolean)
                  .map((v, i) => (
                    <span key={i}>{v}</span>
                  ))}
              </div>
            </div>
            <div className="ri-history">
              {detail.thread.map((m) => (
                <article key={m.id} className={'ri-message ' + m.authorType}>
                  <div className="ri-message-heading">
                    <Avatar name={m.authorName} />
                    <div>
                      <strong>{m.authorName}</strong>
                      <small>
                        {m.authorType === 'agent' ? (
                          <ArrowUpRight size={12} />
                        ) : (
                          <ArrowDownLeft size={12} />
                        )}{' '}
                        {m.authorType === 'agent' ? 'Team reply' : detail.customerEmail}
                      </small>
                    </div>
                    <time dateTime={m.createdAt}>{stamp(m.createdAt)}</time>
                  </div>
                  <p>{m.body}</p>
                  {m.files.map((f) => (
                    <a
                      className="ri-file"
                      key={f.id}
                      href={'/api/tickets/' + detail.id + '/attachments/' + f.id}
                    >
                      <Paperclip size={14} />
                      {f.filename}
                    </a>
                  ))}
                </article>
              ))}
            </div>
            {editable ? (
              <form className="ri-compose" onSubmit={send}>
                <div className="ri-compose-head">
                  <strong>
                    <MessageSquare size={15} />
                    Reply
                  </strong>
                  {detail.draft && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        changeDraft(detail.draft || '', attachment)
                        sendTyping(true)
                      }}
                    >
                      <Sparkles size={14} />
                      Insert draft
                    </button>
                  )}
                </div>
                <textarea
                  aria-label="Reply"
                  placeholder={'Reply to ' + detail.customerName.split(' ')[0] + '…'}
                  value={reply}
                  maxLength={30000}
                  disabled={busy}
                  onChange={(e) => {
                    changeDraft(e.target.value, attachment)
                    sendTyping(!!e.target.value)
                  }}
                  onBlur={() => sendTyping(false)}
                />
                {attachment && (
                  <button
                    className="ri-file"
                    type="button"
                    onClick={() => {
                      changeDraft(reply, null)
                      if (fileInput.current) fileInput.current.value = ''
                    }}
                  >
                    {attachment.name}
                    <X size={13} />
                  </button>
                )}
                <div className="ri-compose-foot">
                  <label className="ri-attach" title="Attach a file">
                    <Paperclip size={18} />
                    <input
                      ref={fileInput}
                      type="file"
                      aria-label="Attach a file"
                      disabled={busy}
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null
                        if (f && f.size > 5242880) {
                          setError('Attachments must be 5 MB or smaller')
                          e.target.value = ''
                          return
                        }
                        changeDraft(reply, f)
                      }}
                    />
                  </label>
                  <span aria-live="polite">
                    {typingNames.length > 0 ? typingNames.join(', ') + ' typing…' : ''}
                  </span>
                  <button className="ri-send" disabled={busy || (!reply.trim() && !attachment)}>
                    <Send size={14} />
                    {busy ? 'Saving…' : 'Send reply'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="ri-readonly">Viewer access · Read only</div>
            )}
          </>
        ) : (
          <div className="ri-empty">
            <MessageSquare />
            <h3>{selected ? 'Loading conversation…' : 'Select a conversation'}</h3>
          </div>
        )}
      </section>
    </main>
  )
}
