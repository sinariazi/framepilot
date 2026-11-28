ALTER TABLE jobs ADD COLUMN queue_managed boolean NOT NULL DEFAULT false;
ALTER TABLE jobs ADD COLUMN attempt integer NOT NULL DEFAULT 0 CHECK (attempt >= 0);
ALTER TABLE jobs ADD COLUMN max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 5);
ALTER TABLE jobs ADD COLUMN progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100);
ALTER TABLE jobs ADD COLUMN available_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE jobs ADD COLUMN lease_token text;
ALTER TABLE jobs ADD COLUMN worker_id text;
ALTER TABLE jobs ADD COLUMN lease_expires_at timestamptz;
ALTER TABLE jobs ADD COLUMN heartbeat_at timestamptz;
ALTER TABLE jobs ADD COLUMN error_code text CHECK (error_code IN ('LEASE_EXPIRED','HANDLER_FAILED','INTERRUPTED','PERMANENT_FAILURE'));
ALTER TABLE jobs ADD COLUMN finished_at timestamptz;
ALTER TABLE jobs ADD CONSTRAINT managed_attempts CHECK (attempt <= max_attempts);
ALTER TABLE jobs ADD CONSTRAINT managed_lease CHECK (NOT queue_managed OR (
  (status='running' AND lease_token IS NOT NULL AND worker_id IS NOT NULL AND lease_expires_at IS NOT NULL AND heartbeat_at IS NOT NULL AND attempt>0)
  OR (status<>'running' AND lease_token IS NULL AND worker_id IS NULL AND lease_expires_at IS NULL AND heartbeat_at IS NULL)
));
ALTER TABLE jobs ADD CONSTRAINT managed_terminal CHECK (NOT queue_managed OR (
  ((status IN ('completed','failed','cancelled')) = (finished_at IS NOT NULL))
  AND (status<>'completed' OR progress=100)
));
CREATE INDEX jobs_queue_ready_idx ON jobs(available_at,created_at,id) WHERE queue_managed AND status='queued';
CREATE INDEX jobs_queue_lease_idx ON jobs(lease_expires_at) WHERE queue_managed AND status='running';

CREATE FUNCTION guard_managed_job() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.queue_managed,NEW.max_attempts) IS DISTINCT FROM (OLD.queue_managed,OLD.max_attempts) THEN
    RAISE EXCEPTION 'Job queue identity is immutable' USING ERRCODE='23514';
  END IF;
  IF OLD.queue_managed AND OLD.status IN ('completed','failed','cancelled') THEN
    RAISE EXCEPTION 'Terminal job is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER jobs_managed_guard BEFORE UPDATE ON jobs
FOR EACH ROW EXECUTE FUNCTION guard_managed_job();
