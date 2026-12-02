import { requireOrg } from '@/lib/authz';
import { listTickets } from '@/lib/inbox';
import { inboxRoute } from '@/lib/inbox-http';
export const dynamic = 'force-dynamic';
export function GET(req: Request) {
  return inboxRoute(async () =>
    Response.json(await listTickets(await requireOrg(), new URL(req.url).searchParams)),
  );
}
