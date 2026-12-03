-- Composite GIN indexes: org_id first, then the text vector, so a search inside one organization
-- does not have to walk the postings of every other tenant. btree_gin is a bundled contrib
-- extension (trusted from PostgreSQL 13, so no superuser is needed on most managed hosts).
CREATE EXTENSION IF NOT EXISTS btree_gin;
CREATE INDEX messages_org_search_idx ON messages USING gin(org_id, search_vector);
CREATE INDEX tickets_org_search_idx ON tickets USING gin(org_id, search_vector);
-- Superseded by the composite indexes above.
DROP INDEX IF EXISTS messages_search_idx;
DROP INDEX IF EXISTS tickets_search_idx;
