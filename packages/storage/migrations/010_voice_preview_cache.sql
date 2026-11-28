-- Cache pointers are replaceable; historical preview publications remain immutable.
CREATE TABLE voice_preview_cache (
  project_id text NOT NULL REFERENCES projects(id),
  cache_key text NOT NULL CHECK (cache_key ~ '^[a-f0-9]{64}$'),
  asset_id text NOT NULL REFERENCES assets(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,cache_key)
);
