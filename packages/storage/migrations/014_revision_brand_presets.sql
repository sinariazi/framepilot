CREATE TABLE revision_brand_presets (
  revision_id text PRIMARY KEY REFERENCES workflow_runs(revision_id),
  preset_id text NOT NULL,
  version integer NOT NULL,
  FOREIGN KEY (preset_id,version) REFERENCES brand_preset_versions(preset_id,version)
);

-- A binding may change only while its owning revision is a draft. The
-- application serializes changes with its normal workflow/project locks.
CREATE FUNCTION guard_revision_brand_preset() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_id text;
DECLARE target_status text;
DECLARE brief_theme text;
DECLARE board_theme text;
DECLARE run_theme jsonb;
DECLARE selected_theme jsonb;
BEGIN
  IF TG_OP='UPDATE' THEN
    RAISE EXCEPTION 'Replace a draft binding transactionally' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN target_id := OLD.revision_id;
  ELSE target_id := NEW.revision_id; END IF;
  SELECT status,brief->>'themeId',storyboard->>'themeId'
    INTO target_status,brief_theme,board_theme FROM revisions
    WHERE id=target_id FOR UPDATE;
  IF target_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Approved brand binding is immutable' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  SELECT theme INTO run_theme FROM workflow_runs WHERE revision_id=target_id;
  SELECT preset->'theme' INTO selected_theme FROM brand_preset_versions
    WHERE preset_id=NEW.preset_id AND version=NEW.version;
  IF selected_theme IS NULL OR run_theme IS DISTINCT FROM selected_theme
    OR brief_theme IS DISTINCT FROM NEW.preset_id
    OR board_theme IS DISTINCT FROM NEW.preset_id THEN
    RAISE EXCEPTION 'Brand binding differs from draft or workflow theme' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER revision_brand_guard BEFORE INSERT OR UPDATE OR DELETE ON revision_brand_presets
FOR EACH ROW EXECUTE FUNCTION guard_revision_brand_preset();
CREATE TRIGGER revision_brand_no_truncate BEFORE TRUNCATE ON revision_brand_presets
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();

CREATE FUNCTION guard_bound_revision_theme() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_id text;
BEGIN
  SELECT preset_id INTO selected_id FROM revision_brand_presets WHERE revision_id=OLD.id;
  IF FOUND AND (NEW.brief->>'themeId' IS DISTINCT FROM selected_id
    OR NEW.storyboard->>'themeId' IS DISTINCT FROM selected_id) THEN
    RAISE EXCEPTION 'Bound revision theme cannot drift' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER bound_revision_theme_guard BEFORE UPDATE ON revisions
FOR EACH ROW EXECUTE FUNCTION guard_bound_revision_theme();

CREATE FUNCTION guard_bound_workflow_theme() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE selected_theme jsonb;
BEGIN
  SELECT p.preset->'theme' INTO selected_theme FROM revision_brand_presets b
    JOIN brand_preset_versions p ON p.preset_id=b.preset_id AND p.version=b.version
    WHERE b.revision_id=OLD.revision_id;
  IF FOUND AND NEW.theme IS DISTINCT FROM selected_theme THEN
    RAISE EXCEPTION 'Bound workflow theme cannot drift' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER bound_workflow_theme_guard BEFORE UPDATE OF theme ON workflow_runs
FOR EACH ROW EXECUTE FUNCTION guard_bound_workflow_theme();
