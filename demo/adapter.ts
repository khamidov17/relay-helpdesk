import { actor, sampleTickets, team, type DemoTicket } from './data';
const key = 'relay-demo-v1';
type State = {
  tickets: DemoTicket[];
  files: Record<string, string>;
  audit: { action: string; date: string }[];
};
function fresh(): State {
  return { tickets: sampleTickets(), files: {}, audit: [] };
}
export function readState(): State {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') || fresh();
  } catch {
    return fresh();
  }
}
function save(s: State, id: string) {
  localStorage.setItem(key, JSON.stringify(s));
  window.dispatchEvent(new CustomEvent('demo-ticket', { detail: id }));
}
function record(s: State, action: string) {
  s.audit.unshift({ action, date: new Date().toISOString() });
  s.audit = s.audit.slice(0, 100);
}
export function initialize() {
  if (!localStorage.getItem(key)) save(fresh(), '');
}
export function list(s: State, params = new URLSearchParams()) {
  const q = (params.get('q') || '').toLowerCase(),
    view = params.get('view') || 'all',
    offset = Math.max(0, Number(params.get('cursor')) || 0);
  const tickets = s.tickets
    .filter(
      (t) =>
        (view === 'all' ||
          (view === 'mine' && t.assigneeId === actor.userId) ||
          (view === 'unassigned' && !t.assigneeId) ||
          (view === 'closed' && t.status === 'closed')) &&
        [t.subject, t.customerName, t.customerEmail].join(' ').toLowerCase().includes(q),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const rows = tickets.slice(offset, offset + 8);
  return {
    items: rows.map((t) => ({
      id: t.id,
      subject: t.subject,
      customerName: t.customerName,
      customerEmail: t.customerEmail,
      channel: t.channel,
      status: t.status,
      urgency: t.urgency,
      updatedAt: t.updatedAt,
    })),
    nextCursor: offset + 8 < tickets.length ? String(offset + 8) : null,
  };
}
export async function installDemoTransport() {
  initialize();
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      location.href,
    );
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/tickets'))
      return original(input, init);
    const s = readState();
    if (url.pathname === '/api/tickets') return Response.json(list(s, url.searchParams));
    const [, , , id, verb] = url.pathname.split('/');
    const t = s.tickets.find((ticket) => ticket.id === id);
    if (!t) return Response.json({ error: 'Conversation unavailable' }, { status: 404 });
    if (init?.method === 'PATCH') {
      const patch = JSON.parse(String(init.body));
      if (patch.status) {
        t.status = patch.status;
        record(s, 'Changed status to ' + patch.status + ' · ' + t.subject);
      }
      if ('assigneeId' in patch) {
        t.assigneeId = patch.assigneeId;
        record(s, 'Changed assignee · ' + t.subject);
      }
    } else if (init?.method === 'POST' && verb === 'reply' && init.body instanceof FormData) {
      const body = String(init.body.get('body') || ''),
        file = init.body.get('file'),
        mid = crypto.randomUUID();
      const files = [];
      if (file instanceof File) {
        if (file.size > 512000)
          return Response.json({ error: 'The browser demo supports files up to 500 KB.' }, { status: 413 });
        const fid = crypto.randomUUID();
        s.files[fid] = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        files.push({ id: fid, messageId: mid, filename: file.name });
      }
      t.thread.push({
        id: mid,
        authorType: 'agent',
        authorName: team.members[0].name,
        createdAt: new Date().toISOString(),
        body,
        files,
      });
      t.draft = null;
      record(s, 'Sent a reply · ' + t.subject);
    } else return Response.json(t);
    t.updatedAt = new Date().toISOString();
    try {
      save(s, t.id);
    } catch {
      return Response.json(
        { error: 'Browser storage is full. Remove attachments or reset the demo.' },
        { status: 507 },
      );
    }
    return Response.json({ ok: true });
  };
}
export function simulate() {
  const s = readState(),
    t = structuredClone(sampleTickets()[1]);
  const names = ['Amelia Jones', 'Marcus Hill', 'Grace Liu', 'Emil Novak'];
  t.id = crypto.randomUUID();
  t.customerName = names[s.tickets.length % names.length];
  t.customerEmail = t.customerName.toLowerCase().replace(' ', '.') + '@example.org';
  t.subject = 'Can I update my delivery address?';
  t.assigneeId = null;
  t.status = 'open';
  t.updatedAt = new Date().toISOString();
  t.thread[0] = {
    ...t.thread[0],
    id: crypto.randomUUID(),
    authorName: t.customerName,
    createdAt: t.updatedAt,
  };
  s.tickets.unshift(t);
  record(s, 'Received sample chat · ' + t.customerName);
  save(s, t.id);
}
export function reset() {
  save(fresh(), '');
}
