-- Running cancellation is a request, not an immediate release of the slot.
ALTER TABLE jobs ADD COLUMN cancel_requested_at timestamptz;
ALTER TABLE jobs ADD CONSTRAINT managed_cancel_request CHECK (
  cancel_requested_at IS NULL OR (queue_managed AND status IN ('running','cancelled'))
);
CREATE TABLE job_events (
  id bigserial PRIMARY KEY,
  job_id text NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  attempt integer NOT NULL CHECK (attempt BETWEEN 0 AND 5),
  event text NOT NULL CHECK (event IN ('queued','claimed','progress','cancel-requested','completed','failed','cancelled','retry')),
  status text NOT NULL CHECK (status IN ('queued','running','completed','failed','cancelled')),
  progress integer NOT NULL CHECK (progress BETWEEN 0 AND 100),
  error_code text CHECK (error_code IN ('LEASE_EXPIRED','HANDLER_FAILED','INTERRUPTED','PERMANENT_FAILURE')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX job_events_job_idx ON job_events(job_id,id);
CREATE FUNCTION record_managed_job_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_name text;
BEGIN
  IF NOT NEW.queue_managed THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN event_name := 'queued';
  ELSE
    IF OLD.cancel_requested_at IS NOT NULL AND NEW.cancel_requested_at IS DISTINCT FROM OLD.cancel_requested_at THEN
      RAISE EXCEPTION 'Cancellation request is immutable' USING ERRCODE='23514';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      event_name := CASE NEW.status WHEN 'running' THEN 'claimed' WHEN 'queued' THEN 'retry' ELSE NEW.status END;
    ELSIF NEW.cancel_requested_at IS DISTINCT FROM OLD.cancel_requested_at THEN event_name := 'cancel-requested';
    ELSIF NEW.progress IS DISTINCT FROM OLD.progress THEN event_name := 'progress';
    ELSE RETURN NEW;
    END IF;
  END IF;
  INSERT INTO job_events(job_id,attempt,event,status,progress,error_code)
    VALUES (NEW.id,NEW.attempt,event_name,NEW.status,NEW.progress,NEW.error_code);
  RETURN NEW;
END;
$$;
CREATE TRIGGER jobs_record_event AFTER INSERT OR UPDATE ON jobs
FOR EACH ROW EXECUTE FUNCTION record_managed_job_event();
