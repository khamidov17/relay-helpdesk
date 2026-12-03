import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus, platform, release } from 'node:os'
import { sql } from 'drizzle-orm'
import { db, sqlClient } from '../src/db'
import { listTickets, searchPredicate } from '../src/lib/inbox'
import { tickets } from '../src/db/schema'

/**
 * Measures the real application code path (listTickets) against the multi-org dataset from
 * `npm run db:seed:bench`. Raw timings and query plans are written to reports/.
 */
const RUNS = Number(process.env.BENCH_RUNS || 300)
const WARMUP = 30
const user = '00000000-1000-4000-8000-000000000002'

type Case = { label: string; params: Record<string, string>; note: string }

async function main() {
  const [dataset] = await sqlClient`select
    (select count(*)::int from organizations where slug like 'bench-org-%') as orgs,
    (select count(*)::int from tickets where id::text like '00000000-4000-4000-8000-%') as tickets,
    (select count(*)::int from messages where ticket_id::text like '00000000-4000-4000-8000-%') as messages`
  if (dataset.tickets < 100000 || dataset.orgs < 50)
    throw new Error('Run npm run db:seed:bench first')
  const [{ version }] = await sqlClient`select version()`
  // The org holding the rare-term fixtures; chosen from the data rather than hard-coded.
  const [target] = await sqlClient`select t.org_id as id, o.name,
      (select count(*)::int from tickets where org_id = t.org_id) as tickets
    from messages m join tickets t on t.id = m.ticket_id join organizations o on o.id = t.org_id
    where m.body like '%quillbraid%' order by t.org_id limit 1`
  const org: string = target.id
  const [cursor] =
    await sqlClient`select to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at, id
    from tickets where org_id = ${org} order by updated_at desc, id desc offset 1500 limit 1`
  const [sample] = await sqlClient`select customer_email as email from tickets
    where org_id = ${org} order by id limit 1 offset 700`
  const cases: Case[] = [
    { label: 'First inbox page (30 tickets)', params: {}, note: 'no search' },
    {
      label: 'Deep inbox page (cursor at row 1,501)',
      params: { cursor: cursor.at + '~' + cursor.id },
      note: 'keyset pagination',
    },
    {
      label: 'Exact customer email',
      params: { q: sample.email },
      note: 'btree on lower(email)',
    },
    {
      label: 'Search: rare term in a message body',
      params: { q: 'quillbraid' },
      note: 'matches 1 ticket via the messages GIN index',
    },
    {
      label: 'Search: rare term in a subject',
      params: { q: 'zephyrnet' },
      note: 'ticket subject GIN index; the same ticket as the body term',
    },
    {
      label: 'Search: mid-frequency body term ("export")',
      params: { q: 'export' },
      note: '~2% of tickets',
    },
    {
      label: 'Search: frequent body term ("invoice")',
      params: { q: 'invoice' },
      note: '~12% of tickets',
    },
    {
      label: 'Search: term that does not exist',
      params: { q: 'nonexistentterm' },
      note: 'no matches',
    },
  ]

  const results = []
  for (const c of cases) {
    const params = new URLSearchParams(c.params)
    let rows = 0
    for (let i = 0; i < WARMUP; i++)
      rows = (await listTickets({ orgId: org, userId: user }, params)).items.length
    const times: number[] = []
    for (let i = 0; i < RUNS; i++) {
      const t = process.hrtime.bigint()
      await listTickets({ orgId: org, userId: user }, params)
      times.push(Number(process.hrtime.bigint() - t) / 1e6)
    }
    times.sort((a, b) => a - b)
    const at = (p: number) => times[Math.min(times.length - 1, Math.floor(p * times.length))]
    results.push({
      label: c.label,
      note: c.note,
      rowsReturned: rows,
      runs: RUNS,
      p50_ms: +at(0.5).toFixed(2),
      p95_ms: +at(0.95).toFixed(2),
      p99_ms: +at(0.99).toFixed(2),
      max_ms: +times[times.length - 1].toFixed(2),
    })
    console.log(results.at(-1))
  }

  // Previous behaviour for comparison: search only ticket fields, no message bodies.
  const subjectOnly = async (q: string) => {
    const times: number[] = []
    for (let i = 0; i < RUNS + WARMUP; i++) {
      const t = process.hrtime.bigint()
      await db.execute(sql`select id, subject from tickets where org_id = ${org}
        and search_vector @@ websearch_to_tsquery('simple', ${q}) order by updated_at desc, id desc limit 31`)
      if (i >= WARMUP) times.push(Number(process.hrtime.bigint() - t) / 1e6)
    }
    times.sort((a, b) => a - b)
    return {
      p50_ms: +times[Math.floor(times.length * 0.5)].toFixed(2),
      p95_ms: +times[Math.floor(times.length * 0.95)].toFixed(2),
    }
  }
  const before = {
    'invoice (tickets only)': await subjectOnly('invoice'),
    'zephyrnet (tickets only)': await subjectOnly('zephyrnet'),
  }

  const plans: string[] = []
  for (const q of ['quillbraid', 'invoice']) {
    const plan = await db.execute(sql`explain (analyze, buffers, settings)
      select id, subject from ${tickets} where ${tickets.orgId} = ${org} and ${searchPredicate(org, q)}
      order by ${tickets.updatedAt} desc, ${tickets.id} desc limit 31`)
    plans.push('-- search: ' + q + '\n' + plan.map((r) => r['QUERY PLAN']).join('\n'))
  }

  const env = {
    postgres: version,
    node: process.version,
    host: platform() + ' ' + release() + ', ' + cpus().length + ' x ' + cpus()[0].model,
    note: 'Postgres 16 in Docker Compose (relay-helpdesk), client in the web container; Docker Desktop on a laptop. Warm cache.',
    dataset: { ...dataset, benchmarkedOrg: target.name, benchmarkedOrgTickets: target.tickets },
    runsPerCase: RUNS,
    warmupRuns: WARMUP,
    measuredAt: new Date().toISOString(),
  }
  const outDir = process.env.BENCH_OUT || 'reports'
  mkdirSync(outDir, { recursive: true })
  writeFileSync(
    outDir + '/search-benchmark.json',
    JSON.stringify({ env, results, before }, null, 2) + '\n',
  )
  writeFileSync(outDir + '/search-benchmark-plans.txt', plans.join('\n\n') + '\n')
  console.log(JSON.stringify({ env, before }, null, 2))
}
main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => sqlClient.end())
