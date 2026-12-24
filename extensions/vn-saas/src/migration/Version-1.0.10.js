/** Warehouse: where each order stands, what happened to each parcel, and why stock changed. */
export default async connection => {
  await connection.query(`
  CREATE TABLE vn_fulfilment (
    order_id INT PRIMARY KEY REFERENCES "order" (order_id) ON DELETE CASCADE,
    step VARCHAR(10) NOT NULL DEFAULT 'confirm' CHECK (step IN ('confirm','pick','pack','ready','sent','done','returned','canceled')),
    calls INT NOT NULL DEFAULT 0, note VARCHAR(500),
    confirmed_by VARCHAR(255), confirmed_at TIMESTAMPTZ, picked_by VARCHAR(255), picked_at TIMESTAMPTZ, packed_by VARCHAR(255), packed_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ, done_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX ON vn_fulfilment (step, created_at);
  CREATE TABLE vn_ship_event (
    event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, order_id INT NOT NULL REFERENCES "order" (order_id) ON DELETE CASCADE, shipment_id INT NOT NULL REFERENCES shipment (shipment_id) ON DELETE CASCADE,
    status VARCHAR(40) NOT NULL, note VARCHAR(300), at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX ON vn_ship_event (order_id, event_id);
  CREATE TABLE vn_shelf (product_id INT PRIMARY KEY REFERENCES product (product_id) ON DELETE CASCADE, place VARCHAR(30) NOT NULL);
  CREATE TABLE vn_stock_move (
    move_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, product_id INT NOT NULL REFERENCES product (product_id) ON DELETE CASCADE,
    delta INT NOT NULL, balance INT NOT NULL, kind VARCHAR(10) NOT NULL, note VARCHAR(300), by_who VARCHAR(255), at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX ON vn_stock_move (product_id, move_id DESC);

  -- Every change of stock is written down, whoever makes it. Our own code says why through vn.stock; a sale is recognised by its size of change.
  CREATE FUNCTION vn_stock_log() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE why JSONB := COALESCE(NULLIF(current_setting('vn.stock', true), ''), '{}')::jsonb;
  BEGIN
    IF NEW.qty IS DISTINCT FROM OLD.qty THEN
      INSERT INTO vn_stock_move (product_id, delta, balance, kind, note, by_who)
      VALUES (NEW.product_inventory_product_id, NEW.qty - OLD.qty, NEW.qty, COALESCE(why->>'kind', 'other'), left(why->>'note', 300), why->>'by');
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'vn_stock_log: %', SQLERRM; RETURN NULL; END $$;
  CREATE TRIGGER vn_stock AFTER UPDATE ON product_inventory FOR EACH ROW EXECUTE FUNCTION vn_stock_log();

  CREATE FUNCTION vn_fulfil_order() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.placed_at IS NOT NULL AND NEW.status <> 'canceled' AND COALESCE(NEW.shipment_status, 'pending') = 'pending' THEN
      INSERT INTO vn_fulfilment (order_id) VALUES (NEW.order_id) ON CONFLICT DO NOTHING;
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF NEW.status = 'canceled' AND OLD.status <> 'canceled' THEN UPDATE vn_fulfilment SET step = 'canceled', updated_at = now() WHERE order_id = NEW.order_id AND step NOT IN ('done','returned');
      ELSIF NEW.shipment_status = 'shipped' AND OLD.shipment_status IS DISTINCT FROM 'shipped' THEN UPDATE vn_fulfilment SET step = 'sent', sent_at = COALESCE(sent_at, now()), updated_at = now() WHERE order_id = NEW.order_id AND step IN ('confirm','pick','pack','ready');
      ELSIF NEW.shipment_status = 'delivered' AND OLD.shipment_status IS DISTINCT FROM 'delivered' THEN UPDATE vn_fulfilment SET step = 'done', done_at = now(), updated_at = now() WHERE order_id = NEW.order_id AND step <> 'canceled';
      END IF;
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'vn_fulfil_order: %', SQLERRM; RETURN NULL; END $$;
  CREATE TRIGGER vn_fulfil AFTER INSERT OR UPDATE ON "order" FOR EACH ROW EXECUTE FUNCTION vn_fulfil_order();

  CREATE FUNCTION vn_fulfil_step() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.step IS DISTINCT FROM OLD.step THEN
      IF NEW.step = 'pick' AND OLD.step = 'confirm' THEN PERFORM flow_add('order_confirmed', NEW.order_id);
      ELSIF NEW.step = 'ready' THEN PERFORM flow_add('order_packed', NEW.order_id);
      ELSIF NEW.step = 'returned' THEN PERFORM notify_add('order_returned', NEW.order_id); END IF;
    END IF;
    RETURN NULL;
  END $$;
  CREATE TRIGGER vn_step AFTER UPDATE ON vn_fulfilment FOR EACH ROW EXECUTE FUNCTION vn_fulfil_step();

  CREATE FUNCTION vn_ship_log() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
      INSERT INTO vn_ship_event (order_id, shipment_id, status) VALUES (NEW.shipment_order_id, NEW.shipment_id, NEW.status);
      IF NEW.status = 'out_for_delivery' THEN PERFORM flow_add('order_out', NEW.shipment_order_id);
      ELSIF NEW.status = 'attempt_fail' THEN PERFORM notify_add('delivery_failed', NEW.shipment_order_id); END IF;
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'vn_ship_log: %', SQLERRM; RETURN NULL; END $$;
  CREATE TRIGGER vn_ship AFTER INSERT OR UPDATE ON shipment FOR EACH ROW EXECUTE FUNCTION vn_ship_log();

  -- Orders from before this version start where they already are.
  INSERT INTO vn_fulfilment (order_id, step, sent_at)
    SELECT order_id, CASE WHEN status = 'canceled' THEN 'canceled' WHEN shipment_status = 'delivered' THEN 'done' WHEN shipment_status IN ('shipped','partially_shipped','partially_delivered') THEN 'sent' ELSE 'confirm' END, CASE WHEN shipment_status = 'shipped' THEN updated_at END
    FROM "order" WHERE placed_at IS NOT NULL;
  -- The practice gateway. Rows exist only on a demo store.
  CREATE TABLE vn_demo_pay (ref VARCHAR(60) PRIMARY KEY, state VARCHAR(10) NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now());
  `);
};
