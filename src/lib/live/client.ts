'use client'
import { useCallback, useEffect, useRef, useState } from 'react'

export function useInboxLive(ticketId: string | null, onChange: (ticketId: string) => void) {
  const socket = useRef<WebSocket | null>(null)
  const selection = useRef(ticketId)
  const changed = useRef(onChange)
  const lastTyping = useRef(0)
  const [connected, setConnected] = useState(false)
  const [typingNames, setTypingNames] = useState<string[]>([])
  const typing = useRef(new Map<string, { name: string; until: number }>())
  useEffect(() => {
    changed.current = onChange
  }, [onChange])
  useEffect(() => {
    selection.current = ticketId
    lastTyping.current = 0
    typing.current.clear()
    setTypingNames([])
  }, [ticketId])
  useEffect(() => {
    let stopped = false
    let retry: ReturnType<typeof setTimeout>
    let fails = 0
    const refreshTyping = () => {
      const names: string[] = []
      for (const [id, person] of typing.current) {
        if (person.until <= Date.now()) typing.current.delete(id)
        else names.push(person.name)
      }
      setTypingNames(names)
    }
    const expiry = setInterval(() => {
      if (typing.current.size) refreshTyping()
    }, 1000)
    const fallback = setInterval(() => {
      if (socket.current?.readyState !== WebSocket.OPEN) changed.current(selection.current || '')
    }, 15000)
    const schedule = () => {
      if (!stopped) retry = setTimeout(connect, Math.min(1000 * 2 ** fails++, 15000))
    }
    async function connect() {
      try {
        const res = await fetch('/api/live/token', { method: 'POST', cache: 'no-store' })
        if (!res.ok) throw new Error('Could not request a live session')
        const { token } = await res.json()
        if (stopped) return
        const url =
          process.env.NEXT_PUBLIC_WS_URL ||
          (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live'
        const ws = new WebSocket(url)
        socket.current = ws
        ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }))
        ws.onmessage = ({ data }) => {
          if (stopped) return
          let event
          try {
            event = JSON.parse(String(data))
          } catch {
            return
          }
          if (event.type === 'ready') {
            fails = 0
            setConnected(true)
            changed.current(selection.current || '')
          } else if (event.type === 'ticket') {
            changed.current(event.ticketId)
          } else if (event.type === 'typing' && event.ticketId === selection.current) {
            if (event.active)
              typing.current.set(event.userId, { name: event.name, until: Date.now() + 5000 })
            else typing.current.delete(event.userId)
            refreshTyping()
          }
        }
        ws.onclose = () => {
          if (stopped) return
          setConnected(false)
          schedule()
        }
      } catch {
        schedule()
      }
    }
    void connect()
    return () => {
      stopped = true
      clearTimeout(retry)
      clearInterval(expiry)
      clearInterval(fallback)
      socket.current?.close()
      socket.current = null
    }
  }, [])
  const sendTyping = useCallback((active: boolean) => {
    if (!selection.current || socket.current?.readyState !== WebSocket.OPEN) return
    if (active && Date.now() - lastTyping.current < 1200) return
    lastTyping.current = active ? Date.now() : 0
    socket.current.send(JSON.stringify({ type: 'typing', ticketId: selection.current, active }))
  }, [])
  return { typingNames, sendTyping, connected }
}
