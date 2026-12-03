-- Which triage path produced the category/urgency/draft on a ticket.
ALTER TABLE tickets
  ADD COLUMN triage_source text CHECK (triage_source IN ('openai','anthropic','heuristic','heuristic_fallback')),
  ADD COLUMN triage_note text;

-- Background jobs that exhaust their retries are marked failed instead of being re-queued forever.
ALTER TABLE channel_jobs
  ADD COLUMN failed_at timestamptz,
  ADD COLUMN attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN last_error text;
CREATE INDEX jobs_pending_idx ON channel_jobs(created_at) WHERE finished_at IS NULL AND failed_at IS NULL;

-- SPF/DKIM/DMARC verdict recorded for inbound email.
ALTER TABLE messages ADD COLUMN auth_result jsonb;
