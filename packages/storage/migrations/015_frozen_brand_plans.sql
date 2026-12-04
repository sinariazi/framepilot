CREATE TABLE frozen_brand_plans (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  project_id text NOT NULL,
  revision_id text NOT NULL REFERENCES revision_brand_presets(revision_id),
  preset_id text NOT NULL,
  version integer NOT NULL,
  plan jsonb NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id,revision_id) REFERENCES revisions(project_id,id),
  FOREIGN KEY (preset_id,version) REFERENCES brand_preset_versions(preset_id,version),
  CHECK (jsonb_typeof(plan)='object'
    AND plan->'schemaVersion' IS NOT DISTINCT FROM '1'::jsonb
    AND plan->>'kind' IS NOT DISTINCT FROM 'brand-render-plan'
    AND plan->'content'->>'id' IS NOT DISTINCT FROM id
    AND plan->'content'->>'projectId' IS NOT DISTINCT FROM project_id
    AND plan->'content'->>'revisionId' IS NOT DISTINCT FROM revision_id
    AND plan->'preset'->'theme'->>'id' IS NOT DISTINCT FROM preset_id
    AND plan->'preset'->'revision' IS NOT DISTINCT FROM to_jsonb(version))
);
CREATE INDEX frozen_brand_revision_idx ON frozen_brand_plans(project_id,revision_id);

CREATE FUNCTION guard_frozen_brand_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  board jsonb;
  selected jsonb;
BEGIN
  SELECT r.storyboard,p.preset INTO board,selected
  FROM revisions r JOIN revision_brand_presets b ON b.revision_id=r.id
  JOIN brand_preset_versions p ON p.preset_id=b.preset_id AND p.version=b.version
  WHERE r.project_id=NEW.project_id AND r.id=NEW.revision_id
    AND r.status='approved' AND b.preset_id=NEW.preset_id AND b.version=NEW.version;
  IF board IS NULL OR selected IS NULL
    OR NEW.plan->'preset' IS DISTINCT FROM selected
    OR NEW.plan->'content'->'theme' IS DISTINCT FROM selected->'theme'
    OR NEW.plan->'content'->'title' IS DISTINCT FROM board->'title'
    OR NEW.plan->'content'->'format' IS DISTINCT FROM board->'format'
    OR (SELECT jsonb_agg(value->'scene' ORDER BY ord)
        FROM jsonb_array_elements(NEW.plan->'content'->'scenes')
        WITH ORDINALITY AS items(value,ord)) IS DISTINCT FROM board->'scenes'
    OR jsonb_typeof(NEW.plan->'content'->'assets') IS DISTINCT FROM 'array'
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.plan->'content'->'assets') AS item(value)
        LEFT JOIN assets a ON a.id=item.value->>'id'
        WHERE a.metadata IS DISTINCT FROM item.value)
  THEN RAISE EXCEPTION 'Brand plan must match approved revision, preset and registered assets'
    USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER frozen_brand_insert_guard BEFORE INSERT ON frozen_brand_plans
FOR EACH ROW EXECUTE FUNCTION guard_frozen_brand_insert();
CREATE TRIGGER frozen_brand_immutable BEFORE UPDATE OR DELETE ON frozen_brand_plans
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER frozen_brand_no_truncate BEFORE TRUNCATE ON frozen_brand_plans
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();

-- Keep all old renderer/job paths closed for a bound revision.
-- This does not rewrite or revalidate existing historical rows.
CREATE FUNCTION reject_legacy_brand_freeze() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM revision_brand_presets WHERE revision_id=NEW.revision_id)
  THEN RAISE EXCEPTION 'Brand plan requires explicit brand-aware routing'
    USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER legacy_brand_freeze_guard BEFORE INSERT ON frozen_manifests
FOR EACH ROW EXECUTE FUNCTION reject_legacy_brand_freeze();
