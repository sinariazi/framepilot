-- Preserve all earlier migrations. Channel authoring extends the existing
-- preset and revision binding tables, but is not yet a production job path.
-- Prevent direct SQL from mixing legacy and channel records in one history.
DO $$
BEGIN
  IF EXISTS (
    SELECT preset_id FROM brand_preset_versions GROUP BY preset_id
    HAVING bool_or(preset ? 'channel') AND bool_or(NOT (preset ? 'channel'))
  ) THEN
    RAISE EXCEPTION 'Mixed brand/channel history requires operator review' USING ERRCODE='23514';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION guard_brand_preset_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous_version integer;
  previous_channel boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(741056038, hashtext(NEW.preset_id));
  SELECT version, preset ? 'channel' INTO previous_version, previous_channel
    FROM brand_preset_versions WHERE preset_id=NEW.preset_id ORDER BY version DESC LIMIT 1;
  IF NEW.version::bigint <> coalesce(previous_version,0)::bigint+1 THEN
    RAISE EXCEPTION 'Brand preset version must be the next version' USING ERRCODE='23514';
  END IF;
  IF previous_version IS NOT NULL AND previous_channel IS DISTINCT FROM (NEW.preset ? 'channel') THEN
    RAISE EXCEPTION 'Brand preset record kind cannot change' USING ERRCODE='23514';
  END IF;
  IF NEW.preset ? 'channel' AND (
    jsonb_typeof(NEW.preset->'channel') IS DISTINCT FROM 'object'
    OR NEW.preset->'channel'->'version' IS DISTINCT FROM '1'::jsonb
  ) THEN
    RAISE EXCEPTION 'Unsupported channel profile version' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION guard_revision_brand_preset() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_id text;
  target_status text;
  target_project text;
  target_brief jsonb;
  target_board jsonb;
  target_number integer;
  run_theme jsonb;
  selected_preset jsonb;
BEGIN
  IF TG_OP='UPDATE' THEN
    RAISE EXCEPTION 'Replace a draft binding transactionally' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN target_id := OLD.revision_id;
  ELSE
    target_id := NEW.revision_id;
    SELECT preset INTO selected_preset FROM brand_preset_versions
      WHERE preset_id=NEW.preset_id AND version=NEW.version;
    IF selected_preset ? 'channel' THEN
      -- Match the workflow lock order and serialize pointer/theme updates
      -- against creation of the immutable binding.
      PERFORM 1 FROM workflow_runs WHERE revision_id=target_id FOR UPDATE;
      PERFORM 1 FROM projects p JOIN revisions r ON r.project_id=p.id
        WHERE r.id=target_id FOR UPDATE OF p;
    END IF;
  END IF;
  SELECT status,project_id,brief,storyboard,revision_number
    INTO target_status,target_project,target_brief,target_board,target_number
    FROM revisions WHERE id=target_id FOR UPDATE;
  IF target_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Approved brand binding is immutable' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN
    IF EXISTS (
      SELECT 1 FROM brand_preset_versions
      WHERE preset_id=OLD.preset_id AND version=OLD.version AND preset ? 'channel'
    ) THEN
      RAISE EXCEPTION 'Channel draft binding is immutable' USING ERRCODE='23514';
    END IF;
    RETURN OLD;
  END IF;
  SELECT theme INTO run_theme FROM workflow_runs WHERE revision_id=target_id;
  IF selected_preset IS NULL OR run_theme IS DISTINCT FROM selected_preset->'theme'
    OR target_brief->>'themeId' IS DISTINCT FROM NEW.preset_id THEN
    RAISE EXCEPTION 'Brand binding differs from draft or workflow theme' USING ERRCODE='23514';
  END IF;
  IF selected_preset ? 'channel' THEN
    IF target_board IS NOT NULL OR target_number IS DISTINCT FROM 1
      OR NOT EXISTS (
        SELECT 1 FROM projects WHERE id=target_project AND current_draft_revision_id=target_id
      )
      OR EXISTS (SELECT 1 FROM jobs WHERE revision_id=target_id)
      OR target_brief->'audience' IS DISTINCT FROM selected_preset->'channel'->'audience'
      OR target_brief->'tone' IS DISTINCT FROM selected_preset->'channel'->'tone'
      OR target_brief->'language' IS DISTINCT FROM selected_preset->'channel'->'language'
      OR target_brief ? 'instructions'
    THEN
      RAISE EXCEPTION 'Channel binding requires a matching pristine initial draft' USING ERRCODE='23514';
    END IF;
  ELSIF target_board->>'themeId' IS DISTINCT FROM NEW.preset_id THEN
    RAISE EXCEPTION 'Brand binding differs from draft or workflow theme' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

-- Freeze channel drafts during the authoring-only stage. Do not silently
-- allow an unqualified legacy generation, regeneration or media route.
CREATE FUNCTION is_channel_bound_revision(target_id text) RETURNS boolean LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (
    SELECT 1 FROM revision_brand_presets b JOIN brand_preset_versions p
    ON p.preset_id=b.preset_id AND p.version=b.version
    WHERE b.revision_id=target_id AND p.preset ? 'channel'
  );
$$;

CREATE FUNCTION guard_channel_draft_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF is_channel_bound_revision(OLD.id) THEN
    RAISE EXCEPTION 'Channel draft awaits profile-aware workflow' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER channel_draft_guard BEFORE UPDATE OR DELETE ON revisions
FOR EACH ROW EXECUTE FUNCTION guard_channel_draft_change();

CREATE FUNCTION guard_channel_job_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Same revision lock used by binding insertion. A racing job and binding
  -- cannot both commit: whichever wins makes the other fail.
  PERFORM 1 FROM revisions WHERE id=NEW.revision_id FOR UPDATE;
  IF is_channel_bound_revision(NEW.revision_id) THEN
    RAISE EXCEPTION 'Channel draft requires profile-aware jobs' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER channel_job_guard BEFORE INSERT ON jobs
FOR EACH ROW EXECUTE FUNCTION guard_channel_job_insert();

CREATE FUNCTION guard_channel_draft_pointer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.current_draft_revision_id IS DISTINCT FROM OLD.current_draft_revision_id
    AND is_channel_bound_revision(OLD.current_draft_revision_id) THEN
    RAISE EXCEPTION 'Channel draft pointer is locked' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER channel_draft_pointer_guard BEFORE UPDATE OF current_draft_revision_id ON projects
FOR EACH ROW EXECUTE FUNCTION guard_channel_draft_pointer();
