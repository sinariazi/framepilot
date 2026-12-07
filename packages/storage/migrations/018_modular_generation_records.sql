-- Job-scoped accepted evidence; old attempts and other revisions are untouched.
CREATE TABLE modular_generation_records (
  job_id text NOT NULL,
  project_id text NOT NULL,
  revision_id text NOT NULL,
  edit_version integer NOT NULL CHECK (edit_version > 0),
  episode_index integer NOT NULL,
  stage integer NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(job_id,episode_index,stage),
  FOREIGN KEY(project_id,revision_id,job_id) REFERENCES jobs(project_id,revision_id,id),
  CHECK ((episode_index=-1 AND stage=0) OR
    (episode_index BETWEEN 0 AND 9 AND stage BETWEEN 1 AND 24))
);

CREATE FUNCTION guard_modular_generation_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM jobs j JOIN workflow_runs w ON w.generation_job_id=j.id
      AND w.revision_id=j.revision_id AND w.project_id=j.project_id
    JOIN revisions r ON r.id=j.revision_id AND r.project_id=j.project_id
    WHERE j.id=NEW.job_id AND j.project_id=NEW.project_id AND j.revision_id=NEW.revision_id
      AND j.kind='generate-storyboard' AND j.queue_managed AND j.status='running'
      AND j.attempt=1 AND j.max_attempts=1 AND j.cancel_requested_at IS NULL
      AND j.lease_expires_at>clock_timestamp()
      AND j.input->'generationSelection'->>'documentaryEngine'='modular-documentary-v1'
      AND w.generation_version=NEW.edit_version AND r.edit_version=NEW.edit_version
      AND r.status='draft' AND r.storyboard IS NULL AND r.brief=j.input->'brief'
  ) THEN RAISE EXCEPTION 'Modular generation source or active lease changed'
    USING ERRCODE='23514'; END IF;
  IF NEW.episode_index=-1 THEN
    IF NEW.payload->>'runId' IS DISTINCT FROM NEW.job_id
      OR NEW.payload->>'outlineSourceRunId' IS DISTINCT FROM NEW.job_id
      OR NEW.payload->>'policy' IS DISTINCT FROM 'modular-documentary-v1'
    THEN RAISE EXCEPTION 'Modular plan binding changed' USING ERRCODE='23514'; END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM modular_generation_records p WHERE p.job_id=NEW.job_id
        AND p.episode_index=-1 AND p.stage=0 AND p.edit_version=NEW.edit_version
    ) OR (NEW.stage>1 AND NOT EXISTS (
      SELECT 1 FROM modular_generation_records p WHERE p.job_id=NEW.job_id
        AND p.episode_index=NEW.episode_index AND p.stage=NEW.stage-1
        AND p.edit_version=NEW.edit_version
    )) OR NEW.payload->'input'->'sectionIndex' IS DISTINCT FROM to_jsonb(NEW.episode_index)
    THEN RAISE EXCEPTION 'Modular checkpoint prefix changed' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER modular_generation_record_guard BEFORE INSERT ON modular_generation_records
FOR EACH ROW EXECUTE FUNCTION guard_modular_generation_record();
CREATE TRIGGER modular_generation_record_immutable BEFORE UPDATE OR DELETE ON modular_generation_records
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER modular_generation_record_no_truncate BEFORE TRUNCATE ON modular_generation_records
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();
