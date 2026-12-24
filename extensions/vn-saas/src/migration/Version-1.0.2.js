export default async connection => {
  await connection.query(`
  -- One row is an e-invoice for either a subscription invoice or a product order.
  ALTER TABLE saas_einvoice ALTER COLUMN invoice_id DROP NOT NULL;
  ALTER TABLE saas_einvoice ADD COLUMN order_id INT UNIQUE REFERENCES "order" (order_id),
    ADD COLUMN data JSONB, ADD COLUMN approved_by VARCHAR(255), ADD COLUMN approved_at TIMESTAMPTZ;
  ALTER TABLE saas_einvoice ADD CONSTRAINT saas_einvoice_source_check CHECK (num_nonnulls(invoice_id, order_id) = 1);
  ALTER TABLE saas_einvoice DROP CONSTRAINT saas_einvoice_status_check;
  ALTER TABLE saas_einvoice ADD CONSTRAINT saas_einvoice_status_check
    CHECK (status IN ('pending','sending','draft','issuing','processing','valid','invalid','failed','error','needs_review','skipped'));
  ALTER TABLE saas_einvoice ALTER COLUMN status SET DEFAULT 'draft';
  -- "pending" now means a person approved it. Rows queued before this version were never approved.
  UPDATE saas_einvoice SET status = 'draft', last_error = NULL WHERE status = 'pending';
  `);
};
