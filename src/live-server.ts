import { createServer } from 'node:http'
import Redis from 'ioredis'
import { WebSocket, WebSocketServer } from 'ws'
import { readLiveToken } from './lib/live/token'
import { liveChannel } from './lib/live/publish'
import { createTicketGuard } from './lib/live/guard'
import { sqlClient } from './db'

const secret = process.env.AUTH_SECRET
if (!secret) throw new Error('AUTH_SECRET required for live updates')
const origin = new URL(process.env.APP_URL || 'http://localhost:3000').origin
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379'
const subscriber = new Redis(redisUrl)
const publisher = new Redis(redisUrl)
const server = createServer((req, res) => {
  if (req.url !== '/health') {
    res.writeHead(404).end()
    return
  }
  const healthy = subscriber.status === 'ready' && publisher.status === 'ready'
  res.writeHead(healthy ? 200 : 503).end(healthy ? 'ready' : 'starting')
})
const sockets = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false })
const ticketBelongsToOrg = createTicketGuard(async (ticketId, orgId) => {
  const rows = await sqlClient`select 1 from tickets where id = ${ticketId} and org_id = ${orgId}`
  return rows.length > 0
})
const socketUsers = new WeakMap<WebSocket, string>()
const rooms = new Map<string, Set<WebSocket>>()
server.on('upgrade', (req, socket, head) => {
  if (req.headers.origin !== origin || !['/', '/live'].includes(req.url || '')) {
    socket.destroy()
    return
  }
  sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws))
})

sockets.on('connection', (ws: WebSocket) => {
  let identity: ReturnType<typeof readLiveToken> = null
  let deadline = setTimeout(() => ws.close(1008, 'Authentication required'), 5000)
  let recent = 0
  ws.on('error', () => ws.terminate())
  ws.on('message', (data) => {
    let input
    try {
      input = JSON.parse(data.toString())
    } catch {
      ws.close(1003)
      return
    }
    if (!input || typeof input !== 'object') {
      ws.close(1003)
      return
    }
    if (!identity) {
      identity =
        input.type === 'auth' && typeof input.token === 'string'
          ? readLiveToken(input.token, secret)
          : null
      if (!identity) {
        ws.close(1008, 'Token rejected')
        return
      }
      clearTimeout(deadline)
      deadline = setTimeout(() => ws.close(4001, 'Refresh session'), identity.exp - Date.now())
      const room = rooms.get(identity.orgId) ?? new Set<WebSocket>()
      room.add(ws)
      socketUsers.set(ws, identity.userId)
      rooms.set(identity.orgId, room)
      ws.send(JSON.stringify({ type: 'ready' }))
      return
    }
    if (
      identity.role === 'viewer' ||
      input.type !== 'typing' ||
      typeof input.active !== 'boolean' ||
      typeof input.ticketId !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(input.ticketId) ||
      Date.now() - recent < 150
    )
      return
    recent = Date.now()
    const { orgId, userId, name } = identity
    const { ticketId, active } = input
    // A member may only signal typing on tickets of their own organization.
    void ticketBelongsToOrg(ticketId, orgId).then((allowed) => {
      if (!allowed) return
      return publisher
        .publish(
          liveChannel,
          JSON.stringify({ orgId, type: 'typing', ticketId, active, userId, name }),
        )
        .catch(() => {})
    })
  })
  ws.on('close', () => {
    clearTimeout(deadline)
    if (!identity) return
    const room = rooms.get(identity.orgId)
    room?.delete(ws)
    if (!room?.size) rooms.delete(identity.orgId)
  })
})

subscriber.on('message', (_channel, raw) => {
  try {
    const { orgId, ...event } = JSON.parse(raw)
    for (const socket of rooms.get(orgId) || []) {
      if (event.type === 'typing' && socketUsers.get(socket) === event.userId) continue
      if (socket.bufferedAmount > 256_000) {
        socket.terminate()
        continue
      }
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event))
    }
  } catch {
    console.warn('Skipped malformed live event')
  }
})

subscriber
  .subscribe(liveChannel)
  .then(() => server.listen(Number(process.env.WS_PORT || 3001), '0.0.0.0'))
function stop() {
  for (const socket of sockets.clients) socket.terminate()
  subscriber.disconnect()
  publisher.disconnect()
  server.close()
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
