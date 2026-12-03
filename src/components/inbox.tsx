'use client'
import { useState } from 'react'
import { ArrowLeft, MessageSquare, X } from 'lucide-react'
import type { TicketView } from '@/lib/inbox-input'
import { Composer } from './inbox/composer'
import { ConversationList } from './inbox/conversation-list'
import { Sidebar } from './inbox/sidebar'
import type { Actor, Detail, List, Team } from './inbox/shared'
import { MessageHistory, ThreadHeader } from './inbox/thread'
import { useInbox } from './inbox/use-inbox'
import './inbox.css'

type Props = {
  actor: Actor
  team: Team
  initialList: List
  initialDetail: Detail | null
}

export function Inbox({ actor, team, initialList, initialDetail }: Props) {
  const s = useInbox(initialList, initialDetail)
  const [mobileThread, setMobileThread] = useState(false),
    [drawer, setDrawer] = useState(false)
  const editable = actor.role !== 'viewer'
  const user = team.members.find((m) => m.id === actor.userId)?.name || 'You'
  function pickView(next: TicketView) {
    s.setView(next)
    s.setSearch('')
    s.setQuery('')
    setDrawer(false)
    setMobileThread(false)
  }
  const { detail } = s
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
      <Sidebar actor={actor} orgName={team.orgName} user={user} view={s.view} onPick={pickView} />
      <ConversationList
        list={s.list}
        view={s.view}
        selected={s.selected}
        search={s.search}
        query={s.query}
        loading={s.loading}
        connected={s.connected}
        onSearch={s.setSearch}
        onSelect={(id) => {
          s.choose(id)
          setMobileThread(true)
        }}
        onLoadMore={(cursor) => void s.fetchList(cursor)}
        onOpenNav={() => setDrawer(true)}
      />
      <section className="ri-thread" aria-label="Selected conversation">
        <div className="ri-crumb">
          <button className="ri-back" onClick={() => setMobileThread(false)}>
            <ArrowLeft size={15} /> Inbox
          </button>
          <span className="ri-desktop-crumb">Inbox</span>
          <span>/</span> Conversation {detail && <code>#{detail.id.slice(0, 8)}</code>}
        </div>
        {s.error && (
          <div role="alert" className="ri-error">
            {s.error}
            <button aria-label="Dismiss error" onClick={() => s.setError('')}>
              <X size={14} />
            </button>
          </div>
        )}
        {detail ? (
          <>
            <ThreadHeader
              detail={detail}
              team={team}
              editable={editable}
              busy={s.busy}
              onUpdate={(fields) => void s.update(fields)}
            />
            <MessageHistory detail={detail} />
            {editable ? (
              <Composer
                detail={detail}
                reply={s.reply}
                attachment={s.attachment}
                busy={s.busy}
                typingNames={s.typingNames}
                fileInput={s.fileInput}
                onSubmit={s.send}
                onChange={s.changeDraft}
                onClearFile={s.clearAttachment}
                onTyping={s.sendTyping}
                onError={s.setError}
              />
            ) : (
              <div className="ri-readonly">Viewer access · Read only</div>
            )}
          </>
        ) : (
          <div className="ri-empty">
            <MessageSquare />
            <h3>{s.selected ? 'Loading conversation…' : 'Select a conversation'}</h3>
          </div>
        )}
      </section>
    </main>
  )
}
