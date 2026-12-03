import Redis from 'ioredis'

export const liveChannel = 'relay:inbox:events:v1'
let client: Redis | undefined
export async function publishTicket(orgId: string, ticketId: string) {
  try {
    client ??= new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      commandTimeout: 1500,
    })
    await client.publish(liveChannel, JSON.stringify({ type: 'ticket', orgId, ticketId }))
  } catch {
    console.warn('Live notification unavailable for committed ticket update')
  }
}
