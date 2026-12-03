import { and, asc, eq, gt, isNull } from 'drizzle-orm'
import { inboundDomain } from '@/lib/channels/mail'
import { db } from '@/db'
import { invitations, memberships, organizations, users } from '@/db/schema'
import { requirePageOrg } from '@/lib/authz'
import { inviteAction, originsAction, roleAction } from '@/lib/auth-actions'
import {
  AccountShell,
  ErrorNotice,
  style,
  type PageQuery,
  queryValue,
} from '@/components/account-shell'
function RoleOptions() {
  return (
    <>
      <option value="agent">Agent</option>
      <option value="viewer">Viewer</option>
      <option value="owner">Owner</option>
    </>
  )
}
export default async function Team({ searchParams }: { searchParams: PageQuery }) {
  const actor = await requirePageOrg(),
    query = await searchParams
  const owner = actor.role === 'owner'
  const [members, pending, [org]] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, email: users.email, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.orgId, actor.orgId))
      .orderBy(asc(users.name)),
    owner
      ? db
          .select()
          .from(invitations)
          .where(
            and(
              eq(invitations.orgId, actor.orgId),
              isNull(invitations.acceptedAt),
              gt(invitations.expiresAt, new Date()),
            ),
          )
          .orderBy(asc(invitations.email))
      : [],
    db
      .select({
        name: organizations.name,
        widgetKey: organizations.widgetKey,
        slug: organizations.slug,
        origins: organizations.widgetAllowedOrigins,
      })
      .from(organizations)
      .where(eq(organizations.id, actor.orgId)),
  ])
  const rawToken = queryValue(query.created)
  const url = /^[0-9a-f]{64}$/.test(rawToken)
    ? new URL(
        '/invite/' + rawToken,
        process.env.APP_URL || process.env.AUTH_URL || 'http://localhost:3000',
      ).href
    : ''
  return (
    <AccountShell workspace title="Team" subtitle={org.name}>
      <ErrorNotice text={queryValue(query.error)} />
      {owner && url && (
        <section className={style.card}>
          <h2>Invitation ready</h2>
          <label>
            Copy and share this link with your teammate
            <input readOnly value={url} />
          </label>
          <p className={style.note}>This link expires in seven days.</p>
        </section>
      )}
      <section className={style.card}>
        <h2>Members</h2>
        <ul className={style.rows}>
          {members.map((member) => (
            <li key={member.id}>
              <div>
                <strong>{member.name}</strong>
                <small>{member.email}</small>
              </div>
              {owner ? (
                <form action={roleAction} className={style.inline}>
                  <input type="hidden" name="member" value={member.id} />
                  <select
                    name="role"
                    aria-label={'Role for ' + member.name}
                    defaultValue={member.role}
                  >
                    <RoleOptions />
                  </select>
                  <button className={style.secondary}>Update role</button>
                </form>
              ) : (
                <span>{member.role}</span>
              )}
            </li>
          ))}
        </ul>
      </section>
      {owner && (
        <section className={style.card}>
          <h2>Inbox channels</h2>
          <p>
            Email tickets to{' '}
            <strong>
              {org.slug}@{inboundDomain()}
            </strong>
            .
          </p>
          <p>Paste this script before the closing body tag on your website.</p>
          <code className={style.word}>
            {'<script defer src="' +
              new URL(
                '/widget.js',
                process.env.APP_URL || process.env.AUTH_URL || 'http://localhost:3000',
              ).href +
              '" data-key="' +
              org.widgetKey +
              '"></script>'}
          </code>
        </section>
      )}
      {owner && (
        <section className={style.card}>
          <h2>Widget allowed origins</h2>
          <p>
            Optional. List the websites (one per line, for example https://www.example.com) that may
            use your chat widget. Leave empty to allow any website.
          </p>
          <form action={originsAction} className={style.form}>
            <label>
              Allowed origins
              <textarea name="origins" rows={4} defaultValue={org.origins.join('\n')} />
            </label>
            <button>Save origins</button>
          </form>
        </section>
      )}
      {owner && (
        <>
          <section className={style.card}>
            <h2>Invite a teammate</h2>
            <form action={inviteAction} className={style.fields}>
              <label>
                Email
                <input type="email" name="email" required />
              </label>
              <label>
                <span id="invite-role-label">Role</span>
                <select name="role" aria-labelledby="invite-role-label" defaultValue="agent">
                  <RoleOptions />
                </select>
              </label>
              <button>Create invitation</button>
            </form>
          </section>
          {pending.length > 0 && (
            <section className={style.card}>
              <h2>Pending invitations</h2>
              <ul className={style.rows}>
                {pending.map((inv) => (
                  <li key={inv.id}>
                    <span>
                      {inv.email}
                      <small>{inv.role}</small>
                    </span>
                    <span>Expires {inv.expiresAt.toISOString().slice(0, 10)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </AccountShell>
  )
}
