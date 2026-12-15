#!/usr/bin/env python3
"""Reuse verified private candidates and the real one-POST Studio acceptance.

Engineering qualification only: never deploy, publish, mutate production data,
download models or add a new generation path.
"""
import argparse
import base64
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.parse import urlsplit

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "candidate_helpers", ROOT / "scripts/fp036-docker-candidates.py")
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)
run, require, save = b.run, b.require, b.save

PRODUCTION = ["framepilot-studio-1", "framepilot-worker-1", "framepilot-db-1"]
BRANCH = "main"
NETWORK = "framepilot-review-dwsj0per"
DB = NETWORK + "-db"
MEDIA = NETWORK + "-media"
DATABASE = NETWORK + "-database"
MODEL = "gemma4:12b"
KEYS = {
    "DATABASE_URL", "OLLAMA_BASE_URL", "OLLAMA_MODEL",
    "FRAMEPILOT_ALLOW_HOST_OLLAMA", "FRAMEPILOT_ALLOW_REMOTE_OLLAMA",
    "FRAMEPILOT_ENABLE_HOSTED_GENERATION", "FRAMEPILOT_ENABLE_HOSTED_RECOVERY",
    "FRAMEPILOT_ENABLE_CALIBRATED_PACING", "AI_GATEWAY_API_KEY",
    "FRAMEPILOT_CONTAINER_STUDIO", "FRAMEPILOT_DATA_DIR",
    "FRAMEPILOT_RENDER_CONCURRENCY", "FRAMEPILOT_INFERENCE_CONCURRENCY",
}


def snapshot():
    return run("docker", "inspect", "--format",
               "{{.Id}} {{.Image}} {{.State.Running}}", *PRODUCTION)


def container(name):
    return json.loads(run("docker", "inspect", name))[0]


def execute(args, env=None, timeout=120, check=True, **kwargs):
    return subprocess.run(
        args, cwd=ROOT, timeout=timeout, check=check,
        env={**os.environ, **(env or {})}, **kwargs)


def queue_idle(name):
    return run("docker", "exec", name, "psql", "-X", "-qAt",
               "-U", "framepilot", "-d", "framepilot", "-c",
               "SELECT count(*) FROM jobs WHERE queue_managed "
               "AND status IN ('queued','running')") == "0"


def ready(args):
    for _ in range(60):
        if execute(args, check=False, stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL, timeout=10).returncode == 0:
            return
        time.sleep(2)
    raise RuntimeError("Private service did not become ready")


def overlay(parent, source, context, native_theme=False):
    require(not run("git", "diff", "--name-only", parent, source, "--",
                    "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
                    ".npmrc", "Dockerfile", "compose.yaml"),
            "Dependency or deployment change refused")
    hashes = {}
    for entry in run("git", "diff", "--name-status", "--no-renames",
                     parent, source, "--", "apps", "packages").splitlines():
        status, path = entry.split("\t", 1)
        allowed_sql = native_theme and status == "A" and path in {
            "packages/storage/migrations/024_creator_channels.sql",
            "packages/storage/migrations/025_creator_native_themes.sql",
        }
        require(status in ("A", "M") and (path.endswith((".ts", ".tsx")) or allowed_sql)
                and re.fullmatch(r"[A-Za-z0-9_./\[\]-]+", path)
                and ".." not in Path(path).parts
                and not ({"node_modules", ".next"} & set(Path(path).parts)),
                "Unexpected source delta: " + entry)
        require(run("git", "ls-tree", source, "--", path).startswith(
            ("100644 blob ", "100755 blob ")), "Not regular tracked source")
        data = run("git", "show", source + ":" + path, binary=True)
        dest = context / "overlay" / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        hashes[path] = hashlib.sha256(data).hexdigest()
    return hashes


