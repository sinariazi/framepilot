ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN
  ('generate-storyboard','regenerate-scene','prepare-media','render','voice-preview','regenerate-media','render-brand'));

CREATE FUNCTION guard_brand_job_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind='render-brand' AND (
    NOT NEW.queue_managed OR NEW.status<>'queued' OR NEW.attempt<>0
    OR NEW.input->'schemaVersion' IS DISTINCT FROM '1'::jsonb
    OR NEW.input->'projectId' IS DISTINCT FROM to_jsonb(NEW.project_id)
    OR NEW.input->'revisionId' IS DISTINCT FROM to_jsonb(NEW.revision_id)
    OR NEW.input->'kind' IS DISTINCT FROM to_jsonb(NEW.kind)
    OR jsonb_typeof(NEW.input->'brandPlanId') IS DISTINCT FROM 'string'
    OR jsonb_typeof(NEW.input->'brandPlanSha256') IS DISTINCT FROM 'string'
    OR jsonb_typeof(NEW.input->'captionMode') IS DISTINCT FROM 'string'
    OR (NEW.input - ARRAY['schemaVersion','projectId','revisionId','kind','brandPlanId','brandPlanSha256','captionMode']) <> '{}'::jsonb
    OR NEW.input->>'captionMode' IS NULL
    OR NEW.input->>'captionMode' NOT IN ('burned-in','sidecar')
    OR NOT EXISTS (
      SELECT 1 FROM frozen_brand_plans f
      WHERE f.id=NEW.input->>'brandPlanId' AND f.sha256=NEW.input->>'brandPlanSha256'
      AND f.project_id=NEW.project_id AND f.revision_id=NEW.revision_id
    )
  ) THEN RAISE EXCEPTION 'Brand job requires exact frozen plan' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER brand_job_insert_guard BEFORE INSERT ON jobs
FOR EACH ROW EXECUTE FUNCTION guard_brand_job_insert();
CREATE UNIQUE INDEX one_active_brand_render_per_revision ON jobs(revision_id)
WHERE kind='render-brand' AND status IN ('queued','running');

CREATE TABLE brand_render_attempts (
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
CREATE INDEX brand_attempt_cleanup_idx ON brand_render_attempts(created_at) WHERE cleaned_at IS NULL;
CREATE FUNCTION guard_brand_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW.job_id,NEW.lease_token,NEW.attempt,NEW.created_at) IS DISTINCT FROM
      (OLD.id,OLD.job_id,OLD.lease_token,OLD.attempt,OLD.created_at)
      OR (OLD.retired_at IS NOT NULL AND NEW.retired_at IS DISTINCT FROM OLD.retired_at)
      OR (OLD.cleaned_at IS NOT NULL AND NEW.cleaned_at IS DISTINCT FROM OLD.cleaned_at)
    THEN RAISE EXCEPTION 'Brand attempt identity is immutable' USING ERRCODE='23514'; END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM jobs j WHERE j.id=NEW.job_id AND j.kind='render-brand'
    AND j.status='running' AND j.attempt=NEW.attempt AND j.lease_token=NEW.lease_token
    AND j.lease_expires_at>clock_timestamp() AND j.cancel_requested_at IS NULL
  ) OR NEW.retired_at IS NOT NULL OR NEW.cleaned_at IS NOT NULL
  THEN RAISE EXCEPTION 'Brand attempt requires active lease' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER brand_attempt_guard BEFORE INSERT OR UPDATE ON brand_render_attempts
FOR EACH ROW EXECUTE FUNCTION guard_brand_attempt();
CREATE TRIGGER brand_attempt_no_delete BEFORE DELETE ON brand_render_attempts
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER brand_attempt_no_truncate BEFORE TRUNCATE ON brand_render_attempts
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();

CREATE TABLE brand_exports (
  id text PRIMARY KEY REFERENCES brand_render_attempts(id),
  project_id text NOT NULL,
  revision_id text NOT NULL,
  job_id text NOT NULL UNIQUE,
  brand_plan_id text NOT NULL,
  brand_plan_sha256 text NOT NULL CHECK (brand_plan_sha256 ~ '^[a-f0-9]{64}$'),
  caption_mode text NOT NULL CHECK (caption_mode IN ('burned-in','sidecar')),
  relative_path text NOT NULL UNIQUE CHECK (relative_path = 'brand-exports/' || id || '/video.mp4'),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata)='object'
    AND metadata->>'brandPlanSha256' IS NOT DISTINCT FROM brand_plan_sha256
    AND metadata->>'captionMode' IS NOT DISTINCT FROM caption_mode),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(project_id,revision_id,job_id) REFERENCES jobs(project_id,revision_id,id)
);
CREATE INDEX brand_exports_revision_idx ON brand_exports(project_id,revision_id);
CREATE FUNCTION guard_brand_export() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM jobs j JOIN brand_render_attempts a ON a.job_id=j.id
    JOIN frozen_brand_plans f ON f.id=j.input->>'brandPlanId'
      AND f.project_id=j.project_id AND f.revision_id=j.revision_id
    WHERE j.id=NEW.job_id AND j.kind='render-brand' AND j.status='completed'
    AND j.cancel_requested_at IS NULL AND j.attempt=a.attempt
    AND a.id=NEW.id AND a.retired_at IS NULL AND a.cleaned_at IS NULL
    AND j.project_id=NEW.project_id AND j.revision_id=NEW.revision_id
    AND f.id=NEW.brand_plan_id AND f.sha256=NEW.brand_plan_sha256
    AND j.input->>'brandPlanSha256'=f.sha256
    AND j.input->>'captionMode'=NEW.caption_mode
  ) THEN RAISE EXCEPTION 'Brand export must match completed frozen job and attempt'
    USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER brand_export_insert_guard BEFORE INSERT ON brand_exports
FOR EACH ROW EXECUTE FUNCTION guard_brand_export();
CREATE TRIGGER brand_export_immutable BEFORE UPDATE OR DELETE ON brand_exports
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER brand_export_no_truncate BEFORE TRUNCATE ON brand_exports
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();

CREATE FUNCTION require_completed_brand_export() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind='render-brand' AND NEW.status='completed'
    AND NOT EXISTS (SELECT 1 FROM brand_exports WHERE job_id=NEW.id)
  THEN RAISE EXCEPTION 'Completed brand job requires published export' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER brand_completion_guard AFTER UPDATE ON jobs
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_completed_brand_export();
