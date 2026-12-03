import { readFile } from 'node:fs/promises'
import { hash } from 'bcryptjs'
import { sqlClient } from '../src/db'

const orgId = '00000000-1000-4000-8000-000000000001'
const demoId = '00000000-1000-4000-8000-000000000002'
const otherOrg = '00000000-1000-4000-8000-000000000003'
const defaultPassword = 'Relay-demo-2026!'

async function seed() {
  const count = Number(process.env.SEED_TICKETS || 48)
  if (!Number.isSafeInteger(count) || count < 1 || count > 1000000)
    throw new Error('SEED_TICKETS must be 1 to 1000000')
  const records = await readFile('scripts/seed-tickets.sql', 'utf8')
  const userHash = await hash(process.env.SEED_DEMO_PASSWORD || defaultPassword, 12)
  const ownerPassword = process.env.SEED_OWNER_PASSWORD
  const ownerHash = ownerPassword ? await hash(ownerPassword, 12) : null
  await sqlClient.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(81827420)`
    await tx`insert into organizations(id,name,slug) values (${orgId},'Northstar Studio','northstar-studio') on conflict(id) do nothing`
    await tx`insert into users(id,email,name,password_hash) values (${demoId},'demo@relay.example','Alex Morgan',${userHash}) on conflict(id) do nothing`
    await tx`insert into memberships(org_id,user_id,role) values (${orgId},${demoId},'agent') on conflict do nothing`
    if (ownerHash) {
      const ownerId = '00000000-1000-4000-8000-000000000004'
      await tx`insert into users(id,email,name,password_hash) values (${ownerId},'owner@relay.example','Robin Kim',${ownerHash}) on conflict(id) do nothing`
      await tx`insert into memberships(org_id,user_id,role) values (${orgId},${ownerId},'owner') on conflict do nothing`
    }
    if (process.env.SEED_TEST_USERS === '1') {
      await tx`insert into organizations(id,name,slug) values (${otherOrg},'Birch Works','birch-works') on conflict(id) do nothing`
      for (const [org, user, email, name, role] of [
        [
          orgId,
          '00000000-1000-4000-8000-000000000005',
          'viewer@relay.example',
          'Casey Lin',
          'viewer',
        ],
        [
          otherOrg,
          '00000000-1000-4000-8000-000000000006',
          'other@relay.example',
          'Sam Reed',
          'owner',
        ],
      ]) {
        await tx`insert into users(id,email,name,password_hash) values (${user},${email},${name},${userHash}) on conflict(id) do nothing`
        await tx`insert into memberships(org_id,user_id,role) values (${org},${user},${role}) on conflict do nothing`
      }
    }
    await tx.unsafe(records, [count, orgId, demoId])
  })
  await sqlClient`analyze tickets`
  await sqlClient`analyze messages`
  console.log('Seed ready for northstar-studio with', count, 'demo ticket fixtures.')
}
seed()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => sqlClient.end())
