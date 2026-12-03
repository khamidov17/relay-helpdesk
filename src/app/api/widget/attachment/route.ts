import { createHash } from 'node:crypto'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { attachments, messages, organizations, widgetSessions } from '@/db/schema'
import { clientIp, take } from '@/lib/rate-limit'
import { policy } from '@/lib/rate-policy'
import {
  originAllowed,
  originDenied,
  widgetHeaders,
  widgetLimited,
  widgetPreflight,
} from '@/lib/widget-http'
import { s3Bucket, s3Client } from '@/lib/inbox-storage'

export const dynamic = 'force-dynamic'
export function OPTIONS(req: Request) {
  return widgetPreflight(req, 'GET, OPTIONS')
}
export async function GET(req: Request) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('authorization') || '')?.[1]
  const id = new URL(req.url).searchParams.get('id')
  const headers = widgetHeaders(req, 'GET, OPTIONS')
  const ip = await take('widget:read:ip:' + clientIp(req.headers), policy.widgetReadIp())
  if (!ip.ok) return widgetLimited(req, ip)
  if (!token || !id || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
    return new Response(null, { status: 404, headers })
  const [row] = await db
    .select({ key: attachments.objectKey, origins: organizations.widgetAllowedOrigins })
    .from(widgetSessions)
    .innerJoin(organizations, eq(organizations.id, widgetSessions.orgId))
    .innerJoin(
      messages,
      and(eq(messages.orgId, widgetSessions.orgId), eq(messages.ticketId, widgetSessions.ticketId)),
    )
    .innerJoin(
      attachments,
      and(eq(attachments.messageId, messages.id), eq(attachments.orgId, messages.orgId)),
    )
    .where(
      and(
        eq(widgetSessions.tokenHash, createHash('sha256').update(token).digest('hex')),
        eq(attachments.id, id),
      ),
    )
  if (!row) return new Response(null, { status: 404, headers })
  if (!originAllowed(row.origins, req.headers.get('origin'))) return originDenied(req)
  const file = await s3Client().send(new GetObjectCommand({ Bucket: s3Bucket(), Key: row.key }))
  return new Response(file.Body?.transformToWebStream() as ReadableStream<Uint8Array>, {
    headers: {
      ...headers,
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
