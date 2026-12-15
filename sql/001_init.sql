-- Annotation schema. The events table is append-only (SPEC §4.2).
-- The CHECK on type includes recategorized: the snippet in SPEC §4.2 omitted it,
-- while §4.3 and the JSON Schema both define the type. See SPEC §18.

CREATE SCHEMA IF NOT EXISTS annotation;

CREATE TABLE IF NOT EXISTS annotation.repos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner text NOT NULL,
  name text NOT NULL,
  default_branch text NOT NULL DEFAULT 'main',
  UNIQUE (owner, name)
);

CREATE TABLE IF NOT EXISTS annotation.events (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id text NOT NULL UNIQUE CHECK (event_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  annotation_id text NOT NULL CHECK (annotation_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  repo_id bigint NOT NULL REFERENCES annotation.repos(id),
  book text NOT NULL,
  payload jsonb NOT NULL,
  type text GENERATED ALWAYS AS (payload->>'type') STORED,
  actor_kind text GENERATED ALWAYS AS (payload->'actor'->>'kind') STORED,
  actor_id text GENERATED ALWAYS AS (payload->'actor'->>'id') STORED,
  on_behalf_of text GENERATED ALWAYS AS (payload->'on_behalf_of'->>'id') STORED,
  principal text,
  dedupe_key text UNIQUE,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (payload->>'event_id' = event_id),
  CHECK (payload->>'annotation_id' = annotation_id),
  CHECK (type IN ('created','commented','reanchored','status_changed','resolved','reopened','triaged','recategorized')),
  CHECK (coalesce(payload->>'resolved_in_sha','') <> 'pending')
);

CREATE INDEX IF NOT EXISTS events_annotation_idx ON annotation.events (annotation_id, seq);
CREATE INDEX IF NOT EXISTS events_book_type_idx ON annotation.events (repo_id, book, type, seq);

CREATE OR REPLACE FUNCTION annotation.events_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'events is append-only';
END $$;

DROP TRIGGER IF EXISTS events_no_update ON annotation.events;
CREATE TRIGGER events_no_update BEFORE UPDATE OR DELETE ON annotation.events
  FOR EACH ROW EXECUTE FUNCTION annotation.events_immutable();

DROP TRIGGER IF EXISTS events_no_truncate ON annotation.events;
CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON annotation.events
  FOR EACH STATEMENT EXECUTE FUNCTION annotation.events_immutable();

CREATE TABLE IF NOT EXISTS annotation.annotations (
  annotation_id text PRIMARY KEY,
  repo_id bigint NOT NULL REFERENCES annotation.repos(id),
  book text NOT NULL,
  scope text NOT NULL,
  source text,
  lang text NOT NULL DEFAULT 'fr',
  status text NOT NULL,
  anchor_state text NOT NULL,
  triage text NOT NULL,
  anchor_method text,
  anchor_score double precision,
  surrounding text,
  target jsonb,
  targets jsonb,
  base_sha text,
  category text NOT NULL,
  action text NOT NULL,
  severity text NOT NULL,
  body text NOT NULL,
  acceptance_criteria text,
  suggested_text text,
  style_rule text,
  tags jsonb,
  resolution jsonb,
  supersedes text,
  created_at timestamptz NOT NULL,
  created_by jsonb NOT NULL,
  last_seq bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS annotations_filter_idx ON annotation.annotations (repo_id, book, status, triage);

CREATE TABLE IF NOT EXISTS annotation.repo_state (
  repo_id bigint PRIMARY KEY REFERENCES annotation.repos(id),
  processed_sha text,
  last_seen_tip text,
  last_reconciled_at timestamptz,
  last_error text,
  category_alert jsonb
);

CREATE TABLE IF NOT EXISTS annotation.jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_key text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  payload jsonb NOT NULL DEFAULT '{}',
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  lease_until timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS jobs_active_key ON annotation.jobs (job_key) WHERE status IN ('queued', 'running');

CREATE TABLE IF NOT EXISTS annotation.batches (
  batch_id text PRIMARY KEY,
  repo_id bigint NOT NULL REFERENCES annotation.repos(id),
  book text,
  source text,
  annotation_ids text[] NOT NULL,
  state text NOT NULL,
  principal text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS annotation.merged_pull_requests (
  repo_id bigint NOT NULL REFERENCES annotation.repos(id),
  pr integer NOT NULL,
  pr_url text,
  merge_sha text NOT NULL,
  merged_by text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo_id, pr)
);

CREATE TABLE IF NOT EXISTS annotation.notices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  repo_id bigint NOT NULL REFERENCES annotation.repos(id),
  kind text NOT NULL,
  severity text NOT NULL,
  body text NOT NULL,
  sha text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS annotation.schema_migrations (
  id text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
