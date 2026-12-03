# Embedding the chat widget

The widget is one script that renders into a Shadow DOM on the host page. It is not an iframe,
so the host page needs no frame permissions and Relay itself is never framed (it sends
`frame-ancestors 'none'`).

```html
<script defer src="https://support.example.com/widget.js" data-key="WIDGET_KEY"></script>
```

Find the exact snippet, with your key, under **Team > Inbox channels** (owners only).

## How it talks to Relay

- `GET /widget.js` is served with `Access-Control-Allow-Origin: *` and
  `Cross-Origin-Resource-Policy: cross-origin`, so any site can load it.
- The widget calls `GET|POST /api/widget` and `GET /api/widget/attachment` with
  `Authorization: Bearer <visitor token>`. The token is 32 random bytes generated in the visitor's
  browser; only its SHA-256 is stored. Requests never carry cookies (`credentials: 'omit'`), so
  there is no ambient authority to abuse.
- Responses echo the caller's `Origin` in `Access-Control-Allow-Origin`, and preflights answer
  `Access-Control-Allow-Private-Network: true` so a public site can reach a Relay on a private
  network.

## Origin allow-list (optional)

By default any website that knows your widget key can open a chat. A widget key is public by
design, so anyone can copy it from your page source. To stop other sites from using it from a
visitor's browser, owners can list the origins that may use the widget under
**Team > Widget allowed origins** (one per line, for example `https://www.example.com`).

Behaviour:

- Empty list: any origin is accepted (the default).
- Non-empty list: every widget request that carries an `Origin` header must match an entry
  exactly (scheme, host and port). Others receive `403` with a JSON error. Paths are ignored when
  you save an entry, and at most 20 entries are allowed.
- The check runs on every widget request (read, send, attachment download), not only when a chat
  starts, and uses the organization stored on the visitor's session. Changing the list takes
  effect immediately and is written to the audit log.

What this is, and is not: browsers always send `Origin` on cross-origin fetches and page scripts
cannot forge it, so the list stops other websites from driving your inbox through their
visitors. It does not stop someone calling the API directly from a script (no `Origin` header,
or a forged one). That is why the widget API is also rate limited per IP and per widget key, and
why a cap on new visitor sessions per key per hour exists.

## Rate limits on widget endpoints

All limits are Redis token buckets and return `429` with a `Retry-After` header. Defaults, all
configurable through environment variables (see `.env.example`):

| Limit | Default |
| --- | --- |
| Reads per client IP | 120 per minute, burst 60 |
| Writes per client IP | 30 per minute, burst 15 |
| Requests per widget key | 600 per minute, burst 300 |
| New visitor sessions per widget key | 30 per hour |

The client IP is the right-most `X-Forwarded-For` entry, which the bundled Caddy gateway sets.
If you put another proxy in front, make sure it overwrites that header.
