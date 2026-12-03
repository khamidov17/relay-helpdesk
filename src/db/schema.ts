import { sql } from 'drizzle-orm'
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  timestamp,
  jsonb,
  primaryKey,
  customType,
} from 'drizzle-orm/pg-core'

const pk = () => uuid('id').defaultRandom().primaryKey()
const date = (name: string) => timestamp(name, { withTimezone: true })
const created = () => date('created_at').defaultNow().notNull()
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' })
export const memberRole = pgEnum('member_role', ['owner', 'agent', 'viewer'])
export const planName = pgEnum('plan_name', ['free', 'pro'])
export const ticketChannel = pgEnum('ticket_channel', ['email', 'chat'])
export const ticketStatus = pgEnum('ticket_status', ['open', 'pending', 'closed'])
export const urgencyLevel = pgEnum('urgency_level', ['low', 'normal', 'high', 'urgent'])
export const authorType = pgEnum('author_type', ['customer', 'agent'])
export const jobKind = pgEnum('job_kind', ['triage', 'deliver'])

export const users = pgTable('users', {
  id: pk(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: created(),
})
export const organizations = pgTable('organizations', {
  id: pk(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  widgetKey: uuid('widget_key').defaultRandom().notNull().unique(),
  plan: planName('plan').default('free').notNull(),
  widgetAllowedOrigins: text('widget_allowed_origins')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  stripeCustomerId: text('stripe_customer_id').unique(),
  stripeSubscriptionId: text('stripe_subscription_id').unique(),
  createdAt: created(),
})
const orgRef = () =>
  uuid('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' })
export const memberships = pgTable(
  'memberships',
  {
    orgId: orgRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: memberRole('role').default('agent').notNull(),
    createdAt: created(),
  },
  (table) => [primaryKey({ columns: [table.orgId, table.userId] })],
)
export const invitations = pgTable('invitations', {
  id: pk(),
  orgId: orgRef(),
  email: text('email').notNull(),
  role: memberRole('role').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: date('expires_at').notNull(),
  acceptedAt: date('accepted_at'),
  createdAt: created(),
})
export const tickets = pgTable('tickets', {
  id: pk(),
  orgId: orgRef(),
  subject: text('subject').notNull(),
  customerName: text('customer_name').notNull(),
  customerEmail: text('customer_email').notNull(),
  channel: ticketChannel('channel').notNull(),
  status: ticketStatus('status').default('open').notNull(),
  assigneeId: uuid('assignee_id'),
  category: text('category'),
  urgency: urgencyLevel('urgency').default('normal').notNull(),
  language: text('language'),
  draft: text('draft'),
  triageSource: text('triage_source'),
  triageNote: text('triage_note'),
  createdAt: created(),
  updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }).defaultNow().notNull(),
  searchVector: tsvector('search_vector').generatedAlwaysAs(
    sql`to_tsvector('simple', subject || ' ' || customer_name || ' ' || customer_email)`,
  ),
})
export const messages = pgTable('messages', {
  id: pk(),
  orgId: uuid('org_id').notNull(),
  ticketId: uuid('ticket_id').notNull(),
  authorType: authorType('author_type').notNull(),
  authorId: uuid('author_id'),
  authorName: text('author_name').notNull(),
  body: text('body').notNull(),
  externalId: text('external_id'),
  authResult: jsonb('auth_result'),
  searchVector: tsvector('search_vector').generatedAlwaysAs(sql`to_tsvector('simple', body)`),
  createdAt: created(),
})
export const attachments = pgTable('attachments', {
  id: pk(),
  orgId: uuid('org_id').notNull(),
  messageId: uuid('message_id').notNull(),
  objectKey: text('object_key').notNull().unique(),
  filename: text('filename').notNull(),
  contentType: text('content_type').notNull(),
  size: integer('size').notNull(),
})
export const auditLogs = pgTable('audit_logs', {
  id: pk(),
  orgId: orgRef(),
  actorId: uuid('actor_id').references(() => users.id),
  action: text('action').notNull(),
  targetId: uuid('target_id'),
  details: jsonb('details').notNull().default({}),
  createdAt: created(),
})
export const stripeEvents = pgTable('stripe_events', {
  eventId: text('event_id').primaryKey(),
  processedAt: date('processed_at').defaultNow().notNull(),
})
export const channelJobs = pgTable('channel_jobs', {
  id: pk(),
  orgId: uuid('org_id').notNull(),
  ticketId: uuid('ticket_id').notNull(),
  messageId: uuid('message_id').notNull(),
  kind: jobKind('kind').notNull(),
  createdAt: created(),
  finishedAt: date('finished_at'),
  failedAt: date('failed_at'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
})
export const widgetSessions = pgTable('widget_sessions', {
  id: pk(),
  orgId: uuid('org_id').notNull(),
  ticketId: uuid('ticket_id').notNull(),
  tokenHash: text('token_hash').unique().notNull(),
  createdAt: created(),
})
