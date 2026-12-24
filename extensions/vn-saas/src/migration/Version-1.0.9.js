/**
 * Vietnamese law support: proof of consent, published policies, sign-in log, requests with deadlines, incidents,
 * declarations to authorities, and a log of advertising emails. Which rule each part serves is in README.md.
 */
export default async connection => {
  await connection.query(`
  ALTER TABLE vn_consent ALTER COLUMN customer_id DROP NOT NULL,
    ADD COLUMN email VARCHAR(255), ADD COLUMN cart_id VARCHAR(50), ADD COLUMN visitor VARCHAR(50),
    ADD COLUMN source VARCHAR(30) NOT NULL DEFAULT 'account', ADD COLUMN ip VARCHAR(64), ADD COLUMN user_agent VARCHAR(400);
  CREATE INDEX ON vn_consent (lower(email), purpose, consent_id DESC);
  CREATE INDEX ON vn_consent (cart_id) WHERE cart_id IS NOT NULL;

  CREATE TABLE vn_policy_draft (slug VARCHAR(40) PRIMARY KEY, title VARCHAR(200) NOT NULL, body TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
  -- A published text is never changed: a consent names the version that was on screen.
  CREATE TABLE vn_policy (
    policy_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, slug VARCHAR(40) NOT NULL, version INT NOT NULL,
    title VARCHAR(200) NOT NULL, body TEXT NOT NULL, published_by VARCHAR(255), published_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (slug, version)
  );
  CREATE FUNCTION vn_policy_fixed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'vn_policy is append-only'; END $$;
  CREATE TRIGGER vn_policy_no_change BEFORE UPDATE OR DELETE ON vn_policy FOR EACH ROW EXECUTE FUNCTION vn_policy_fixed();

  CREATE TABLE vn_login_log (
    login_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, kind VARCHAR(10) NOT NULL CHECK (kind IN ('customer','admin')),
    account_id INT, email VARCHAR(255), event VARCHAR(10) NOT NULL CHECK (event IN ('login','logout','failed','register')),
    method VARCHAR(20) NOT NULL DEFAULT 'password', ip VARCHAR(64), port INT, user_agent VARCHAR(400), at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX ON vn_login_log (at); CREATE INDEX ON vn_login_log (lower(email), login_id DESC); CREATE INDEX ON vn_login_log (ip, at);
  -- Entries cannot be edited, nor removed before 12 months.
  CREATE FUNCTION vn_login_log_fixed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF TG_OP = 'DELETE' AND OLD.at < now() - interval '12 months' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'vn_login_log entries are kept for 12 months and cannot be changed'; END $$;
  CREATE TRIGGER vn_login_log_no_change BEFORE UPDATE OR DELETE ON vn_login_log FOR EACH ROW EXECUTE FUNCTION vn_login_log_fixed();
  ALTER TABLE vn_admin_audit ADD COLUMN ip VARCHAR(64);

  CREATE TABLE vn_request (
    request_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE, code VARCHAR(20) NOT NULL UNIQUE,
    kind VARCHAR(20) NOT NULL, name VARCHAR(150) NOT NULL, email VARCHAR(255) NOT NULL, phone VARCHAR(30), order_number VARCHAR(50), body TEXT NOT NULL,
    customer_id INT, ip VARCHAR(64), status VARCHAR(10) NOT NULL DEFAULT 'new' CHECK (status IN ('new','working','done','refused')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), reply_due TIMESTAMPTZ NOT NULL, due TIMESTAMPTZ NOT NULL,
    replied_at TIMESTAMPTZ, extended_why TEXT, closed_at TIMESTAMPTZ, answer TEXT, handled_by VARCHAR(255), reminded_at TIMESTAMPTZ
  );
  CREATE INDEX ON vn_request (status, due); CREATE INDEX ON vn_request (ip, created_at); CREATE INDEX ON vn_request (customer_id);

  CREATE TABLE vn_incident (
    incident_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    title VARCHAR(200) NOT NULL, found_at TIMESTAMPTZ NOT NULL, data JSONB NOT NULL, reported_at TIMESTAMPTZ, report_ref VARCHAR(200),
    told_at TIMESTAMPTZ, closed_at TIMESTAMPTZ, created_by VARCHAR(255), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), reminded_at TIMESTAMPTZ
  );
  CREATE TABLE vn_duty (duty VARCHAR(30) PRIMARY KEY, status VARCHAR(10) NOT NULL CHECK (status IN ('todo','done','na')), done_on DATE, note VARCHAR(500), updated_by VARCHAR(255), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE TABLE vn_ad_mail (mail_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE, email VARCHAR(255) NOT NULL, customer_id INT, subject VARCHAR(255) NOT NULL, sent_at TIMESTAMPTZ NOT NULL DEFAULT now(), stopped_at TIMESTAMPTZ);
  CREATE INDEX ON vn_ad_mail (lower(email), sent_at);
  `);
};
