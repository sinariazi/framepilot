ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN
  ('generate-storyboard','regenerate-scene','prepare-media','render','voice-preview','regenerate-media','render-brand','prepare-brand-media'));

CREATE FUNCTION guard_brand_media_job() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind='prepare-brand-media' AND (
    NOT NEW.queue_managed OR NEW.status<>'queued' OR NEW.attempt<>0
    OR NEW.input->'schemaVersion' IS DISTINCT FROM '1'::jsonb
    OR NEW.input->'projectId' IS DISTINCT FROM to_jsonb(NEW.project_id)
    OR NEW.input->'revisionId' IS DISTINCT FROM to_jsonb(NEW.revision_id)
    OR NEW.input->'kind' IS DISTINCT FROM to_jsonb(NEW.kind)
    OR (NEW.input - ARRAY['schemaVersion','projectId','revisionId','kind','presetId','presetVersion','presetSha256','narrationSettings']) <> '{}'::jsonb
    OR jsonb_typeof(NEW.input->'narrationSettings') IS DISTINCT FROM 'object'
    OR ((NEW.input->'narrationSettings') - ARRAY['voiceId','speed']) <> '{}'::jsonb
    OR NEW.input->'narrationSettings'->'voiceId' IS NULL
    OR NEW.input->'narrationSettings'->'voiceId' NOT IN ('"af_sarah"'::jsonb,'"af_heart"'::jsonb)
    OR jsonb_typeof(NEW.input->'narrationSettings'->'speed') IS DISTINCT FROM 'number'
    OR NEW.input->'narrationSettings'->'speed' < '0.75'::jsonb
    OR NEW.input->'narrationSettings'->'speed' > '1.25'::jsonb
    OR NOT EXISTS (
      SELECT 1 FROM revisions r JOIN revision_brand_presets b ON b.revision_id=r.id
      JOIN brand_preset_versions p ON p.preset_id=b.preset_id AND p.version=b.version
      WHERE r.id=NEW.revision_id AND r.project_id=NEW.project_id AND r.status='approved'
        AND NEW.input->'presetId'=to_jsonb(p.preset_id)
        AND NEW.input->'presetVersion'=to_jsonb(p.version)
        AND NEW.input->'presetSha256'=to_jsonb(p.sha256)
    )
  ) THEN RAISE EXCEPTION 'Brand media job requires approved exact preset' USING ERRCODE='23514'; END IF;
  IF NEW.kind='prepare-media' AND EXISTS (
    SELECT 1 FROM revision_brand_presets WHERE revision_id=NEW.revision_id
  ) THEN RAISE EXCEPTION 'Bound revision requires brand media job' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER brand_media_job_guard BEFORE INSERT ON jobs
FOR EACH ROW EXECUTE FUNCTION guard_brand_media_job();
CREATE UNIQUE INDEX one_active_brand_media_per_revision ON jobs(revision_id)
WHERE kind='prepare-brand-media' AND status IN ('queued','running');

CREATE TABLE brand_media_results (
  job_id text PRIMARY KEY,
  project_id text NOT NULL,
  revision_id text NOT NULL UNIQUE,
  plan_id text NOT NULL UNIQUE REFERENCES frozen_brand_plans(id),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(project_id,revision_id,job_id) REFERENCES jobs(project_id,revision_id,id)
);
CREATE FUNCTION guard_brand_media_result() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM jobs j JOIN workflow_runs w ON w.media_job_id=j.id
      AND w.revision_id=j.revision_id AND w.project_id=j.project_id
    JOIN frozen_brand_plans f ON f.id=NEW.plan_id
      AND f.project_id=j.project_id AND f.revision_id=j.revision_id
    JOIN brand_preset_versions p ON p.preset_id=f.preset_id AND p.version=f.version
    WHERE j.id=NEW.job_id AND j.kind='prepare-brand-media' AND j.status='completed'
      AND j.cancel_requested_at IS NULL AND w.manifest_id IS NULL
      AND j.project_id=NEW.project_id AND j.revision_id=NEW.revision_id
      AND f.sha256=NEW.sha256 AND j.input->>'presetId'=f.preset_id
      AND j.input->'presetVersion'=to_jsonb(f.version)
      AND j.input->>'presetSha256'=p.sha256
  ) THEN RAISE EXCEPTION 'Brand media result must match completed job and frozen plan'
    USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER brand_media_result_guard BEFORE INSERT ON brand_media_results
FOR EACH ROW EXECUTE FUNCTION guard_brand_media_result();
CREATE TRIGGER brand_media_result_immutable BEFORE UPDATE OR DELETE ON brand_media_results
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER brand_media_result_no_truncate BEFORE TRUNCATE ON brand_media_results
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();

CREATE FUNCTION require_completed_brand_media() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind='prepare-brand-media' AND NEW.status='completed'
    AND NOT EXISTS (SELECT 1 FROM brand_media_results WHERE job_id=NEW.id)
  THEN RAISE EXCEPTION 'Completed brand media requires frozen result' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER brand_media_completion_guard AFTER UPDATE ON jobs
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_completed_brand_media();
