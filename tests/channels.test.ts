import assert from 'node:assert/strict'
import test from 'node:test'
import { localTriage } from '../src/lib/channels/triage'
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

test('configured AI sends only the input and validates structured triage before saving', async (t) => {
  const { triage } = await import('../src/lib/channels/triage')
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'test'
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previous
  })
  const result = {
    category: 'Account',
    urgency: 'high',
    language: 'en',
    draft: 'What sign-in error do you see?',
  }
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    const input = JSON.parse(String(init.body))
    assert.deepEqual(JSON.parse(input.messages[1].content), {
      subject: 'Sign-in',
      body: 'Cannot log in',
    })
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] })
  })
  assert.deepEqual(await triage('Sign-in', 'Cannot log in'), result)
  fetchMock.mock.mockImplementation(async () =>
    Response.json({ choices: [{ message: { content: '{"urgency":"invalid"}' } }] }),
  )
  await assert.rejects(triage('Sign-in', 'Cannot log in'), /Invalid triage response/)
})
