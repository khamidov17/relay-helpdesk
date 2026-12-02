import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password').fill('Relay-demo-2026!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
}

test('a retried attachment reply is stored once and can only be downloaded within its workspace', async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, 'demo@relay.example');
  const ticketId = '00000000-2000-4000-8000-000000000001';
  const ticket = '/api/tickets/' + ticketId;
  const key = randomUUID();
  const body = 'Attached invoice ' + key;
  const multipart = {
    body,
    file: {
      name: 'invoice.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Invoice attachment for ' + key),
    },
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await page.request.post(ticket + '/reply', {
      multipart,
      headers: { 'idempotency-key': key },
    });
    expect(response.status()).toBe(201);
  }
  const detail = await (await page.request.get(ticket)).json();
  const matches = detail.thread.filter((item: { body: string }) => item.body === body);
  expect(matches).toHaveLength(1);
  expect(matches[0].files).toHaveLength(1);
  const attachment = ticket + '/attachments/' + matches[0].files[0].id;
  const download = await page.request.get(attachment);
  expect(download.ok()).toBe(true);
  expect(await download.text()).toBe('Invoice attachment for ' + key);
  const outsider = await browser.newContext({ baseURL });
  try {
    const other = await outsider.newPage();
    await signIn(other, 'other@relay.example');
    expect((await other.request.get(attachment)).status()).toBe(404);
  } finally {
    await outsider.close();
  }
});
