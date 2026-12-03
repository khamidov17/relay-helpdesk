import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  CircleDot,
  Mail,
  MessageSquare,
  Paperclip,
  ShieldAlert,
  Sparkles,
  UserRound,
} from 'lucide-react'
import { Avatar, stamp, type Detail, type Team } from './shared'

const sources: Record<string, string> = {
  openai: 'AI (OpenAI)',
  anthropic: 'AI (Anthropic)',
  heuristic: 'Rule-based',
  heuristic_fallback: 'Rule-based (AI unavailable)',
}
type Props = {
  detail: Detail
  team: Team
  editable: boolean
  busy: boolean
  onUpdate: (fields: object) => void
}
export function ThreadHeader({ detail, team, editable, busy, onUpdate }: Props) {
  return (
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
            onChange={(e) => onUpdate({ status: e.target.value })}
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
            onChange={(e) => onUpdate({ assigneeId: e.target.value || null })}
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
        {detail.triageSource && (
          <span title="How the category, priority and draft were produced">
            {sources[detail.triageSource] ?? detail.triageSource}
          </span>
        )}
      </div>
    </div>
  )
}

export function MessageHistory({ detail }: { detail: Detail }) {
  return (
    <div className="ri-history">
      {detail.thread.map((m) => {
        const auth = m.authResult
        const unverified = m.authorType === 'customer' && auth?.authenticated === false
        return (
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
            {unverified && (
              <div
                className="ri-unverified"
                role="note"
                title={'SPF ' + auth?.spf + ', DKIM ' + auth?.dkim + ', DMARC ' + auth?.dmarc}
              >
                <ShieldAlert size={13} /> Sender not verified: this email could not be authenticated
                (SPF/DKIM). Be careful with links and requests.
              </div>
            )}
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
        )
      })}
    </div>
  )
}
