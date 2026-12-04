#!/usr/bin/env python3
"""FP-038 real branded narration and publication qualification, isolated from production."""
import array
import importlib.util
import math
import shutil
import signal
import wave
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import time
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
spec = importlib.util.spec_from_file_location(
    "binding", ROOT / "scripts/fp038-brand-binding.py")
binding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(binding)
old, r, build = binding.old, binding.r, binding.build
run, require, save = binding.run, binding.require, binding.save
fingerprint = binding.fingerprint
LABEL = "framepilot.fp038.brand-real-media"
BACKUP = ROOT / "backups/fp037-predeploy-3ki61pbx"
ACCEPTED = ROOT / "tmp/fp037/production-cutover-yf18x32b"
TABLES = {"brand_preset_versions", "revision_brand_presets", "frozen_brand_plans",
          "brand_render_attempts", "brand_exports", "brand_media_results"}


def verify_media(out, payload):
    media_spec = importlib.util.spec_from_file_location(
        "export_verifier", ROOT / "scripts/fp038-brand-export.py")
    media = importlib.util.module_from_spec(media_spec)
    media_spec.loader.exec_module(media)
    report = {}
    base = out / "data/brand-exports"
    cases = (("landscape-burned-in", 1920, 1080, "burned-in", "af_sarah", 1),
             ("portrait-sidecar", 1080, 1920, "sidecar", "af_heart", 1.15))
    require(set(payload["results"]) == {case[0] for case in cases}, "Unexpected cases")
    total = 0
    audio_ids = set()
    for name, width, height, caption_mode, voice, speed in cases:
        case = payload["results"][name]
        record = case["record"]
        require(case["settings"] == {"voiceId": voice, "speed": speed}, "Unexpected voice settings")
        export_id = record["id"]
        require(re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", export_id),
                "Unsafe publication ID")
        folder = base / export_id
        require(record["relativePath"] == "brand-exports/" + export_id + "/video.mp4"
                and folder.is_dir() and not folder.is_symlink(), "Publication path mismatch")
        metadata = record["metadata"]
        expected = {"approval.json", "captions.srt", "captions.vtt", "ffprobe.json",
                    "manifest.json", "render-props.json", "verification.json", "video.mp4"}
        require(set(metadata["files"]) == expected
                and {p.name for p in folder.iterdir()} == expected, "Unexpected publication artifacts")
        for filename, fp in metadata["files"].items():
            path = folder / filename
            require(path.is_file() and not path.is_symlink() and path.stat().st_nlink == 1
                    and path.stat().st_size == fp["sizeBytes"] and r.digest(path) == fp["sha256"],
                    "Published artifact fingerprint mismatch: " + filename)
        plan = r.read(folder / "manifest.json")
        content = plan["content"]
        frames = plan["durationInFrames"]
        seconds = frames / 30
        require(content["format"] == {"width": width, "height": height, "fps": 30}
                and plan["introFrames"] == plan["outroFrames"] == 60
                and frames == content["durationInFrames"] + 120
                and len(content["scenes"]) == len(content["assets"]) == len(case["audio"]) == 2,
                "Invalid real media timing")
        require(r.read(folder / "render-props.json") == {"plan": plan, "captionMode": caption_mode}
                and metadata["captionMode"] == caption_mode, "Props mismatch")
        approval = r.read(folder / "approval.json")
        require(approval["brandPlanSha256"] == metadata["brandPlanSha256"]
                and approval["manifestSha256"] == metadata["files"]["manifest.json"]["sha256"]
                and approval["propsSha256"] == metadata["files"]["render-props.json"]["sha256"],
                "Approval mismatch")
        video = folder / "video.mp4"
        media.FRAMES, media.SECONDS = frames, seconds
        probe = media.probe(video, width, height)
        raw = run("ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", video,
                  "-map", "0:a:0", "-ac", "1", "-ar", "24000",
                  "-f", "f32le", "pipe:1", binary=True, timeout=90)
        samples = array.array("f")
        samples.frombytes(raw)
        if sys.byteorder != "little":
            samples.byteswap()
        require(abs(len(samples) / 24000 - seconds) <= .12 and all(math.isfinite(x) for x in samples),
                "Invalid decoded audio")
        def levels(start, end):
            segment = samples[round(start * 24000):round(end * 24000)]
            require(len(segment) > 0, "Empty measured audio window")
            return {"startSec": start, "endSec": end, "peak": max(abs(x) for x in segment),
                    "rms": math.sqrt(sum(x*x for x in segment) / len(segment))}
        windows = {"intro": levels(.25, 1.75), "outro": levels(seconds-1.75, seconds-.25)}
        require(all(item["peak"] <= .001 for item in windows.values()), "Narration leaked into title cards")
        scene_reports = []
        cues = []
        for index, (entry, measured) in enumerate(zip(content["scenes"], case["audio"])):
            asset = measured["asset"]
            aid = asset["id"]
            require(re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", aid)
                    and aid not in audio_ids and asset in content["assets"]
                    and aid == entry["audioAssetId"] and entry["audioDurationMs"] == asset["durationMs"]
                    and measured["sceneId"] == entry["scene"]["id"]
                    and asset["provenance"]["provider"] == "kokoro-onnx-v1.0"
                    and asset["provenance"]["source"] == "generated",
                    "Audio metadata binding mismatch")
            audio_ids.add(aid)
            path = out / "data/assets" / aid / "content.wav"
            require(path.is_file() and not path.is_symlink() and path.stat().st_nlink == 1
                    and path.stat().st_size == asset["sizeBytes"] and r.digest(path) == asset["sha256"]
                    and r.read(path.parent / "asset.json") == asset, "Source WAV fingerprint mismatch")
            with wave.open(str(path), "rb") as wav:
                require(wav.getnchannels() == 1 and wav.getsampwidth() == 2
                        and wav.getframerate() == 24000 and wav.getcomptype() == "NONE",
                        "Invalid source PCM")
                count = wav.getnframes()
                pcm = array.array("h")
                pcm.frombytes(wav.readframes(count))
            if sys.byteorder != "little":
                pcm.byteswap()
            require(len(pcm) == count and math.ceil(count * 1000 / 24000) == asset["durationMs"]
                    and count == measured["pcm"]["frames"] and max(abs(x) for x in pcm) > 0,
                    "Source PCM duration or signal mismatch")
            start = plan["scenes"][index]["startFrame"] / 30
            end = start + count / 24000
            window = levels(start, end)
            source_rms = math.sqrt(sum((x/32768)**2 for x in pcm) / len(pcm))
            require(source_rms > .001 and window["rms"] > .001
                    and .25 <= window["rms"] / source_rms <= 4,
                    "Narration window missing or unexpectedly attenuated")
            require(measured["cues"] == entry["captions"] and entry["captions"],
                    "Measured caption mismatch")
            offset = math.floor(start * 1000 + .5)
            for cue in entry["captions"]:
                require(0 <= cue["startMs"] < cue["endMs"] <= asset["durationMs"],
                        "Caption outside source duration")
                cues.append((offset+cue["startMs"], offset+cue["endMs"], cue["text"]))
            cue = max(entry["captions"], key=lambda c: c["endMs"]-c["startMs"])
            active_start = math.ceil(cue["startMs"] * 30 / 1000)
            active_end = math.ceil(cue["endMs"] * 30 / 1000)
            frame = plan["scenes"][index]["startFrame"] + (active_start+active_end-1)//2
            rgb = media.frame_rgb(video, frame, width, height)
            bg = media.near_color(rgb, plan["preset"]["captions"]["background"])
            fg = media.near_color(rgb, plan["preset"]["captions"]["foreground"])
            require((bg > 1000 and fg > 100) if caption_mode == "burned-in" else bg == fg == 0,
                    "Caption palette mismatch: " + name)
            scene_reports.append({"sceneId": entry["scene"]["id"], "assetId": aid,
                "durationMs": asset["durationMs"], "sourceRms": source_rms, "renderedAudio": window,
                "captionCount": len(entry["captions"]), "captionFrame": frame,
                "captionBackgroundPixels": bg, "captionForegroundPixels": fg})
        def stamp(ms, sep):
            return f"{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02}{sep}{ms%1000:03}"
        for index, (start, end, _) in enumerate(cues):
            require(start >= (cues[index-1][1] if index else 2000)
                    and end <= round((frames-60)*1000/30), "Global caption ordering mismatch")
        srt = "\n\n".join(f"{i+1}\n{stamp(a, ',')} --> {stamp(b, ',')}\n{t}"
                          for i,(a,b,t) in enumerate(cues)) + "\n"
        vtt = "WEBVTT\n\n" + "\n\n".join(
            f"{stamp(a, '.')} --> {stamp(b, '.')}\n{t.replace('&', '&amp;')}" for a,b,t in cues) + "\n"
        require((folder/"captions.srt").read_text() == srt and (folder/"captions.vtt").read_text() == vtt,
                "Independent global caption serialization mismatch")
        total += frames
        report[name] = {"exportId": export_id, "frames": frames, "seconds": seconds,
                        "dimensions": [width,height], "probe": probe, "titleCardAudio": windows,
                        "scenes": scene_reports, "allArtifactFingerprintsVerified": True}
        print("PASS: Real", name, frames, "decoded frames, two narration assets, eight export artifacts",
              flush=True)
        print("Visual acceptance file:", video, flush=True)
    require(total == payload["verifiedFrames"] and len(audio_ids) == 4
            and {p.name for p in base.iterdir()} == {entry["exportId"] for entry in report.values()},
            "Unexpected real publication inventory")
    save(out / "media-verification.json", report)


