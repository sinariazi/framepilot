# Storage recovery and retention — current procedure

The owner reports that roughly 90 GB free before FramePilot has fallen to a limited amount. The repository's current tracked files total about 10 MB before Git overhead; actual reclaimable space is on the Mac and has not been measured. Large local media, scratch renders, Python/Node caches, model weights, Docker images/build cache and backups are candidates, not an inventory. Git history does not preserve ignored local media or model files.

## 1. Read-only inventory, then choose exact targets

Run from the existing FramePilot checkout. Do not start a build, render, backup duplication or model download. Let active jobs finish or cancel through the application; ensure no experimental render, writer or build is using a proposed target. Never stop or remove the database merely to reclaim space.

```bash
bash <<'AUDIT'
set -eu
root="$(git rev-parse --show-toplevel)"
cd "$root"
printf '\n=== Host free space ===\n'
df -h "$root" "$HOME"
printf '\n=== Checkout and local directories (KiB, allocated) ===\n'
for p in "$root/.git" "$root/tmp" "$root/data" "$root/backups" "$root/models" "$root/node_modules" "$root/apps/studio/.next" "$root/playwright-report" "$root/test-results" "$HOME/.local/share/framepilot" "$HOME/.ollama/models" "$HOME/.cache" "$HOME/Library/Caches" "$HOME/Library/Containers/com.docker.docker/Data/vms" "/Applications/Blender.app"; do
  if [ -e "$p" ] && [ ! -L "$p" ]; then du -sk "$p" 2>/dev/null || true; fi
done | sort -nr
printf '\n=== FramePilot generated job directories ===\n'
for parent in "$root/tmp" "$root/backups" "$HOME/.local/share/framepilot" "$HOME/.local/share/framepilot/cinematic" "$HOME/.local/share/framepilot/cinematic/jobs" "$HOME/.local/share/framepilot/cinematic/assets"; do
  if [ -d "$parent" ] && [ ! -L "$parent" ]; then
    for p in "$parent"/*; do
      if [ -e "$p" ] && [ ! -L "$p" ]; then du -sk "$p" 2>/dev/null || true; fi
    done | sort -nr | head -30
  fi
done
printf '\n=== Sibling pilot directories ===\n'
for p in "$root"/../fp060-*; do
  if [ -d "$p" ] && [ ! -L "$p" ]; then du -sk "$p" 2>/dev/null || true; fi
done | sort -nr
printf '\n=== Docker usage and exact container/image identities ===\n'
if command -v docker >/dev/null && docker info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
  docker system df
  docker ps -a --format '{{.ID}} {{.Names}} {{.Image}} {{.Status}}'
  docker image ls --digests
  docker volume ls
else
  printf 'Docker unavailable; do not assume storage is empty.\n'
fi
printf '\n=== Ollama models ===\n'
if command -v ollama >/dev/null; then ollama list || true; fi
printf '\n=== pnpm store ===\n'
if command -v pnpm >/dev/null; then
  store="$(pnpm store path 2>/dev/null || true)"
  if [ -n "$store" ] && [ -d "$store" ]; then du -sk "$store"; fi
fi
printf '\n=== No files deleted ===\n'
AUDIT
```

Also check custom configured media/model/job paths privately (do not print .env, credentials or Docker environment). Inspect disposable containers, Docker Desktop disk image and build cache with `docker system df -v`; do not sum shared image layer sizes as reclaimable bytes. Check whether a temporary clone, external venv or native tool environment is referenced by current CLI/test scripts before removing it.

## 2. Protection list

- Live PostgreSQL volume (Compose `postgres_data`, actual name/identity from container mounts), all database records, `data/` or custom media root, registered immutable artifacts, project exports and .env/keys.
- Currently deployed exact Studio/Worker/Postgres images and required verified rollback image identities. Keep the current compatible rollback pair and any additional images required by a documented recovery plan; do not assume every stopped/untagged image is expendable.
- At least the latest consistent database/media backup plus known-good restore-tested fallback and every backup required for the selected recovery plan. Do not create another full copy on a nearly full disk merely to clean up. Verify backups and archive required additional copies externally before deleting older duplicates. Never delete the only recovery copy.
- Active Gemma, pinned Kokoro/Whisper assets, approved reusable art/source bundles, original inputs/receipts referenced by selected reference films or retained regression tests, accepted masters and exact necessary captions/narration. Preserve unresolved provider journals/reservations and authorization receipts, even if associated video experiments are abandoned.
- Uncommitted work, other repositories, shared app caches and unrelated containers/volumes/models. No blanket home-directory or system cleanup.

