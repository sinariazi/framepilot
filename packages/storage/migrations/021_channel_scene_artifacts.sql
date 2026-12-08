-- Immutable internal authoring artifacts; not approved render manifests.
-- Existing profile bindings and the channel job prohibition remain intact.
CREATE TABLE channel_scene_artifacts (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  project_id text NOT NULL,
  revision_id text NOT NULL REFERENCES revision_brand_presets(revision_id),
  scene_id text NOT NULL CHECK (scene_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  preset_id text NOT NULL,
  version integer NOT NULL,
  audio_asset_id text NOT NULL REFERENCES assets(id),
  artifact jsonb NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id,revision_id) REFERENCES revisions(project_id,id),
  FOREIGN KEY (preset_id,version) REFERENCES brand_preset_versions(preset_id,version),
  CHECK (jsonb_typeof(artifact)='object'
    AND artifact->'version' IS NOT DISTINCT FROM '1'::jsonb
    AND artifact->>'id' IS NOT DISTINCT FROM id
    AND artifact->>'projectId' IS NOT DISTINCT FROM project_id
    AND artifact->'source'->>'revisionId' IS NOT DISTINCT FROM revision_id
    AND artifact->'source'->>'sceneId' IS NOT DISTINCT FROM scene_id
    AND artifact->'source'->>'audioAssetId' IS NOT DISTINCT FROM audio_asset_id
    AND artifact->'reference'->>'presetId' IS NOT DISTINCT FROM preset_id
    AND artifact->'reference'->'presetVersion' IS NOT DISTINCT FROM to_jsonb(version))
);
CREATE INDEX channel_scene_revision_idx
  ON channel_scene_artifacts(project_id,revision_id,scene_id);

CREATE FUNCTION guard_channel_scene_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  selected jsonb;
  profile_digest text;
  draft_format jsonb;
  audio jsonb;
BEGIN
  SELECT p.preset,p.sha256,r.brief->'format'
    INTO selected,profile_digest,draft_format
    FROM revisions r JOIN revision_brand_presets b ON b.revision_id=r.id
    JOIN brand_preset_versions p ON p.preset_id=b.preset_id AND p.version=b.version
    WHERE r.project_id=NEW.project_id AND r.id=NEW.revision_id
      AND r.status='draft' AND b.preset_id=NEW.preset_id AND b.version=NEW.version
      AND p.preset ? 'channel';
  SELECT metadata INTO audio FROM assets
    WHERE id=NEW.audio_asset_id AND kind='audio' FOR SHARE;
  IF selected IS NULL OR audio IS NULL
    OR NEW.artifact->'profileSnapshot' IS DISTINCT FROM selected
    OR NEW.artifact->>'profileSha256' IS DISTINCT FROM profile_digest
    OR NEW.artifact->'format' IS DISTINCT FROM draft_format
    OR NEW.artifact->'source'->'fps' IS DISTINCT FROM draft_format->'fps'
    OR NEW.artifact->'narrationSettings' IS DISTINCT FROM selected->'channel'->'narration'
    OR NEW.artifact->'audioAsset' IS DISTINCT FROM audio
    OR NEW.artifact->'source'->>'audioSha256' IS DISTINCT FROM audio->>'sha256'
    OR NEW.artifact->'source'->'audioDurationMs' IS DISTINCT FROM audio->'durationMs'
  THEN
    RAISE EXCEPTION 'Scene artifact differs from channel binding or registered audio'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER channel_scene_insert_guard BEFORE INSERT ON channel_scene_artifacts
FOR EACH ROW EXECUTE FUNCTION guard_channel_scene_insert();
CREATE TRIGGER channel_scene_immutable BEFORE UPDATE OR DELETE ON channel_scene_artifacts
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER channel_scene_no_truncate BEFORE TRUNCATE ON channel_scene_artifacts
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();
