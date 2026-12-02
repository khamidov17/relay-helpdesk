CREATE TYPE member_role AS ENUM ('owner','agent','viewer');
CREATE TYPE plan_name AS ENUM ('free','pro');
CREATE TYPE ticket_channel AS ENUM ('email','chat');
CREATE TYPE ticket_status AS ENUM ('open','pending','closed');
CREATE TYPE urgency_level AS ENUM ('low','normal','high','urgent');
CREATE TYPE author_type AS ENUM ('customer','agent');
CREATE TYPE job_kind AS ENUM ('triage','deliver');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL CHECK (email = lower(email)),
  name text NOT NULL, password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, slug text NOT NULL UNIQUE,
  widget_key uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(), plan plan_name NOT NULL DEFAULT 'free',
  stripe_customer_id text UNIQUE, stripe_subscription_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE memberships (
  org_id uuid NOT NULL REFERENCES organizations ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  role member_role NOT NULL DEFAULT 'agent', created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,user_id)
);
CREATE INDEX memberships_user_idx ON memberships(user_id);
CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organizations ON DELETE CASCADE,
  email text NOT NULL, role member_role NOT NULL, token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL, accepted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organizations ON DELETE CASCADE,
  subject text NOT NULL, customer_name text NOT NULL, customer_email text NOT NULL,
  channel ticket_channel NOT NULL, status ticket_status NOT NULL DEFAULT 'open', assignee_id uuid,
  category text, urgency urgency_level NOT NULL DEFAULT 'normal', language text, draft text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz(3) NOT NULL DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple',subject || ' ' || customer_name || ' ' || customer_email)) STORED,
  UNIQUE(org_id,id), FOREIGN KEY(org_id,assignee_id) REFERENCES memberships(org_id,user_id)
);
CREATE INDEX tickets_org_updated_idx ON tickets(org_id,updated_at DESC,id DESC);
CREATE INDEX tickets_org_status_updated_idx ON tickets(org_id,status,updated_at DESC,id DESC);
CREATE INDEX tickets_org_assignee_updated_idx ON tickets(org_id,assignee_id,updated_at DESC,id DESC);
CREATE INDEX tickets_org_created_idx ON tickets(org_id,created_at);
CREATE INDEX tickets_org_email_updated_idx ON tickets(org_id,lower(customer_email),updated_at DESC,id DESC);
CREATE INDEX tickets_search_idx ON tickets USING gin(search_vector);
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, ticket_id uuid NOT NULL,
  author_type author_type NOT NULL, author_id uuid, author_name text NOT NULL, body text NOT NULL, external_id text,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(org_id,id), UNIQUE(org_id,external_id),
  UNIQUE(org_id,ticket_id,id), FOREIGN KEY(org_id,ticket_id) REFERENCES tickets(org_id,id) ON DELETE CASCADE,
  FOREIGN KEY(org_id,author_id) REFERENCES memberships(org_id,user_id)
);
CREATE INDEX messages_thread_idx ON messages(org_id,ticket_id,created_at,id);
CREATE TABLE attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, message_id uuid NOT NULL,
  object_key text UNIQUE NOT NULL, filename text NOT NULL, content_type text NOT NULL, size integer NOT NULL CHECK (size>=0),
  FOREIGN KEY(org_id,message_id) REFERENCES messages(org_id,id) ON DELETE CASCADE
);
CREATE INDEX attachments_message_idx ON attachments(org_id,message_id);
CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organizations ON DELETE CASCADE,
  actor_id uuid REFERENCES users, action text NOT NULL, target_id uuid, details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_org_time_idx ON audit_logs(org_id,created_at DESC,id DESC);
CREATE TABLE stripe_events(event_id text PRIMARY KEY, processed_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE channel_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, ticket_id uuid NOT NULL, message_id uuid NOT NULL,
  kind job_kind NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  UNIQUE(kind,message_id), FOREIGN KEY(org_id,ticket_id,message_id) REFERENCES messages(org_id,ticket_id,id) ON DELETE CASCADE
);
CREATE INDEX jobs_unfinished_idx ON channel_jobs(created_at) WHERE finished_at IS NULL;
CREATE TABLE widget_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, ticket_id uuid NOT NULL,
  token_hash text UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(org_id,ticket_id) REFERENCES tickets(org_id,id) ON DELETE CASCADE
);
