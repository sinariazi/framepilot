CREATE TABLE projects (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  current_draft_revision_id text
);
CREATE TABLE revisions (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  project_id text NOT NULL REFERENCES projects(id),
  revision_number integer NOT NULL CHECK (revision_number > 0),
  status text NOT NULL CHECK (status IN ('draft','approved')),
  brief jsonb NOT NULL CHECK (jsonb_typeof(brief) = 'object'),
  storyboard jsonb CHECK (storyboard IS NULL OR jsonb_typeof(storyboard) = 'object'),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  CHECK ((status = 'draft' AND approved_at IS NULL) OR (status = 'approved' AND approved_at IS NOT NULL AND storyboard IS NOT NULL)),
  UNIQUE (project_id, revision_number),
  UNIQUE (project_id, id)
);
ALTER TABLE projects ADD CONSTRAINT project_draft_fk FOREIGN KEY (id,current_draft_revision_id) REFERENCES revisions(project_id,id);
CREATE TABLE assets (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  kind text NOT NULL CHECK (kind IN ('audio','video','image')),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object' AND metadata->>'id' = id AND metadata->>'sha256' = sha256 AND metadata->>'kind' = kind),
  created_at timestamptz NOT NULL
);
CREATE INDEX assets_sha_idx ON assets(sha256);
CREATE TABLE jobs (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  project_id text NOT NULL,
  revision_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('generate-storyboard','prepare-media','render')),
  input jsonb NOT NULL CHECK (jsonb_typeof(input) = 'object' AND input->>'projectId' = project_id AND input->>'revisionId' = revision_id AND input->>'kind' = kind),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, revision_id) REFERENCES revisions(project_id,id),
  UNIQUE (project_id,revision_id,id)
);
CREATE INDEX jobs_status_created_idx ON jobs(status,created_at,id);
CREATE INDEX jobs_revision_idx ON jobs(project_id,revision_id);
CREATE TABLE exports (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
  project_id text NOT NULL,
  revision_id text NOT NULL,
  job_id text NOT NULL UNIQUE,
  manifest jsonb NOT NULL CHECK (jsonb_typeof(manifest) = 'object' AND manifest->>'projectId' = project_id AND manifest->>'revisionId' = revision_id),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  relative_path text NOT NULL UNIQUE CHECK (relative_path ~ '^exports/[A-Za-z0-9][A-Za-z0-9_-]{0,63}/video[.]mp4$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id,revision_id,job_id) REFERENCES jobs(project_id,revision_id,id)
);
CREATE INDEX exports_revision_idx ON exports(project_id,revision_id);
