import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { chromium, type Page } from '@playwright/test'

/**
 * Captures README screenshots and a short GIF from the running demo stack (seeded data).
 * Needs `SEED_OWNER_PASSWORD` to have been used when seeding so owner@relay.example exists.
 *   BASE_URL=http://localhost:3000 npm run docs:capture
 */
const base = process.env.BASE_URL || 'http://localhost:3000'
const password = process.env.SEED_OWNER_PASSWORD || 'Relay-demo-2026!'
const out = 'docs/screenshots'
const size = { width: 1440, height: 900 }

async function login(page: Page) {
  await page.goto(base + '/login')
  await page.getByLabel('Email', { exact: true }).fill('owner@relay.example')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL(base + '/')
  await page.getByText('Live', { exact: true }).waitFor()
}

async function main() {
  mkdirSync(out, { recursive: true })
  rmSync('docs/.video', { recursive: true, force: true })
  const browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 1,
    recordVideo: { dir: 'docs/.video', size },
  })
  const page = await context.newPage()
  await login(page)

  // 1. Inbox
  await page.getByRole('button').filter({ hasText: 'Duplicate charge' }).first().click()
  await page.getByRole('region', { name: 'Selected conversation' }).getByRole('heading').waitFor()
  await page.waitForTimeout(600)
  await page.screenshot({ path: out + '/inbox.png' })

  // 2. Ticket with the triage result and an editable draft
  await page.getByRole('button', { name: 'Insert draft' }).click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: out + '/ticket-draft.png' })

  // 3. Search across message bodies, for the GIF
  await page.getByLabel('Search conversations').fill('invoice')
  await page.waitForTimeout(1200)
  await page.screenshot({ path: out + '/search.png' })
  await page.getByLabel('Search conversations').fill('')
  await page.waitForTimeout(800)

  // 4. Widget on a customer site, with a real round trip
  await page.goto(base + '/team')
  const body = await page.locator('body').innerText()
  const key = /data-key=["']([a-f0-9-]{36})["']/.exec(body)?.[1]
  if (!key) throw new Error('widget key not found on /team')
  await page.screenshot({ path: out + '/team-origins.png', fullPage: true })

  const host = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(
      '<!doctype html><html><body style="font:16px system-ui;margin:48px;background:#f7f5ef"><h1>Northstar Studio</h1><p>Branding and web design for small teams.</p><script src="' +
        base +
        '/widget.js" data-key="' +
        key +
        '"></script></body></html>',
    )
  })
  await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', resolve))
  const site = await context.newPage()
  await site.goto('http://127.0.0.1:' + (host.address() as AddressInfo).port + '/')
  await site.getByRole('button', { name: 'Chat with us' }).click()
  await site.getByLabel('Your name').fill('Maya Ortiz')
  await site.getByLabel('Email address').fill('maya@example.org')
  await site
    .getByLabel('Message', { exact: true })
    .fill('Hi! Could you tell me when my invoice 2231 will be reissued?')
  await site.getByRole('button', { name: 'Send', exact: true }).click()
  await site.getByRole('log').getByText('invoice 2231').waitFor()
  await page.goto(base + '/')
  await page.getByRole('button').filter({ hasText: 'Hi! Could you tell me' }).first().click()
  await page
    .getByRole('textbox', { name: 'Reply', exact: true })
    .fill('Hi Maya, I am reissuing it today and will email it to you.')
  await page.getByRole('button', { name: 'Send reply' }).click()
  await site.getByRole('log').getByText('reissuing it today').waitFor()
  await site.waitForTimeout(500)
  await site.screenshot({
    path: out + '/widget.png',
    clip: { x: 1000, y: 380, width: 440, height: 520 },
  })
  await site.screenshot({ path: out + '/widget-page.png' })
  await page.screenshot({ path: out + '/inbox-live-chat.png' })
  await site.close()
  host.close()

  // 5. Billing
  await page.goto(base + '/billing')
  await page.waitForTimeout(500)
  await page.screenshot({ path: out + '/billing.png', fullPage: true })

  await context.close()
  await browser.close()

  // GIF from the recorded session
  const video = readdirSync('docs/.video').find((f) => f.endsWith('.webm'))
  if (!video) throw new Error('no video recorded')
  renameSync('docs/.video/' + video, 'docs/.video/session.webm')
  try {
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      'docs/.video/session.webm',
      '-vf',
      'fps=8,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
      '-t',
      '22',
      'docs/relay-tour.gif',
    ])
    console.log('Wrote docs/relay-tour.gif')
  } catch (err) {
    console.warn('ffmpeg unavailable, skipping GIF:', (err as Error).message)
  }
  rmSync('docs/.video', { recursive: true, force: true })
}
main().catch((err) => {
  console.error(err)
  process.exit(1)
})
