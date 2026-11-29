ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN ('generate-storyboard','regenerate-scene','prepare-media','render','voice-preview','regenerate-media'));
CREATE UNIQUE INDEX one_active_media_regeneration_per_revision ON jobs(revision_id)
WHERE kind='regenerate-media' AND status IN ('queued','running');
