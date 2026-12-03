# Relay Helpdesk

Relay gives each company a shared inbox for customer email and website chat. Agents can see who is typing, assign a conversation, attach a file, edit a suggested reply and send it to the customer. The MIT-licensed application runs on Docker Compose and uses standard PostgreSQL, Redis, SMTP and S3 interfaces.

[Try the browser demo](https://relay-helpdesk-demo.vercel.app) to explore the inbox with sample conversations saved in your browser. For real sign-in, shared state, mail delivery and background jobs, launch the full stack below.

## Launch the demo

Install Docker with Compose v2 and OpenSSL. In a checkout run:

```sh
sh scripts/setup.sh
```

Open **http://localhost:3000** and choose **Open demo inbox**. The seeded agent is `demo@relay.example` with password `Relay-demo-2026!`. Sign up with a fresh email to create your own workspace and try owner features. The script generates local credentials, starts the services, applies migrations and seeds 48 conversations. Repeating it preserves existing data.

A GitHub Codespace can run the same setup using the included dev container. Once setup finishes, open forwarded port 3000. The forwarded address belongs to that Codespace and runs while it is active. Codespaces usage follows your GitHub plan.

## Try an actual conversation

1. As a workspace owner, open **Team**. Copy the widget script into an HTML page served by a website. The public widget key routes new chats to your company. Each visitor gets a separate secret for reading or continuing their own conversation.
2. Send a chat from that page and open the ticket in the team inbox. Edit the draft, attach a small file and reply. The visitor can read the answer in the widget.
3. For the seeded workspace, send a message to its local SMTP receiver using the following command. Mailpit at **http://localhost:8025** captures the agent’s outgoing email.
4. Open **Team** to generate an invitation link. Have another browser profile accept it with the invited email. Open the same ticket in both profiles to see typing and assignment changes. Choose **Audit** for the workspace history.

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

## Architecture

```mermaid
flowchart TD
    Agent["Agent browser"] --> Gateway["HTTP and WebSocket gateway"]
    Visitor["Customer widget"] --> Gateway
    Gateway --> Web["Next.js and Auth.js"]
    Gateway --> Live["WebSocket service"]
    Web --> DB["PostgreSQL"]
    CustomerEmail["Inbound SMTP"] --> Worker["SMTP receiver and BullMQ worker"]
    Worker --> Queue["Redis queues and pub/sub"]
    Queue --> Live
    Web --> Queue
    Worker --> DB
    Web --> Objects["Private S3 objects"]
    Worker --> Objects
    Worker --> Mail["SMTP delivery"]
    Worker --> AI["Optional OpenAI API"]
    Stripe["Stripe test webhooks"] --> Web
```

## Decisions

| Choice                                   | Reason                                                                                                                                                                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth.js with database-backed memberships | Each request resolves the user's current role in the selected workspace. A role change takes effect without issuing a new account.                                                                                                 |
| PostgreSQL and Drizzle                   | Composite foreign keys bind related rows to a company. Transactional writes keep messages, audit events and pending work consistent. Org-scoped queries restrict reads.                                                            |
| Indexed keyset pagination                | A cursor contains the full update timestamp and ticket ID. Matching indexes let deep pages resume from that position. A full-text index supports keyword search and a separate index supports exact customer email.                |
| BullMQ and a PostgreSQL outbox           | Sending email and requesting model output can be retried away from the web request. SMTP delivery is at least once. A crash after the mail provider accepts a message can cause a duplicate delivery.                              |
| Redis pub/sub and WebSockets             | A live client receives a short-lived token for its workspace. Events prompt scoped HTTP refetches. The database remains the source of truth after a disconnect.                                                                    |
| S3-compatible storage                    | Attachment bytes stay out of ticket rows. Authorized downloads stream through the application. Compose uses MinIO.                                                                                                                 |
| Optional model integration               | With an OpenAI key, the worker sends ticket text to the configured model and validates its response. Without a key the demo uses deterministic categories, language detection and reply templates. The agent chooses what to send. |
| Stripe test mode                         | A verified subscription webhook reconciles the organization's entitlement. Ticket creation and seat reservation check limits inside transactions under an organization lock.                                                       |

## Configuration and hosting

Use one Compose host or deploy the same image as three processes. The web process runs `npm start`, the worker runs `npm run worker` and the live service runs `npm run live`. Run `npm run db:migrate` once before starting them. Supply the same database URL, Redis URL and authentication secret to services using them.

| Setting                                                                             | Purpose                                                                                                          |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `APP_URL`, `AUTH_URL`                                                               | Set both to the canonical external origin, including https on a public host.                                     |
| `AUTH_SECRET`                                                                       | Shared secret used by web and worker processes. Generate it separately per installation.                         |
| `DATABASE_URL`, `REDIS_URL`                                                         | Connection strings for split deployments. Compose provides these internally.                                     |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Private S3-compatible bucket and application credentials.                                                        |
| `INBOUND_EMAIL_DOMAIN`, `SMTP_URL`, `MAIL_FROM`                                     | Set your receiving domain, outbound SMTP relay and verified sender.                                              |
| `OPENAI_API_KEY`, `OPENAI_MODEL`                                                    | Enable model-backed categorization, urgency, language and draft generation.                                      |
| `DEMO_LOGIN_ENABLED`                                                                | Set to false on a real installation. Initialize real installations with migrations alone and omit the demo seed. |

**Single VM.** Use persistent volumes for PostgreSQL, Redis and object storage. Terminate public HTTPS at a reverse proxy forwarding to `127.0.0.1:3000`, including WebSocket upgrades on `/live`. Deliver incoming email from your inbound mail gateway to the private SMTP listener on port 2525. Default Compose bindings keep the database, objects, SMTP listener and Mailpit off public interfaces.

**Container platforms and managed services.** Run the three processes separately, route `/live` to the WebSocket service, and direct other web traffic to Next.js. Substitute managed PostgreSQL, Redis and a private bucket through the environment. Enable an always-running worker and use an ingress that supports your mail gateway's TCP forwarding. On a serverless web platform host the worker and WebSocket process separately. The sample uses a local test mailbox. Public email requires domain routing and a verified relay.

## Billing

The Free plan allows 3 seats and 100 incoming tickets per UTC calendar month. Pro allows 25 seats and 10,000 tickets. Active invitations reserve seats. Configure a recurring Stripe test price, enable the test customer portal, and set `STRIPE_SECRET_KEY`, `STRIPE_PRO_PRICE_ID` and `STRIPE_WEBHOOK_SECRET`. For local webhook forwarding:

```sh
stripe listen --events customer.subscription.created,customer.subscription.updated,customer.subscription.deleted --forward-to localhost:3000/api/billing/webhook
```

Use the endpoint signing secret printed by Stripe, then recreate the web service after updating its environment. Only workspace owners can start checkout and open the portal.

## Verification

With Node 22 and the demo running, install dependencies in the checkout. The test users below belong in a disposable installation.

```sh
npm install
npm run typecheck
docker compose exec -T -e RELAY_TEST_DATABASE=1 web npm test
docker compose exec -T -e SEED_TEST_USERS=1 web npm run db:seed
npx playwright install chromium
npm run test:e2e
docker compose exec -T -e SEED_TICKETS=100000 web npm run db:seed
docker compose exec -T web npm run benchmark
```

The PR workflow builds the app, starts Compose, exercises Chromium flows, and records query plans. Browser cases cover roles, isolation, two-agent updates, invites, widget replies, email threading, attachment round trips, and search pagination. Automated checks use the local triage provider and Mailpit. External Stripe checkout and a real model request require separate credentials.

A warm-cache run on PostgreSQL 17.5 via PGlite seeded **100,000 tickets and 100,000 messages** and repeated the seed without duplicating rows. The following figures are database execution times for that single run. Native PostgreSQL plans can be collected with the benchmark above.

| Operation                         | Database time |
| --------------------------------- | ------------: |
| First inbox page, 30 tickets      |      0.355 ms |
| Page after row 75,001, 30 tickets |      0.141 ms |
| Exact customer email, one match   |      0.041 ms |
| Common keyword, 30 results        |      0.149 ms |

See [the recorded query plans](scripts/benchmark-sample.txt).
