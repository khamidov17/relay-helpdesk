import Link from 'next/link'
import { and, desc, eq, sql } from 'drizzle-orm'
import { auditLogs, users } from '@/db/schema'
import { db } from '@/db'
import { requirePageOrg } from '@/lib/authz'
import { AccountShell, style, type PageQuery, queryValue } from '@/components/account-shell'
export default async function Audit({ searchParams }: { searchParams: PageQuery }) {
  const actor = await requirePageOrg('owner'),
    query = await searchParams
  const id = queryValue(query.id),
    before = queryValue(query.before)
  const valid =
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(before) &&
    Number.isFinite(Date.parse(before)) &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
  const rows = await db
    .select({
      id: auditLogs.id,
      createdAt: auditLogs.createdAt,
      cursorAt: sql<string>`to_char(${auditLogs.createdAt} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      action: auditLogs.action,
      actor: users.name,
      targetId: auditLogs.targetId,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.actorId, users.id))
    .where(
      and(
        eq(auditLogs.orgId, actor.orgId),
        valid
          ? sql`(${auditLogs.createdAt}, ${auditLogs.id}) < (${before}::timestamptz, ${id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(51)
  const page = rows.slice(0, 50),
    last = page[page.length - 1]
  return (
    <AccountShell
      workspace
      title="Audit log"
      subtitle="Activity in this workspace. All times are shown in UTC."
    >
      <section className={style.card}>
        {!page.length && <p>No events on this page.</p>}
        <ul className={style.rows}>
          {page.map((row) => (
            <li key={row.id}>
              <div>
                <strong>{row.action.replaceAll(/[._]/g, ' ')}</strong>
                <small>
                  {row.actor || 'System'}
                  {row.targetId && ' · ' + row.targetId}
                </small>
              </div>
              <time dateTime={row.createdAt.toISOString()}>
                {row.createdAt.toISOString().replace('T', ' ').slice(0, 19)}
              </time>
            </li>
          ))}
        </ul>
        {rows.length > 50 && (
          <Link href={'/audit?before=' + encodeURIComponent(last.cursorAt) + '&id=' + last.id}>
            Older events →
          </Link>
        )}
      </section>
    </AccountShell>
  )
}
