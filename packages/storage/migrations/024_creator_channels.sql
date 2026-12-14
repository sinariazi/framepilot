-- Additive creator grouping. Existing projects, presets, revision bindings,
-- manifests and production guards are untouched. No implicit membership.
CREATE TABLE creator_channels (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  default_preset_id text NOT NULL,
  edit_version integer NOT NULL DEFAULT 1 CHECK (edit_version > 0)
);

CREATE TABLE creator_channel_themes (
  channel_id text NOT NULL REFERENCES creator_channels(id),
  preset_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  position integer NOT NULL CHECK (position BETWEEN 1 AND 100),
  PRIMARY KEY (channel_id,preset_id),
  UNIQUE (channel_id,position),
  FOREIGN KEY (preset_id,version) REFERENCES brand_preset_versions(preset_id,version)
);

-- Guarantees a nonempty roster and that the default is a member. Deferral
-- allows the header and its themes to be written in one transaction.
ALTER TABLE creator_channels ADD CONSTRAINT creator_channel_default_theme_fk
  FOREIGN KEY (id,default_preset_id)
  REFERENCES creator_channel_themes(channel_id,preset_id)
  DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION guard_creator_theme_digest() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM brand_preset_versions
    WHERE preset_id=NEW.preset_id AND version=NEW.version AND sha256=NEW.sha256
  ) THEN
    RAISE EXCEPTION 'Creator theme version or digest mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER creator_theme_digest_guard BEFORE INSERT OR UPDATE ON creator_channel_themes
FOR EACH ROW EXECUTE FUNCTION guard_creator_theme_digest();

-- Membership is independent of the chosen preset. Changing a channel's
-- current theme roster cannot rewrite a project's immutable revision binding.
CREATE TABLE creator_channel_projects (
  project_id text PRIMARY KEY REFERENCES projects(id),
  channel_id text NOT NULL REFERENCES creator_channels(id)
);
CREATE INDEX creator_channel_projects_channel_idx
  ON creator_channel_projects(channel_id,project_id);
