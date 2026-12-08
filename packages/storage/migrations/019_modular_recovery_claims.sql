-- Recovery intent is an immutable lineage, not a new inference budget.
-- This migration does not enable execution or reopen a terminal job.
CREATE TABLE modular_recovery_claims (
  id text PRIMARY KEY,
  source_job_id text NOT NULL UNIQUE,
  project_id text NOT NULL,
  revision_id text NOT NULL UNIQUE,
  edit_version integer NOT NULL CHECK (edit_version > 0),
  evidence_sha256 text NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  original_cap_nano_usd bigint NOT NULL CHECK (original_cap_nano_usd > 0 AND original_cap_nano_usd <= 1000000000),
  prior_reserved_nano_usd bigint NOT NULL CHECK (prior_reserved_nano_usd > 0),
  unknown_reserved_nano_usd bigint NOT NULL CHECK (unknown_reserved_nano_usd > 0 AND unknown_reserved_nano_usd <= prior_reserved_nano_usd),
  remaining_nano_usd bigint NOT NULL CHECK (remaining_nano_usd > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (prior_reserved_nano_usd + remaining_nano_usd = original_cap_nano_usd),
  FOREIGN KEY(project_id,revision_id,source_job_id) REFERENCES jobs(project_id,revision_id,id)
);
CREATE FUNCTION guard_modular_recovery_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM jobs j JOIN workflow_runs w ON w.generation_job_id=j.id AND w.project_id=j.project_id AND w.revision_id=j.revision_id
    JOIN revisions r ON r.id=j.revision_id AND r.project_id=j.project_id
    WHERE j.id=NEW.source_job_id AND j.project_id=NEW.project_id AND j.revision_id=NEW.revision_id
      AND j.kind='generate-storyboard' AND j.queue_managed AND j.status='failed'
      AND j.attempt=1 AND j.max_attempts=1 AND j.finished_at IS NOT NULL AND j.cancel_requested_at IS NULL
      AND j.lease_token IS NULL AND j.lease_expires_at IS NULL
      AND j.input->'generationSelection'->>'documentaryEngine'='modular-documentary-v1'
      AND j.input->'generationSelection'->>'provider'='vercel-ai-gateway'
      AND j.input->'generationSelection'->>'authorized'='true'
      AND j.input->'generationSelection'->>'budgetNanoUsd'=NEW.original_cap_nano_usd::text
      AND r.status='draft' AND r.storyboard IS NULL AND r.brief=j.input->'brief'
      AND r.edit_version=NEW.edit_version AND w.generation_version=NEW.edit_version
      AND w.media_job_id IS NULL AND w.render_job_id IS NULL AND w.manifest_id IS NULL AND w.export_id IS NULL
  ) THEN RAISE EXCEPTION 'Modular recovery source changed' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER modular_recovery_claim_guard BEFORE INSERT ON modular_recovery_claims
FOR EACH ROW EXECUTE FUNCTION guard_modular_recovery_claim();
CREATE TRIGGER modular_recovery_claim_immutable BEFORE UPDATE OR DELETE ON modular_recovery_claims
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER modular_recovery_claim_no_truncate BEFORE TRUNCATE ON modular_recovery_claims
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();
