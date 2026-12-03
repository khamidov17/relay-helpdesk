import { randomBytes, randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

// Named zz- so it runs last on purpose: it drains the widget write bucket for the test client's address.
test('the widget API answers 429 with Retry-After once a client exceeds its budget', async ({
  page,
  request,
}) => {
  const id = randomUUID().replaceAll('-', '')
  await page.goto('/signup')
  await page.getByLabel('Full name').fill('Limit Owner')
  await page.getByLabel('Email', { exact: true }).fill('limit-' + id + '@example.org')
  await page.getByLabel('Password').fill('Relay-demo-2026!')
  await page.getByLabel('Company name').fill('Limit Co ' + id)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/team')
  const key = /data-key=["']([a-f0-9-]{36})["']/.exec(await page.locator('body').innerText())?.[1]

  const statuses: number[] = []
  let limited
  for (let i = 0; i < 80 && !limited; i++) {
    const res = await request.post('/api/widget', {
      headers: { Authorization: 'Bearer ' + randomBytes(32).toString('hex') },
      data: {
        key,
        name: 'Eva',
        email: 'eva@example.org',
        body: 'Hi ' + i,
        requestId: randomUUID(),
      },
    })
    statuses.push(res.status())
    if (res.status() === 429) limited = res
  }
  expect(limited, 'a 429 within 80 rapid requests: ' + statuses.join(',')).toBeTruthy()
  expect(Number(limited!.headers()['retry-after'])).toBeGreaterThanOrEqual(1)
  expect((await limited!.json()).error).toMatch(/too many/i)
  expect(statuses.slice(0, 5).every((s) => s === 200)).toBe(true)
})

test('repeated bad passwords lock the account temporarily', async ({ page }) => {
  const email = 'lock-' + randomUUID().replaceAll('-', '') + '@example.org'
  for (let i = 0; i < 5; i++) {
    await page.goto('/login')
    await page.getByLabel('Email', { exact: true }).fill(email)
    await page.getByLabel('Password').fill('wrong-password-' + i)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByText(/incorrect|Too many failed/)).toBeVisible()
  }
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password').fill('wrong-password-6')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByText(/Too many failed attempts/)).toBeVisible()
})
