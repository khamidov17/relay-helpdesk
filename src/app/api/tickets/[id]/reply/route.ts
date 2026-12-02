import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { requireOrg } from '@/lib/authz';
import { addReply, type UploadedFile } from '@/lib/inbox';
import { InboxError, isUuid } from '@/lib/inbox-input';
import { inboxRoute, readBounded, sameOrigin } from '@/lib/inbox-http';
import { s3Bucket, s3Client } from '@/lib/inbox-storage';
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return inboxRoute(async () => {
    sameOrigin(req);
    const actor = await requireOrg('agent');
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new InboxError(404, 'Ticket not found');
    const key = req.headers.get('idempotency-key') || crypto.randomUUID();
    if (!isUuid(key)) throw new InboxError(400, 'Invalid reply identifier');
    const content = await readBounded(req, 5 * 1024 * 1024 + 180000);
    let file: UploadedFile | null = null,
      body: unknown;
    if (req.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const form = await content.formData();
      body = form.get('body') ?? '';
      const blob = form.get('file');
      if (blob instanceof File && blob.size > 0) {
        if (blob.size > 5 * 1024 * 1024) throw new InboxError(413, 'Attachments must be 5 MB or smaller');
        file = {
          objectKey: actor.orgId + '/' + id + '/' + crypto.randomUUID(),
          filename: blob.name.replace(/[\r\n/\\]/g, '_').slice(0, 200) || 'attachment',
          size: blob.size,
          contentType: 'application/octet-stream',
        };
        await s3Client().send(
          new PutObjectCommand({
            Bucket: s3Bucket(),
            Key: file.objectKey,
            Body: new Uint8Array(await blob.arrayBuffer()),
            ContentType: file.contentType,
          }),
        );
      }
    } else {
      body = (await content.json())?.body;
    }
    try {
      if (typeof body !== 'string') throw new InboxError(400, 'Enter a reply');
      const inserted = await addReply(actor, id, body, file, key);
      if (!inserted && file)
        await s3Client().send(new DeleteObjectCommand({ Bucket: s3Bucket(), Key: file.objectKey }));
    } catch (error) {
      if (file)
        await s3Client()
          .send(new DeleteObjectCommand({ Bucket: s3Bucket(), Key: file.objectKey }))
          .catch(() => {});
      throw error;
    }
    return Response.json({ ok: true }, { status: 201 });
  });
}