## 3. Remove unnecessary artifacts in priority order

1. **Retired Blender experiment:** the previously active 3D work is no longer required. Inventory `~/.local/share/framepilot/cinematic/jobs` and `assets`. Retain the best final MP4, essential source/asset/license receipt and any irreplaceable editable source the owner wants, or transfer them to external storage. Identify exact obsolete frame directories, rejected duplicate previews, repeated renders, rig/texture archives and Blender-specific caches; delete only those reviewed, with no active process and no production references. The source scripts are archived at [the prior commit](https://github.com/sinariazi/framepilot/blob/0a99e29a1a5ca57c6c8e0271a1c6b6b7e62a8a21/experiments/cinematic). Blender itself may be uninstalled through macOS only if the owner does not use it elsewhere. Do not delete general Blender preferences or add-ons blindly.
2. **Old FramePilot tmp/sibling jobs:** separate failed/intermediate frame sequences, redundant silent clips and disposable benchmark directories from the few accepted baselines and files still consumed by the maintained core. Save compact reports/checksums when needed. A checksum cannot restore deleted media; move valuable originals off-device if available. Use actual measured sizes and reference checks. Never delete all `tmp/` or run `git clean -fdx`.
3. **Docker:** inspect exact running/stopped containers, labels, image IDs, mounts and rollback tags. Remove only named, verified retired FramePilot qualification containers/images with `docker container rm <exact-id>` and `docker image rm <exact-id-or-tag>` (no force; no volume deletion). Image layers may be shared. Build cache is regenerable: inspect builders and ensure no builds are active; if the owner approves shared-cache cleanup, `docker builder prune --filter until=168h` is a bounded interactive cleanup, not FramePilot-specific and may slow other builds. Never run `docker system prune -a --volumes`, `docker volume prune`, `docker compose down -v`, factory reset, or broad image pruning; they can destroy rollback or unrelated work. Do not rebuild images during cleanup. Docker Desktop may need its documented disk reclamation behavior; verify physical host space, not only Docker's reported reclaimed size.
4. **Models and native dependencies:** check live configuration, rollback requirements and model digests before removing retired models such as Qwen; if demonstrably unused by all local workflows, remove by exact name with `ollama rm <exact-model>`, not raw blob deletion. Preserve Gemma and measured speech weights. Remove unused experiment-only venvs or downloads only after checking no maintained command depends on them.
5. **Regenerable repository caches:** after local writers/builds stop, reviewed ignored Next.js caches, coverage/browser test artifacts and stale compiler outputs can be removed by exact path; avoid deleting useful installed dependencies if space is recovered elsewhere. `pnpm store prune` affects the shared store and can cause later downloads; optional only with owner approval. Do not remove shared browser/OS caches or package installations indiscriminately.
6. **Old backups:** only after the protection list and recovery plan are independently checked. Prefer moving intact verified archives to external storage; do not sacrifice recovery to meet a numeric free-space goal.

Codex on the Mac should derive the exact path/ID list from the read-only inventory, calculate allocated size, identify which retained media and commands reference each target, and show uncertain targets before deleting them. For directory deletion verify canonical location, no symlink or mount boundary, no tracked/uncommitted content, no active writers and no production or backup reference. Only operate on confirmed obsolete FramePilot files; no wildcard deletion. Use narrowly scoped commands, preserve permissions and log what was removed. If uncertain, keep the item. There is no global automated delete script.

## 4. Acceptance and prevention

- Record physical free space before/after with `df -h`, actual allocated directory reductions, exact removed items and Docker cache result. Verify protected data, model files, existing container identities and a representative historical export/readback without deploying or regenerating media. If Docker was already stopped, do not start a new build merely for verification.
- Aim for 35–40 GiB or more free where safe; provisional hard preflight floor 20 GiB **after estimated scratch peak**, not just before starting. If safe recovery is insufficient, report the remaining largest categories and stop heavy work; external storage or a separate owner decision may be necessary.
- New disposable experiments must have a bounded output size and retention owner. Use short preview samples first; render one accepted revision, reuse audio and unchanged scenes, and avoid duplicate PNG/MP4/backup copies. Clean verified disposable intermediates after each job. Retain compact reports and only necessary media; no automatic deletion of registered assets. Never generate huge benchmark datasets solely to prove an existing result.

Status: procedure defined on 2026-12-12. Host inventory and cleanup execution are **pending**; no local files, images, models, volumes or backups have been removed from this chat. No recovery-space amount is claimed.
