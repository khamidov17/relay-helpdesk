import { sqlClient } from '../src/db'

/**
 * Deterministic multi-tenant dataset for benchmarks: ORGS organizations sharing TICKETS tickets
 * (default 50 orgs, 100,000 tickets, about 133,000 messages). Re-running adds nothing.
 *
 * Planted terms (every message body is otherwise built from a small shared vocabulary):
 *   invoice     in about 1 of 8 tickets, independent of the organization (a frequent term)
 *   export      in about 1 of 50 tickets (a mid-frequency term)
 *   quillbraid  in the body of five tickets in the whole dataset (a rare term)
 *   zephyrnet   in the subject of those same five tickets (a rare subject term)
 */
const orgs = Number(process.env.ORGS || 50)
const tickets = Number(process.env.TICKETS || 100000)
if (!Number.isSafeInteger(orgs) || orgs < 1 || orgs > 1000)
  throw new Error('ORGS must be 1 to 1000')
if (!Number.isSafeInteger(tickets) || tickets < 1 || tickets > 5_000_000)
  throw new Error('TICKETS must be 1 to 5000000')

async function main() {
  const t0 = Date.now()
  await sqlClient.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(81827421)`
    await tx`insert into organizations(id, name, slug)
      select ('00000000-3000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Bench Org ' || g, 'bench-org-' || g
      from generate_series(1, ${orgs}::int) g on conflict do nothing`
    await tx`
      insert into tickets(id, org_id, subject, customer_name, customer_email, channel, status, category, urgency, language, created_at, updated_at)
      select
        ('00000000-4000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
        ('00000000-3000-4000-8000-' || lpad((1 + n % ${orgs}::int)::text, 12, '0'))::uuid,
        (array['Billing question','Cannot log in','Export problem','Slow dashboard','Feature idea','Shipping delay','Password reset','Webhook failing','Refund request','Account access'])[1 + n % 10]
          || case when n % 20011 = 777 then ' zephyrnet' else '' end || ' #' || n,
        'Customer ' || n, 'customer' || n || '@example.test',
        case when n % 3 = 0 then 'chat' else 'email' end::ticket_channel,
        (case n % 7 when 0 then 'closed' when 3 then 'pending' else 'open' end)::ticket_status,
        (array['Billing','Technical','Account','General'])[1 + n % 4], 'normal', 'en',
        now() - (n * interval '47 seconds'), now() - (n * interval '47 seconds')
      from generate_series(1, ${tickets}::int) n
      on conflict(id) do nothing`
    await tx`analyze tickets`
    await tx`
      insert into messages(org_id, ticket_id, author_type, author_name, body, created_at)
      select t.org_id, t.id, 'customer', t.customer_name,
        (array['Hello, I need some help with my workspace.','Since yesterday the page keeps loading forever.','Could you look at this when you have a moment?','We changed our settings last week and things look different.','Thanks for the quick answer earlier.','Our team of ten relies on this every morning.'])[1 + n % 6]
        || ' ' || (array['Please check the shipping address.','The mobile app shows an old version.','Our team lead asked about reporting.','We noticed a delay in notifications.','Is there an API for this?','The attachment did not open.','Please confirm the plan renewal date.'])[1 + (n / 7) % 7]
        || case when (n / 50) % 8 = 0 then ' It is about invoice ' || n || '.' else '' end
        || case when (n / 50) % 50 = 3 then ' The export stops halfway.' else '' end
        || case when n % 20011 = 777 then ' Reference code quillbraid for the investigation.' else '' end,
        t.created_at
      from (select t.*, substr(t.id::text, 25, 12)::bigint as n from tickets t
            where t.id::text like '00000000-4000-4000-8000-%') t
      where not exists (select 1 from messages m where m.ticket_id = t.id)`
    await tx`
      insert into messages(org_id, ticket_id, author_type, author_name, body, created_at)
      select t.org_id, t.id, 'agent', 'Agent', 'Thanks for reaching out. We are looking into it and will update you shortly.', t.created_at + interval '5 minutes'
      from tickets t
      where t.id::text like '00000000-4000-4000-8000-%'
        and substring(t.customer_email from 'customer(\\d+)@')::int % 3 = 0
        and not exists (select 1 from messages m where m.ticket_id = t.id and m.author_type = 'agent')`
  })
  await sqlClient`analyze tickets`
  await sqlClient`analyze messages`
  const [counts] = await sqlClient`select
    (select count(*)::int from organizations where slug like 'bench-org-%') as orgs,
    (select count(*)::int from tickets where id::text like '00000000-4000-4000-8000-%') as tickets,
    (select count(*)::int from messages where ticket_id::text like '00000000-4000-4000-8000-%') as messages`
  console.log('Bench dataset ready:', JSON.stringify(counts), 'in', Date.now() - t0, 'ms')
}
main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => sqlClient.end())
