import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { TicketView } from '@/lib/inbox-input'
import { useInboxLive } from '@/lib/live/client'
import { read, type Detail, type List } from './shared'

/** All state and data fetching for the inbox screen. */
export function useInbox(initialList: List, initialDetail: Detail | null) {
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
  const sendKeys = useRef(new Map<string, string>())
  const drafts = useRef(new Map<string, { reply: string; file: File | null }>())
  const fileInput = useRef<HTMLInputElement>(null),
    listVersion = useRef(0),
    detailVersion = useRef(0)
  const selectedRef = useRef(selected)
  const shownFilter = useRef(JSON.stringify(['all', '']))
  const loadedMore = useRef(false)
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
  function clearAttachment() {
    changeDraft(reply, null)
    if (fileInput.current) fileInput.current.value = ''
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
  return {
    list,
    detail,
    selected,
    view,
    setView,
    search,
    setSearch,
    query,
    setQuery,
    error,
    setError,
    loading,
    busy,
    reply,
    attachment,
    fileInput,
    choose,
    fetchList,
    typingNames,
    sendTyping,
    connected,
    changeDraft,
    clearAttachment,
    update,
    send,
  }
}
