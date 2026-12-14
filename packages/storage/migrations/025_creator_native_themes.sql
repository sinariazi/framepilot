-- Versioned native themes use the existing append-only registry. Preserve all
-- prior bytes, record types, and the locked channel-profile production guard.
DO $native_preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM brand_preset_versions WHERE preset ? 'nativeWorkflow') THEN
    RAISE EXCEPTION 'Existing native theme marker requires operator review' USING ERRCODE='23514';
  END IF;
END;
$native_preflight$;

CREATE OR REPLACE FUNCTION guard_brand_preset_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous_version integer;
  previous_kind text;
  next_kind text;
BEGIN
  PERFORM pg_advisory_xact_lock(741056038, hashtext(NEW.preset_id));
  SELECT version, CASE WHEN preset ? 'channel' THEN 'channel'
    WHEN preset ? 'nativeWorkflow' THEN 'native' ELSE 'brand' END
    INTO previous_version,previous_kind FROM brand_preset_versions
    WHERE preset_id=NEW.preset_id ORDER BY version DESC LIMIT 1;
  next_kind := CASE WHEN NEW.preset ? 'channel' THEN 'channel'
    WHEN NEW.preset ? 'nativeWorkflow' THEN 'native' ELSE 'brand' END;
  IF NEW.version::bigint <> coalesce(previous_version,0)::bigint+1 THEN
    RAISE EXCEPTION 'Brand preset version must be the next version' USING ERRCODE='23514';
  END IF;
  IF previous_version IS NOT NULL AND previous_kind IS DISTINCT FROM next_kind THEN
    RAISE EXCEPTION 'Brand preset record kind cannot change' USING ERRCODE='23514';
  END IF;
  IF NEW.preset ? 'channel' AND (
    jsonb_typeof(NEW.preset->'channel') IS DISTINCT FROM 'object'
    OR NEW.preset->'channel'->'version' IS DISTINCT FROM '1'::jsonb
    OR NEW.preset ? 'nativeWorkflow'
  ) THEN
    RAISE EXCEPTION 'Unsupported channel profile version' USING ERRCODE='23514';
  END IF;
  IF next_kind='native' AND (
    NEW.preset->'nativeWorkflow' IS DISTINCT FROM '1'::jsonb
    OR NEW.preset - ARRAY['schemaVersion','revision','theme','nativeWorkflow']::text[] <> '{}'::jsonb
  ) THEN
    RAISE EXCEPTION 'Unsupported native theme contract' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

-- A video keeps one exact native theme for all its successor revisions.
-- No copies of theme JSON, no migration of existing projects.
CREATE TABLE creator_native_project_themes (
  project_id text PRIMARY KEY REFERENCES projects(id),
  preset_id text NOT NULL,
  version integer NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  FOREIGN KEY (preset_id,version) REFERENCES brand_preset_versions(preset_id,version)
);
CREATE FUNCTION guard_native_project_theme_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected jsonb; selected_digest text; draft_id text; group_id text;
BEGIN
  SELECT current_draft_revision_id INTO draft_id FROM projects WHERE id=NEW.project_id FOR UPDATE;
  -- Lock the initial revision as well, matching the existing job guard.
  PERFORM 1 FROM revisions WHERE id=draft_id FOR UPDATE;
  SELECT preset,sha256 INTO selected,selected_digest FROM brand_preset_versions
    WHERE preset_id=NEW.preset_id AND version=NEW.version;
  IF selected->'nativeWorkflow' IS DISTINCT FROM '1'::jsonb OR selected_digest IS DISTINCT FROM NEW.sha256
    OR draft_id IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM revisions r JOIN workflow_runs w ON w.revision_id=r.id AND w.project_id=r.project_id
      WHERE r.id=draft_id AND r.project_id=NEW.project_id AND r.status='draft'
      AND r.revision_number=1 AND r.storyboard IS NULL AND r.brief->>'themeId'=NEW.preset_id
      AND w.theme=selected->'theme'
    )
    OR (SELECT count(*) FROM revisions WHERE project_id=NEW.project_id) <> 1
    OR EXISTS (SELECT 1 FROM jobs WHERE project_id=NEW.project_id)
    OR EXISTS (SELECT 1 FROM revision_brand_presets WHERE revision_id=draft_id)
  THEN
    RAISE EXCEPTION 'Native theme requires matching pristine project' USING ERRCODE='23514';
  END IF;
  SELECT channel_id INTO group_id FROM creator_channel_projects WHERE project_id=NEW.project_id;
  IF group_id IS NOT NULL THEN
    PERFORM 1 FROM creator_channels WHERE id=group_id FOR SHARE;
    IF NOT EXISTS (SELECT 1 FROM creator_channel_themes WHERE channel_id=group_id
      AND preset_id=NEW.preset_id AND version=NEW.version AND sha256=NEW.sha256) THEN
      RAISE EXCEPTION 'Native theme does not match creator channel selection' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER native_project_theme_insert_guard BEFORE INSERT ON creator_native_project_themes
