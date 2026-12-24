import { randomBytes } from 'node:crypto';

/** Workflows. Events come from the same database triggers as notifications, so none is lost whichever screen, API or job made the change. */
export default async connection => {
  await connection.query(`
  CREATE TABLE flow (
    flow_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    name VARCHAR(150) NOT NULL, active BOOLEAN NOT NULL DEFAULT false, trigger VARCHAR(30) NOT NULL, definition JSONB NOT NULL,
    run_as INT REFERENCES admin_user ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE flow_event (event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, event VARCHAR(30) NOT NULL, ref BIGINT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE TABLE flow_run (
    run_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    flow_id INT NOT NULL REFERENCES flow ON DELETE CASCADE, event VARCHAR(30) NOT NULL, ref BIGINT, subject VARCHAR(200),
    -- The steps as they were at the start: editing a workflow does not change runs that already began.
    definition JSONB NOT NULL, position VARCHAR(20), vars JSONB NOT NULL DEFAULT '{}',
    status VARCHAR(10) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','waiting','done','failed','stopped','skipped')),
    error VARCHAR(500), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), launched_at TIMESTAMPTZ, resume_at TIMESTAMPTZ, finished_at TIMESTAMPTZ
  );
  CREATE INDEX ON flow_run (flow_id, run_id DESC); CREATE INDEX ON flow_run (run_id) WHERE launched_at IS NULL; CREATE INDEX ON flow_run (created_at);
  CREATE TABLE flow_step (
    step_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, run_id BIGINT NOT NULL REFERENCES flow_run ON DELETE CASCADE,
    node VARCHAR(20) NOT NULL, label VARCHAR(200) NOT NULL, status VARCHAR(10) NOT NULL CHECK (status IN ('running','done','failed','skipped')),
    detail TEXT, started_at TIMESTAMPTZ NOT NULL DEFAULT now(), ended_at TIMESTAMPTZ
  );
  CREATE INDEX ON flow_step (run_id, step_id);
  CREATE TABLE flow_secret (secret VARCHAR(80) NOT NULL);

  -- Like a notification, a workflow must never stop a sale: any problem in here is swallowed.
  CREATE FUNCTION flow_add(name TEXT, ref BIGINT) RETURNS void LANGUAGE plpgsql AS $$
  BEGIN INSERT INTO flow_event (event, ref) SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM flow f WHERE f.active AND f.trigger = $1);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'flow_add: %', SQLERRM; END $$;
  CREATE OR REPLACE FUNCTION notify_add(name TEXT, ref BIGINT) RETURNS void LANGUAGE plpgsql AS $$
  BEGIN
    INSERT INTO notify_event (event, ref) VALUES (name, ref);
    PERFORM flow_add(name, ref);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'notify_add: %', SQLERRM; END $$;

  CREATE FUNCTION flow_other() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_TABLE_NAME = 'order' THEN
      IF NEW.shipment_status = 'shipped' AND OLD.shipment_status IS DISTINCT FROM 'shipped' THEN PERFORM flow_add('order_shipped', NEW.order_id); END IF;
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'active' AND OLD.status IN ('incomplete','trialing') THEN PERFORM flow_add('plan_started', NEW.subscription_id);
      ELSIF NEW.status = 'past_due' THEN PERFORM flow_add('plan_overdue', NEW.subscription_id);
      ELSIF NEW.status = 'canceled' AND OLD.status <> 'incomplete' THEN PERFORM flow_add('plan_ended', NEW.subscription_id); END IF;
    END IF;
    RETURN NULL;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'flow_other: %', SQLERRM; RETURN NULL; END $$;
  CREATE TRIGGER vn_flow AFTER UPDATE ON "order" FOR EACH ROW EXECUTE FUNCTION flow_other();
  CREATE TRIGGER vn_flow AFTER UPDATE ON saas_subscription FOR EACH ROW EXECUTE FUNCTION flow_other();`);
  await connection.query('INSERT INTO flow_secret VALUES ($1)', [`whsec_${randomBytes(24).toString('base64')}`]);
};
