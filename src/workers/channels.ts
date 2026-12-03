import { createHash } from 'node:crypto'
import { Queue, Worker } from 'bullmq'
import type { ConnectionOptions } from 'bullmq'
import { SMTPServer } from 'smtp-server'
import { and, asc, desc, eq, gt, isNull } from 'drizzle-orm'
import { db, sqlClient } from '@/db'
import { channelJobs, messages, tickets } from '@/db/schema'
import { deliverEmail, receiveEmail, resolveRecipient } from '@/lib/channels/email'
import { notify } from '@/lib/channels/notify'
import { triage } from '@/lib/channels/triage'
import { verifyInbound } from '@/lib/channels/mail-auth'
import { takeAll } from '@/lib/rate-limit'
import { policy } from '@/lib/rate-policy'

const redis = new URL(process.env.REDIS_URL || 'redis://127.0.0.1:6379')
const connection: ConnectionOptions = {
  host: redis.hostname,
  port: Number(redis.port || 6379),
  username: decodeURIComponent(redis.username) || undefined,
  password: decodeURIComponent(redis.password) || undefined,
  db: Number(redis.pathname.slice(1) || 0),
  ...(redis.protocol === 'rediss:' ? { tls: {} } : {}),
}
const queueName = 'relay-channels'
const queue = new Queue(queueName, {
  connection,
  defaultJobOptions: {
    attempts: 6,
    backoff: { type: 'exponential', delay: 3000 },
    removeOnComplete: { age: 86400, count: 1000 },
    removeOnFail: { age: 7 * 86400, count: 5000 },
  },
})
const maxBytes = 8 * 1024 * 1024
const envelopeError = (message: string, responseCode: number) =>
  Object.assign(new Error(message), { responseCode })
