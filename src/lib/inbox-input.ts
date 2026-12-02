export const ticketViews = ['all', 'mine', 'unassigned', 'closed'] as const;
export type TicketView = (typeof ticketViews)[number];
export type TicketStatus = 'open' | 'pending' | 'closed';
export const isUuid = (input: unknown): input is string =>
  typeof input === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input);

export class InboxError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function parseList(params: URLSearchParams) {
  const view = (params.get('view') ?? 'all') as TicketView;
  const q = params.get('q')?.trim() ?? '';
  if (!ticketViews.includes(view) || q.length > 200) throw new InboxError(400, 'Invalid search');
  const raw = params.get('cursor');
  if (!raw) return { q, view, cursor: null };
  const [at, id, ...other] = raw.split('~');
  const date = new Date(at);
  // Preserve PostgreSQL microseconds so adjacent pages neither skip nor repeat rows.
  if (
    other.length ||
    !isUuid(id) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(at) ||
    Number.isNaN(date.valueOf()) ||
    date.toISOString().slice(0, 19) !== at.slice(0, 19)
  ) {
    throw new InboxError(400, 'Invalid pagination cursor');
  }
  return { q, view, cursor: { at, id } };
}

export function readUpdate(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new InboxError(400, 'Invalid update');
  const patch: { status?: TicketStatus; assigneeId?: string | null } = {};
  if ('status' in input) {
    if (typeof input.status !== 'string' || !['open', 'pending', 'closed'].includes(input.status))
      throw new InboxError(400, 'Unknown status');
    patch.status = input.status as TicketStatus;
  }
  if ('assigneeId' in input) {
    if (input.assigneeId !== null && !isUuid(input.assigneeId)) throw new InboxError(400, 'Invalid assignee');
    patch.assigneeId = input.assigneeId;
  }
  if (!Object.keys(patch).length) throw new InboxError(400, 'No changes provided');
  return patch;
}
