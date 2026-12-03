# Deploying the real stack

The hosted demo linked from the README is a **browser-only sandbox**: the same inbox component
running against fixtures saved in `localStorage`. There is no server, database, queue, email or
Stripe behind it. To run the real product you need the stack below.

| Process | Command | Needs |
| --- | --- | --- |
| web | `npm start` (port 3000) | Postgres, Redis, S3 |
| worker (BullMQ + inbound SMTP on 2525) | `npm run worker` | Postgres, Redis, S3, outbound SMTP |
| live (WebSocket on 3001) | `npm run live` | Redis, `AUTH_SECRET` |
| migrate (run once per release) | `npm run db:migrate` | Postgres |

Status: the Compose path below is what CI exercises. The Fly.io and Render notes were not
deployed by the author for this repository; treat them as a starting point.

## Option 1: one VPS with Docker Compose (tested path)

1. Provision a Linux VM with Docker Compose v2 and a DNS A record, for example
   `support.example.com`, pointing at it.
2. `git clone https://github.com/khamidov17/relay-helpdesk && cd relay-helpdesk && sh scripts/setup.sh`
   generates `.env` with random secrets. Edit `.env`:
   - `APP_URL` and `AUTH_URL` to `https://support.example.com`
   - `INBOUND_EMAIL_DOMAIN` to your mail domain, `SMTP_URL` and `MAIL_FROM` to a real relay
   - `DEMO_LOGIN_ENABLED=false`
3. Replace `deploy/Caddyfile` with a site block so Caddy terminates TLS (it obtains certificates
   automatically) and publish ports 80 and 443 in `compose.yaml` instead of
   `127.0.0.1:3000`:

   ```caddyfile
   support.example.com {
     handle /live { reverse_proxy live:3001 }
     handle { reverse_proxy web:3000 }
   }
   ```
4. Skip the demo seed on a real installation: run `docker compose build`, then
   `docker compose up -d --wait` (migrations run automatically through the `migrate` service).
5. Point an MX record for your inbound mail domain at the host, forward port 25 to the worker's
   2525, and keep 5432, 6379 and 8025 closed.
6. Back up the `db` and `objects` volumes. Redis holds only queues and rate-limit state.

## Option 2: Fly.io (untested notes)

- Create one app from the Dockerfile with three process groups (`web`, `worker`, `live`) in
  `fly.toml`, each with the `[processes]` command above, and a release command
  `npm run db:migrate`.
- Use Fly Postgres or any managed Postgres 16 for `DATABASE_URL`, Upstash or Fly Redis for
  `REDIS_URL` (the limiter and BullMQ need a persistent Redis with `noeviction`), and Tigris or
  any S3-compatible bucket for the `S3_*` variables.
- Route `/live` to the `live` process with a path-based service, and expose TCP 25 to the worker
  if you want to receive mail directly. Many teams instead point an inbound mail provider's
  webhook or forwarding at an SMTP relay they control.

## Option 3: Render (untested notes)

- One Web Service (Docker, start command `npm start`), one Background Worker
  (`npm run worker`), and one more Web Service for `npm run live`, plus Render Postgres and Render
  Key Value. Render does not expose inbound SMTP, so the worker's mail listener is only useful
  behind a TCP-capable host; use a forwarding service or the VPS option for email.
- Run `npm run db:migrate` as a pre-deploy command.

## What the owner must supply

A domain, TLS (Caddy handles it), an outbound SMTP provider with a verified sender, a mail route
for inbound mail, and optionally Stripe test keys and an LLM API key. None are required to try
the stack locally with Docker Compose.
