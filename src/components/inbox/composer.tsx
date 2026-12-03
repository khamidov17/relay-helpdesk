import type { FormEvent, RefObject } from 'react'
import { MessageSquare, Paperclip, Send, Sparkles, X } from 'lucide-react'
import type { Detail } from './shared'

type Props = {
  detail: Detail
  reply: string
  attachment: File | null
  busy: boolean
  typingNames: string[]
  fileInput: RefObject<HTMLInputElement | null>
  onSubmit: (e: FormEvent) => void
  onChange: (text: string, file: File | null) => void
  onTyping: (active: boolean) => void
  onClearFile: () => void
  onError: (message: string) => void
}
export function Composer(p: Props) {
  const { detail, reply, attachment, busy, fileInput } = p
  return (
    <form className="ri-compose" onSubmit={p.onSubmit}>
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
              p.onChange(detail.draft || '', attachment)
              p.onTyping(true)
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
          p.onChange(e.target.value, attachment)
          p.onTyping(!!e.target.value)
        }}
        onBlur={() => p.onTyping(false)}
      />
      {attachment && (
        <button
          className="ri-file"
          type="button"
          onClick={() => {
            p.onClearFile()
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
                p.onError('Attachments must be 5 MB or smaller')
                e.target.value = ''
                return
              }
              p.onChange(reply, f)
            }}
          />
        </label>
        <span aria-live="polite">
          {p.typingNames.length > 0 ? p.typingNames.join(', ') + ' typing…' : ''}
        </span>
        <button className="ri-send" disabled={busy || (!reply.trim() && !attachment)}>
          <Send size={14} />
          {busy ? 'Saving…' : 'Send reply'}
        </button>
      </div>
    </form>
  )
}
