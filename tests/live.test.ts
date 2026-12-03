import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  signLiveToken,
  readLiveToken,
  tokenLifetimeMs,
  type LiveIdentity,
} from '../src/lib/live/token'

const identity: LiveIdentity = { orgId: 'northstar', userId: 'alex', role: 'agent', name: 'Alex' }
test('live tokens bind membership and expire after one minute', () => {
  const token = signLiveToken(identity, 'test-secret', 1000)
  assert.deepEqual(readLiveToken(token, 'test-secret', 1001), {
    ...identity,
    exp: 1000 + tokenLifetimeMs,
  })
  assert.equal(readLiveToken(token, 'different-secret', 1001), null)
  assert.equal(readLiveToken(token, 'test-secret', 1000 + tokenLifetimeMs), null)
  const other = signLiveToken({ ...identity, orgId: 'other' }, 'irrelevant-secret', 1000)
  assert.equal(
    readLiveToken(other.split('.')[0] + '.' + token.split('.')[1], 'test-secret', 1001),
    null,
  )
  for (const malformed of ['', 'a.b.c', 'x.'.repeat(3000), token + '.extra']) {
    assert.equal(readLiveToken(malformed, 'test-secret', 1001), null)
  }
})
