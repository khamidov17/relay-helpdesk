import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Inbox } from '../src/components/inbox'
import { actor, team } from './data'
import { installDemoTransport, list, readState, reset, simulate } from './adapter'
import './style.css'

function Showcase() {
  const [entered, setEntered] = useState(sessionStorage.getItem('relay-guest') === '1')
  const [panel, setPanel] = useState('')
  const [version, setVersion] = useState(0)
  const [notice, setNotice] = useState('')
  const state = readState(),
    initialList = list(state)
  function enter() {
    sessionStorage.setItem('relay-guest', '1')
    setEntered(true)
  }
  function exit() {
    sessionStorage.removeItem('relay-guest')
    setEntered(false)
    setPanel('')
  }
  useEffect(() => {
    function navigation(event: MouseEvent) {
      const target = (event.target as Element)?.closest('a')
      if (!target) return
      const path = new URL(target.href, location.href).pathname
      if (path.startsWith('/api/tickets/') && path.includes('/attachments/')) {
        event.preventDefault()
        const href = readState().files[path.split('/').at(-1)!]
        if (href) {
          const link = document.createElement('a')
          link.href = href
          link.download = target.textContent?.trim() || 'attachment'
          link.click()
        }
        return
      }
      const panels: Record<string, string> = {
        '/team': 'Team',
        '/audit': 'Audit log',
        '/billing': 'Billing',
        '/organizations': 'Workspace',
        '/logout': 'Sign out',
      }
      if (panels[path]) {
        event.preventDefault()
        setPanel(panels[path])
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setPanel('')
    }
    document.addEventListener('click', navigation)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('click', navigation)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(''), 4000)
      return () => clearTimeout(t)
    }
  }, [notice])
  if (!entered)
    return (
      <main className="demo-login">
        <section>
          <div className="demo-logo">Relay</div>
          <h1>Try the shared inbox</h1>
          <p>
            Step into Northstar Studio as Sam Rivera to triage customer conversations, assign work
            and send a sample reply.
          </p>
          <aside>
            <strong>Browser demo</strong>
            <p>
              Sample conversations stay in this browser. Sign-in, email delivery, AI inference and
              billing services are simulated.
            </p>
          </aside>
          <button onClick={enter}>Enter demo as Sam →</button>
        </section>
      </main>
    )
  return (
    <>
      <header className="demo-bar">
        <b>Browser demo</b>
        <span>Local sample data · simulated services</span>
        <button
          onClick={() => {
            simulate()
            setNotice('Sample chat received')
          }}
        >
          Receive sample chat
        </button>
        <button onClick={() => setPanel('Reset demo')}>Reset</button>
      </header>
      <Inbox
        key={version}
        actor={actor}
        team={team}
        initialList={initialList}
        initialDetail={state.tickets.find((t) => t.id === initialList.items[0]?.id) || null}
      />
      {notice && <output className="demo-toast">{notice}</output>}
      {panel && (
        <dialog open className="demo-dialog" aria-label={panel}>
          <h2>{panel}</h2>
          {panel === 'Team' &&
            team.members.map((m) => (
              <p key={m.id}>
                <b>{m.name}</b> · {m.role}
              </p>
            ))}
          {panel === 'Workspace' && (
            <p>
              This demo workspace is <b>{team.orgName}</b>. You are signed in as Sam Rivera, its
              owner.
            </p>
          )}
          {panel === 'Billing' && (
            <p>
              This workspace uses a sample Pro plan. The full application connects to Stripe test
              mode.
            </p>
          )}
          {panel === 'Audit log' &&
            (state.audit.length ? (
              <ol>
                {state.audit.map((e, i) => (
                  <li key={i}>
                    {e.action}
                    <small>{new Date(e.date).toLocaleString()}</small>
                  </li>
                ))}
              </ol>
            ) : (
              <p>
                Assign a conversation, receive a sample chat or send a reply to create the first
                audit entry.
              </p>
            ))}
          {panel === 'Sign out' && (
            <>
              <p>Your sample conversations will stay in this browser.</p>
              <button onClick={exit}>Sign out of demo</button>
            </>
          )}
          {panel === 'Reset demo' && (
            <>
              <p>
                Restore the original sample conversations and remove replies and attachments saved
                in this browser.
              </p>
              <button
                onClick={() => {
                  reset()
                  setVersion((x) => x + 1)
                  setPanel('')
                }}
              >
                Restore sample data
              </button>
            </>
          )}
          <button onClick={() => setPanel('')}>Close</button>
        </dialog>
      )}
    </>
  )
}
void installDemoTransport().then(() =>
  createRoot(document.getElementById('root')!).render(<Showcase />),
)
