const ID = 'INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY';
const UUID = 'uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE';
const NOW = 'TIMESTAMPTZ NOT NULL DEFAULT now()';

export default async connection => {
  await connection.query(`
  CREATE TABLE saas_organization (
    organization_id ${ID}, ${UUID},
    name VARCHAR(200) NOT NULL,
    legal_name VARCHAR(400), tax_code VARCHAR(14), address VARCHAR(400), invoice_email VARCHAR(255),
    trial_used_at TIMESTAMPTZ,
    created_at ${NOW}
  );
  CREATE TABLE saas_organization_member (
    organization_id INT NOT NULL REFERENCES saas_organization ON DELETE CASCADE,
    customer_id INT NOT NULL REFERENCES customer(customer_id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL CHECK (role IN ('owner','admin','member')),
    created_at ${NOW},
    PRIMARY KEY (organization_id, customer_id)
  );
  CREATE INDEX ON saas_organization_member (customer_id);
  CREATE TABLE saas_organization_invite (
    invite_id ${ID}, ${UUID},
    organization_id INT NOT NULL REFERENCES saas_organization ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('admin','member')),
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at ${NOW},
    UNIQUE (organization_id, email)
  );
  CREATE TABLE saas_api_key (
    api_key_id ${ID}, ${UUID},
    organization_id INT NOT NULL REFERENCES saas_organization ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL, prefix VARCHAR(16) NOT NULL, key_hash CHAR(64) NOT NULL UNIQUE,
    created_at ${NOW}, revoked_at TIMESTAMPTZ
  );

  CREATE TABLE saas_plan (
    plan_id ${ID}, ${UUID},
    code VARCHAR(50) NOT NULL UNIQUE, name VARCHAR(200) NOT NULL,
    price BIGINT NOT NULL CHECK (price >= 0),
    billing_interval VARCHAR(10) NOT NULL CHECK (billing_interval IN ('month','year')),
    trial_days INT NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 365),
    vat_rate VARCHAR(6) NOT NULL CHECK (vat_rate IN ('0%','5%','8%','10%','KCT','KKKNT')),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at ${NOW}
  );
  COMMENT ON COLUMN saas_plan.price IS 'VND per billing interval, before VAT';
  CREATE TABLE saas_plan_feature (
    plan_id INT NOT NULL REFERENCES saas_plan ON DELETE CASCADE,
    feature_key VARCHAR(50) NOT NULL,
    type VARCHAR(10) NOT NULL CHECK (type IN ('boolean','limit','metered')),
    limit_value BIGINT CHECK (limit_value >= 0),
    overage_unit_price NUMERIC(15,4) CHECK (overage_unit_price >= 0),
    PRIMARY KEY (plan_id, feature_key),
    CHECK (overage_unit_price IS NULL OR type = 'metered')
  );
  COMMENT ON COLUMN saas_plan_feature.limit_value IS 'NULL means unlimited';
  COMMENT ON COLUMN saas_plan_feature.overage_unit_price IS 'NULL means usage stops at the limit';

  CREATE TABLE saas_subscription (
    subscription_id ${ID}, ${UUID},
    organization_id INT NOT NULL REFERENCES saas_organization,
    plan_id INT NOT NULL REFERENCES saas_plan,
    price BIGINT NOT NULL,
    status VARCHAR(12) NOT NULL CHECK (status IN ('incomplete','trialing','active','past_due','canceled')),
    anchor_at TIMESTAMPTZ NOT NULL,
    current_period_start TIMESTAMPTZ NOT NULL, current_period_end TIMESTAMPTZ NOT NULL,
    pending_plan_id INT REFERENCES saas_plan,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    ended_at TIMESTAMPTZ, end_reason VARCHAR(50),
    created_at TIMESTAMPTZ NOT NULL
  );
  CREATE UNIQUE INDEX saas_one_live_subscription ON saas_subscription (organization_id) WHERE status <> 'canceled';
  CREATE TABLE saas_subscription_event (
    event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    subscription_id INT NOT NULL REFERENCES saas_subscription,
    type VARCHAR(50) NOT NULL, data JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL
  );
  CREATE INDEX ON saas_subscription_event (subscription_id);

  CREATE TABLE saas_usage_event (
    usage_event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id INT NOT NULL REFERENCES saas_organization,
    subscription_id INT NOT NULL REFERENCES saas_subscription,
    feature_key VARCHAR(50) NOT NULL, quantity BIGINT NOT NULL CHECK (quantity > 0),
    idempotency_key VARCHAR(100) NOT NULL, period_start TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL,
    UNIQUE (organization_id, idempotency_key)
  );
  CREATE TABLE saas_usage_total (
    subscription_id INT NOT NULL REFERENCES saas_subscription,
    feature_key VARCHAR(50) NOT NULL, period_start TIMESTAMPTZ NOT NULL, quantity BIGINT NOT NULL,
    PRIMARY KEY (subscription_id, feature_key, period_start)
  );

  CREATE TABLE saas_invoice (
    invoice_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ${UUID},
    organization_id INT NOT NULL REFERENCES saas_organization,
    subscription_id INT NOT NULL REFERENCES saas_subscription,
    kind VARCHAR(10) NOT NULL CHECK (kind IN ('period','usage','upgrade')),
    status VARCHAR(10) NOT NULL CHECK (status IN ('open','paid','void')),
    target_plan_id INT NOT NULL REFERENCES saas_plan,
    period_start TIMESTAMPTZ NOT NULL, period_end TIMESTAMPTZ NOT NULL,
    lines JSONB NOT NULL,
    subtotal BIGINT NOT NULL, vat_rate VARCHAR(6) NOT NULL, vat_amount BIGINT NOT NULL, total BIGINT NOT NULL CHECK (total >= 0),
    due_at TIMESTAMPTZ NOT NULL, paid_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL
  );
  CREATE UNIQUE INDEX saas_one_invoice_per_period ON saas_invoice (subscription_id, kind, period_start)
    WHERE status <> 'void' AND kind IN ('period','usage');
  CREATE INDEX ON saas_invoice (organization_id);
  CREATE TABLE saas_payment_link (
    order_code BIGINT GENERATED ALWAYS AS IDENTITY (START WITH 1000000000) PRIMARY KEY,
    invoice_id INT NOT NULL REFERENCES saas_invoice,
    link_id VARCHAR(100), checkout_url TEXT, qr_code TEXT,
    status VARCHAR(10) NOT NULL DEFAULT 'creating' CHECK (status IN ('creating','open','closed')),
    expires_at TIMESTAMPTZ NOT NULL, created_at ${NOW}
  );
  CREATE INDEX ON saas_payment_link (invoice_id);
  CREATE TABLE saas_payment (
    payment_id ${ID},
    invoice_id INT REFERENCES saas_invoice,
    provider VARCHAR(20) NOT NULL, reference VARCHAR(200) NOT NULL, amount BIGINT NOT NULL,
    status VARCHAR(10) NOT NULL CHECK (status IN ('applied','review')), note VARCHAR(200),
    created_at ${NOW},
    UNIQUE (provider, reference)
  );
  CREATE TABLE saas_einvoice (
    einvoice_id ${ID},
    invoice_id INT NOT NULL UNIQUE REFERENCES saas_invoice,
    status VARCHAR(12) NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending','sending','draft','issuing','processing','valid','invalid','failed','error','needs_review')),
    provider_id VARCHAR(100), invoice_number VARCHAR(50), tax_authority_code VARCHAR(100),
    attempts INT NOT NULL DEFAULT 0, next_attempt_at ${NOW}, last_error VARCHAR(500),
    created_at ${NOW}, updated_at ${NOW}
  );

  CREATE TABLE vn_consent (
    consent_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id INT NOT NULL, purpose VARCHAR(50) NOT NULL, granted BOOLEAN NOT NULL,
    policy_version VARCHAR(50) NOT NULL, created_at ${NOW}
  );
  CREATE INDEX ON vn_consent (customer_id, purpose, consent_id DESC);
  CREATE TABLE vn_deletion_request (
    request_id ${ID}, ${UUID},
    customer_id INT NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','withdrawn','retained','completed')),
    requested_at ${NOW}, processed_at TIMESTAMPTZ, completed_at TIMESTAMPTZ,
    processed_by INT
  );
  CREATE UNIQUE INDEX vn_one_open_deletion ON vn_deletion_request (customer_id) WHERE status <> 'withdrawn';

  ALTER TABLE admin_user ADD COLUMN IF NOT EXISTS roles TEXT NOT NULL DEFAULT '*';
  CREATE TABLE vn_admin_audit (
    audit_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    admin_user_id INT, admin_email VARCHAR(255), route_id VARCHAR(100) NOT NULL,
    method VARCHAR(10) NOT NULL, path TEXT NOT NULL, status_code INT NOT NULL, created_at ${NOW}
  );
  CREATE FUNCTION vn_audit_append_only() RETURNS TRIGGER AS $$
    BEGIN RAISE EXCEPTION 'vn_admin_audit is append-only'; END $$ LANGUAGE plpgsql;
  CREATE TRIGGER vn_audit_no_change BEFORE UPDATE OR DELETE ON vn_admin_audit
    FOR EACH ROW EXECUTE FUNCTION vn_audit_append_only();
  `);
};
