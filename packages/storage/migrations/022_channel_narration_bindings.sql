-- Separate authored channel snapshots from legacy revision/job consumers.
-- The existing channel draft and job guards remain enabled.
CREATE TABLE channel_storyboards (
  revision_id text PRIMARY KEY REFERENCES revision_brand_presets(revision_id),
  project_id text NOT NULL,
  edit_version integer NOT NULL CHECK (edit_version > 0),
  profile_sha256 text NOT NULL CHECK (profile_sha256 ~ '^[a-f0-9]{64}$'),
  revision_sha256 text NOT NULL CHECK (revision_sha256 ~ '^[a-f0-9]{64}$'),
  storyboard jsonb NOT NULL CHECK (jsonb_typeof(storyboard)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id,revision_id) REFERENCES revisions(project_id,id)
);

CREATE FUNCTION guard_channel_storyboard_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  selected jsonb;
  profile_digest text;
  draft_brief jsonb;
  draft_version integer;
BEGIN
  SELECT p.preset,p.sha256,r.brief,r.edit_version
    INTO selected,profile_digest,draft_brief,draft_version
    FROM revisions r JOIN revision_brand_presets b ON b.revision_id=r.id
    JOIN brand_preset_versions p ON p.preset_id=b.preset_id AND p.version=b.version
    JOIN projects j ON j.id=r.project_id AND j.current_draft_revision_id=r.id
    WHERE r.project_id=NEW.project_id AND r.id=NEW.revision_id
      AND r.status='draft' AND r.storyboard IS NULL AND p.preset ? 'channel'
    FOR SHARE OF r;
  IF selected IS NULL OR draft_version IS DISTINCT FROM NEW.edit_version
    OR profile_digest IS DISTINCT FROM NEW.profile_sha256
    OR NEW.storyboard->'themeId' IS DISTINCT FROM draft_brief->'themeId'
    OR NEW.storyboard->'format' IS DISTINCT FROM draft_brief->'format'
    OR jsonb_typeof(NEW.storyboard->'scenes') IS DISTINCT FROM 'array'
  THEN
    RAISE EXCEPTION 'Channel storyboard differs from exact draft binding'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER channel_storyboard_insert_guard BEFORE INSERT ON channel_storyboards
FOR EACH ROW EXECUTE FUNCTION guard_channel_storyboard_insert();
CREATE TRIGGER channel_storyboard_immutable BEFORE UPDATE OR DELETE ON channel_storyboards
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER channel_storyboard_no_truncate BEFORE TRUNCATE ON channel_storyboards
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();

CREATE TABLE channel_narration_bindings (
  revision_id text NOT NULL REFERENCES channel_storyboards(revision_id),
  scene_id text NOT NULL CHECK (scene_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  audio_asset_id text NOT NULL REFERENCES assets(id),
  receipt jsonb NOT NULL CHECK (jsonb_typeof(receipt)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (revision_id,scene_id),
  UNIQUE (receipt_sha256),
  CHECK (receipt->'version' IS NOT DISTINCT FROM '1'::jsonb
    AND receipt->'source'->>'revisionId' IS NOT DISTINCT FROM revision_id
    AND receipt->'source'->>'sceneId' IS NOT DISTINCT FROM scene_id
    AND receipt->'source'->>'audioAssetId' IS NOT DISTINCT FROM audio_asset_id)
);

CREATE FUNCTION guard_channel_narration_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  board channel_storyboards%ROWTYPE;
  selected jsonb;
  audio jsonb;
BEGIN
  SELECT * INTO board FROM channel_storyboards WHERE revision_id=NEW.revision_id;
  SELECT p.preset INTO selected FROM revision_brand_presets b
    JOIN brand_preset_versions p ON p.preset_id=b.preset_id AND p.version=b.version
    WHERE b.revision_id=NEW.revision_id;
  SELECT metadata INTO audio FROM assets
    WHERE id=NEW.audio_asset_id AND kind='audio' FOR SHARE;
  IF board.revision_id IS NULL OR selected IS NULL OR audio IS NULL
    OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(board.storyboard->'scenes') AS s
      WHERE s->>'id'=NEW.scene_id)
    OR NEW.receipt->>'projectId' IS DISTINCT FROM board.project_id
    OR NEW.receipt->>'profileSha256' IS DISTINCT FROM board.profile_sha256
    OR NEW.receipt->>'revisionSha256' IS DISTINCT FROM board.revision_sha256
    OR NEW.receipt->'reference'->'presetId' IS DISTINCT FROM selected->'theme'->'id'
    OR NEW.receipt->'reference'->'presetVersion' IS DISTINCT FROM selected->'revision'
    OR NEW.receipt->'format' IS DISTINCT FROM board.storyboard->'format'
    OR NEW.receipt->'settings' IS DISTINCT FROM selected->'channel'->'narration'
    OR NEW.receipt->'language' IS DISTINCT FROM selected->'channel'->'language'
    OR NEW.receipt->'audioAsset' IS DISTINCT FROM audio
    OR audio->>'mimeType' IS DISTINCT FROM 'audio/wav'
    OR audio->'provenance'->>'source' IS DISTINCT FROM 'generated'
    OR audio->'provenance'->>'provider' IS DISTINCT FROM 'kokoro-onnx-v1.0'
    OR NEW.receipt->'source'->'audioSha256' IS DISTINCT FROM audio->'sha256'
    OR NEW.receipt->'source'->'audioDurationMs' IS DISTINCT FROM audio->'durationMs'
  THEN
    RAISE EXCEPTION 'Channel narration differs from storyboard or registered audio'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER channel_narration_insert_guard BEFORE INSERT ON channel_narration_bindings
FOR EACH ROW EXECUTE FUNCTION guard_channel_narration_insert();
CREATE TRIGGER channel_narration_immutable BEFORE UPDATE OR DELETE ON channel_narration_bindings
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER channel_narration_no_truncate BEFORE TRUNCATE ON channel_narration_bindings
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();
