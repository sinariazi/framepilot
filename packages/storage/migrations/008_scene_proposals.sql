-- Existing jobs and proposals retain their identities. Only broaden the kind constraint.
ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN ('generate-storyboard','regenerate-scene','prepare-media','render'));
CREATE UNIQUE INDEX one_active_scene_proposal_per_revision ON jobs(revision_id)
WHERE kind='regenerate-scene' AND status IN ('queued','running');

CREATE TABLE scene_proposals (
  job_id text PRIMARY KEY,
  project_id text NOT NULL,
  revision_id text NOT NULL,
  expected_version integer NOT NULL CHECK (expected_version>0),
  scene_id text NOT NULL CHECK (scene_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  instructions text NOT NULL CHECK (length(btrim(instructions)) BETWEEN 1 AND 1000),
  result jsonb NOT NULL CHECK (jsonb_typeof(result)='object' AND result->'original'->>'id' IS NOT DISTINCT FROM scene_id AND result->'proposed'->>'id' IS NOT DISTINCT FROM scene_id),
  decision text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','accepted','rejected')),
  accepted_version integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  FOREIGN KEY (project_id,revision_id,job_id) REFERENCES jobs(project_id,revision_id,id),
  FOREIGN KEY (job_id) REFERENCES workflow_jobs(job_id),
  CHECK ((decision='pending' AND decided_at IS NULL AND accepted_version IS NULL)
    OR (decision='rejected' AND decided_at IS NOT NULL AND accepted_version IS NULL)
    OR (decision='accepted' AND decided_at IS NOT NULL AND accepted_version IS NOT NULL AND accepted_version::bigint=expected_version::bigint+1))
);
CREATE INDEX scene_proposals_revision_idx ON scene_proposals(revision_id,created_at DESC,job_id);
CREATE FUNCTION guard_scene_proposal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Scene proposals are immutable' USING ERRCODE='23514'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.decision<>'pending' OR NOT EXISTS (
      SELECT 1 FROM jobs j WHERE j.id=NEW.job_id AND j.project_id=NEW.project_id AND j.revision_id=NEW.revision_id
        AND j.kind='regenerate-scene' AND j.status='completed' AND j.queue_managed
        AND j.input->>'sceneId'=NEW.scene_id AND j.input->>'instructions'=NEW.instructions
        AND j.input->>'expectedVersion'=NEW.expected_version::text
    ) THEN RAISE EXCEPTION 'Proposal requires completed matching job' USING ERRCODE='23514'; END IF;
  ELSE
    IF OLD.decision<>'pending' OR NEW.decision='pending' OR
      (NEW.job_id,NEW.project_id,NEW.revision_id,NEW.expected_version,NEW.scene_id,NEW.instructions,NEW.result,NEW.created_at)
      IS DISTINCT FROM
      (OLD.job_id,OLD.project_id,OLD.revision_id,OLD.expected_version,OLD.scene_id,OLD.instructions,OLD.result,OLD.created_at)
    THEN RAISE EXCEPTION 'Proposal content and terminal decisions are immutable' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER scene_proposal_guard BEFORE INSERT OR UPDATE OR DELETE ON scene_proposals
FOR EACH ROW EXECUTE FUNCTION guard_scene_proposal();
