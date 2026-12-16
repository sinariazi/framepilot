-- Authoring metadata only. Existing channel, brand, theme, project, revision,
-- media and render tables/constraints remain unchanged.
CREATE TABLE creator_channel_editorial_styles (
  channel_id text NOT NULL REFERENCES creator_channels(id),
  version integer NOT NULL CHECK (version > 0),
  style jsonb NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, version),
  CHECK (jsonb_typeof(style)='object'
    AND style->'schemaVersion' IS NOT DISTINCT FROM '1'::jsonb
    AND style->'version' IS NOT DISTINCT FROM to_jsonb(version)
    AND style->'channelId' IS NOT DISTINCT FROM to_jsonb(channel_id)
    AND coalesce(style->>'reviewStatus','') IN ('draft','approved'))
);

CREATE FUNCTION guard_channel_editorial_style_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE head integer; current_edit integer; theme_count integer;
BEGIN
  -- Same channel row lock serializes with roster replacement and appends.
  SELECT edit_version INTO current_edit FROM creator_channels
    WHERE id=NEW.channel_id FOR UPDATE;
  IF NOT FOUND OR NEW.style->'channelEditVersion' IS DISTINCT FROM to_jsonb(current_edit) THEN
    RAISE EXCEPTION 'Editorial style channel roster changed' USING ERRCODE='23514';
  END IF;
  SELECT coalesce(max(version),0) INTO head
    FROM creator_channel_editorial_styles WHERE channel_id=NEW.channel_id;
  IF NEW.version::bigint <> head::bigint+1 THEN
    RAISE EXCEPTION 'Editorial style must be next version' USING ERRCODE='23514';
  END IF;
  IF jsonb_typeof(NEW.style->'themeStyles') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Editorial style requires theme roster' USING ERRCODE='23514';
  END IF;
  SELECT count(*) INTO theme_count FROM creator_channel_themes WHERE channel_id=NEW.channel_id;
  IF jsonb_array_length(NEW.style->'themeStyles') <> theme_count
    OR EXISTS (
      SELECT 1 FROM creator_channel_themes t
      WHERE t.channel_id=NEW.channel_id AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(NEW.style->'themeStyles') s
        WHERE s->'reference' = jsonb_build_object('presetId',t.preset_id,'presetVersion',t.version,'sha256',t.sha256)
      )
    ) THEN
    RAISE EXCEPTION 'Editorial style theme roster mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER editorial_style_insert_guard BEFORE INSERT ON creator_channel_editorial_styles
FOR EACH ROW EXECUTE FUNCTION guard_channel_editorial_style_insert();
CREATE TRIGGER editorial_style_immutable BEFORE UPDATE OR DELETE ON creator_channel_editorial_styles
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER editorial_style_no_truncate BEFORE TRUNCATE ON creator_channel_editorial_styles
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();
