-- A registry of worker-owned staging paths; never scan/delete arbitrary CLI runs.
CREATE TABLE render_attempts (
  id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'),
  job_id text NOT NULL REFERENCES jobs(id),
  lease_token text NOT NULL,
  attempt integer NOT NULL CHECK (attempt BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  retired_at timestamptz,
  cleaned_at timestamptz,
  UNIQUE(job_id,attempt),
  CHECK (cleaned_at IS NULL OR retired_at IS NOT NULL)
);
CREATE INDEX render_attempts_cleanup_idx ON render_attempts(created_at) WHERE cleaned_at IS NULL;
CREATE TABLE export_artifacts (
  export_id text PRIMARY KEY REFERENCES exports(id),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER export_artifacts_immutable BEFORE UPDATE OR DELETE ON export_artifacts
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
