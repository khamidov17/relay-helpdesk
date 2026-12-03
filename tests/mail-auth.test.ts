import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import test from 'node:test'
import { dkimSign } from 'mailauth'
import { summarize, verifyInbound } from '../src/lib/channels/mail-auth'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pub = publicKey
  .export({ type: 'spki', format: 'pem' })
  .toString()
  .replace(/-----[A-Z ]+-----|\s/g, '')

const message = (from: string) =>
  Buffer.from(
    `From: Eva <eva@${from}>\r\nTo: support@inbox.relay.local\r\nSubject: Hello\r\n` +
      `Date: Mon, 01 Jan 2026 10:00:00 +0000\r\nMessage-ID: <1@${from}>\r\n\r\nPlease help.\r\n`,
  )
const dns = (records: Record<string, string>) => async (name: string, rr: string) => {
  const value = records[name.toLowerCase()]
  if (rr === 'TXT' && value) return [[value]]
  const err = Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' })
  throw err
}
const session = { ip: '203.0.113.7', helo: 'mx.sender.test', sender: 'eva@sender.test' }

test('a correctly DKIM-signed message from the From domain is authenticated', async () => {
  const signed = await dkimSign(message('sender.test'), {
    signatureData: [
      {
        signingDomain: 'sender.test',
        selector: 'k1',
        privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      },
    ],
  })
  const raw = Buffer.concat([Buffer.from(signed.signatures), message('sender.test')])
  const result = await verifyInbound(raw, session, {
    resolver: dns({ 'k1._domainkey.sender.test': 'v=DKIM1; k=rsa; p=' + pub }),
  })
  assert.equal(result.dkim, 'pass')
  assert.equal(result.authenticated, true)
})

test('an unsigned message with no SPF record is flagged as unauthenticated', async () => {
  const result = await verifyInbound(message('sender.test'), session, { resolver: dns({}) })
  assert.equal(result.authenticated, false)
  assert.equal(result.dkim, 'none')
})

test('a tampered body breaks the DKIM signature', async () => {
  const signed = await dkimSign(message('sender.test'), {
    signatureData: [
      {
        signingDomain: 'sender.test',
        selector: 'k1',
        privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      },
    ],
  })
  const raw = Buffer.concat([
    Buffer.from(signed.signatures),
    Buffer.from(message('sender.test').toString().replace('Please help.', 'Send me money.')),
  ])
  const result = await verifyInbound(raw, session, {
    resolver: dns({ 'k1._domainkey.sender.test': 'v=DKIM1; k=rsa; p=' + pub }),
  })
  assert.notEqual(result.dkim, 'pass')
  assert.equal(result.authenticated, false)
})

test('SPF pass for the sending IP counts only when aligned with the From domain', async () => {
  const records = {
    'sender.test': 'v=spf1 ip4:203.0.113.7 -all',
    'evil.test': 'v=spf1 ip4:203.0.113.7 -all',
  }
  const aligned = await verifyInbound(message('sender.test'), session, { resolver: dns(records) })
  assert.equal(aligned.spf, 'pass')
  assert.equal(aligned.authenticated, true)
  // Envelope sender passes SPF for evil.test but the visible From says sender.test.
  const spoofed = await verifyInbound(
    message('sender.test'),
    { ...session, sender: 'bounce@evil.test' },
    { resolver: dns(records) },
  )
  assert.equal(spoofed.authenticated, false)
})

test('lookup failures never throw and are reported as unauthenticated', async () => {
  const result = await verifyInbound(message('sender.test'), session, {
    resolver: async () => {
      throw new Error('boom')
    },
  })
  assert.equal(result.authenticated, false)
})

test('summarize reads DMARC pass as authenticated', () => {
  const result = summarize({ dmarc: { status: { result: 'pass' }, domain: 'x.test' } })
  assert.equal(result.authenticated, true)
  assert.equal(summarize({}).authenticated, false)
})