const smtp = new SMTPServer({
  disabledCommands: ['AUTH', 'STARTTLS'],
  authOptional: true,
  size: maxBytes,
  disableReverseLookup: true,
  onRcptTo(address, session, done) {
    if (session.envelope.rcptTo.length) return done(envelopeError('One inbox per message', 452))
    const sender = (session.envelope.mailFrom && session.envelope.mailFrom.address) || 'null-sender'
    resolveRecipient(address.address).then(
      async (target) => {
        if (!target) return done(envelopeError('Unknown recipient', 550))
        // 451 is the SMTP equivalent of 429: well-behaved senders retry later.
        const gate = await takeAll([
          ['mail:sender:' + sender.toLowerCase(), policy.mailSender()],
          ['mail:org:' + target.orgId, policy.mailOrg()],
        ])
        done(gate.ok ? undefined : envelopeError('Rate limit exceeded, retry later', 451))
      },
      () => done(envelopeError('Inbox temporarily unavailable', 451)),
    )
  },
  onData(stream, session, done) {
    void (async () => {
      let size = 0
      const chunks: Buffer[] = []
      for await (const part of stream) {
        const chunk = Buffer.from(part)
        size += chunk.length
        if (size <= maxBytes) chunks.push(chunk)
      }
      if (size > maxBytes || stream.sizeExceeded) throw envelopeError('Message too large', 552)
      const raw = Buffer.concat(chunks)
      const recipient = session.envelope.rcptTo[0]?.address
      if (!recipient) throw envelopeError('Missing recipient', 550)
      const id = createHash('sha256').update(recipient).update(raw).digest('hex')
      // SPF/DKIM/DMARC are checked at receive time, while the connecting IP is known.
      const auth = await verifyInbound(raw, {
        ip: session.remoteAddress,
        helo: session.hostNameAppearsAs || session.clientHostname || '',
        sender: session.envelope.mailFrom ? session.envelope.mailFrom.address : '',
      })
      await queue.add(
        'receive',
        { recipient, raw: raw.toString('base64'), auth },
        { jobId: 'email-' + id, removeOnComplete: true },
      )
    })().then(
      () => done(),
      (err) => done(err),
    )
  },
})
async function processOutbox(id: string) {
  const [job] = await db.select().from(channelJobs).where(eq(channelJobs.id, id))
  if (!job || job.finishedAt) return
  const { orgId, ticketId, messageId } = job
  if (job.kind === 'deliver') await deliverEmail(orgId, ticketId, messageId)
  else {
    const [ticket] = await db
      .select()
      .from(tickets)
      .where(and(eq(tickets.id, ticketId), eq(tickets.orgId, orgId)))
    const [message] = await db
      .select()
      .from(messages)
      .where(
        and(eq(messages.orgId, orgId), eq(messages.id, messageId), eq(messages.ticketId, ticketId)),
      )
    if (ticket && message) {
      const result = await triage(ticket.subject, message.body)
      await db.transaction(async (tx) => {
        await tx
          .select({ id: tickets.id })
          .from(tickets)
          .where(and(eq(tickets.id, ticketId), eq(tickets.orgId, orgId)))
          .for('update')
        const [latest] = await tx
          .select({ id: messages.id })
          .from(messages)
          .where(and(eq(messages.orgId, orgId), eq(messages.ticketId, ticketId)))
          .orderBy(desc(messages.createdAt), desc(messages.id))
          .limit(1)
        if (latest?.id === messageId)
          await tx
            .update(tickets)
            .set({
              category: result.category,
              urgency: result.urgency,
              language: result.language,
              draft: result.draft,
              triageSource: result.source,
              triageNote: result.note ?? null,
            })
            .where(and(eq(tickets.id, ticketId), eq(tickets.orgId, orgId)))
      })
      await notify(orgId, ticketId)
    }
  }
  await db.update(channelJobs).set({ finishedAt: new Date() }).where(eq(channelJobs.id, id))
}
const worker = new Worker(
  queueName,
  async (job) => {
    if (job.name === 'receive')
      await receiveEmail(job.data.recipient, Buffer.from(job.data.raw, 'base64'), job.data.auth)
    else await processOutbox(job.data.id)
  },
  { connection, concurrency: 4 },
)
worker.on('failed', (job, error) => {
  console.error('Channel job failed', job?.id, error.message)
  if (!job) return
  const final = job.attemptsMade >= (job.opts.attempts ?? 1)
  if (!final) return
  // Retries are exhausted: stop re-queueing. Outbox rows are marked failed; inbound mail jobs
  // stay in BullMQ's failed set (kept for a week) for inspection.
  if (job.name === 'outbox')
    void db
      .update(channelJobs)
      .set({
        failedAt: new Date(),
        attempts: job.attemptsMade,
        lastError: error.message.slice(0, 500),
      })
      .where(eq(channelJobs.id, job.data.id))
      .catch((err) => console.error('Could not record job failure', err.message))
  else console.error('Dead-lettered job', job.name, job.id)
})
worker.on('error', (err) => console.error('Worker connection', err.message))
queue.on('error', (err) => console.error('Queue connection', err.message))
smtp.on('error', (err) => console.error('SMTP server', err.message))
let dispatching = false
let dispatchCursor: string | undefined
async function dispatch() {
  if (dispatching) return
  dispatching = true
  try {
    const pending = await db
      .select({ id: channelJobs.id })
      .from(channelJobs)
      .where(
        and(
          isNull(channelJobs.finishedAt),
          isNull(channelJobs.failedAt),
          dispatchCursor ? gt(channelJobs.id, dispatchCursor) : undefined,
        ),
      )
      .orderBy(asc(channelJobs.id))
      .limit(250)
    if (pending.length)
      await queue.addBulk(
        pending.map(({ id }) => ({ name: 'outbox', data: { id }, opts: { jobId: id } })),
      )
    dispatchCursor = pending.length === 250 ? pending[pending.length - 1].id : undefined
  } catch (err) {
    console.error('Outbox dispatch', err instanceof Error ? err.message : err)
  } finally {
    dispatching = false
  }
}
const timer = setInterval(dispatch, 1500)
void dispatch()
smtp.listen(Number(process.env.INBOUND_SMTP_PORT || 2525), '0.0.0.0', () =>
  console.log('Relay inbound SMTP ready'),
)
async function close() {
  clearInterval(timer)
  await new Promise<void>((resolve) => smtp.close(resolve))
  await worker.close()
  await queue.close()
  await sqlClient.end()
  process.exit(0)
}
process.once('SIGTERM', close)
process.once('SIGINT', close)
