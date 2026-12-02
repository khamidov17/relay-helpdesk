import { sqlClient } from '../src/db';
const org = '00000000-1000-4000-8000-000000000001';

async function benchmark() {
  const [row] = await sqlClient`select count(*)::int as total from tickets where org_id=${org}`;
  if (row.total < 100000) throw new Error('First run SEED_TICKETS=100000 npm run db:seed');
  const [cursor] = await sqlClient`select updated_at::text as at,id from tickets
    where org_id=${org} order by updated_at desc,id desc offset 75000 limit 1`;
  console.log(
    'Workspace tickets:',
    row.total,
    '| Cursor at row 75,001. Offset used only to prepare the benchmark.',
  );
  const queries = [
    {
      label: 'First inbox page',
      sql: 'select id,subject from tickets where org_id=$1 order by updated_at desc,id desc limit 30',
      values: [org],
    },
    {
      label: 'Deep inbox page',
      sql: 'select id,subject from tickets where org_id=$1 and (updated_at,id)<($2::timestamptz,$3::uuid) order by updated_at desc,id desc limit 30',
      values: [org, cursor.at, cursor.id],
    },
    {
      label: 'Customer search',
      sql: 'select id,subject from tickets where org_id=$1 and lower(customer_email)=$2 order by updated_at desc,id desc limit 30',
      values: [org, 'customer75001@example.test'],
    },
    {
      label: 'Frequent term search',
      sql: "select id,subject from tickets where org_id=$1 and search_vector @@ websearch_to_tsquery('simple',$2) order by updated_at desc,id desc limit 30",
      values: [org, 'invoice'],
    },
  ];
  for (const query of queries) {
    const result = await sqlClient.unsafe(
      'EXPLAIN (ANALYZE,BUFFERS,FORMAT TEXT) ' + query.sql,
      query.values,
    );
    console.log('\n' + query.label + '\n' + result.map((line) => line['QUERY PLAN']).join('\n'));
  }
}
benchmark()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => sqlClient.end());
