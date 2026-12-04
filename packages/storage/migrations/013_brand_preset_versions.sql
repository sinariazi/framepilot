CREATE TABLE brand_preset_versions (
  preset_id text NOT NULL CHECK (preset_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  version integer NOT NULL CHECK (version > 0),
  preset jsonb NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (preset_id, version),
  CHECK (jsonb_typeof(preset)='object'
    AND preset->'schemaVersion' IS NOT DISTINCT FROM '1'::jsonb
    AND preset->'revision' IS NOT DISTINCT FROM to_jsonb(version)
    AND preset->'theme'->'id' IS NOT DISTINCT FROM to_jsonb(preset_id))
);

-- Serialize appends per stable preset ID, including direct inserts.
CREATE FUNCTION guard_brand_preset_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous_version integer;
BEGIN
  PERFORM pg_advisory_xact_lock(741056038, hashtext(NEW.preset_id));
  SELECT coalesce(max(version),0) INTO previous_version
  FROM brand_preset_versions WHERE preset_id=NEW.preset_id;
  IF NEW.version::bigint <> previous_version::bigint+1 THEN
    RAISE EXCEPTION 'Brand preset version must be the next version' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER brand_preset_insert_guard BEFORE INSERT ON brand_preset_versions
FOR EACH ROW EXECUTE FUNCTION guard_brand_preset_insert();

CREATE TRIGGER brand_preset_immutable BEFORE UPDATE OR DELETE ON brand_preset_versions
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();
CREATE TRIGGER brand_preset_no_truncate BEFORE TRUNCATE ON brand_preset_versions
FOR EACH STATEMENT EXECUTE FUNCTION reject_snapshot_change();
