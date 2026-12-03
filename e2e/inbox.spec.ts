import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

const password = 'Relay-demo-2026!'
const demoTicket = '00000000-2000-4000-8000-000000000001'
const fresh = () => randomUUID().replaceAll('-', '')
async function login(page: Page, email: string) {
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
}
async function signup(page: Page, email: string, name: string) {
  await page.getByLabel('Full name').fill(name)
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
}

test('a signed-out visitor must authenticate to read the inbox or open a live socket', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login/)
  expect((await page.request.get('/api/tickets')).status()).toBe(401)
  expect((await page.request.post('/api/live/token')).status()).toBe(401)
})

test('viewer can read tickets but cannot assign or send a reply', async ({ page }) => {
  await login(page, 'viewer@relay.example')
  const ticket = '/api/tickets/' + demoTicket
  expect((await page.request.get(ticket)).status()).toBe(200)
  expect((await page.request.patch(ticket, { data: { status: 'closed' } })).status()).toBe(403)
  expect((await page.request.post(ticket + '/reply', { data: { body: 'Hello' } })).status()).toBe(
    403,
  )
})

test('another workspace cannot look up, update or reply to a known ticket ID', async ({ page }) => {
  await login(page, 'other@relay.example')
  const ticket = '/api/tickets/' + demoTicket
  expect((await page.request.get(ticket)).status()).toBe(404)
  expect((await page.request.patch(ticket, { data: { status: 'open' } })).status()).toBe(404)
  expect((await page.request.post(ticket + '/reply', { data: { body: 'Hello' } })).status()).toBe(
    404,
  )
  expect((await (await page.request.get('/api/tickets?q=Duplicate')).json()).items).toEqual([])
})

test('inbound SMTP reaches the inbox and AI produces an editable draft', async ({ page }) => {
  await login(page, 'demo@relay.example')
  const subject = 'Invoice question ' + fresh()
  const { default: nodemailer } = await import('nodemailer')
  const smtp = nodemailer.createTransport({
    host: process.env.TEST_SMTP_HOST || '127.0.0.1',
    port: Number(process.env.TEST_SMTP_PORT || 2525),
    secure: false,
    ignoreTLS: true,
  })
  await expect(async () => {
    await smtp.sendMail({
      from: 'Eva <eva@example.org>',
      to: 'northstar-studio@' + (process.env.INBOUND_EMAIL_DOMAIN || 'inbox.relay.local'),
      subject,
      text: 'I have a question about an invoice.',
    })
  }).toPass({ timeout: 15_000 })
  const ticket = page.getByRole('button').filter({ hasText: subject })
  await expect(ticket).toBeVisible({ timeout: 20_000 })
  await ticket.click()
  await page.getByRole('button', { name: 'Insert draft' }).click({ timeout: 20_000 })
  const reply = page.getByRole('textbox', { name: 'Reply', exact: true })
  await expect(reply).not.toHaveValue('')
  await reply.fill('I can check that invoice for you.')
  await page.getByRole('button', { name: 'Send reply' }).click()
  await expect(
    page
      .getByRole('region', { name: 'Selected conversation' })
      .getByText('I can check that invoice for you.', { exact: true }),
  ).toBeVisible()
})

test('a new owner can receive a website chat and the visitor sees the agent reply', async ({
  page,
  browser,
  baseURL,
}) => {
  const label = fresh()
  await page.goto('/signup')
  await page.getByLabel('Company name').fill('Oak Support')
  await signup(page, 'oak-' + label + '@example.org', 'Oak Owner')
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/team')
  const setup = await page.locator('body').innerText()
  const key = /data-key=["']([a-f0-9-]{36})["']/.exec(setup)?.[1]
  expect(key, 'workspace embed snippet').toBeTruthy()
  const visitor = await browser.newContext()
  try {
    const site = await visitor.newPage()
    await site.route('http://localhost:48765/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body:
          '<!doctype html><html><body><h1>Oak customer support</h1><script src="' +
          baseURL +
          '/widget.js" data-key="' +
          key +
          '"></script></body></html>',
      }),
    )
    await page.goto('/')
    await site.goto('http://localhost:48765/')
    await site.getByRole('button', { name: 'Chat with us' }).click()
    await site.getByLabel('Your name').fill('Eva')
    await site.getByLabel('Email address').fill('eva@example.org')
    const subject = 'Can you check my order ' + label
    await site.getByLabel('Message', { exact: true }).fill(subject)
    await site.getByRole('button', { name: 'Send', exact: true }).click()
    const ticket = page.getByRole('button').filter({ hasText: subject })
    await expect(ticket).toBeVisible({ timeout: 12_000 })
    await ticket.click()
    await page
      .getByRole('textbox', { name: 'Reply', exact: true })
      .fill('I can check your order, Eva.')
    await page.getByRole('button', { name: 'Send reply' }).click()
    await expect(site.getByRole('log')).toContainText('I can check your order, Eva.', {
      timeout: 10_000,
    })
  } finally {
    await visitor.close()
  }
})

