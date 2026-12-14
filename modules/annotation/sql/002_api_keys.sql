-- API keys for /mcp (role mcp) and POST /api/v1/reconcile (role ci).
-- The full secret is shown once at creation. Only its SHA-256 hash is stored.

CREATE TABLE IF NOT EXISTS annotation.api_keys (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  prefix text NOT NULL UNIQUE CHECK (prefix ~ '^bks_[A-Za-z0-9_-]{8}$'),
  key_hash bytea NOT NULL CHECK (octet_length(key_hash) = 32),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  role text NOT NULL CHECK (role IN ('mcp', 'ci')),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
