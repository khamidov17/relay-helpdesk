import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { serveHost, widgetPage } from './helpers'

const password = 'Relay-demo-2026!'
const fresh = () => randomUUID().replaceAll('-', '')
const token = () => randomBytes(32).toString('hex')

async function newOwner(page: Page) {
  const id = fresh()
  await page.goto('/signup')
  await page.getByLabel('Full name').fill('Widget Owner')
  await page.getByLabel('Email', { exact: true }).fill('widget-' + id + '@example.org')
  await page.getByLabel('Password').fill(password)
  await page.getByLabel('Company name').fill('Widget Co ' + id)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/team')
  const key = /data-key=["']([a-f0-9-]{36})["']/.exec(await page.locator('body').innerText())?.[1]
  expect(key).toBeTruthy()
  return key!
}

test('widget.js and the widget API are readable cross-origin, including preflight', async ({
  request,
}) => {
  const script = await request.get('/widget.js', {
    headers: { origin: 'https://customer.example' },
  })
  expect(script.status()).toBe(200)
  expect(script.headers()['access-control-allow-origin']).toBe('*')
  expect(script.headers()['cross-origin-resource-policy']).toBe('cross-origin')
  const preflight = await request.fetch('/api/widget', {
    method: 'OPTIONS',
    headers: {
      origin: 'https://customer.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
      'access-control-request-private-network': 'true',
    },
  })
  expect(preflight.status()).toBe(204)
  expect(preflight.headers()['access-control-allow-origin']).toBe('https://customer.example')
  expect(preflight.headers()['access-control-allow-headers']).toContain('Authorization')
  expect(preflight.headers()['access-control-allow-private-network']).toBe('true')
})

test('the widget origin allow-list rejects other websites and accepts listed ones', async ({
  page,
  request,
}) => {
  const key = await newOwner(page)
  const post = (origin?: string) =>
    request.post('/api/widget', {
      headers: { Authorization: 'Bearer ' + token(), ...(origin ? { origin } : {}) },
      data: { key, name: 'Eva', email: 'eva@example.org', body: 'Hello', requestId: fresh() },
    })
  expect((await post('https://anywhere.example')).status(), 'open by default').toBe(200)

  await page.getByLabel('Allowed origins').fill('https://shop.example\nhttps://www.shop.example/')
  await page.getByRole('button', { name: 'Save origins' }).click()
  await expect(page.getByLabel('Allowed origins')).toHaveValue(
    'https://shop.example\nhttps://www.shop.example',
  )

  const blocked = await post('https://evil.example')
  expect(blocked.status()).toBe(403)
  expect((await blocked.json()).error).toMatch(/not allowed/)
  expect(blocked.headers()['access-control-allow-origin']).toBe('https://evil.example')
  expect((await post('https://shop.example')).status()).toBe(200)
  // Browsers always send Origin on cross-origin fetches; non-browser clients are out of scope.
  expect((await post()).status()).toBe(200)

  await page.getByLabel('Allowed origins').fill('not a url')
  await page.getByRole('button', { name: 'Save origins' }).click()
  await expect(page.getByRole('alert')).toContainText('not a valid origin')
})

test('the widget loads from another origin in a real browser and honours the allow-list', async ({
  page,
  browser,
  baseURL,
}) => {
  const key = await newOwner(page)
  const host = await serveHost(widgetPage(baseURL!, key))
  const visitor = await browser.newContext()
  try {
    const site = await visitor.newPage()
    const problems: string[] = []
    site.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
    await site.goto(host.url)
    await site.getByRole('button', { name: 'Chat with us' }).click()
    await site.getByLabel('Your name').fill('Eva')
    await site.getByLabel('Email address').fill('eva@example.org')
    await site.getByLabel('Message', { exact: true }).fill('First message')
    await site.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(site.getByRole('log')).toContainText('First message')
    expect(problems).toEqual([])

    await page.goto('/team')
    await page.getByLabel('Allowed origins').fill('https://not-this-site.example')
    await page.getByRole('button', { name: 'Save origins' }).click()
    await expect(page.getByLabel('Allowed origins')).toHaveValue('https://not-this-site.example')
    await site.getByLabel('Message', { exact: true }).fill('Second message')
    await site.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(site.getByText('not allowed to use this chat widget')).toBeVisible()
  } finally {
    await host.close()
    await visitor.close()
  }
})