FOR EACH ROW EXECUTE FUNCTION guard_native_project_theme_insert();
CREATE TRIGGER native_project_theme_immutable BEFORE UPDATE OR DELETE ON creator_native_project_themes
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER native_project_theme_no_truncate BEFORE TRUNCATE ON creator_native_project_themes
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();

CREATE FUNCTION guard_native_revision_identity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_id text;
BEGIN
  SELECT preset_id INTO selected_id FROM creator_native_project_themes WHERE project_id=NEW.project_id;
  IF FOUND AND (NEW.brief->>'themeId' IS DISTINCT FROM selected_id
    OR (NEW.storyboard IS NOT NULL AND NEW.storyboard->>'themeId' IS DISTINCT FROM selected_id)) THEN
    RAISE EXCEPTION 'Native project theme cannot drift' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER native_revision_identity_guard BEFORE INSERT OR UPDATE ON revisions
FOR EACH ROW EXECUTE FUNCTION guard_native_revision_identity();

CREATE FUNCTION guard_native_run_theme() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_theme jsonb;
BEGIN
  SELECT p.preset->'theme' INTO selected_theme FROM creator_native_project_themes b
    JOIN brand_preset_versions p ON p.preset_id=b.preset_id AND p.version=b.version
    WHERE b.project_id=NEW.project_id;
  IF FOUND AND NEW.theme IS DISTINCT FROM selected_theme THEN
    RAISE EXCEPTION 'Native project theme cannot drift' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER native_run_theme_guard BEFORE INSERT OR UPDATE ON workflow_runs
FOR EACH ROW EXECUTE FUNCTION guard_native_run_theme();

-- Native projects cannot switch to the incompatible brand/locked-profile
-- path. Native records cannot be bound by the legacy brand table at all.
CREATE FUNCTION guard_native_brand_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM creator_native_project_themes b
    JOIN revisions r ON r.project_id=b.project_id WHERE r.id=NEW.revision_id)
    OR EXISTS (SELECT 1 FROM brand_preset_versions WHERE preset_id=NEW.preset_id
      AND version=NEW.version AND preset ? 'nativeWorkflow') THEN
    RAISE EXCEPTION 'Native project theme is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER native_brand_binding_guard BEFORE INSERT ON revision_brand_presets
FOR EACH ROW EXECUTE FUNCTION guard_native_brand_binding();

-- The existing frozen manifest contract checks the storyboard theme ID.
-- Native projects additionally require the full saved theme bytes, not just
-- its identifier. Legacy frozen manifests are unaffected.
CREATE FUNCTION guard_native_frozen_theme() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_theme jsonb;
BEGIN
  SELECT p.preset->'theme' INTO selected_theme FROM creator_native_project_themes b
    JOIN brand_preset_versions p ON p.preset_id=b.preset_id AND p.version=b.version
    WHERE b.project_id=NEW.project_id;
  IF FOUND AND NEW.manifest->'theme' IS DISTINCT FROM selected_theme THEN
    RAISE EXCEPTION 'Native project theme cannot drift' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER native_frozen_theme_guard BEFORE INSERT ON frozen_manifests
FOR EACH ROW EXECUTE FUNCTION guard_native_frozen_theme();
