ALTER TABLE revisions ADD COLUMN edit_version integer NOT NULL DEFAULT 1 CHECK (edit_version > 0);
ALTER TABLE revisions ADD COLUMN model text CHECK (length(btrim(model)) BETWEEN 1 AND 200);
ALTER TABLE revisions ADD COLUMN prompt_version text CHECK (length(btrim(prompt_version)) BETWEEN 1 AND 80);
CREATE UNIQUE INDEX one_draft_per_project ON revisions(project_id) WHERE status='draft';

-- Backfill the single legacy draft pointer without rewriting historical content.
UPDATE projects p SET current_draft_revision_id=r.id
FROM revisions r WHERE r.project_id=p.id AND r.status='draft' AND p.current_draft_revision_id IS NULL;

CREATE FUNCTION guard_revision_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='approved' THEN
    RAISE EXCEPTION 'Approved revisions are immutable' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  IF (NEW.id,NEW.project_id,NEW.revision_number,NEW.created_at) IS DISTINCT FROM
     (OLD.id,OLD.project_id,OLD.revision_number,OLD.created_at) THEN
    RAISE EXCEPTION 'Revision identity is immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.status='approved' AND (NEW.brief,NEW.storyboard,NEW.model,NEW.prompt_version) IS DISTINCT FROM
     (OLD.brief,OLD.storyboard,OLD.model,OLD.prompt_version) THEN
    RAISE EXCEPTION 'Approval must preserve reviewed content' USING ERRCODE='23514';
  END IF;
  IF NEW.status='approved' AND EXISTS (SELECT 1 FROM projects WHERE id=OLD.project_id AND current_draft_revision_id=OLD.id) THEN
    RAISE EXCEPTION 'Clear current draft pointer before approval' USING ERRCODE='23514';
  END IF;
  NEW.edit_version := OLD.edit_version+1;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER revisions_guard BEFORE UPDATE OR DELETE ON revisions
FOR EACH ROW EXECUTE FUNCTION guard_revision_change();

CREATE FUNCTION guard_draft_pointer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.current_draft_revision_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM revisions WHERE id=NEW.current_draft_revision_id AND project_id=NEW.id AND status='draft'
  ) THEN RAISE EXCEPTION 'Current draft must belong to project' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER project_draft_guard BEFORE INSERT OR UPDATE OF current_draft_revision_id ON projects
FOR EACH ROW EXECUTE FUNCTION guard_draft_pointer();

CREATE TABLE frozen_manifests (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  project_id text NOT NULL,
  revision_id text NOT NULL,
  manifest jsonb NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id,revision_id) REFERENCES revisions(project_id,id),
  CHECK (jsonb_typeof(manifest)='object' AND manifest->>'id' IS NOT DISTINCT FROM id AND manifest->>'projectId' IS NOT DISTINCT FROM project_id AND manifest->>'revisionId' IS NOT DISTINCT FROM revision_id)
);
CREATE INDEX frozen_revision_idx ON frozen_manifests(project_id,revision_id);

CREATE FUNCTION guard_frozen_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE board jsonb;
BEGIN
  SELECT storyboard INTO board FROM revisions
  WHERE project_id=NEW.project_id AND id=NEW.revision_id AND status='approved';
  IF board IS NULL OR NEW.manifest->'title' IS DISTINCT FROM board->'title'
    OR NEW.manifest->'format' IS DISTINCT FROM board->'format'
    OR NEW.manifest->'theme'->'id' IS DISTINCT FROM board->'themeId'
    OR (SELECT jsonb_agg(value->'scene' ORDER BY ord) FROM jsonb_array_elements(NEW.manifest->'scenes') WITH ORDINALITY AS items(value,ord)) IS DISTINCT FROM board->'scenes'
  THEN RAISE EXCEPTION 'Manifest must match approved storyboard' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER frozen_insert_guard BEFORE INSERT ON frozen_manifests
FOR EACH ROW EXECUTE FUNCTION guard_frozen_insert();

CREATE FUNCTION reject_snapshot_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Snapshot is immutable' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER frozen_immutable BEFORE UPDATE OR DELETE ON frozen_manifests
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER export_immutable BEFORE UPDATE OR DELETE ON exports
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();

-- Existing FP-016 smoke records are retained; enforce binding on new jobs/exports.
CREATE FUNCTION guard_job_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.id,NEW.project_id,NEW.revision_id,NEW.kind,NEW.input,NEW.created_at) IS DISTINCT FROM
       (OLD.id,OLD.project_id,OLD.revision_id,OLD.kind,OLD.input,OLD.created_at)
    THEN RAISE EXCEPTION 'Job input is immutable' USING ERRCODE='23514'; END IF;
  ELSIF NEW.kind='render' AND NOT EXISTS (
    SELECT 1 FROM frozen_manifests f WHERE f.id=NEW.input->>'manifestId'
    AND f.project_id=NEW.project_id AND f.revision_id=NEW.revision_id
  ) THEN RAISE EXCEPTION 'Render requires frozen manifest' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER jobs_snapshot_guard BEFORE INSERT OR UPDATE ON jobs
FOR EACH ROW EXECUTE FUNCTION guard_job_snapshot();

CREATE FUNCTION guard_export_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM jobs j JOIN frozen_manifests f ON f.id=j.input->>'manifestId'
    AND f.project_id=j.project_id AND f.revision_id=j.revision_id
    WHERE j.id=NEW.job_id AND j.project_id=NEW.project_id AND j.revision_id=NEW.revision_id
    AND j.kind='render' AND j.status='completed' AND f.manifest=NEW.manifest AND f.sha256=NEW.manifest_sha256
  ) THEN RAISE EXCEPTION 'Export must match completed job snapshot' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER exports_snapshot_guard BEFORE INSERT ON exports
FOR EACH ROW EXECUTE FUNCTION guard_export_snapshot();
