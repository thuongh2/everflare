export default async connection => {
  await connection.query(`
  CREATE TABLE customer_identity (
    provider VARCHAR(20) NOT NULL, subject VARCHAR(255) NOT NULL,
    customer_id INT NOT NULL REFERENCES customer ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, subject), UNIQUE (provider, customer_id)
  );
  COMMENT ON TABLE customer_identity IS 'Google and Facebook accounts that may sign in as a customer. subject is the id the provider gives, never an email.';`);
};
