import { requireOrg } from '@/lib/authz';
import { getTicket, updateTicket } from '@/lib/inbox';
import { inboxRoute, readBounded, sameOrigin } from '@/lib/inbox-http';
type Context = { params: Promise<{ id: string }> };
export function GET(_: Request, ctx: Context) {
  return inboxRoute(async () => Response.json(await getTicket(await requireOrg(), (await ctx.params).id)));
}
export function PATCH(req: Request, ctx: Context) {
  return inboxRoute(async () => {
    sameOrigin(req);
    const actor = await requireOrg('agent');
    await updateTicket(actor, (await ctx.params).id, await (await readBounded(req, 2048)).json());
    return Response.json({ ok: true });
  });
}