def candidates(parent, source, old_ids, context, target, before, previous, native_theme=False):
    hashes = overlay(parent, source, context, native_theme)
    if not hashes:
        changed = set(run("git", "diff", "--name-only", parent, source).splitlines())
        allowed = {"todo.md", "README.md", "AGENTS.md", "scripts/fp060-private-auto-review.py"}
        if native_theme:
            allowed |= {"docs/creator-workflow.md", "e2e/fp060-automatic-production.live.ts"}
        require(changed <= allowed,
                "Only documentation and host review-test changes permit exact image reuse")
        retained = json.loads((previous / "source-hashes.json").read_text())
        require(retained and all(
            hashlib.sha256(run("git", "show", parent + ":" + path, binary=True)).hexdigest() == digest
            for path, digest in retained.items()
        ), "Retained source attestation mismatch")
        for service in ("studio", "worker"):
            require(snapshot() == before and queue_idle(PRODUCTION[-1]),
                    "Production changed or queue busy")
            tag = f"framepilot-{service}:fp060-review-{parent[:8]}"
            image = b.inspect(tag)
            require(image["Id"] == old_ids[service]
                    and image["Config"]["Labels"]["org.opencontainers.image.revision"] == parent,
                    "Retained candidate identity mismatch")
            b.probe(tag, retained)
            print(service, "reused:", image["Id"], flush=True)
        save(target / "source-hashes.json", retained)
        save(target / "candidate-images.json", old_ids)
        save(target / "candidate-source.json", {"imageSource": parent, "checkout": source, "reused": True})
        return old_ids
    save(target / "source-hashes.json", hashes)
    save(target / "candidate-source.json", {"imageSource": source, "checkout": source, "reused": False})
    result = {}
    for service in ("studio", "worker"):
        require(snapshot() == before and queue_idle(PRODUCTION[-1]),
                "Production changed or queue busy")
        base_tag = f"framepilot-{service}:fp060-review-{parent[:8]}"
        base = b.inspect(base_tag)
        require(base["Id"] == old_ids[service], "Parent image mismatch")
        tag = f"framepilot-{service}:fp060-review-{source[:8]}"
        if execute(["docker", "image", "inspect", tag], check=False,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
            b.resources(25)
            dockerfile = (
                f"FROM {base_tag}\nWORKDIR /app\n"
                "COPY --chown=node:node overlay/ /app/\n")
            if service == "studio":
                dockerfile += ("RUN rm -rf /app/apps/studio/.next && "
                               "pnpm --filter @framepilot/studio build\n")
            else:
                dockerfile += "WORKDIR /app/apps/worker\n"
            (context / "Dockerfile").write_text(dockerfile)
            print("Building", service, flush=True)
            with (target / f"{service}-build.log").open("w") as log:
                built = execute([
                    "docker", "buildx", "build", "--platform", "linux/arm64",
                    "--load", "--pull=false", "--network=none",
                    "--provenance=false", "--sbom=false", "--label",
                    "org.opencontainers.image.revision=" + source,
                    "--tag", tag, str(context)],
                    timeout=900, check=False, stdout=log,
                    stderr=subprocess.STDOUT)
            if built.returncode:
                print((target / f"{service}-build.log").read_text()[-6000:])
                raise RuntimeError("Candidate build failed")
        image = b.inspect(tag)
        require(image["Config"]["Labels"]["org.opencontainers.image.revision"]
                == source, "Candidate source mismatch")
        layers = base["RootFS"]["Layers"]
        require(image["RootFS"]["Layers"][:len(layers)] == layers,
                "Parent lineage mismatch")
        require(b.probe(base_tag, {})["inventory"] ==
                b.probe(tag, hashes)["inventory"], "Runtime inventory changed")
        result[service] = image["Id"]
        print(service, "verified:", image["Id"], flush=True)
    save(target / "candidate-images.json", result)
    return result


def launch(service, old, image, name, execution_director=False, mechanism_first=False, small_asr=False, native_theme=False, documentary_author=False, hosted_documentary=False, hosted_key=None):
    env = dict(item.split("=", 1) for item in old["Config"]["Env"]
               if item.split("=", 1)[0] in KEYS)
    require("@" + DB + ":5432/framepilot" in env["DATABASE_URL"],
            "Review database URL mismatch")
    require(env["OLLAMA_MODEL"] == MODEL
            and env["OLLAMA_BASE_URL"] == "http://host.docker.internal:11434"
            and env["FRAMEPILOT_ENABLE_HOSTED_GENERATION"] == "0"
            and env["FRAMEPILOT_ENABLE_HOSTED_RECOVERY"] == "0"
            and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA", "0") == "0"
            and env.get("AI_GATEWAY_API_KEY", "") == "",
            "Local-only provider policy mismatch")
    if service == "worker":
        env["FRAMEPILOT_EXECUTION_DIRECTOR"] = "1" if execution_director else "0"
        env["FRAMEPILOT_REQUIRE_EXECUTION_EXAMPLE"] = "1" if execution_director else "0"
        env["FRAMEPILOT_MECHANISM_FIRST_REVIEW"] = "1" if mechanism_first else "0"
    if documentary_author:
        env["FRAMEPILOT_ENABLE_CALIBRATED_PACING"] = "1"
    if hosted_documentary:
        require(documentary_author, "Hosted review requires documentary authoring")
        env["FRAMEPILOT_ENABLE_HOSTED_GENERATION"] = "1"
        if service == "worker":
            require(bool(hosted_key), "Missing authorized Worker credential")
            env["AI_GATEWAY_API_KEY"] = hosted_key
            env["FRAMEPILOT_INFERENCE_TIMEOUT_MS"] = "300000"
    if native_theme:
        env["FRAMEPILOT_ENABLE_CREATOR_WORKFLOW"] = "1"
    env["FRAMEPILOT_STUDIO_WHISPER_MODEL"] = "small.en" if small_asr else "base.en"
    args = ["docker", "run", "-d", "--pull=never", "--init",
            "--name", name, "--network", NETWORK]
    for key in env:
        args += ["--env", key]
    for mount in old["Mounts"]:
        if mount["Type"] == "volume":
            require(mount["Name"] == MEDIA, "Unexpected volume")
            args += ["--mount",
                     f"type=volume,source={MEDIA},target={mount['Destination']}"]
        elif mount["Type"] == "bind":
            require(not mount["RW"], "Writable host mount refused")
            if mount["Destination"] == "/app/models/whisper/ggml-small.en.bin":
                continue
            args += ["--mount", f"type=bind,src={mount['Source']},"
                     f"dst={mount['Destination']},readonly"]
        else:
            raise RuntimeError("Unexpected mount type")
    if small_asr:
        model = ROOT / "models/whisper/ggml-small.en.bin"
        args += ["--mount", f"type=bind,src={model},dst=/app/models/whisper/ggml-small.en.bin,readonly"]
    args += (["--memory", "2g", "-p", "127.0.0.1:3100:3000"]
             if service == "studio" else ["--memory", "6g", "--shm-size", "1g"])
    execute(args + [image], env)


def migrate_native_review(old_worker, image, target, before):
    # Apply only qualified additive migrations to the verified private DB.
    # No production URL, mount, server or worker is used here.
    env = dict(item.split("=", 1) for item in old_worker["Config"]["Env"])
    url = env["DATABASE_URL"]
    parsed = urlsplit(url)
    require(parsed.scheme in ("postgresql", "postgres") and parsed.hostname == DB
            and parsed.port == 5432 and parsed.path == "/framepilot"
            and parsed.username == "framepilot" and not parsed.query and not parsed.fragment,
            "Private migration URL mismatch")
    def ledger():
        return json.loads(run("docker", "exec", DB, "psql", "-X", "-qAt",
            "-U", "framepilot", "-d", "framepilot", "-c",
            "SELECT coalesce(json_agg(json_build_object('version',version,'sha256',sha256) ORDER BY version),'[]'::json) FROM framepilot_migrations"))
    require(snapshot() == before and queue_idle(DB) and queue_idle(PRODUCTION[-1]),
            "Unsafe migration boundary")
    prior = ledger()
    require([r["version"] for r in prior] in [list(range(1, n + 1)) for n in (23, 24, 25)],
            "Unexpected private migration ledger")
    expected = []
    for version in range(1, 26):
        files = list((ROOT / "packages/storage/migrations").glob(f"{version:03d}_*.sql"))
        require(len(files) == 1, "Migration file identity mismatch")
        expected.append({"version": version, "sha256": hashlib.sha256(files[0].read_bytes()).hexdigest()})
    require(prior == expected[:len(prior)], "Private historical migration checksum mismatch")
    save(target / "native-migrations-before.json", prior)
    with (target / "native-migration.log").open("w") as log:
        result = execute(["docker", "run", "--rm", "--pull=never",
            "--network", NETWORK, "--entrypoint", "node",
            "-w", "/app/packages/storage", "--env", "DATABASE_URL", image,
            "--import", "tsx", "src/cli.ts", "migrate"],
            {"DATABASE_URL": url}, timeout=120, check=False,
            stdout=log, stderr=subprocess.STDOUT)
    require(result.returncode == 0, "Private native migration failed; see native-migration.log")
    after = ledger()
    require(after == expected and after[:len(prior)] == prior, "Private migration receipt mismatch")
    require(snapshot() == before and queue_idle(DB) and queue_idle(PRODUCTION[-1]),
            "Unsafe post-migration boundary")
    save(target / "native-migrations-after.json", after)
    print("Private migration ledger verified through 025; prior checksums preserved.", flush=True)


def native_failure_diagnostics(target, names):
    # Best-effort observation before shutdown; no credentials, query text,
    # new jobs or writes to the database. Keep cleanup independent.
    commands = [
        ("memory-pressure", ["memory_pressure"]),
        ("swap", ["sysctl", "vm.swapusage"]),
        ("docker-stats", ["docker", "stats", "--no-stream", "--format",
            "{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.MemPerc}}",
            names["studio"], names["worker"], DB]),
        ("container-state", ["docker", "inspect", "--format",
            "{{.Name}} {{.State.Running}} {{.State.OOMKilled}} {{.State.ExitCode}}",
            names["studio"], names["worker"], DB]),
        ("database-waits", ["docker", "exec", DB, "psql", "-X", "-qAt",
            "-U", "framepilot", "-d", "framepilot", "-c",
            "SELECT state,wait_event_type,wait_event,count(*) FROM pg_stat_activity WHERE datname=current_database() GROUP BY 1,2,3 ORDER BY 1,2,3"]),
        ("queue-status", ["docker", "exec", DB, "psql", "-X", "-qAt",
            "-U", "framepilot", "-d", "framepilot", "-c",
            "SELECT kind,status,count(*) FROM jobs WHERE queue_managed AND status IN ('queued','running') GROUP BY 1,2 ORDER BY 1,2"]),
    ]
    for label, command in commands:
        with (target / ("failure-" + label + ".log")).open("w") as log:
            try:
                result = execute(command, timeout=10, check=False,
                                 stdout=log, stderr=subprocess.STDOUT)
                log.write("\nExit: " + str(result.returncode) + "\n")
            except (OSError, subprocess.TimeoutExpired) as error:
                log.write("\nDiagnostic unavailable: " + type(error).__name__ + "\n")


def release_model():
    require(queue_idle(DB) and queue_idle(PRODUCTION[-1]), "Queue busy")
    loaded = run("ollama", "ps").splitlines()[1:]
    if loaded:
        require(all(line.split()[0] == MODEL for line in loaded),
                "Unexpected loaded model")
        execute(["ollama", "stop", MODEL])
        for _ in range(30):
            if not run("ollama", "ps").splitlines()[1:]:
                return
            time.sleep(2)
        raise RuntimeError("Model did not unload")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parent-source", required=True)
    parser.add_argument("--parent-run", required=True, type=Path)
    parser.add_argument("--category", choices=("both", "technical", "psychology"),
                        default="both", help="Run an independent subject using the same verified candidate")
    parser.add_argument("--resume-revision", help="Engineering-only replay of a failed automatic media stage")
    parser.add_argument("--execution-director", action="store_true",
                        help="Opt in only the isolated worker; require actual execution selection.")
    parser.add_argument("--workflow", choices=("fast", "detailed"), default="fast")
    parser.add_argument("--mechanism-first", action="store_true", help="Fresh isolated Fast cache-aside authoring qualification")
    parser.add_argument("--small-asr", action="store_true", help="Opt in Small English for one isolated Detailed technical Studio run.")
    parser.add_argument("--native-theme", action="store_true",
                        help="One isolated Fast psychology export using a saved native theme; not cartoon-style acceptance.")
    parser.add_argument("--storybook", action="store_true", help="One actual original illustrated psychology essay, using the native workflow.")
    parser.add_argument("--brand-presentation", action="store_true", help="One actual native Fast export with an exact saved brand caption/fade preset.")
    parser.add_argument("--documentary-author", action="store_true", help="Author the actual first 900-second technical documentary; stop before approval or media.")
    parser.add_argument("--hosted-documentary-budget-usd", help="Explicit maximum reservation for one GPT-5 documentary; uses existing Studio authorization")
    parser.add_argument("--hosted-rate-date", help="UTC date of verified GPT-5 prices")
    parser.add_argument("--systems-of-tomorrow", action="store_true", help="Author the first named channel film and open the private Studio for review/export.")
    args = parser.parse_args()
    hosted_documentary = args.hosted_documentary_budget_usd is not None
    require(not args.systems_of_tomorrow or (args.documentary_author and hosted_documentary), "Systems of Tomorrow requires actual authorized technical authoring")
    if args.systems_of_tomorrow:
        remaining = run("python3", "-B", "scripts/sot-channel-setup.py", "--remaining-budget")
        require(round(float(args.hosted_documentary_budget_usd) * 100) <= round(float(remaining) * 100), "Film reservation exceeds retained aggregate ceiling")
    require(not hosted_documentary or (args.documentary_author and re.fullmatch(r"[0-9]+(?:\.[0-9]{1,2})?", args.hosted_documentary_budget_usd) and 0.01 <= float(args.hosted_documentary_budget_usd) <= 100 and re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.hosted_rate_date or "")), "Hosted documentary requires explicit budget and verified UTC rate date")
    require(not args.hosted_rate_date or hosted_documentary, "Rate date requires hosted documentary budget")
    require(not args.documentary_author or (args.category == "technical" and args.workflow == "detailed" and args.execution_director and not (args.resume_revision or args.mechanism_first or args.small_asr or args.native_theme or args.storybook or args.brand_presentation)), "Documentary authoring requires one fresh isolated Detailed technical project")
    require(not args.brand_presentation or args.native_theme, "Brand presentation requires the native theme route")
    require(not args.storybook or args.native_theme, "Storybook requires the native theme route")
    require(not args.native_theme or (
        args.category == "psychology" and args.workflow == "fast" and
        args.execution_director and not args.resume_revision and
        not args.mechanism_first and not args.small_asr),
        "Native theme acceptance requires one fresh Fast psychology project")
    require(not args.small_asr or (args.workflow == "detailed" and args.execution_director and args.category == "technical" and not args.resume_revision),
            "Small ASR review requires one fresh Detailed technical project")
    if args.small_asr:
        model = ROOT / "models/whisper/ggml-small.en.bin"
        require(model.is_file() and not model.is_symlink(), "Missing verified Small model")
        with model.open("rb") as file:
            require(hashlib.file_digest(file, "sha256").hexdigest() == "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d", "Small model fingerprint mismatch")
    require(not args.mechanism_first or (args.execution_director and args.workflow == "fast" and args.category == "technical" and not args.resume_revision),
            "Mechanism-first requires one fresh isolated Fast technical project.")
    require(args.workflow == "fast" or (args.execution_director and args.category == "technical"),
            "Detailed execution qualification requires the isolated technical candidate.")
    require(not args.execution_director or not args.resume_revision,
            "Execution director acceptance requires a fresh project.")
    require(not args.resume_revision or (
        args.category != "both" and
        re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", args.resume_revision)),
        "Replay requires one subject and an exact retained revision UUID")
    require(run("git", "branch", "--show-current") == BRANCH
            and not run("git", "status", "--porcelain"),
            "Clean main branch required")
    source = run("git", "rev-parse", "HEAD")
    require(source == run("git", "rev-parse", "origin/" + BRANCH),
            "Source must be pushed")
    parent = run("git", "rev-parse", args.parent_source)
    require(execute(["git", "merge-base", "--is-ancestor", parent, source],
                    check=False).returncode == 0, "Parent not an ancestor")
    previous = (ROOT / args.parent_run).resolve()
    require(previous.parent == (ROOT / "tmp").resolve(),
            "Use retained private review evidence")
    suffix = previous.name.rsplit("-", 1)[-1]
    require(re.fullmatch(r"[a-z0-9_]+", suffix), "Invalid review suffix")
    old_ids = json.loads((previous / "candidate-images.json").read_text())
    old = {service: container(f"framepilot-review-{suffix}-{service}")
           for service in ("studio", "worker")}
    for service, info in old.items():
        require(not info["State"]["Running"] and info["Image"] == old_ids[service]
                and NETWORK in info["NetworkSettings"]["Networks"],
                "Previous private container mismatch")
    db_info = container(DB)
    require(not db_info["State"]["Running"]
            and NETWORK in db_info["NetworkSettings"]["Networks"]
            and any(m.get("Name") == DATABASE for m in db_info["Mounts"]),
            "Private database mismatch")
    require(all(container(name)["State"]["Running"] for name in PRODUCTION),
            "Production service stopped")
    mounts = {m["Name"] for name in PRODUCTION
              for m in container(name)["Mounts"] if m["Type"] == "volume"}
    require(not ({MEDIA, DATABASE} & mounts), "Production volume overlap")
    require(run("docker", "context", "show") == "desktop-linux",
            "Unexpected Docker context")
    require(queue_idle(PRODUCTION[-1]), "Production queue busy")
    before = snapshot()
    b.resources(25)
    target = Path(tempfile.mkdtemp(prefix="fp060-auto-review-", dir=ROOT / "tmp"))
    print("Evidence:", target, flush=True)
    (target / "production-before.txt").write_text(before + "\n")
    context = target / "build-context"
    context.mkdir()
    images = candidates(parent, source, old_ids, context, target, before, previous, args.native_theme)
    b.resources(25)
    names = {s: f"framepilot-review-{target.name.rsplit('-', 1)[-1]}-{s}"
             for s in ("studio", "worker")}
    save(target / "isolated-runtime.json", {
        **names, "database": DB, "network": NETWORK,
        "mediaVolume": MEDIA, "databaseVolume": DATABASE,
        "executionDirector": args.execution_director, "workflow": args.workflow,
        "mechanismFirst": args.mechanism_first,
        "nativeTheme": args.native_theme,
        "brandPresentation": args.brand_presentation,
        "documentaryAuthor": args.documentary_author,
        "hostedDocumentary": hosted_documentary,
        "hostedBudgetUsd": args.hosted_documentary_budget_usd,
        "studioWhisperModel": "small.en" if args.small_asr else "base.en",
    })
    started = []
    results = {}
    hosted_key = None
    if hosted_documentary:
        # Reuse the canonical credential loader; never print or save the key.
        key_result = execute(["pnpm", "--filter", "@framepilot/ai", "exec", "node", "--import", "tsx", "--input-type=module", "-e", 'import {loadGatewayApiKey} from "./src/index.ts"; process.stdout.write(loadGatewayApiKey(process.argv[1]));', str(ROOT)], capture_output=True, text=True, check=False)
        require(key_result.returncode == 0 and bool(key_result.stdout) and not re.search(r"\s", key_result.stdout), "Cannot load Gateway key via existing credential loader")
        hosted_key = key_result.stdout
        del key_result
    try:
        execute(["docker", "start", DB])
        started.append(DB)
        ready(["docker", "exec", DB, "pg_isready", "-h", "127.0.0.1",
               "-U", "framepilot", "-d", "framepilot"])
        require(queue_idle(DB), "Review queue busy")
        if args.native_theme or args.systems_of_tomorrow:
            migrate_native_review(old["worker"], images["worker"], target, before)
        for service in ("studio", "worker"):
            launch(service, old[service], images[service], names[service], args.execution_director, args.mechanism_first, args.small_asr, args.native_theme or args.systems_of_tomorrow, args.documentary_author, hosted_documentary, hosted_key if service == "worker" else None)
            started.append(names[service])
        ready(["curl", "-fsS", "http://127.0.0.1:3100/projects"])
        if args.systems_of_tomorrow:
            with (target / "systems-of-tomorrow-channel.json").open("x") as receipt:
                execute(["python3", "-B", "scripts/sot-channel-setup.py", "--origin", "http://127.0.0.1:3100"], stdout=receipt)
        if args.small_asr:
            require(snapshot() == before and queue_idle(DB) and queue_idle(PRODUCTION[-1]), "Unsafe preflight runtime")
            release_model()
            b.resources(25)
            for name in names.values():
                mounted = [m for m in container(name)["Mounts"] if m["Destination"] == "/app/models/whisper/ggml-small.en.bin"]
                require(len(mounted) == 1 and not mounted[0]["RW"], "Small model mount not read-only")
            retained = ROOT / "tmp/fp060-execution-measured-42KRko"
            payload = {key: json.loads((retained / filename).read_text()) for key, filename in (
                ("storyboard", "selected-storyboard.json"), ("speech", "speech.json"), ("previous", "previous-captions.json"))}
            wav = (retained / "narration.wav").read_bytes()
            require(hashlib.sha256(wav).hexdigest() == "fdb001e322c7d99996ce6927b824a08cb1b16cc7f0ce883013b07ab0a6bcf51a", "Retained WAV mismatch")
            payload["wav"] = base64.b64encode(wav).decode("ascii")
            # The existing diagnostic reads fd 0 synchronously. Docker exec's
            # attached stdin can be nonblocking (EAGAIN), so stage complete
            # evidence in a regular file, not a pipe. Both temporary directories
            # are private; the copied file is readable by the node user even
            # when docker cp assigns root ownership.
            payload_bytes = json.dumps(payload).encode("utf-8")
            require(len(payload_bytes) < 2 * 1024 * 1024, "ASR evidence exceeds input bound")
            worker = names["worker"]
            remote = run("docker", "exec", worker, "mktemp", "-d", "/tmp/framepilot-small-asr-XXXXXXXX")
            require(re.fullmatch(r"/tmp/framepilot-small-asr-[A-Za-z0-9]{8}", remote),
                    "Unexpected private temporary directory")
            remote_file = remote + "/input.json"
            try:
                with tempfile.TemporaryDirectory(prefix="small-asr-input-", dir=target) as staging:
                    local = Path(staging) / "input.json"
                    local.write_bytes(payload_bytes)
                    local.chmod(0o644)
                    execute(["docker", "cp", str(local), worker + ":" + remote_file])
                    copied_digest = run("docker", "exec", worker, "sha256sum", remote_file).split()[0]
                    require(copied_digest == hashlib.sha256(payload_bytes).hexdigest(),
                            "ASR evidence copy fingerprint mismatch")
                    save(target / "small-asr-input-receipt.json", {
                        "sha256": copied_digest, "bytes": len(payload_bytes),
                        "transport": "private-regular-file", "worker": worker,
                    })
                with (target / "small-asr-preflight.log").open("wb") as log:
                    check = execute(["docker", "exec", "-w", "/app/apps/worker", worker,
                                     "sh", "-c",
                                     'exec node --import tsx src/container-media-smoke.ts --retained-queue < "$1"',
                                     "framepilot-asr", remote_file],
                                    stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                    timeout=300, check=False)
            finally:
                execute(["docker", "exec", worker, "rm", "-f", "--", remote_file])
                execute(["docker", "exec", worker, "rmdir", "--", remote])
            if check.returncode != 0:
                print("Small ASR preflight diagnostics:", flush=True)
                print((target / "small-asr-preflight.log").read_text(errors="replace")[-4000:], flush=True)
            require(check.returncode == 0, "Container Small ASR qualification failed; see small-asr-preflight.log")
            print("Actual isolated worker Small ASR preflight PASSED", flush=True)
        subjects = [
            ("technical", "How a circuit breaker prevents cascading failures"),
            ("psychology", "Why procrastination increases anxiety"),
        ]
        if args.execution_director:
            subjects = [
                ("technical", "How a profile service uses cache-aside for repeated database reads"
                 if args.workflow == "fast" else
                 "How an asynchronous API accepts an email notification job before its worker finishes"),
                ("psychology", "Why procrastination increases anxiety"),
            ]
        if args.mechanism_first:
            subjects = [("technical", "How a product catalog service uses cache-aside for repeated product reads")]
        if args.storybook:
            subjects = [("psychology", "Why we sometimes agree with a group even when we disagree")]
        if args.documentary_author:
            subjects = [("technical", "How Message Queues Actually Work: synchronous versus asynchronous processing, producers and consumers, acknowledgements, retries, dead-letter queues, delivery guarantees, idempotency, and architecture trade-offs")]
        subjects = [(category, topic) for category, topic in subjects
                    if args.category in ("both", category)]
        for category, topic in subjects:
            require(snapshot() == before and queue_idle(PRODUCTION[-1])
                    and queue_idle(DB), "Unsafe queue or runtime state")
            if category != "technical":
                release_model()
            b.resources(25)
            output = Path(tempfile.mkdtemp(
                prefix=f"fp060-studio-live-{category}-", dir=ROOT / "tmp"))
            print("\nActual", category, "video:", output, flush=True)
            results[category] = {"output": str(output), "passed": False,
                                 "engineeringReplay": bool(args.resume_revision),
                                 "workflow": args.workflow, "executionDirector": args.execution_director}
            save(target / "video-results.json", results)
            completed = execute([
                "pnpm", "exec", "playwright", "test",
                "--config", "e2e/fp060-production.config.ts"],
                {
                    "FP060_LIVE_UI": "1",
                    "FP060_LIVE_AUTO": "1" if args.workflow == "fast" else "0",
                    "FP060_ISOLATED_EXECUTION_REVIEW": "1" if args.execution_director else "0",
                    "FP060_LIVE_ORIGIN": "http://127.0.0.1:3100",
                    "FP060_LIVE_TARGET": str(output), "FP060_TOPIC": topic,
                    "FP060_DURATION": "900" if args.documentary_author else "60",
                    "FP060_LIVE_DOCUMENTARY_AUTHOR": "1" if args.documentary_author else "0",
                    "FP060_LIVE_SOT_CHANNEL": "1" if args.systems_of_tomorrow else "0",
                    "FP060_LIVE_HOSTED_BUDGET": args.hosted_documentary_budget_usd or "",
                    "FP060_LIVE_HOSTED_RATE_DATE": args.hosted_rate_date or "",
                    "FP060_LIVE_RESUME": "",
                    "FP060_LIVE_RESUME_REVISION": args.resume_revision or "",
                    "FP060_LIVE_NATIVE_THEME": "1" if args.native_theme else "0",
                    "FP060_LIVE_STORYBOOK": "1" if args.storybook else "0",
                    "FP060_LIVE_BRAND_PRESENTATION": "1" if args.brand_presentation else "0",
                }, timeout=5700 if args.documentary_author else 3000, check=False)
            if completed.returncode == 0 and args.documentary_author:
                receipt = json.loads((output / "ui-outcome.json").read_text())
                state = json.loads((output / "generated-storyboard.json").read_text())
                require(receipt["passed"] is True and receipt["phase"] == "documentary authoring complete; review pending" and set(receipt["jobs"]) == {"generation"} and receipt.get("exportId") is None and state["revision"]["status"] == "draft" and state["generation"]["status"] == "completed" and state["revision"]["brief"]["documentaryVisualPolicy"] == "technical-documentary-v1" and len(state["revision"]["storyboard"]["scenes"]) == 64 and not state.get("media") and not state.get("render") and queue_idle(DB), "Documentary authoring receipt mismatch")
                results[category].update(passed=True, authoringOnly=True, scenes=64, revisionId=receipt["revisionId"], generationJobId=receipt["jobs"]["generation"])
                print("Actual documentary storyboard retained; approval and media pending:", output, flush=True)
                if args.systems_of_tomorrow:
                    print("Review the actual draft in the private Studio. Approve only after factual review; then prepare narration/captions and render/download the MP4 using the existing UI. No automatic editorial approval or publication.", flush=True)
                    execute(["open", "http://127.0.0.1:3100/projects/" + receipt["projectId"]], check=False)
                    while True:
                        input("Press Enter after completing or deferring private review/export (no new generation): ")
                        if queue_idle(DB):
                            break
                        print("Media/render is still running. Leave the private Studio open.", flush=True)
            elif completed.returncode == 0:
                require((output / "video.mp4").is_file(), "Missing video")
                if args.native_theme:
                    receipt = json.loads((output / "native-theme-verified.json").read_text())
                    require(receipt["passed"] is True and receipt["themePinned"] is True
                            and receipt["channelMembership"] is True and receipt["actualStyleRedesign"] is args.storybook,
                            "Missing native theme production receipt")
                manifest = json.loads(
                    (output / "prepared-manifest.json").read_text())["manifest"]
                scenes = manifest["scenes"]
                if args.storybook:
                    require(manifest["theme"].get("visualStyle") == "psychology-cartoon-v1" and all(entry["scene"]["type"] == "illustrated-composition" and entry["scene"]["props"].get("storybook") and entry.get("illustratedMotion") for entry in scenes), "Missing actual storybook scene or measured binding")
                    require((output / "storybook-review.json").is_file(), "Missing storybook review receipt")
                if args.brand_presentation:
                    brand = json.loads((output / "brand-presentation-review.json").read_text())
                    require(brand["passed"] is True and brand["themePinned"] is True
                            and brand["renderPropsVerified"] is True
                            and brand["originalExport"] is True
                            and brand["presentation"] == manifest["theme"].get("brandPresentation")
                            and brand["pixelOrEditorialApproval"] is False
                            and all((output / name).is_file() for name in
                                    ("brand-caption.png", "brand-fade-start.png", "brand-fade-settled.png")),
                            "Missing original brand presentation export evidence")
                bound = sum(bool(entry.get("architectureArtwork")) for entry in scenes)
                require(category != "technical" or bound == len(scenes),
                        "Technical artwork binding missing")
                execution_count = sum(bool(entry.get("executionBinding")) for entry in scenes)
                selection_ok = (not args.execution_director or
                                (execution_count > 0 if category == "technical" else execution_count == 0))
                # Both Fast cache-aside and Detailed queue qualification
                # must select the matching frozen authored mechanism.
                authored_required = args.execution_director and category == "technical"
                if authored_required:
                    director = ("execution-director-cache-authored-1.0.0" if args.workflow == "fast"
                                else "execution-director-queue-authored-1.0.0")
                    authored = [entry for entry in scenes if entry.get("executionBinding", {}).get("promptVersion") == director]
                    concepts = [entry for entry in scenes if entry["scene"].get("visualIntent") == "conceptual-v1"]
                    selection_ok = (selection_ok and execution_count == 1 and len(authored) == 1
                                    and len(concepts) == len(scenes) - 1
                                    and all(entry.get("choreography") and not entry["choreography"].get("continuity")
                                            and all(event["type"] == "highlight" for event in entry["choreography"]["objectAnimation"]["plan"]["events"]) for entry in concepts))
                results[category].update(
                    passed=selection_ok, scenes=len(scenes), standardArtworkBindings=bound,
                    executionBindings=execution_count, authoredMechanismRequired=authored_required,
                    selectionGate=selection_ok, brandPresentationVerified=args.brand_presentation)
                if not selection_ok:
                    print("Execution selection HOLD; original export retained:", output, flush=True)
                print(category, "export verified:", len(scenes), "scenes;",
                      bound, "standard artwork bindings;", execution_count,
                      "execution bindings", flush=True)
            else:
                print(category, "failed; retained evidence:", output, flush=True)
                if args.native_theme:
                    native_failure_diagnostics(target, names)
                # Independent subjects can still be tested when the previous
                # job is terminal and all resource/queue fences remain safe.
                require(queue_idle(DB), "Failed review job is still active")
            save(target / "video-results.json", results)
            require(snapshot() == before, "Production changed")
    finally:
        for name in reversed(started):
            execute(["docker", "stop", "--timeout", "45", name],
                    check=False, timeout=75)
            with (target / f"{name}.log").open("w") as log:
                execute(["docker", "logs", name], check=False, stdout=log,
                        stderr=subprocess.STDOUT)
        after = snapshot()
        (target / "production-after.txt").write_text(after + "\n")
        require(after == before, "Production runtime changed")
        require(all(not container(name)["State"]["Running"] for name in started),
                "Review service did not stop")
        # Remove only the new credential-bearing stopped Worker, never its image or volumes.
        # Database checkpoints, usage journal and logs remain on the existing private volume/evidence.
        if hosted_documentary and names["worker"] in started:
            execute(["docker", "rm", names["worker"]])
        worker_log = target / f"{names['worker']}.log"
        if worker_log.exists():
            print("\nRecent worker diagnostics:")
            print("\n".join(worker_log.read_text().splitlines()[-40:]))
        print("\nProduction runtime: UNCHANGED")
        print("Evidence:", target, flush=True)
        execute(["open", str(target)], check=False)
    require(len(results) == len(subjects) and all(r["passed"] for r in results.values()),
            "Actual video acceptance failed; see retained evidence")
    print(("ACTUAL TECHNICAL DOCUMENTARY AUTHORING VERIFIED:" if args.documentary_author else
           "ENGINEERING MEDIA REPLAY VERIFIED (NOT ONE-SUBMISSION ACCEPTANCE):"
           if args.resume_revision else "REQUESTED AUTOMATIC PRIVATE EXPORTS VERIFIED:"), args.category)
    print("Editorial and publication approval: PENDING")


if __name__ == "__main__":
    main()
