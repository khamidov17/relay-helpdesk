import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import nodemailer from 'nodemailer'
import { simpleParser } from 'mailparser'

test('SMTP redelivery is deduplicated, attachments survive S3, and customer follow-ups stay on the thread', async ({
  page,
  request,
}) => {
  test.setTimeout(90000)
  const nonce = randomUUID().replaceAll('-', '')
  const subject = 'Receipt ' + nonce
  const from = 'visitor-' + nonce + '@example.org'
  const inbox = 'northstar-studio@' + (process.env.INBOUND_EMAIL_DOMAIN || 'inbox.relay.local')
  const smtp = nodemailer.createTransport({
    host: process.env.TEST_SMTP_HOST || '127.0.0.1',
    port: Number(process.env.TEST_SMTP_PORT || 2525),
    secure: false,
    ignoreTLS: true,
  })
  const first = {
    from,
    to: inbox,
    subject,
    text: 'Please check the receipt.',
    messageId: '<' + nonce + '@example.org>',
    attachments: [{ filename: 'receipt.txt', content: 'Demo receipt 49' }],
  }
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill('demo@relay.example')
  await page.getByLabel('Password').fill(process.env.SEED_DEMO_PASSWORD || 'Relay-demo-2026!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  await smtp.sendMail(first)
  await smtp.sendMail(first)
  const list = async () =>
    (await (await page.request.get('/api/tickets?q=' + nonce)).json()).items as { id: string }[]
  await expect.poll(async () => (await list()).length, { timeout: 20000 }).toBe(1)
  const api = '/api/tickets/' + (await list())[0].id
  const detail = async () => await (await page.request.get(api)).json()
  const customer = (await detail()).thread[0]
  expect(customer.files).toHaveLength(1)
  expect(await (await page.request.get(api + '/attachments/' + customer.files[0].id)).text()).toBe(
    'Demo receipt 49',
  )
  expect(
    (
      await page.request.post(api + '/reply', {
        multipart: {
          body: 'Reviewed your receipt.',
          file: {
            name: 'answer.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('Confirmation 42'),
          },
        },
      })
    ).status(),
  ).toBe(201)
  const mailpit = process.env.TEST_MAILPIT_URL || 'http://127.0.0.1:8025'
  async function findDelivery() {
    const { messages } = await (await request.get(mailpit + '/api/v1/messages?limit=100')).json()
    return (messages as { ID: string; Subject: string }[]).find(
      (m) => m.Subject === 'Re: ' + subject,
    )
  }
  await expect.poll(async () => Boolean(await findDelivery()), { timeout: 25000 }).toBe(true)
  const delivered = (await findDelivery())!
  const raw = await (await request.get(mailpit + '/api/v1/message/' + delivered.ID + '/raw')).body()
  const parsed = await simpleParser(raw)
  expect(parsed.text).toContain('Reviewed your receipt.')
  expect(parsed.attachments[0].content.toString()).toBe('Confirmation 42')
  const replyTo = parsed.replyTo?.value[0].address
  expect(replyTo).toBeTruthy()
  await smtp.sendMail({
    from,
    to: replyTo,
    subject: 'Re: ' + subject,
    text: 'Thank you for checking.',
  })
  await expect
    .poll(async () => (await detail()).thread.map((m: { body: string }) => m.body), {
      timeout: 20000,
    })
    .toEqual(['Please check the receipt.', 'Reviewed your receipt.', 'Thank you for checking.'])
  expect(await list()).toHaveLength(1)
})
