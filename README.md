# Relay Helpdesk

**A multi-tenant support inbox: customer email and website chat in one live, searchable queue, with optional AI triage and drafts. Next.js, TypeScript, PostgreSQL, Redis and a WebSocket service.**

[![CI](https://github.com/khamidov17/relay-helpdesk/actions/workflows/ci.yml/badge.svg)](https://github.com/khamidov17/relay-helpdesk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![Relay tour: search, open a ticket, insert the draft, reply](docs/relay-tour.gif)

| Shared inbox                                | Ticket with triage and draft                                        |
| ------------------------------------------- | ------------------------------------------------------------------- |
| ![Inbox](docs/screenshots/inbox.png)        | ![Ticket with an editable draft](docs/screenshots/ticket-draft.png) |
| **Chat widget on a customer site**          | **Billing (Stripe test mode)**                                      |
| ![Widget](docs/screenshots/widget-page.png) | ![Billing](docs/screenshots/billing.png)                            |

All screenshots and the GIF are real captures of the running Compose stack with the seeded demo data, recorded by Playwright (`npm run docs:capture`, run in CI by the manual "Capture README media" workflow). The draft shown is produced by the default heuristic, not an LLM.

## What it does

- **Email and chat in one inbox.** Inbound SMTP and an embeddable widget create tickets. Agents see who is typing, assign, attach files and reply; replies go out by email or into the widget.
- **Real multi-tenancy.** Every row belongs to an organization, enforced in queries and by composite foreign keys. Roles (owner, agent, viewer) are resolved from the database on each request.
- **AI is optional.** Triage (category, urgency, language, draft reply) works with **no AI at all**: the default is a deterministic heuristic. You can switch on OpenAI or Anthropic with `AI_PROVIDER`; if the model is slow or wrong, the heuristic result is used and the ticket records which path ran.
- **Search that reaches message bodies**, with keyset pagination, measured on a 100,000 ticket, 50 organization dataset (numbers below).
- **Billing** with Stripe in test mode, verified webhooks and plan limits enforced inside transactions.

## 30-second tour

```sh
sh scripts/setup.sh          # needs Docker Compose v2 and OpenSSL; builds, migrates, seeds 48 tickets
```

1. Open <http://localhost:3000> and click **Open demo inbox** (seeded agent `demo@relay.example`, password `Relay-demo-2026!`).
2. Pick a ticket, click **Insert draft**, edit, **Send reply**. Open a second browser profile as another user to see typing and assignment update live.
3. Search for a word that only appears inside a message body.
4. Send an email to the inbox and watch it arrive (Mailpit at <http://localhost:8025> shows the agent's outgoing mail):

   ```sh
   python3 - <<'PY'
   from email.message import EmailMessage
   from smtplib import SMTP
   msg = EmailMessage()
   msg["From"] = "Casey <casey@example.org>"
   msg["To"] = "northstar-studio@inbox.relay.local"
   msg["Subject"] = "I was charged twice for the same order"
   msg.set_content("Could you check invoice 108 for me?")
   with SMTP("localhost", 2525) as smtp:
       smtp.send_message(msg)
   PY
   ```

   The ticket will carry a **Sender not verified** flag, because a local test message has no SPF or DKIM.

5. Sign up with a fresh email to become an owner: open **Team** for the widget snippet and the origin allow-list, **Billing** for plans, **Audit** for history.

> **About the hosted demo.** [relay-helpdesk-demo.vercel.app](https://relay-helpdesk-demo.vercel.app) is a **browser-only sandbox**: the real inbox component running against sample data in `localStorage`. There is no server, database, queue, email or Stripe behind it. See [docs/deploy.md](docs/deploy.md) to run the real stack on a VPS (tested path) or on Fly.io / Render (notes).

## Architecture

```mermaid
flowchart TD
    Agent["Agent browser"] --> Gateway["Caddy gateway: HTTP and WebSocket"]
    Visitor["Customer site with widget.js"] --> Gateway
    Gateway --> Web["Next.js and Auth.js"]
    Gateway --> Live["WebSocket service"]
    Web --> DB[("PostgreSQL 16")]
    Web --> Redis[("Redis: queues, pub/sub, rate limits")]
    CustomerEmail["Inbound SMTP"] --> Worker["SMTP receiver and BullMQ worker"]
    Worker -->|"SPF / DKIM / DMARC"| Worker
    Worker --> Redis
    Redis --> Live
    Worker --> DB
    Web --> Objects[("S3-compatible storage: SeaweedFS")]
    Worker --> Objects
    Worker --> Mail["Outbound SMTP"]
    Worker -.->|"optional"| AI["OpenAI or Anthropic"]
    Stripe["Stripe test webhooks"] --> Web
```

## AI triage: optional, heuristic by default

`AI_PROVIDER` selects the path: `heuristic` (default), `openai` or `anthropic`. An API key alone does not turn AI on.

- **Heuristic**: regex rules for category and urgency, script and keyword language detection, and canned draft templates. No network, no cost, deterministic.
- **OpenAI / Anthropic**: the ticket text is sent to the provider, treated as untrusted input, and the answer is validated against a strict schema (Anthropic via a forced tool call). One retry on 429/5xx, 15 second timeout (`AI_TIMEOUT_MS`).
- **Fallback**: any failure, timeout or invalid output yields the heuristic result, and the ticket stores `triage_source` as `openai`, `anthropic`, `heuristic` or `heuristic_fallback`. The UI shows which one produced the triage chip.
- **Jobs**: background jobs that exhaust their retries are marked `failed_at` in `channel_jobs` and are no longer re-queued.
- **Agents stay in control**: a draft is only a suggestion in the reply box.

### Triage evaluation (heuristic baseline)

`npm run eval:triage` scores the heuristic on a labeled set of 62 hand-written tickets in [`eval/triage-set.jsonl`](eval/triage-set.jsonl) (add `-- --llm` with `AI_PROVIDER` and a key to score a model; add `-- --write` to regenerate [`reports/triage-eval.md`](reports/triage-eval.md)).

Heuristic, the default (no AI):

| Field    |      Accuracy |
| -------- | ------------: |
| category | 54.8% (34/62) |
| urgency  | 32.3% (20/62) |
| language | 74.2% (46/62) |

The set is small, labeled by the author and not independently annotated, and the heuristic was not tuned on it, so read it as a regression baseline. It shows the heuristic is weak on urgency and on languages beyond English, Spanish, Russian and Chinese. **No LLM result is committed**, because that needs an API key and I did not want to publish a number I could not reproduce from the repository.

## Search

Tickets are found by subject, customer name or email, **or by any message body**. Migration `002_message_search.sql` adds a generated `tsvector` on `messages` with a GIN index. The query is a semi-join over the two GIN-indexed branches, so a rare term costs time proportional to its matches rather than to the size of the organization.

### Measured performance

Measured on the real stack, not PGlite: **PostgreSQL 16.16 on aarch64-unknown-linux-musl** from Docker Compose, `50` organizations, **100,000 tickets and 133,333 messages** (`npm run db:seed:bench`, deterministic). Each case calls the application's own `listTickets` for one organization (2,000 tickets) 300 times after 30 warm-up runs, from the web container over the Compose network. Warm cache, Docker Desktop on a laptop (linux 6.12.54-linuxkit, 8 x unknown), one machine, one session: expect different absolute numbers elsewhere, and the p95/p99 columns are noisy.

| Case (page of 30)                          | Rows | p50 ms | p95 ms | p99 ms | Before composite index, p50 / p95 |
| ------------------------------------------ | ---: | -----: | -----: | -----: | --------------------------------: |
| First inbox page (30 tickets)              |   30 |   2.59 |   8.42 |  11.23 |                       2.14 / 9.89 |
| Deep inbox page (cursor at row 1,501)      |   30 |   2.54 |   8.69 |  11.94 |                       2.11 / 6.83 |
| Exact customer email                       |    1 |   1.84 |   8.07 |  14.84 |                        1.1 / 6.92 |
| Search: rare term in a message body        |    1 |   1.97 |   8.43 |  11.62 |                      6.04 / 13.02 |
| Search: rare term in a subject             |    1 |   1.68 |   6.02 |   8.88 |                      5.85 / 11.16 |
| Search: mid-frequency body term ("export") |   30 |   3.72 |   9.55 |   15.6 |                     10.96 / 20.28 |
| Search: frequent body term ("invoice")     |   30 |   5.26 |  18.18 |  36.12 |                      8.76 / 21.96 |
| Search: term that does not exist           |    0 |   2.11 |   6.96 |  11.61 |                      4.59 / 10.33 |

Method and findings:

- Rare, mid-frequency and frequent terms are planted at known rates (`scripts/seed-bench.ts` documents them). "Rare term" matches one ticket in the organization, found only through its message body.
- The first version of message search used a plain GIN index on `messages.search_vector` (migration 002). Its plans show it reading the postings of every tenant and filtering by organization afterwards (319 buffers to return 5 rows). Migration 005 replaces it with composite `btree_gin` indexes on `(org_id, search_vector)`; the last column is the same workload before that change, and rare-term search dropped from about 6 ms to about 2 ms at p50.
- For scale, the old ticket-only search (no message bodies) ran at roughly 1 ms p50 for the same terms as raw SQL; searching message bodies is a deliberate trade of a few milliseconds for finding the words customers actually wrote.
- The first inbox page, a deep keyset page and an exact email lookup are all 2 to 3 ms p50 here, with no sign of depth-related slowdown.
- Raw results: [`reports/search-benchmark.json`](reports/search-benchmark.json), query plans: [`reports/search-benchmark-plans.txt`](reports/search-benchmark-plans.txt), and the pre-index run: [`reports/search-benchmark-before-composite-index.json`](reports/search-benchmark-before-composite-index.json). In the pre-index file the "Exact customer email" case ran against an email from another organization and returned no row; that was a harness bug fixed before the final run.

## Security

Details and threat model: [docs/security.md](docs/security.md).

- **Rate limits.** Redis token buckets in one small library, atomic through a Lua script. Widget (per IP, per widget key, new sessions per key per hour), login (per IP, plus per-email lockout after repeated failures), sign-up, invitations, and inbound SMTP (per sender and per organization). HTTP returns `429` with `Retry-After`, SMTP returns `451`. The limiter fails open if Redis is down.
- **Widget origin allow-list.** Owners can restrict which websites may use their widget; enforced on every widget request. See [docs/widget.md](docs/widget.md). The widget key is public by design; the list stops other sites from using it from a browser, not a determined script.
- **Content Security Policy and headers.** CSP, `frame-ancestors 'none'`, `nosniff`, Referrer-Policy, Permissions-Policy and HSTS in production. Honest caveat: scripts still allow `'unsafe-inline'` for Next.js bootstrap code.
- **Tenant isolation.** `org_id` on every query, composite foreign keys, per-request role lookup, and a check that live typing events target a ticket of the sender's own organization. E2E tests cover cross-tenant access.
- **Webhook verification.** Stripe signatures are verified and events are deduplicated.
- **Email authenticity.** Inbound mail is checked for SPF, DKIM and DMARC with `mailauth`; the verdict is stored on the message and unauthenticated mail is flagged in the thread. Mail still creates a ticket.
- **Dependencies.** `npm audit --omit=dev --audit-level=high` runs in CI.

## Decisions

| Choice                                       | Reason                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Auth.js with database-backed memberships     | Each request resolves the user's current role in the selected workspace, so a role change applies immediately.                       |
| PostgreSQL and Drizzle                       | Composite foreign keys bind related rows to a company; transactional writes keep messages, audit events and pending work consistent. |
| Keyset pagination                            | A cursor holds the full update timestamp and ticket id, so deep pages resume from an index position instead of scanning.             |
| BullMQ plus a PostgreSQL outbox              | Sending email and calling a model happen away from the web request and can be retried. SMTP delivery is at least once.               |
| Redis pub/sub and WebSockets                 | Live events prompt scoped refetches; the database stays the source of truth after a disconnect.                                      |
| S3-compatible storage (SeaweedFS in Compose) | Attachment bytes stay out of ticket rows; downloads stream through the app after an authorization check.                             |
| Heuristic-first triage                       | The product works and is testable without any API key; AI is an upgrade with a safe fallback.                                        |
| Rate limits that fail open                   | A Redis outage should degrade protection, not the product.                                                                           |
| Stripe test mode                             | A verified subscription webhook reconciles entitlement; limits are checked inside transactions under an organization lock.           |

## Configuration

| Setting                                                                                                  | Purpose                                             |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `APP_URL`, `AUTH_URL`                                                                                    | Canonical external origin (https on a public host). |
| `AUTH_SECRET`                                                                                            | Shared secret for web, worker and live processes.   |
| `DATABASE_URL`, `REDIS_URL`                                                                              | Connection strings (Compose provides them).         |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`                      | Private S3-compatible bucket.                       |
| `INBOUND_EMAIL_DOMAIN`, `SMTP_URL`, `MAIL_FROM`                                                          | Receiving domain, outbound relay, verified sender.  |
| `AI_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `AI_TIMEOUT_MS` | Optional AI triage (default `heuristic`).           |
| `RATE_*`                                                                                                 | Tune rate limits; see `.env.example`.               |
| `DEMO_LOGIN_ENABLED`                                                                                     | Set `false` on a real installation.                 |

Deployment guide (VPS with Compose, Fly.io, Render): [docs/deploy.md](docs/deploy.md).

## Billing

Free allows 3 seats and 100 incoming tickets per UTC month; Pro allows 25 seats and 10,000. Active invitations reserve seats. Configure a recurring Stripe **test** price and set `STRIPE_SECRET_KEY`, `STRIPE_PRO_PRICE_ID`, `STRIPE_WEBHOOK_SECRET`. Local forwarding:

```sh
stripe listen --events customer.subscription.created,customer.subscription.updated,customer.subscription.deleted --forward-to localhost:3000/api/billing/webhook
```

## Verification

```sh
npm ci
npm run typecheck && npm run lint && npm run format:check
npm audit --omit=dev --audit-level=high
docker compose exec -T -e RELAY_TEST_DATABASE=1 web npm test        # unit and database tests
docker compose exec -T -e SEED_TEST_USERS=1 web npm run db:seed
npx playwright install chromium && npm run test:e2e                  # full browser suite against Compose
docker compose exec -T web npm run db:seed:bench && docker compose exec -T web npm run benchmark
```

CI runs all of it on every push and pull request. Browser cases cover roles, tenant isolation, two-agent live updates, invitations, widget round trips from a separate origin, the origin allow-list, 429 responses, login lockout, email threading, attachments, search pagination and CSP cleanliness.

## What I'd do next

- Nonce-based CSP so `'unsafe-inline'` can go.
- Run the LLM eval with a real key, grow the set to a few hundred tickets with a second annotator, and improve the heuristic's urgency and language coverage.
- ARC handling for forwarded mail, and DMARC aggregate reports.
- Per-organization limits tied to plan tier, and visible rate-limit metrics.
- Hosted real-stack demo (Fly.io or a VPS) with a read-only demo tenant.
- Move search to a dedicated ranking (`ts_rank`) with highlights, and consider `pg_trgm` for typo tolerance.

## About this repository's history

This project was developed privately and published as a single import, so the early history here does not reflect the actual development timeline.

## License

MIT, see [LICENSE](LICENSE).
