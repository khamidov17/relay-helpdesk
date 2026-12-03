import { GetObjectCommand } from '@aws-sdk/client-s3'
import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { attachments, messages } from '@/db/schema'
import { requireOrg } from '@/lib/authz'
import { inboxRoute } from '@/lib/inbox-http'
import { InboxError, isUuid } from '@/lib/inbox-input'
import { s3Bucket, s3Client } from '@/lib/inbox-storage'
export function GET(_: Request, ctx: { params: Promise<{ id: string; attachmentId: string }> }) {
  return inboxRoute(async () => {
    const { orgId } = await requireOrg()
    const { id, attachmentId } = await ctx.params
    if (!isUuid(id) || !isUuid(attachmentId)) throw new InboxError(404, 'Attachment not found')
    const [f] = await db
      .select({ key: attachments.objectKey, name: attachments.filename })
      .from(attachments)
      .innerJoin(
        messages,
        and(eq(messages.id, attachments.messageId), eq(messages.orgId, attachments.orgId)),
      )
      .where(
        and(
          eq(attachments.orgId, orgId),
          eq(attachments.id, attachmentId),
          eq(messages.ticketId, id),
        ),
      )
    if (!f) throw new InboxError(404, 'Attachment not found')
    const object = await s3Client().send(new GetObjectCommand({ Bucket: s3Bucket(), Key: f.key }))
    if (!object.Body) throw new InboxError(404, 'Attachment not found')
    return new Response(object.Body.transformToWebStream() as ReadableStream<Uint8Array>, {
      headers: {
        'content-type': 'application/octet-stream',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-disposition':
          "attachment; filename*=UTF-8''" + encodeURIComponent(f.name).replace(/'/g, '%27'),
      },
    })
  })
}
