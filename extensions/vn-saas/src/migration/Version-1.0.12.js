export default async connection => {
  await connection.query(`
  CREATE TABLE vn_api_key (
    key_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    name VARCHAR(100) NOT NULL, scopes TEXT[] NOT NULL,
    key_hash CHAR(64) NOT NULL UNIQUE, hint VARCHAR(8) NOT NULL, created_by VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_used_at TIMESTAMPTZ, expires_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ
  );
  COMMENT ON TABLE vn_api_key IS 'Lets the software of a partner call /api/v1 with only the rights in scopes. Not tied to an admin account.';
  CREATE TABLE vn_api_call (
    call_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    key_id INT NOT NULL REFERENCES vn_api_key ON DELETE CASCADE,
    method VARCHAR(6) NOT NULL, path VARCHAR(300) NOT NULL, status SMALLINT NOT NULL, code VARCHAR(60), ip VARCHAR(64),
    at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX ON vn_api_call (at);
  COMMENT ON TABLE vn_api_call IS 'Every change and every refused call. Reads that went well only move last_used_at.';`);
};
