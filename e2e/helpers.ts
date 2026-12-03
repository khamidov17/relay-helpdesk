import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * Serves a page from a real HTTP server on another loopback origin, the way a customer's
 * website would embed the widget. (A route.fulfill() page is treated as a public address space
 * by Chromium's Local Network Access checks and cannot load scripts from localhost.)
 */
export async function serveHost(html: string) {
  const server: Server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: 'http://127.0.0.1:' + port + '/',
    origin: 'http://127.0.0.1:' + port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
export const widgetPage = (baseURL: string, key: string) =>
  '<!doctype html><html><body><h1>Customer site</h1><script src="' +
  baseURL +
  '/widget.js" data-key="' +
  key +
  '"></script></body></html>'
