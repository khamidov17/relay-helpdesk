import assert from 'node:assert/strict'
import test from 'node:test'
import { localTriage, triage } from '../src/lib/channels/triage'
import { parseRecipient, replyAddress, verifyReply } from '../src/lib/channels/mail'

test('reply addresses fit SMTP and are bound to company and ticket', () => {
  process.env.AUTH_SECRET = 'local-test-secret'
  const ticket = '1aa27f16-b999-4907-bbb1-b6373ab2cb26'
  const address = replyAddress('company-a', ticket)
  assert.ok(address.split('@')[0].length <= 64)
  const route = parseRecipient(address)
  assert.equal(route?.ticketId, ticket)
  assert.ok(verifyReply('company-a', ticket, route!.signature!))
  assert.equal(verifyReply('company-b', ticket, route!.signature!), false)
  assert.equal(parseRecipient('support@another.test'), null)
  assert.equal(parseRecipient('acme@inbox.relay.local')?.slug, 'acme')
})
test('local triage produces an editable draft for billing and urgent outages', () => {
  const result = localTriage('Invoice', 'An unexpected charge')
  assert.equal(result.category, 'Billing')
  assert.match(result.draft, /invoice/)
  assert.equal(localTriage('Outage', 'Everything is down').urgency, 'urgent')
  assert.equal(localTriage('Hola', 'Necesito ayuda').language, 'es')
})

const valid = {
  category: 'Account',
  urgency: 'high',
  language: 'en',
  draft: 'What sign-in error do you see?',
}
function env(t: import('node:test').TestContext, values: Record<string, string | undefined>) {
  const previous: Record<string, string | undefined> = {}
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
}

test('the heuristic is the default and an API key alone does not enable AI', async (t) => {
  env(t, { AI_PROVIDER: undefined, OPENAI_API_KEY: 'test', ANTHROPIC_API_KEY: 'test' })
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('network must not be used')
  })
  const result = await triage('Invoice', 'An unexpected charge')
  assert.equal(result.source, 'heuristic')
  assert.equal(result.category, 'Billing')
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('OpenAI provider sends only the input and validates structured triage', async (t) => {
  env(t, { AI_PROVIDER: 'openai', OPENAI_API_KEY: 'test' })
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    const input = JSON.parse(String(init.body))
    assert.deepEqual(JSON.parse(input.messages[1].content), {
      subject: 'Sign-in',
      body: 'Cannot log in',
    })
    return Response.json({ choices: [{ message: { content: JSON.stringify(valid) } }] })
  })
  assert.deepEqual(await triage('Sign-in', 'Cannot log in'), { ...valid, source: 'openai' })
  fetchMock.mock.mockImplementation(async () =>
    Response.json({ choices: [{ message: { content: '{"urgency":"invalid"}' } }] }),
  )
  const fallback = await triage('Sign-in', 'Cannot log in')
  assert.equal(fallback.source, 'heuristic_fallback')
  assert.match(fallback.note || '', /Invalid triage response/)
})

test('Anthropic provider uses a forced tool call and parses its input', async (t) => {
  env(t, { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' })
  t.mock.method(globalThis, 'fetch', async (url: unknown, init: RequestInit) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages')
    assert.equal((init.headers as Record<string, string>)['x-api-key'], 'test-key')
    const body = JSON.parse(String(init.body))
    assert.deepEqual(body.tool_choice, { type: 'tool', name: 'record_triage' })
    return Response.json({ content: [{ type: 'tool_use', name: 'record_triage', input: valid }] })
  })
  assert.deepEqual(await triage('Sign-in', 'Cannot log in'), { ...valid, source: 'anthropic' })
})

test('a provider outage or timeout falls back to the heuristic and records it', async (t) => {
  env(t, { AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k', AI_TIMEOUT_MS: '50' })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return new Response('overloaded', { status: 529 })
  })
  const result = await triage('Outage', 'Everything is down')
  assert.equal(result.source, 'heuristic_fallback')
  assert.equal(result.urgency, 'urgent')
  assert.equal(calls, 2, 'one retry for a retryable status')
  const timeout = t.mock.method(globalThis, 'fetch', async () => {
    throw Object.assign(new Error('aborted'), { name: 'TimeoutError' })
  })
  const slow = await triage('Hello', 'Question')
  assert.equal(slow.source, 'heuristic_fallback')
  assert.match(slow.note || '', /timed out/)
  assert.equal(timeout.mock.callCount(), 2)
})

test('a 4xx provider error is not retried', async (t) => {
  env(t, { AI_PROVIDER: 'openai', OPENAI_API_KEY: 'bad' })
  const fetchMock = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('no', { status: 401 }),
  )
  const result = await triage('Hello', 'Question')
  assert.equal(result.source, 'heuristic_fallback')
  assert.equal(fetchMock.mock.callCount(), 1)
})
