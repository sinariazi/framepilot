-- Explicit permanent removal of ordinary projects. The receipt is inserted
-- and all project records removed in the SAME transaction. The filesystem
-- cleanup runs only after commit; its exact fingerprints survive interruption.
CREATE TABLE project_purge_receipts (
  project_id text PRIMARY KEY CHECK (project_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  purge_xid text NOT NULL,
  title text NOT NULL,
  data_root text NOT NULL,
  files jsonb NOT NULL CHECK (jsonb_typeof(files)='array'),
  retained_asset_ids jsonb NOT NULL CHECK (jsonb_typeof(retained_asset_ids)='array'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  cleaned_at timestamptz
);

CREATE FUNCTION guard_project_purge_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.purge_xid IS DISTINCT FROM pg_current_xact_id()::text OR NEW.cleaned_at IS NOT NULL
      OR NOT EXISTS (SELECT 1 FROM project_trash WHERE project_id=NEW.project_id)
      OR EXISTS (SELECT 1 FROM jobs WHERE project_id=NEW.project_id AND status IN ('queued','running'))
    THEN RAISE EXCEPTION 'Purge receipt requires an idle trashed project in this transaction' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' AND OLD.cleaned_at IS NULL AND NEW.cleaned_at IS NOT NULL
    AND (NEW.project_id,NEW.purge_xid,NEW.title,NEW.data_root,NEW.files,NEW.retained_asset_ids,NEW.created_at)
      IS NOT DISTINCT FROM (OLD.project_id,OLD.purge_xid,OLD.title,OLD.data_root,OLD.files,OLD.retained_asset_ids,OLD.created_at)
    AND NOT EXISTS (SELECT 1 FROM projects WHERE id=OLD.project_id)
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Permanent deletion receipt is immutable' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER project_purge_receipt_guard BEFORE INSERT OR UPDATE OR DELETE ON project_purge_receipts
FOR EACH ROW EXECUTE FUNCTION guard_project_purge_receipt();
CREATE TRIGGER project_purge_receipt_no_truncate BEFORE TRUNCATE ON project_purge_receipts
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();

-- A receipt from an earlier transaction cannot authorize changes. Trash and
-- idle checks are independently required; no trigger is globally disabled.
CREATE FUNCTION project_purge_authorized(target text) RETURNS boolean LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (SELECT 1 FROM project_purge_receipts r JOIN project_trash t
    ON t.project_id=r.project_id WHERE r.project_id=target AND r.purge_xid=pg_current_xact_id()::text
    AND r.cleaned_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM jobs WHERE project_id=target AND status IN ('queued','running'));
$$;

CREATE OR REPLACE FUNCTION guard_revision_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND project_purge_authorized(OLD.project_id) THEN RETURN OLD; END IF;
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

CREATE OR REPLACE FUNCTION reject_snapshot_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Only the explicitly supported project-owned snapshot rows may be erased.
  -- Shared presets/styles, all updates and all TRUNCATE guards stay immutable.
  IF TG_OP='DELETE' THEN
    IF TG_TABLE_NAME IN ('frozen_manifests','exports','creator_native_project_themes') THEN
      IF project_purge_authorized(OLD.project_id) THEN RETURN OLD; END IF;
    ELSIF TG_TABLE_NAME='export_artifacts' THEN
      IF EXISTS (SELECT 1 FROM exports e WHERE e.id=OLD.export_id AND project_purge_authorized(e.project_id)) THEN RETURN OLD; END IF;
    END IF;
  END IF;
  RAISE EXCEPTION 'Snapshot is immutable' USING ERRCODE='23514';
END;
$$;

CREATE OR REPLACE FUNCTION guard_scene_proposal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND project_purge_authorized(OLD.project_id) THEN RETURN OLD; END IF;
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

CREATE OR REPLACE FUNCTION guard_voice_preview() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF EXISTS (SELECT 1 FROM jobs j WHERE j.id=OLD.job_id AND project_purge_authorized(j.project_id)) THEN RETURN OLD; END IF;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Voice preview is immutable' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM jobs j JOIN assets a ON a.id=NEW.asset_id
    WHERE j.id=NEW.job_id AND j.kind='voice-preview' AND j.status='completed'
      AND j.queue_managed AND a.kind='audio' AND a.metadata->>'mimeType'='audio/wav'
  ) THEN RAISE EXCEPTION 'Voice preview requires completed job and WAV' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
