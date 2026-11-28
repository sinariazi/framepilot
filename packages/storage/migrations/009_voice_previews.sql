ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN ('generate-storyboard','regenerate-scene','prepare-media','render','voice-preview'));
CREATE UNIQUE INDEX one_active_voice_preview_per_revision ON jobs(revision_id)
WHERE kind='voice-preview' AND status IN ('queued','running');
CREATE TABLE voice_previews (
  job_id text PRIMARY KEY REFERENCES workflow_jobs(job_id),
  asset_id text NOT NULL REFERENCES assets(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION guard_voice_preview() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Voice preview is immutable' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM jobs j JOIN assets a ON a.id=NEW.asset_id
    WHERE j.id=NEW.job_id AND j.kind='voice-preview' AND j.status='completed'
      AND j.queue_managed AND a.kind='audio' AND a.metadata->>'mimeType'='audio/wav'
  ) THEN RAISE EXCEPTION 'Voice preview requires completed job and WAV' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER voice_preview_guard BEFORE INSERT OR UPDATE OR DELETE ON voice_previews
FOR EACH ROW EXECUTE FUNCTION guard_voice_preview();
