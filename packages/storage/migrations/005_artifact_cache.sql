ALTER TABLE workflow_runs ADD COLUMN source_revision_id text;
ALTER TABLE workflow_runs ADD CONSTRAINT workflow_source_revision_fk
  FOREIGN KEY (project_id,source_revision_id) REFERENCES revisions(project_id,id);
ALTER TABLE workflow_runs ADD CONSTRAINT workflow_source_distinct
  CHECK (source_revision_id IS NULL OR source_revision_id<>revision_id);
CREATE TABLE artifact_cache (
  project_id text NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK(kind IN ('speech','caption')),
  cache_key text NOT NULL CHECK(cache_key ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK(jsonb_typeof(record)='object'),
  record_sha256 text NOT NULL CHECK(record_sha256 ~ '^[a-f0-9]{64}$'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,kind,cache_key)
);
