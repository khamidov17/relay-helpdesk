-- Full-text search over message bodies. Added as a new migration so 001 stays immutable.
ALTER TABLE messages
  ADD COLUMN search_vector tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', body)) STORED;
CREATE INDEX messages_search_idx ON messages USING gin(search_vector);
-- Lets the planner find a ticket's messages without scanning the org.
CREATE INDEX messages_org_ticket_idx ON messages(org_id, ticket_id);
