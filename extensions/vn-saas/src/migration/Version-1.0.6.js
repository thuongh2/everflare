export default async connection => {
  await connection.query(`
  CREATE TABLE mcp_connection (
    connection_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    admin_user_id INT NOT NULL REFERENCES admin_user ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    role VARCHAR(20) NOT NULL,
    kind VARCHAR(10) NOT NULL CHECK (kind IN ('key','oauth')),
    token_hash CHAR(64) UNIQUE, token_hint VARCHAR(8), grant_id VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_used_at TIMESTAMPTZ, expires_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ
  );
  COMMENT ON TABLE mcp_connection IS 'An outside AI (Claude, Codex) that may use the store as one admin user, with at most the role chosen here.';
  CREATE TABLE mcp_approval (
    approval_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    connection_id INT NOT NULL REFERENCES mcp_connection ON DELETE CASCADE,
    tool VARCHAR(60) NOT NULL, args JSONB NOT NULL, body TEXT NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','running','done','failed','declined')),
    result TEXT, answered_by VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), answered_at TIMESTAMPTZ
  );
  CREATE INDEX ON mcp_approval (created_at) WHERE status = 'waiting';
  CREATE TABLE mcp_call (
    call_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    connection_id INT NOT NULL REFERENCES mcp_connection ON DELETE CASCADE,
    approval_id INT REFERENCES mcp_approval ON DELETE SET NULL,
    tool VARCHAR(60) NOT NULL, outcome VARCHAR(10) NOT NULL, error VARCHAR(300), ms INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX ON mcp_call (created_at);
  -- What oidc-provider needs to remember: registered apps, sign-ins in progress, codes and tokens.
  CREATE TABLE mcp_oauth (
    model VARCHAR(40) NOT NULL, id VARCHAR(300) NOT NULL, payload JSONB NOT NULL,
    grant_id VARCHAR(100), uid VARCHAR(100), consumed_at TIMESTAMPTZ, expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (model, id)
  );
  CREATE INDEX ON mcp_oauth (grant_id); CREATE INDEX ON mcp_oauth (uid); CREATE INDEX ON mcp_oauth (expires_at);`);
};
