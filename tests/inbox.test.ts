import test from 'node:test';
import assert from 'node:assert/strict';
import { parseList, readUpdate } from '../src/lib/inbox-input';
const id = '123e4567-e89b-12d3-a456-426614174000';
test('keyset cursor preserves microseconds for tickets sharing a timestamp', () => {
  const at = '2026-12-02T23:10:11.123456Z';
  assert.deepEqual(parseList(new URLSearchParams({ cursor: at + '~' + id })).cursor, { at, id });
});
test('invalid search parameters fail before querying tickets', () => {
  const cases: Record<string, string>[] = [
    { cursor: 'NaN~' + id },
    { cursor: '2026-02-31T00:00:00Z~' + id },
    { cursor: '2026-12-02T00:00:00Z~no-id' },
    { view: 'other' },
    { q: 'x'.repeat(201) },
  ];
  for (const params of cases) {
    assert.throws(() => parseList(new URLSearchParams(params)));
  }
});
test('assignment can be cleared and unrelated fields cannot be changed', () => {
  assert.deepEqual(readUpdate({ assigneeId: null, orgId: 'another' }), { assigneeId: null });
  assert.deepEqual(readUpdate({ status: 'pending', assigneeId: id }), { status: 'pending', assigneeId: id });
  for (const input of [
    { status: 'deleted' },
    { status: ['open'] },
    { assigneeId: 'everyone' },
    { orgId: id },
    null,
  ])
    assert.throws(() => readUpdate(input));
});
