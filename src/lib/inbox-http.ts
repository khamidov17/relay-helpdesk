import { AuthzError } from '@/lib/authz';
import { InboxError } from './inbox-input';
export async function inboxRoute(action: () => Promise<Response>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof InboxError || error instanceof AuthzError)
      return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof SyntaxError) return Response.json({ error: 'Invalid request' }, { status: 400 });
    console.error('Inbox request failed', error instanceof Error ? error.name : 'error');
    return Response.json({ error: 'Unable to complete the request' }, { status: 500 });
  }
}
export function sameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  const expected = process.env.AUTH_URL || process.env.APP_URL || request.url;
  if (origin && origin !== new URL(expected).origin) throw new InboxError(403, 'Origin rejected');
}
export async function readBounded(request: Request, limit: number) {
  if (Number(request.headers.get('content-length')) > limit) throw new InboxError(413, 'File too large');
  const reader = request.body?.getReader();
  if (!reader) throw new InboxError(400, 'Empty request');
  const buffers: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new InboxError(413, 'File too large');
    }
    buffers.push(new Uint8Array(part.value));
  }
  return new Response(new Blob(buffers), {
    headers: { 'content-type': request.headers.get('content-type') || '' },
  });
}
