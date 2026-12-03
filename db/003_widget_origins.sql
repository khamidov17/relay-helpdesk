-- Optional per-organization allow-list of origins that may use the chat widget.
-- An empty list means "any origin" (the default).
ALTER TABLE organizations
  ADD COLUMN widget_allowed_origins text[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(widget_allowed_origins) <= 20);