test('an owner invites a viewer, promotes them, and sees the role change in the audit log', async ({
  page,
  browser,
}) => {
  const id = fresh()
  const email = 'teammate-' + id + '@example.org'
  await page.goto('/signup')
  await page.getByLabel('Company name').fill('Birch ' + id)
  await signup(page, 'owner-' + id + '@example.org', 'Birch Owner')
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/team')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Role', { exact: true }).selectOption('viewer')
  await page.getByRole('button', { name: 'Create invitation' }).click()
  const invite = await page.getByLabel('Copy and share this link with your teammate').inputValue()
  const teammate = await browser.newContext()
  try {
    const member = await teammate.newPage()
    await member.goto(invite)
    await member.getByRole('link', { name: 'Create an account' }).click()
    await signup(member, email, 'Invited Teammate')
    await member.getByRole('button', { name: 'Accept invitation' }).click()
    await expect(member).toHaveURL(/\/$/)
    const memberUrl = new URL('/api/tickets/' + demoTicket, member.url()).href
    expect((await member.request.patch(memberUrl, { data: { status: 'open' } })).status()).toBe(403)
    await page.reload()
    const row = page.getByRole('listitem').filter({ hasText: email })
    await row.getByLabel('Role for Invited Teammate').selectOption('agent')
    await row.getByRole('button', { name: 'Update role' }).click()
    await expect(row.getByLabel('Role for Invited Teammate')).toHaveValue('agent')
    await expect
      .poll(async () =>
        (await member.request.patch(memberUrl, { data: { status: 'open' } })).status(),
      )
      .toBe(404)
    await page.goto('/audit')
    await expect(page.getByText(/member[. ]role[_ ]changed/i).first()).toBeVisible()
    await page.goto('/team')
    const key = /data-key=["']([a-f0-9-]{36})["']/.exec(await page.locator('body').innerText())?.[1]
    expect(key).toBeTruthy()
    const ticketText = 'Shared order ' + id
    const intake = await page.request.post('/api/widget', {
      headers: { Authorization: 'Bearer ' + randomBytes(32).toString('hex') },
      data: { key, name: 'Eva', email: 'eva@example.org', body: ticketText, requestId: fresh() },
    })
    expect(intake.ok()).toBe(true)
    await Promise.all([page.goto('/'), member.reload()])
    for (const agent of [page, member]) {
      await expect(agent.getByText('Live', { exact: true })).toBeVisible()
      await agent.getByRole('button').filter({ hasText: ticketText }).click()
    }
    await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('Reviewing this order')
    await expect(member.getByText('Birch Owner typing…')).toBeVisible()
    await page.getByLabel('Assignee', { exact: true }).selectOption({ label: 'Invited Teammate' })
    await expect(
      member.getByLabel('Assignee', { exact: true }).locator('option:checked'),
    ).toHaveText('Invited Teammate')
  } finally {
    await teammate.close()
  }
})

test('keyset pagination advances without duplicates and search finds matching subjects', async ({
  page,
}) => {
  await login(page, 'demo@relay.example')
  const first = await (await page.request.get('/api/tickets')).json()
  expect(first.items).toHaveLength(30)
  expect(first.nextCursor).toBeTruthy()
  const next = await (
    await page.request.get('/api/tickets', { params: { cursor: first.nextCursor } })
  ).json()
  expect(next.items.length).toBeGreaterThan(0)
  const seen = new Set(first.items.map((ticket: { id: string }) => ticket.id))
  for (const ticket of next.items) expect(seen.has(ticket.id)).toBe(false)
  const search = await (await page.request.get('/api/tickets?q=Duplicate')).json()
  expect(search.items.some((ticket: { id: string }) => ticket.id === demoTicket)).toBe(true)
})
