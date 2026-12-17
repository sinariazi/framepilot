-- Recoverable deletion. Never remove immutable revisions, manifests or media.
CREATE TABLE project_trash (
  project_id text PRIMARY KEY REFERENCES projects(id),
  deleted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION guard_project_trash() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM projects WHERE id=NEW.project_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM jobs WHERE project_id=NEW.project_id
             AND status IN ('queued','running')) THEN
    RAISE EXCEPTION 'Cancel or finish active video jobs before deleting' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER project_trash_insert_guard BEFORE INSERT ON project_trash
FOR EACH ROW EXECUTE FUNCTION guard_project_trash();

-- Serialize new work with deletion, including legacy/direct job submissions.
CREATE FUNCTION guard_trashed_project_work() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM projects WHERE id=NEW.project_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM project_trash WHERE project_id=NEW.project_id) THEN
    RAISE EXCEPTION 'Restore deleted video before starting work' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER project_trash_job_guard BEFORE INSERT ON jobs
FOR EACH ROW EXECUTE FUNCTION guard_trashed_project_work();
CREATE TRIGGER project_trash_revision_guard BEFORE INSERT OR UPDATE ON revisions
FOR EACH ROW EXECUTE FUNCTION guard_trashed_project_work();

-- A stale library edit cannot rename a project after its deletion commits.
CREATE FUNCTION guard_trashed_project_title() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM project_trash WHERE project_id=NEW.id) THEN
    RAISE EXCEPTION 'Restore deleted video before starting work' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER project_trash_title_guard BEFORE UPDATE OF title ON projects
FOR EACH ROW EXECUTE FUNCTION guard_trashed_project_title();
