/** Events are written by the database itself, in the same transaction as the change, so none is lost whichever screen, API or job made it. */
export default async connection => {
  await connection.query(`
  CREATE TABLE notify_event (
    event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event VARCHAR(30) NOT NULL, ref BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), done_at TIMESTAMPTZ
  );
  CREATE INDEX ON notify_event (event_id) WHERE done_at IS NULL;
  CREATE TABLE notify_message (
    message_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id BIGINT, event VARCHAR(30) NOT NULL,
    channel VARCHAR(10) NOT NULL CHECK (channel IN ('telegram','zalo')),
    chat_id VARCHAR(64) NOT NULL, chat_name VARCHAR(200) NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed')),
    attempts INT NOT NULL DEFAULT 0, next_at TIMESTAMPTZ NOT NULL DEFAULT now(), error VARCHAR(300),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ,
    UNIQUE (event_id, channel, chat_id)
  );
  CREATE INDEX ON notify_message (next_at) WHERE status IN ('queued','sending');
  CREATE INDEX ON notify_message (created_at);

  -- A notification must never stop a sale: any problem in here is swallowed.
  CREATE FUNCTION notify_add(name TEXT, ref BIGINT) RETURNS void LANGUAGE plpgsql AS $$
  BEGIN INSERT INTO notify_event (event, ref) VALUES (name, ref);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'notify_add: %', SQLERRM; END $$;

  CREATE FUNCTION notify_order() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE
    n JSONB := to_jsonb(NEW); o JSONB := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}' END;
    paid CONSTANT TEXT := '^paid$|_captured$'; refunded CONSTANT TEXT := 'refunded$';
  BEGIN
    -- An order waiting for an online payment exists before it is placed.
    IF n ? 'placed_at' THEN
      IF n->>'placed_at' IS NOT NULL AND o->>'placed_at' IS NULL THEN PERFORM notify_add('order_new', NEW.order_id); END IF;
    ELSIF TG_OP = 'INSERT' THEN PERFORM notify_add('order_new', NEW.order_id); END IF;
    IF TG_OP = 'UPDATE' THEN
      IF n->>'payment_status' ~ paid AND NOT COALESCE(o->>'payment_status', '') ~ paid THEN PERFORM notify_add('order_paid', NEW.order_id); END IF;
      IF n->>'payment_status' ~ refunded AND n->>'payment_status' <> COALESCE(o->>'payment_status', '') THEN PERFORM notify_add('order_refunded', NEW.order_id); END IF;
      IF n->>'status' = 'canceled' AND o->>'status' <> 'canceled' AND (NOT n ? 'placed_at' OR n->>'placed_at' IS NOT NULL) THEN PERFORM notify_add('order_canceled', NEW.order_id); END IF;
      IF n->>'shipment_status' = 'delivered' AND o->>'shipment_status' <> 'delivered' AND n->>'no_shipping_required' IS DISTINCT FROM 'true' THEN PERFORM notify_add('order_delivered', NEW.order_id); END IF;
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'notify_order: %', SQLERRM; RETURN NULL; END $$;
  CREATE TRIGGER vn_notify_order AFTER INSERT OR UPDATE ON "order" FOR EACH ROW EXECUTE FUNCTION notify_order();

  CREATE FUNCTION notify_other() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_TABLE_NAME = 'contact_submission' THEN PERFORM notify_add('message_new', NEW.contact_submission_id);
    ELSIF TG_TABLE_NAME = 'customer' THEN PERFORM notify_add('customer_new', NEW.customer_id);
    ELSIF TG_TABLE_NAME = 'vn_deletion_request' THEN PERFORM notify_add('deletion_request', NEW.request_id);
    ELSIF TG_TABLE_NAME = 'saas_payment' THEN IF NEW.status = 'review' THEN PERFORM notify_add('payment_review', NEW.payment_id); END IF;
    ELSIF TG_TABLE_NAME = 'saas_invoice' THEN IF NEW.status = 'paid' AND OLD.status <> 'paid' AND NEW.total > 0 THEN PERFORM notify_add('plan_paid', NEW.invoice_id); END IF;
    ELSIF TG_TABLE_NAME = 'saas_einvoice' THEN IF NEW.status IN ('error','needs_review') AND OLD.status <> NEW.status THEN PERFORM notify_add('einvoice_problem', NEW.einvoice_id); END IF;
    ELSIF TG_TABLE_NAME = 'product_inventory' THEN IF NEW.manage_stock AND NEW.qty <= 2 AND OLD.qty > 2 THEN PERFORM notify_add('low_stock', NEW.product_inventory_product_id); END IF;
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'notify_other: %', SQLERRM; RETURN NULL; END $$;
  CREATE TRIGGER vn_notify AFTER INSERT ON contact_submission FOR EACH ROW EXECUTE FUNCTION notify_other();
  CREATE TRIGGER vn_notify AFTER INSERT ON customer FOR EACH ROW EXECUTE FUNCTION notify_other();
  CREATE TRIGGER vn_notify AFTER INSERT ON vn_deletion_request FOR EACH ROW EXECUTE FUNCTION notify_other();
  CREATE TRIGGER vn_notify AFTER INSERT ON saas_payment FOR EACH ROW EXECUTE FUNCTION notify_other();
  CREATE TRIGGER vn_notify AFTER UPDATE ON saas_invoice FOR EACH ROW EXECUTE FUNCTION notify_other();
  CREATE TRIGGER vn_notify AFTER UPDATE ON saas_einvoice FOR EACH ROW EXECUTE FUNCTION notify_other();
  CREATE TRIGGER vn_notify AFTER UPDATE ON product_inventory FOR EACH ROW EXECUTE FUNCTION notify_other();`);
};
