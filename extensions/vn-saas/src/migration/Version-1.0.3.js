export default async connection => {
  await connection.query(`
  CREATE TABLE ai_conversation (
    conversation_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    kind VARCHAR(10) NOT NULL CHECK (kind IN ('admin','shop')),
    admin_user_id INT, owner VARCHAR(64), customer_id INT,
    title VARCHAR(120) NOT NULL DEFAULT '',
    messages JSONB NOT NULL DEFAULT '[]', pending JSONB NOT NULL DEFAULT '[]',
    busy_until TIMESTAMPTZ NOT NULL DEFAULT '-infinity',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX ON ai_conversation (admin_user_id, updated_at DESC) WHERE kind = 'admin';
  CREATE INDEX ON ai_conversation (kind, updated_at);
  CREATE TABLE ai_usage (
    day DATE NOT NULL, kind VARCHAR(10) NOT NULL, messages INT NOT NULL DEFAULT 0,
    tokens BIGINT NOT NULL DEFAULT 0, cost NUMERIC(14,6) NOT NULL DEFAULT 0, PRIMARY KEY (day, kind)
  );
  `);
};