def main():
    require(not sys.argv[1:], "No arguments expected")
    require(run("uname", "-m") == "arm64" and run("docker", "context", "show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Expected local Apple Silicon Docker Desktop")
    head = run("git", "rev-parse", "HEAD")
    require(run("git", "branch", "--show-current") == "main"
            and head == run("git", "rev-parse", "origin/main")
            and not run("git", "status", "--porcelain"), "Expected synchronized clean main")
    for directory, count in ((BACKUP, 23), (ACCEPTED, 15)):
        require(old.compiled.verified_manifest(directory) == count, "Retained evidence mismatch")
        require(r.read(directory / "outcome.json")["passed"] is True, "Prior outcome not accepted")
    source = ROOT / "tmp/fp038-slice3d1-source-bt0h9zwX"
    database = ROOT / "tmp/fp038-slice3d1-ek35k8nq"
    build.verified_manifest(source, 11)
    build.verified_manifest(database, 9)
    s, e = r.read(source / "outcome.json"), r.read(database / "outcome.json")
    require(s["passed"] is True and e["passed"] is True
            and s["commit"] == e["qualificationCheckout"] == "17da35e113218164d6695e3c7acb5c3f624fb368"
            and Path(s["databaseEvidence"]).resolve() == database.resolve()
            and r.digest(database / "SHA256SUMS") == s["databaseManifestSha256"]
            and s["databaseManifestSha256"] == "38533dd60f32163446f551b464c8609084ee6c5b5e2b037b194518dbb8e1e6ec"
            and s["productionUnchanged"] is True and s["additionalInference"] is False
            and r.read(database / "production-before.json") == r.read(database / "production-after.json")
            and r.read(source / "production-before.json") == r.read(source / "production-after.json"),
            "Prior branded checkpoint evidence incomplete")
    print("PASS: Accepted branded checkpoint evidence verified.", flush=True)
    require(not run("git", "diff", "--name-only", "17da35e", head, "--",
                    "packages", "apps/studio", "apps/cli", "apps/worker/src/production.ts",
                    "apps/worker/src/index.ts", "Dockerfile", "compose.yaml",
                    "package.json", "pnpm-lock.yaml"), "Unexpected runtime scope change")
    python = ROOT / "models/kokoro/.venv/bin/python"
    tools = {key: shutil.which(binary) for key, binary in
             (("WHISPER_PATH", "whisper-cli"), ("FFMPEG_PATH", "ffmpeg"),
              ("FFPROBE_PATH", "ffprobe"))}
    require(python.is_file() and os.access(python, os.X_OK)
            and all(tools.values()), "Host Kokoro, Whisper or FFmpeg runtime unavailable")
    run(str(python), "-c", "import kokoro_onnx", timeout=30)
    run("shasum", "-a", "256", "-c", "docs/model-checksums.sha256", timeout=90)
    print("PASS: Local speech runtime and model checksums verified.", flush=True)
    before = fingerprint()
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
            "Existing fixture requires inspection")
    build.fixture_clear()
    build.resources(20)
    out = Path(tempfile.mkdtemp(prefix="fp038-slice3d2-", dir=ROOT / "tmp"))
    print("Evidence directory:", out, flush=True)
    save(out / "production-before.json", before)
    results, cleanup, retained = {}, [], {}
    failure = None

    def qualify(mode):
        nonce = secrets.token_hex(8)
        role, name = "fp038_" + nonce, "fp038-preset-" + nonce
        password = secrets.token_hex(24)
        network = None
        cid = None
        try:
            network = run("docker", "network", "create", "--driver", "bridge",
                          "--label", LABEL + "=" + nonce, name)
            retained[mode + "-network"] = network
            net = json.loads(run("docker", "network", "inspect", network))[0]
            require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                    and not net.get("Containers"), "Unexpected private network")
            proc = subprocess.run(
                ["docker", "create", "--pull=never", "--name", name,
                 "--label", LABEL + "=" + nonce, "--network", network,
                 "--memory", "512m", "--publish", "127.0.0.1::5432",
                 "--env", "POSTGRES_USER=" + role, "--env", "POSTGRES_DB=" + role,
                 "--env", "POSTGRES_PASSWORD", old.pre.POSTGRES],
                cwd=ROOT, env=dict(os.environ, POSTGRES_PASSWORD=password),
                stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
            require(proc.returncode == 0, "Private database creation failed")
            cid = proc.stdout.decode().strip()
            require(re.fullmatch(r"[a-f0-9]{64}", cid), "Invalid private container ID")
            retained[mode + "-container"] = cid

            def owned():
                obj = old.info(cid)
                require(cid not in [before["production"][k][0] for k in ("db", "studio", "worker")]
                        and obj["Id"] == cid and obj["Image"] == old.pre.POSTGRES
                        and obj["Config"]["Labels"].get(LABEL) == nonce
                        and obj["Name"] == "/" + name, "Private container ownership mismatch")
                return obj

            obj = owned()
            production_mounts = old.info(before["production"]["db"][0])["Mounts"]
            require(len(obj["Mounts"]) == 1 and obj["Mounts"][0]["Type"] == "volume"
                    and obj["Mounts"][0]["Destination"] == "/var/lib/postgresql/data"
                    and obj["Mounts"][0]["Name"] not in [m.get("Name") for m in production_mounts]
                    and not obj["HostConfig"]["Privileged"], "Unsafe private database mount")
            run("docker", "start", cid)
            obj = owned()
            bindings = obj["NetworkSettings"]["Ports"]["5432/tcp"]
            require(len(bindings) == 1 and bindings[0]["HostIp"] == "127.0.0.1"
                    and int(bindings[0]["HostPort"]) > 1024
                    and int(bindings[0]["HostPort"]) != 5433
                    and set(obj["NetworkSettings"]["Networks"]) == {name},
                    "Unsafe test database exposure")
            port = bindings[0]["HostPort"]
            deadline = time.monotonic() + 60
            while True:
                ready = subprocess.run(["docker", "exec", cid, "pg_isready", "-h",
                                        "127.0.0.1", "-U", role, "-d", role],
                                       stdin=subprocess.DEVNULL, capture_output=True, timeout=10)
                if ready.returncode == 0:
                    break
                require(time.monotonic() < deadline, "Private database startup timeout")
                time.sleep(1)
            require(r.sql(cid, role, "SELECT current_database() || '|' || current_user") ==
                    role + "|" + role and
                    r.sql(cid, role, "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == "0",
                    "Test database is not empty")
            if mode == "upgrade":
                archive = BACKUP / "database.dump"
                require(r.digest(archive) == r.read(BACKUP / "backup-fingerprints.json")[archive.name],
                        "Backup archive changed")
                with archive.open("rb") as stream:
                    restored = subprocess.run(
                        ["docker", "exec", "-i", cid, "pg_restore", "--single-transaction",
                         "--exit-on-error", "--no-owner", "--no-acl", "-U", role, "-d", role],
                        stdin=stream, capture_output=True, timeout=120)
                require(restored.returncode == 0, "Private restore failed")
                tables = r.database_inventory(cid, role)
                sequences = r.sequence_inventory(cid, role)
                ledger = r.ledger(cid, role)
                require(tables == r.read(BACKUP / "database-inventory.json")
                        and sequences == r.read(BACKUP / "sequence-inventory.json")
                        and ledger == r.read(BACKUP / "migration-ledger.json"),
                        "Restored migration-12 fingerprints differ")
                save(out / "upgrade-before.json", {"tables": tables, "sequences": sequences,
                                                   "ledger": ledger})
            child = subprocess.Popen(
                ["pnpm", "--filter", "@framepilot/worker", "exec", "tsx",
                 "src/brand-real-media-smoke.ts"], cwd=ROOT,
                env=dict(os.environ, **tools, KOKORO_PYTHON_PATH=str(python),
                         FP038_TEST_ROLE=role, FP038_TEST_MODE=mode, FP038_TARGET=str(out),
                         FP038_DATABASE_URL=f"postgresql://{role}:{password}@127.0.0.1:{port}/{role}"),
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                start_new_session=True)
            try:
                stdout, stderr = child.communicate(timeout=1800)
            except BaseException:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.communicate(timeout=30)
                raise
            proc = subprocess.CompletedProcess(child.args, child.returncode, stdout, stderr)
            # Accept only explicitly structured, bounded diagnostic fields.
            # Never persist raw stdout/stderr from a failed database process.
            if proc.returncode:
                diagnostic = {"stage": "unavailable", "code": "UNKNOWN",
                              "line": None, "column": None}
                for line in proc.stderr.decode(errors="replace").splitlines():
                    if not line.startswith("FP038_DIAGNOSTIC "):
                        continue
                    try:
                        candidate = json.loads(line[len("FP038_DIAGNOSTIC "):])
                        if (isinstance(candidate, dict) and set(candidate) == set(diagnostic)
                                and isinstance(candidate["stage"], str)
                                and re.fullmatch(r"[a-z-]{1,40}", candidate["stage"])
                                and isinstance(candidate["code"], str)
                                and re.fullmatch(r"[A-Z0-9_]{1,20}", candidate["code"])
                                and all(candidate[k] is None or
                                        (type(candidate[k]) is int and 1 <= candidate[k] <= 99999)
                                        for k in ("line", "column"))):
                            diagnostic = candidate
                    except (ValueError, TypeError):
                        continue
                failures = []
                for line in proc.stderr.decode(errors="replace").splitlines():
                    try:
                        event = json.loads(line)
                        if event.get("event") == "media.failed":
                            failures.append({k: event[k] for k in ("phase", "category", "code", "sceneIndex", "aborted")
                                             if k in event and (isinstance(event[k], (int, bool))
                                             or isinstance(event[k], str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,40}", event[k]))})
                    except (ValueError, AttributeError, TypeError):
                        continue
                if failures:
                    save(out / "media-failures.json", failures)
                    print("SAFE MEDIA DIAGNOSTICS:", json.dumps(failures), flush=True)
                save(out / (mode + "-diagnostic.json"), diagnostic)
                print("SAFE DATABASE DIAGNOSTIC:", json.dumps(diagnostic), flush=True)
                raise RuntimeError("Private real brand media smoke failed: " + mode + " (exit "
                                   + str(proc.returncode) + "), stage=" + diagnostic["stage"]
                                   + ", code=" + diagnostic["code"]
                                   + ", line=" + str(diagnostic["line"]))
            records = []
            for line in proc.stdout.decode().splitlines():
                try:
                    item = json.loads(line)
                    if isinstance(item, dict):
                        records.append(item)
                except ValueError:
                    continue
            terminal = [item for item in records if item.get("status") == "verified"]
            require(len(terminal) == 1, "Missing or duplicate structured smoke result")
            payload = terminal[0]
            require(payload["status"] == "verified" and payload["mode"] == mode
                    and payload["applied"] == (list(range(1,18)) if mode == "fresh" else [13,14,15,16,17])
                    and payload["repeatMigration"] == [], "Incomplete migration result")
            if mode == "fresh":
                require(all(payload[k] is True for k in ("actualWorkerRouting",
                        "actualPublication", "actualNarration", "actualCaptionAlignment",
                        "reconnectVerified", "actualFileCleanupVerified", "publishedFilesPreserved"))
                        and payload["preparedScenes"] == 4 and payload["publishedExports"] == 2,
                        "Incomplete real media results")
                cache = [item for item in records if item.get("event") == "media.cache"]
                require(len(cache) == 4 and all(item.get("speech") == item.get("caption") == "miss"
                        for item in cache), "Expected four real speech and caption cache misses")
                expected = {(case["revisionId"], audio["sceneId"], audio["asset"]["id"])
                            for case in payload["results"].values() for audio in case["audio"]}
                require(len(expected) == 4 and
                        {(item["revisionId"], item["sceneId"], item["audioAssetId"]) for item in cache}
                        == expected, "Media cache events differ from frozen checkpoints")
                save(out / "cache-verification.json", cache)
                verify_media(out, payload)
            actual = r.database_inventory(cid, role)
            actual_ledger = r.ledger(cid, role)
            require([entry["version"] for entry in actual_ledger] == list(range(1,18)),
                    "Unexpected test migration ledger")
            if mode == "fresh":
                require(actual["brand_preset_versions"]["rows"] == 1
                        and actual["frozen_brand_plans"]["rows"] == 2
                        and actual["brand_media_results"]["rows"] == 2
                        and actual["brand_render_attempts"]["rows"] == 2
                        and actual["brand_exports"]["rows"] == 2
                        and actual["revision_brand_presets"]["rows"] == 2
                        and actual["frozen_manifests"]["rows"] == 0
                        and actual["workflow_scene_media"]["rows"] == 4
                        and actual["assets"]["rows"] == 4
                        and actual["artifact_cache"]["rows"] == 8
                        and actual["render_attempts"]["rows"] == 0
                        and actual["exports"]["rows"] == 0,
                        "Unexpected real branded media fixture inventory")
            else:
                require(set(actual) == set(tables) | TABLES
                        and all(actual[k]["rows"] == 0 for k in TABLES)
                        and all(actual[k] == v for k,v in tables.items() if k != "framepilot_migrations")
                        and actual_ledger[:-5] == ledger
                        and r.sequence_inventory(cid, role) == sequences,
                        "Migration changed historical data")
                payload["historicalTablesPreserved"] = len(tables) - 1
                payload["priorMigrationEntriesPreserved"] = 12
                payload["sequencesPreserved"] = len(sequences)
            save(out / (mode + "-after.json"), {"tables": actual, "ledger": actual_ledger})
            save(out / (mode + "-result.json"), payload)
            results[mode] = payload
            print(json.dumps(payload, indent=2), flush=True)
        finally:
            if cid:
                try:
                    owned()
                    run("docker", "rm", "-fv", cid, timeout=90)
                    retained.pop(mode + "-container", None)
                except BaseException as error:
                    cleanup.append("Remove test container: " + type(error).__name__)
            if network:
                try:
                    net = json.loads(run("docker", "network", "inspect", network))[0]
                    require(net["Id"] == network and net["Labels"].get(LABEL) == nonce
                            and not net.get("Containers"), "Unsafe network removal")
                    run("docker", "network", "rm", network)
                    retained.pop(mode + "-network", None)
                except BaseException as error:
                    cleanup.append("Remove test network: " + type(error).__name__)

    try:
        for mode in ("fresh", "upgrade"):
            build.resources(18)
            qualify(mode)
            require(not cleanup and not retained, "Fixture cleanup failed")
    except BaseException as error:
        failure = str(error)
        print("QUALIFICATION FAILED:", failure, flush=True)
    finally:
        try:
            after = fingerprint()
            save(out / "production-after.json", after)
            require(before == after, "Production fingerprint changed")
            require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
                    and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
                    "Disposable infrastructure retained")
            require(not run("git", "status", "--porcelain")
                    and run("git", "rev-parse", "HEAD") == head, "Source changed")
            save(out / "resources-after.json", build.resources(18))
        except BaseException as error:
            cleanup.append(str(error))
        passed = failure is None and not cleanup and not retained and set(results) == {"fresh", "upgrade"}
        save(out / "outcome.json", {"passed": passed, "failure": failure, "cleanupErrors": cleanup,
             "retained": retained, "result": results, "qualificationCheckout": head,
             "productionMigrationPerformed": False, "productionDeploymentPerformed": False,
             "additionalInference": True, "llmInferencePerformed": False})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.rglob("*")):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print("Evidence directory:", out, flush=True)
    require(passed, "Real brand media qualification incomplete")
    print("FP-038 SLICE 3D2 REAL MEDIA QUALIFICATION VERIFIED; PRODUCTION UNCHANGED", flush=True)


if __name__ == "__main__":
    main()
