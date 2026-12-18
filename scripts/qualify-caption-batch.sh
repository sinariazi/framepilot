#!/usr/bin/env bash
# Read-only qualification on the existing local Mac image. Missing speech and
# alignment are synthesized only inside the disposable container's tmpfs.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
revision="${1:-}"
[[ $# -eq 1 && "$revision" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]
[[ "$(uname -m)" == arm64 && "$(docker context show)" == desktop-linux ]]
[[ -z "${DOCKER_HOST:-}" && -z "${DOCKER_CONTEXT:-}" ]]
for path in data/assets models/kokoro/kokoro-v1.0.onnx models/kokoro/voices-v1.0.bin models/whisper/ggml-base.en.bin; do
  test -e "$path"
done
test "$(docker exec framepilot-db-1 psql -X -U framepilot -d framepilot -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM jobs WHERE status IN ('queued','running');")" = 0
image="$(docker inspect --format '{{.Image}}' framepilot-worker-1)"
test "$(docker inspect --format '{{.State.Running}}' framepilot-worker-1)" = true
printf 'Isolated caption qualification: %s using %s\n' "$revision" "$image"
# Read, never update, the current approved revision and saved raw checkpoints.
docker exec -i framepilot-db-1 psql -X -U framepilot -d framepilot -At -v ON_ERROR_STOP=1 -c "
SELECT jsonb_build_object(
 'revisionId', r.id, 'status', r.status, 'storyboard', r.storyboard,
 'brief', r.brief, 'jobStatus', j.status, 'settings', j.input->'narrationSettings',
 'checkpoints', COALESCE((SELECT jsonb_agg(jsonb_build_object('sceneId',m.scene_id,'speech',m.speech,'captions',m.captions))
    FROM workflow_scene_media m WHERE m.revision_id=r.id), '[]'::jsonb))
FROM revisions r JOIN workflow_runs w ON w.revision_id=r.id
JOIN jobs j ON j.id=w.media_job_id WHERE r.id='$revision';" |
docker run --rm -i --pull=never --network none --read-only --memory 6g --shm-size 1g \
  --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,size=1g,mode=1777 \
  -e HOME=/tmp -e XDG_CACHE_HOME=/tmp/cache -e PYTHONDONTWRITEBYTECODE=1 \
  --mount "type=bind,src=$root/data/assets,dst=/live-data/assets,readonly" \
  --mount "type=bind,src=$root/models/kokoro/kokoro-v1.0.onnx,dst=/app/models/kokoro/kokoro-v1.0.onnx,readonly" \
  --mount "type=bind,src=$root/models/kokoro/voices-v1.0.bin,dst=/app/models/kokoro/voices-v1.0.bin,readonly" \
  --mount "type=bind,src=$root/models/whisper/ggml-base.en.bin,dst=/app/models/whisper/ggml-base.en.bin,readonly" \
  --mount "type=bind,src=$root/packages/media/src,dst=/app/packages/media/src,readonly" \
  --mount "type=bind,src=$root/apps/worker/src/caption-batch-preflight.ts,dst=/app/apps/worker/src/caption-batch-preflight.ts,readonly" \
  "$image" node --import tsx src/caption-batch-preflight.ts
