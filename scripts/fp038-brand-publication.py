#!/usr/bin/env python3
"""FP-038 isolated actual branded Worker publication and restored migration qualification."""
import importlib.util
import json
import os
import re
import secrets
import signal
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
LABEL = "framepilot.fp038.brand-publication"
BACKUP = ROOT / "backups/fp037-predeploy-3ki61pbx"
ACCEPTED = ROOT / "tmp/fp037/production-cutover-yf18x32b"
TABLES = {"brand_preset_versions", "revision_brand_presets", "frozen_brand_plans",
          "brand_render_attempts", "brand_exports"}


def verify_media(out, previous, payload):
    media_spec = importlib.util.spec_from_file_location(
        "export_verifier", ROOT / "scripts/fp038-brand-export.py")
    media = importlib.util.module_from_spec(media_spec)
    media_spec.loader.exec_module(media)
    report = {}
    base = out / "data/brand-exports"
    cases = (("landscape-burned-in", 1920, 1080, "burned-in"),
             ("portrait-sidecar", 1080, 1920, "sidecar"))
    require(set(payload["results"]) == {case[0] for case in cases},
            "Unexpected publication cases")
    for name, width, height, caption_mode in cases:
        record = payload["results"][name]
        export_id = record["id"]
        require(re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", export_id),
                "Unsafe publication ID")
        folder = base / export_id
        require(record["relativePath"] == "brand-exports/" + export_id + "/video.mp4"
                and folder.is_dir() and not folder.is_symlink(),
                "Publication path mismatch")
        metadata = record["metadata"]
        expected = {"approval.json", "captions.srt", "captions.vtt", "ffprobe.json",
                    "manifest.json", "render-props.json", "verification.json", "video.mp4"}
        require(set(metadata["files"]) == expected
                and {p.name for p in folder.iterdir()} == expected,
                "Unexpected publication artifacts")
        for filename, fingerprint in metadata["files"].items():
            path = folder / filename
            require(path.is_file() and not path.is_symlink()
                    and path.stat().st_nlink == 1
                    and path.stat().st_size == fingerprint["sizeBytes"]
                    and r.digest(path) == fingerprint["sha256"],
                    "Published artifact fingerprint mismatch: " + filename)
        plan = r.read(folder / "manifest.json")
        props = r.read(folder / "render-props.json")
        approval = r.read(folder / "approval.json")
        prior = r.read(previous / name / "manifest.json")
        require(props == {"plan": plan, "captionMode": caption_mode}
                and metadata["captionMode"] == caption_mode
                and approval["brandPlanSha256"] == metadata["brandPlanSha256"]
                and approval["manifestSha256"] == metadata["files"]["manifest.json"]["sha256"]
                and approval["propsSha256"] == metadata["files"]["render-props.json"]["sha256"],
                "Published plan or approval binding mismatch")
        # Only the project, revision and manifest IDs change on fixture approval.
        for key in ("id", "projectId", "revisionId"):
            require(plan["content"][key] != prior["content"][key],
                    "Expected newly approved fixture identity")
            plan["content"][key] = prior["content"][key]
        require(plan == prior, "Qualified render content changed")
        for filename in ("captions.srt", "captions.vtt"):
            require((folder / filename).read_bytes() == (previous / name / filename).read_bytes(),
                    "Published sidecar differs")
        video = folder / "video.mp4"
        probe = media.probe(video, width, height)
        audio = media.audio_windows(video)
        cue = media.frame_rgb(video, 90, width, height)
        pause = media.frame_rgb(video, 130, width, height)
        bg, fg = plan["preset"]["captions"]["background"], plan["preset"]["captions"]["foreground"]
        colors = {"activeBackground": media.near_color(cue, bg),
                  "activeForeground": media.near_color(cue, fg),
                  "pauseBackground": media.near_color(pause, bg),
                  "pauseForeground": media.near_color(pause, fg)}
        require(colors["pauseBackground"] == colors["pauseForeground"] == 0,
                "Caption palette visible in pause")
        if caption_mode == "burned-in":
            require(colors["activeBackground"] > 1000 and colors["activeForeground"] > 100,
                    "Published burned-in caption palette missing")
        else:
            require(colors["activeBackground"] == colors["activeForeground"] == 0,
                    "Published sidecar contains caption palette")
            require(media.frame_rgb(video, 180, width, height) != media.frame_rgb(video, 195, width, height),
                    "Published illustrated motion missing")
        report[name] = {"exportId": export_id, "frames": 300, "dimensions": [width, height],
                        "probe": probe, "audioWindows": audio, "captionPalette": colors,
                        "allArtifactFingerprintsVerified": True}
        print("PASS: Published", name, "300 decoded frames, 8 exact artifacts", flush=True)
    require({p.name for p in base.iterdir()} == {entry["exportId"] for entry in report.values()},
            "Unpublished attempt files retained")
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
    source = ROOT / "tmp/fp038-slice3c2b1-source-AGDlsQsS"
    renders = ROOT / "tmp/fp038-slice3c2b1-render-Xm1h0WyD"
    build.verified_manifest(source, 10)
    build.verified_manifest(renders, 28)
    s, e = r.read(source / "outcome.json"), r.read(renders / "outcome.json")
    require(s["passed"] is True and e["passed"] is True
            and s["commit"] == e["qualificationCheckout"] == "780eaaf235143260fd1137dd3fa2c52c4e801e9d"
            and s["actualMp4ExportsVerified"] == 2 and s["decodedVideoFramesVerified"] == 600
            and Path(s["renderEvidence"]).resolve() == renders.resolve()
            and r.digest(renders / "SHA256SUMS") == s["renderManifestSha256"]
            and s["productionUnchanged"] is True
            and r.read(renders / "production-before.json") == r.read(renders / "production-after.json")
            and r.read(source / "production-before.json") == r.read(source / "production-after.json"),
            "Prior supervised render evidence incomplete")
    print("PASS: Accepted supervised render evidence verified.", flush=True)
    queue_source = ROOT / "tmp/fp038-slice3c2b2a-source-s3wuXDsy"
    queue_db = ROOT / "tmp/fp038-slice3c2b2a-bxa0vqw8"
    build.verified_manifest(queue_source, 11)
    build.verified_manifest(queue_db, 9)
    q, d = r.read(queue_source / "outcome.json"), r.read(queue_db / "outcome.json")
    require(q["passed"] is True and d["passed"] is True
            and q["commit"] == d["qualificationCheckout"] == "4b0825538d0408646a65cdfe5f013f061b377f9d"
            and Path(q["databaseEvidence"]).resolve() == queue_db.resolve()
            and r.digest(queue_db / "SHA256SUMS") == q["databaseManifestSha256"]
            and q["databaseManifestSha256"] == "8d60c3a379313c634bddb281fc92df22d458ea39ba83e8a88908e100d2785708"
            and q["productionUnchanged"] is True
            and q["actualMediaPublicationVerified"] is False
            and r.read(queue_db / "production-before.json") == r.read(queue_db / "production-after.json"),
            "Prior queue evidence incomplete")
    require(not run("git", "diff", "--name-only", "4b08255", head, "--",
                    "apps/studio", "packages", "Dockerfile", "compose.yaml",
                    "package.json", "pnpm-lock.yaml"), "Unexpected runtime scope change")
    print("PASS: Accepted queue and migration evidence verified.", flush=True)
    before = fingerprint()
    require(not run("docker", "ps", "-aq", "--filter", "label=" + LABEL)
            and not run("docker", "network", "ls", "-q", "--filter", "label=" + LABEL),
            "Existing fixture requires inspection")
    build.fixture_clear()
    build.resources(20)
    out = Path(tempfile.mkdtemp(prefix="fp038-slice3c2b2b-", dir=ROOT / "tmp"))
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
                 "src/brand-publication-smoke.ts"], cwd=ROOT,
                env=dict(os.environ, FP038_TEST_ROLE=role, FP038_TEST_MODE=mode,
                         FP038_TARGET=str(out),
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
                save(out / (mode + "-diagnostic.json"), diagnostic)
                print("SAFE DATABASE DIAGNOSTIC:", json.dumps(diagnostic), flush=True)
                raise RuntimeError("Private brand publication smoke failed: " + mode + " (exit "
                                   + str(proc.returncode) + "), stage=" + diagnostic["stage"]
                                   + ", code=" + diagnostic["code"]
                                   + ", line=" + str(diagnostic["line"]))
            payload = json.loads(proc.stdout)
            require(payload["status"] == "verified" and payload["mode"] == mode
                    and payload["applied"] == (list(range(1,17)) if mode == "fresh" else [13,14,15,16])
                    and payload["repeatMigration"] == [], "Incomplete migration result")
            if mode == "fresh":
                require(all(payload[k] is True for k in ("actualWorkerRouting",
                        "actualPublication", "tamperedPublicationRejected", "retryVerified",
                        "reconnectVerified", "actualFileCleanupVerified", "publishedFilesPreserved"))
                        and payload["publishedExports"] == 2 and payload["verifiedFrames"] == 600,
                        "Incomplete actual publication results")
            if mode == "fresh":
                verify_media(out, renders, payload)
            actual = r.database_inventory(cid, role)
            actual_ledger = r.ledger(cid, role)
            require([entry["version"] for entry in actual_ledger] == list(range(1,17)),
                    "Unexpected test migration ledger")
            if mode == "fresh":
                require(actual["brand_preset_versions"]["rows"] == 1
                        and actual["frozen_brand_plans"]["rows"] == 2
                        and actual["brand_render_attempts"]["rows"] == 3
                        and actual["brand_exports"]["rows"] == 2
                        and actual["revision_brand_presets"]["rows"] == 2
                        and actual["frozen_manifests"]["rows"] == 0
                        and actual["workflow_scene_media"]["rows"] == 0
                        and actual["render_attempts"]["rows"] == 0
                        and actual["exports"]["rows"] == 0,
                        "Unexpected actual publication inventory")
            else:
                require(set(actual) == set(tables) | TABLES
                        and all(actual[k]["rows"] == 0 for k in TABLES)
                        and all(actual[k] == v for k,v in tables.items() if k != "framepilot_migrations")
                        and actual_ledger[:-4] == ledger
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
             "additionalInference": False})
        with (out / "SHA256SUMS").open("w") as manifest:
            for path in sorted(out.rglob("*")):
                if path.name != "SHA256SUMS" and path.is_file() and not path.is_symlink():
                    manifest.write(r.digest(path) + "  " + str(path.relative_to(out)) + "\n")
        print("Evidence directory:", out, flush=True)
    require(passed, "Brand publication qualification incomplete")
    print("FP-038 SLICE 3C2B2B ACTUAL PUBLICATION VERIFIED; PRODUCTION UNCHANGED", flush=True)


if __name__ == "__main__":
    main()
