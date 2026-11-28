CREATE TABLE workflow_runs (
  revision_id text PRIMARY KEY,
  project_id text NOT NULL,
  theme jsonb NOT NULL CHECK (jsonb_typeof(theme)='object'),
  generation_version integer CHECK (generation_version>0),
  generation_job_id text REFERENCES jobs(id),
  generation_result jsonb,
  media_job_id text REFERENCES jobs(id),
  manifest_id text REFERENCES frozen_manifests(id),
  render_job_id text REFERENCES jobs(id),
  export_id text REFERENCES exports(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id,revision_id) REFERENCES revisions(project_id,id)
);
CREATE TABLE workflow_scene_media (
  revision_id text NOT NULL REFERENCES workflow_runs(revision_id),
  scene_id text NOT NULL CHECK (scene_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  speech jsonb NOT NULL CHECK (jsonb_typeof(speech)='object'),
  captions jsonb CHECK (captions IS NULL OR jsonb_typeof(captions)='object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(revision_id,scene_id)
);
CREATE TABLE workflow_jobs (
  job_id text PRIMARY KEY REFERENCES jobs(id),
  revision_id text NOT NULL REFERENCES workflow_runs(revision_id)
);
CREATE INDEX workflow_jobs_revision_idx ON workflow_jobs(revision_id);
