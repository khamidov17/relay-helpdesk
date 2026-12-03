import { expect, test, type Page } from '@playwright/test'

const watch = (page: Page) => {
  const problems: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' || /Content Security Policy|Refused to/.test(m.text()))
      problems.push(m.text())
  })
  page.on('pageerror', (e) => problems.push(e.message))
  return problems
}

test('responses carry the security headers', async ({ request }) => {
  const res = await request.get('/login')
  const h = res.headers()
  expect(h['content-security-policy']).toContain("default-src 'self'")
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(h['x-content-type-options']).toBe('nosniff')
  expect(h['x-frame-options']).toBe('DENY')
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(h['permissions-policy']).toContain('camera=()')
  expect(h['x-powered-by']).toBeUndefined()
})

test('the app runs under its CSP without console errors, including the live socket', async ({
  page,
}) => {
  const problems = watch(page)
  await page.goto('/login')
  await page.getByRole('button', { name: 'Open demo inbox' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByText('Live', { exact: true })).toBeVisible()
  await page.getByRole('button').filter({ hasText: 'Duplicate charge' }).first().click()
  await expect(page.getByRole('region', { name: 'Selected conversation' })).toBeVisible()
  for (const path of ['/team', '/audit', '/organizations']) {
    await page.goto(path)
    await expect(page.locator('main, body')).toBeVisible()
  }
  expect(problems).toEqual([])
})
