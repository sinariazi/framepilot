#!/usr/bin/env python3
"""Compare a retained narrated chapter with a new visual treatment only.

Uses the existing private Remotion preview entry. No LLM, TTS, production
database, image build, asset download or mutation of the retained reference.
"""
import argparse
import hashlib
import json
import math
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = (
    ROOT / "data/cli/sot-queues-reference-20261213-191430/narrated-exports"
    / "14fb45e31cd0b860630aa87cc343a0e3349110d62e632a9233bd3a6e31329c6f-burned-in"
)
MANIFEST_HASH = "14fb45e31cd0b860630aa87cc343a0e3349110d62e632a9233bd3a6e31329c6f"
VIDEO_HASH = "de81f4a4dd26819da90b266ccf6afc267e12a1e66eaa45a4f9fdf981a434619c"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def run(*args, capture=False):
    return subprocess.run(
        [str(arg) for arg in args], cwd=ROOT, stdin=subprocess.DEVNULL,
        check=True, capture_output=capture, text=True,
    ).stdout


def write(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def audio_hash(path):
    return run("ffmpeg", "-v", "error", "-i", path, "-map", "0:a:0",
               "-c", "copy", "-f", "hash", "-hash", "sha256", "-", capture=True).strip()


def execution_trace_review(manifest, original, manifest_path, shared=False, previous=None, standard_artwork=False):
    """Retained narration; shared comparison and historical proof use the same export path."""
    scene = manifest["scenes"][2]
    first = scene["startFrame"]
    frames = scene["durationInFrames"]
    last = first + frames
    require(scene["scene"]["id"] == "episode-01-scene-03" and
            (first, last, frames) == (477, 754, 277),
            "Unexpected retained execution example.")
    captions = scene["captions"]
    require([cue["text"] for cue in captions] == [
        "Suppose inventory becomes unavailable just as a burst of orders arrives.",
        "The order service cannot finish those calls, and waiting work accumulates.",
    ], "Unexpected retained narration.")
    props = {
        "format": manifest["format"], "theme": manifest["theme"],
        "durationInFrames": frames, "captions": captions,
        "title": "When one dependency stops responding",
        "actors": {"client": "Checkout", "service": "Order service",
                   "dependency": "Inventory service"},
        "code": ["POST /orders:", "  order = read_request()",
                 "  await inventory.reserve(order)", "  return confirmation"],
        "receiveLine": 1, "awaitLine": 2,
        # Authored illustrative requests, not observed traffic or measured
        # service latency. Each remains pending; no invented completion.
        "requests": [
            {"id": f"Order {name}", "start": start, "accepted": start + 18,
             "call": start + 26, "blocked": start + 45}
            for name, start in zip("ABCD", (32, 82, 147, 195))
        ],
    }
    ranges = [(first, last)]
    source_ids = [scene["scene"]["id"]]
    composition = "FramePilotSynchronousTraceReview"
    if shared:
        # Two explicit editorial cuts from the SAME retained documentary.
        # The intervening recap/SQS introduction is not included.
        selected = [manifest["scenes"][6], manifest["scenes"][10]]
        ranges = [(s["startFrame"], s["startFrame"] + s["durationInFrames"])
                  for s in selected]
        source_ids = [s["scene"]["id"] for s in selected]
        require(ranges == [(1583, 1889), (2714, 2997)] and
                source_ids == ["episode-01-scene-07", "episode-02-scene-03"],
                "Unexpected retained asynchronous example.")
        expected = [
            "The order service publishes a message describing work that remains necessary.",
            "Checkout can return an accepted status, rather than a false confirmation of completion.",
            "The inventory worker requests available messages when it has capacity.",
            "SQS returns a message, and the inventory worker begins processing.",
        ]
        require([cue["text"] for s in selected for cue in s["captions"]] == expected,
                "Unexpected retained asynchronous narration.")
        captions = []
        offset = 0
        for s in selected:
            for cue in s["captions"]:
                start, end = [offset + math.ceil(cue[k] * 30 / 1000)
                              for k in ("startMs", "endMs")]
                captions.append({"id": f"cue-{len(captions)+1}",
                                 "startMs": start * 1000 // 30,
                                 "endMs": end * 1000 // 30,
                                 "text": cue["text"]})
            offset += s["durationInFrames"]
        frames = offset
        require(frames == 589, "Unexpected comparison duration.")
        composition = "FramePilotChannelSemanticPreview"
    (ROOT / "tmp").mkdir(exist_ok=True)
    target = Path(tempfile.mkdtemp(prefix="fp060-shared-execution-review-" if shared else
                                  "fp060-execution-trace-review-", dir=ROOT / "tmp"))
    print("Evidence:", target, flush=True)
    wav = target / "narration.wav"
    audio = target / "narration.m4a"
    retained = None
    if previous:
        require(shared, "Only shared execution supports retained trace comparison.")
        previous = previous.resolve()
        require(previous.parent == (ROOT / "tmp").resolve() and
                previous.name.startswith("fp060-shared-execution-review-"),
                "Expected a retained shared execution comparison directory.")
        retained = json.loads((previous / "verification.json").read_text())
        require(retained["sourceManifestSha256"] == MANIFEST_HASH and
                retained["sourceVideoSha256"] == VIDEO_HASH and
                retained["sourceRanges"] == [list(pair) for pair in ranges] and
                retained["sharedExecutionContract"] is True and
                retained["comparisonAudioIdentical"] is True and
                retained["creativeLlmCalls"] == 0 and
                retained["newSpeechRequests"] == 0 and
                sha(previous / "props.json") == retained["propsSha256"] and
                sha(previous / "narration.wav") == retained["narrationPcmSha256"],
                "Retained shared execution evidence mismatch.")
        for kind in ("original", "trace"):
            media = previous / f"{kind}.mp4"
            require(sha(media) == retained["outputs"][kind]["sha256"] and
                    audio_hash(media) == retained["outputs"][kind]["audioStreamHash"] and
                    retained["outputs"][kind]["frames"] == frames,
                    "Retained shared execution output mismatch.")
            shutil.copyfile(media, target / ("original.mp4" if kind == "original" else "previous.mp4"))
        shutil.copyfile(previous / "narration.wav", wav)
        run("ffmpeg", "-nostdin", "-v", "error", "-n", "-i", target / "original.mp4",
            "-map", "0:a:0", "-c", "copy", audio)
        require(audio_hash(audio) == audio_hash(target / "original.mp4") ==
                audio_hash(target / "previous.mp4"), "Retained comparison audio differs.")
    elif shared:
        # Use the original decoded sample boundaries, not approximate seeking.
        trims = [f"[a{i}]atrim=start_sample={a*800}:end_sample={b*800},asetpts=PTS-STARTPTS[t{i}]"
                 for i, (a, b) in enumerate(ranges)]
        audio_filter = ";".join(["[0:a]asplit=2[a0][a1]", *trims,
                                 "[t0][t1]concat=n=2:v=0:a=1[out]"])
        run("ffmpeg", "-nostdin", "-v", "error", "-n", "-i", original,
            "-filter_complex", audio_filter, "-map", "[out]", "-c:a", "pcm_s16le", wav)
    else:
        run("ffmpeg", "-nostdin", "-v", "error", "-n", "-i", original,
            "-map", "0:a:0", "-af",
            f"atrim=start_sample={first*800}:end_sample={last*800},asetpts=PTS-STARTPTS",
            "-c:a", "pcm_s16le", wav)
    with wave.open(str(wav), "rb") as stream:
        require(stream.getframerate() == 24000 and stream.getnchannels() == 1
                and stream.getnframes() == frames * 800,
                "Retained narration sample count mismatch.")
    if shared:
        profile = json.loads((ROOT / "examples/channel-systems-of-tomorrow-cinematic.json").read_text())
        require(profile["theme"] == manifest["theme"],
                "Retained chapter does not match the selected profile theme.")
        def actor(id, label, kind):
            return {"id": id, "label": label, "kind": kind}
        def operation(id, owner, text):
            return {"id": id, "actor": owner, "text": text}
        def event(action, cue, op=None):
            return {"request": "order-a", "action": action,
                    "captionId": f"cue-{cue}", "operation": op}
        props = {
            "profile": profile,
            "reference": {"presetId": profile["theme"]["id"], "presetVersion": profile["revision"]},
            "source": {"version": 1, "revisionId": manifest["revisionId"],
                       "sceneId": "retained-async-comparison",
                       "audioAssetId": "retained-execution-audio",
                       "audioSha256": sha(wav), "audioDurationMs": frames*1000//30,
                       "fps": 30, "durationInFrames": frames, "captions": captions},
            "format": manifest["format"], "captionMode": "sidecar",
            "plan": {
                "version": 1, "kind": "channel-execution",
                "title": "Accepted is not completed",
                "actors": [actor("client", "Checkout", "client"),
                           actor("service", "Order service", "service"),
                           actor("queue", "Message queue", "queue"),
                           actor("worker", "Inventory worker", "worker")],
                "routes": [{"from": a, "to": b} for a,b in [
                    ("client","service"), ("service","queue"), ("service","client"),
                    ("worker","queue"), ("queue","worker")]],
                "requests": [{"id":"order-a", "label":"Order A", "mode":"async",
                              "client":"client", "service":"service", "target":"worker", "queue":"queue"}],
                "operations": [
                    operation("receive","service","order = receive(request)"),
                    operation("enqueue","service","queue.publish(order)"),
                    operation("reply","service","return accepted"),
                    operation("poll","worker","message = queue.receive()"),
                    operation("process","worker","process(message)"),
                ],
                "events": [event("send",1), event("accept",1,"receive"), event("enqueue",1,"enqueue"),
                           event("acknowledge",2,"reply"), event("request-work",3,"poll"),
                           event("start-work",4,"poll"), event("process",4,"process")],
            },
        }
    if retained:
        introductions = [{"actor": "worker", "captionId": "cue-3"}]
        if standard_artwork:
            # This gate reuses the already-qualified progressive plan, not
            # the earlier all-participants-visible presentation.
            props["plan"]["introductions"] = introductions
        require(json.loads((previous / "props.json").read_text()) == props,
                "Retained authored execution plan differs from baseline.")
        props["plan"]["introductions"] = introductions
    stage_args = ()
    artwork_evidence = None
    if standard_artwork:
        # The retained narration names SQS explicitly. Only this label and
        # the presentation selector change; the execution events are frozen.
        props["plan"]["artworkPresentation"] = "standard-v2"
        next(a for a in props["plan"]["actors"] if a["id"] == "queue")["label"] = "Amazon SQS"
        staging = target / "public"
        staging.mkdir(mode=0o700)
        concepts = ["aws:sqs", "generic:desktop", "generic:server"]
        artwork_evidence = json.loads(run(
            "python3", "-B", ROOT / "scripts/framepilot-stage-architecture.py",
            staging, json.dumps(concepts), capture=True))
        require(artwork_evidence["catalogSha256"] ==
                "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd" and
                artwork_evidence["editorialApproval"] is False and
                artwork_evidence["rightsApproval"] is False and
                artwork_evidence["publicationAllowed"] is False and
                sorted(a["concept"] for a in artwork_evidence["assets"]) == concepts,
                "Unexpected retained catalog or artwork receipt.")
        for asset in artwork_evidence["assets"]:
            image = staging / "icons" / (asset["concept"].replace(":", "-") + ".svg")
            require(image.is_file() and sha(image) == asset["sha256"],
                    "Staged artwork fingerprint mismatch.")
        write(target / "artwork-receipt.json", artwork_evidence)
        stage_args = ("--public-dir=" + str(staging),)
    write(target / "props.json", props)
    if not retained:
        run("ffmpeg", "-nostdin", "-v", "error", "-n", "-i", wav,
            "-c:a", "aac", "-b:a", "128k", audio)
    run("pnpm", "--filter", "@framepilot/video", "exec", "remotion", "render",
        "src/channel-semantic-preview-entry.tsx", composition,
        target / "trace-silent.mp4", f"--props={target / 'props.json'}",
        "--codec=h264", "--pixel-format=yuv420p", "--concurrency=1",
        "--disallow-parallel-encoding", "--muted", *stage_args)
    # Keep the original excerpt as a direct, same-duration comparator.
    if shared:
        trims = [f"[v{i}]trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS[t{i}]"
                 for i, (a, b) in enumerate(ranges)]
        video_filter = ";".join(["[0:v]split=2[v0][v1]", *trims,
                                 "[t0][t1]concat=n=2:v=1:a=0[out]"])
        filters = ("-filter_complex", video_filter, "-map", "[out]")
    else:
        filters = ("-map", "0:v:0", "-vf",
                   f"trim=start_frame={first}:end_frame={last},setpts=PTS-STARTPTS")
    if not retained:
        run("ffmpeg", "-nostdin", "-v", "error", "-n", "-i", original,
            *filters, "-an", "-r", "30",
            "-c:v", "libx264", "-preset", "fast", "-crf", "18",
            "-pix_fmt", "yuv420p", target / "original-silent.mp4")
    evidence = {}
    for kind in (("original", "previous", "trace") if retained else ("original", "trace")):
        output = target / f"{kind}.mp4"
        if not (retained and kind in ("original", "previous")):
            run("ffmpeg", "-nostdin", "-v", "error", "-n",
                "-i", target / f"{kind}-silent.mp4", "-i", audio,
                "-map", "0:v:0", "-map", "1:a:0", "-c", "copy",
                "-movflags", "+faststart", output)
        probe = json.loads(run("ffprobe", "-v", "error", "-show_streams",
                               "-of", "json", output, capture=True))
        video = next(s for s in probe["streams"] if s["codec_type"] == "video")
        sound = next(s for s in probe["streams"] if s["codec_type"] == "audio")
        require(int(video["nb_frames"]) == frames and
                video["avg_frame_rate"] == "30/1" and video["width"] == 1920
                and video["height"] == 1080 and
                abs(float(sound["duration"]) - frames / 30) <= 0.05,
                "Execution trace export timing or format mismatch.")
        run("ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", output,
            "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-")
        evidence[kind] = {"sha256": sha(output), "audioStreamHash": audio_hash(output),
                          "frames": frames, "durationSec": frames / 30}
    require(len({item["audioStreamHash"] for item in evidence.values()}) == 1,
            "Comparison narration differs.")
    def srt_time(ms):
        seconds, remainder = divmod(ms, 1000)
        minutes, seconds = divmod(seconds, 60)
        hours, minutes = divmod(minutes, 60)
        return f"{hours:02}:{minutes:02}:{seconds:02},{remainder:03}"
    (target / "trace.srt").write_text("\n\n".join(
        f"{i+1}\n{srt_time(cue['startMs'])} --> {srt_time(cue['endMs'])}\n{cue['text']}"
        for i, cue in enumerate(captions)) + "\n")
    require(sha(original) == VIDEO_HASH and sha(manifest_path) == MANIFEST_HASH,
            "Retained reference changed.")
    write(target / "verification.json", {
        "sourceCommit": run("git", "rev-parse", "HEAD", capture=True).strip(),
        "sourceManifestSha256": MANIFEST_HASH, "sourceVideoSha256": VIDEO_HASH,
        **({"sourceSceneIds": source_ids, "sourceRanges": ranges,
            "sharedExecutionContract": True, "noncontiguousEditorialCuts": True}
           if shared else {"sourceSceneId": scene["scene"]["id"], "sourceFrames": [first, last]}),
        "propsSha256": sha(target / "props.json"),
        "narrationPcmSha256": sha(wav), "comparisonAudioIdentical": True,
        "audioReencodedOnceFromOriginal": True, "outputs": evidence,
        "previousRun": str(previous) if retained else None,
        "reusedComparisonAudio": bool(retained), "newAudioEncodes": 0 if retained else 1,
        "traceCaptions": "sidecar", "illustrativeAuthoredRequests": 1 if shared else 4,
        **({"standardArtwork": True, "artworkReceiptSha256": sha(target / "artwork-receipt.json")}
           if artwork_evidence else {}),
        "creativeLlmCalls": 0, "newSpeechRequests": 0,
        "productionChanges": False, "editorialApproval": False,
    })
    print("Execution trace comparison verified; actual editorial review pending.", flush=True)
    print("Evidence:", target, flush=True)
    if shutil.which("open"):
        run("open", target)


def architecture_review(cache=False):
    """Distinct authored, silent geometry proof; no measured speech claim."""
    (ROOT / "tmp").mkdir(exist_ok=True)
    target = Path(tempfile.mkdtemp(prefix="fp060-cache-review-" if cache else
                                  "fp060-architecture-review-", dir=ROOT / "tmp"))
    print("Evidence:", target, flush=True)
    profile = json.loads((ROOT / "examples/channel-systems-of-tomorrow-cinematic.json").read_text())
    captions = [
        "A client submits two email notification jobs.",
        "The notification service publishes both messages to Amazon SQS.",
        "Both submissions are acknowledged before delivery work is complete.",
        "The notification worker polls the queue and receives both messages.",
        "The worker processes the two notification jobs.",
        "In this illustrative example, both jobs finish.",
    ]
    if cache:
        captions = [
            "A product request arrives and the service checks its cache.",
            "The cache misses because the record is not stored there.",
            "The service reads the product from the database.",
            "The database returns the requested record.",
            "The service stores the returned record in the cache.",
            "The first request receives its result.",
            "A second request asks for the same product.",
            "The cache now returns the stored record.",
            "The second request completes without another database read.",
        ]
    duration_ms = len(captions) * 3000
    frames = duration_ms * 30 // 1000
    silence = target / "fixture-silence.wav"
    with wave.open(str(silence), "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(24000)
        stream.writeframes(bytes(duration_ms * 24 * 2))
    source = {
        "version": 1, "revisionId": "architecture-silent-fixture",
        "sceneId": "cache-aside-read" if cache else "notification-delivery",
        "audioAssetId": "fixture-silence",
        "audioSha256": sha(silence), "audioDurationMs": duration_ms,
        "fps": 30, "durationInFrames": frames,
        "captions": [{"id": f"cue-{i + 1}", "startMs": i * 3000,
                      "endMs": (i + 1) * 3000, "text": text}
                     for i, text in enumerate(captions)],
    }
    actors = [{"id": ident, "label": label, "kind": kind}
              for ident, label, kind in [
                  ("client", "Client", "client"),
                  ("service", "Notification service", "service"),
                  ("queue", "Amazon SQS", "queue"),
                  ("worker", "Notification worker", "worker")]]
    requests = [{"id": ident, "label": label, "mode": "async",
                 "client": "client", "service": "service",
                 "target": "worker", "queue": "queue"}
                for ident, label in [("email-a", "Email A"), ("email-b", "Email B")]]
    operations = [{"id": ident, "actor": actor, "text": text}
                  for ident, actor, text in [
                      ("receive", "service", "job = receive(request)"),
                      ("publish", "service", "queue.publish(job)"),
                      ("reply", "service", "return accepted"),
                      ("poll", "worker", "message = queue.receive()"),
                      ("process", "worker", "deliver_email(message)"),
                      ("finish", "worker", "mark_job_complete()")]]
    events = []
    for cue, actions in [
        (1, [("send", None), ("accept", "receive")]),
        (2, [("enqueue", "publish")]),
        (3, [("acknowledge", "reply")]),
        (4, [("request-work", "poll"), ("start-work", "poll")]),
        (5, [("process", "process")]),
        (6, [("complete", "finish")]),
    ]:
        for request in requests:
            events.extend({"request": request["id"], "action": action,
                           "operation": op, "captionId": f"cue-{cue}"}
                          for action, op in actions)
    plan = {
        "version": 1, "kind": "channel-execution",
        "composition": "architecture-v1", "artworkPresentation": "standard-v2",
        "title": "Background notification delivery",
        "actors": actors, "requests": requests, "operations": operations,
        "routes": [{"from": a, "to": b} for a, b in [
            ("client", "service"), ("service", "client"),
            ("service", "queue"), ("worker", "queue"), ("queue", "worker")]],
        "events": events,
        "introductions": [{"actor": "worker", "captionId": "cue-4"}],
    }
    staging = target / "public"
    staging.mkdir(mode=0o700)
    concepts = ["aws:sqs", "generic:desktop", "generic:server"]
    if cache:
        plan = {
            "version": 1, "kind": "channel-execution",
            "composition": "architecture-v1", "artworkPresentation": "standard-v2",
            "title": "Cache miss, then cache hit",
            "actors": [{"id": ident, "label": label, "kind": kind}
                       for ident, label, kind in [
                           ("client", "Client", "client"),
                           ("service", "Product service", "service"),
                           ("cache", "Cache", "dependency"),
                           ("db", "Database", "dependency")]],
            "routes": [{"from": a, "to": b} for a, b in [
                ("client", "service"), ("service", "client"),
                ("service", "cache"), ("cache", "service"),
                ("service", "db"), ("db", "service")]],
            "requests": [{"id": ident, "label": "Request " + ident.upper(),
                          "mode": "sync", "client": "client", "service": "service",
                          "target": "db", "queue": None, "recordKey": "product-42"}
                         for ident in ["a", "b"]],
            "cacheAside": {"cache": "cache", "database": "db",
                           "records": [{"key": "product-42", "value": "In stock"}],
                           "initialCachedKeys": []},
            "operations": [{"id": ident, "actor": owner, "text": text}
                           for ident, owner, text in [
                               ("lookup", "service", "cache.get(product_id)"),
                               ("miss", "cache", "return missing"),
                               ("read", "service", "database.read(product_id)"),
                               ("data", "db", "return product"),
                               ("fill", "service", "cache.set(product_id, product)"),
                               ("hit", "cache", "return cached_product"),
                               ("reply", "service", "return product")]],
            "events": [{"request": req, "action": action, "operation": op,
                        "captionId": f"cue-{cue}"}
                       for req, action, cue, op in [
                           ("a", "send", 1, None), ("a", "accept", 1, None),
                           ("a", "cache-lookup", 1, "lookup"),
                           ("a", "cache-miss", 2, "miss"),
                           ("a", "call", 3, "read"),
                           ("a", "database-result", 4, "data"),
                           ("a", "cache-fill", 5, "fill"),
                           ("a", "reply", 6, "reply"),
                           ("b", "send", 7, None), ("b", "accept", 7, None),
                           ("b", "cache-lookup", 7, "lookup"),
                           ("b", "cache-hit", 8, "hit"),
                           ("b", "reply", 9, "reply")]],
            "introductions": [{"actor": "db", "captionId": "cue-3"}],
        }
        concepts = ["generic:database", "generic:desktop", "generic:server"]
    receipt = json.loads(run(
        "python3", "-B", ROOT / "scripts/framepilot-stage-architecture.py",
        staging, json.dumps(concepts), capture=True))
    require(receipt["catalogSha256"] ==
            "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd" and
            receipt["editorialApproval"] is False and receipt["rightsApproval"] is False and
            receipt["publicationAllowed"] is False and
            sorted(a["concept"] for a in receipt["assets"]) == concepts,
            "Unexpected retained catalog or artwork receipt.")
    for asset in receipt["assets"]:
        image = staging / "icons" / (asset["concept"].replace(":", "-") + ".svg")
        require(image.is_file() and sha(image) == asset["sha256"],
                "Staged artwork fingerprint mismatch.")
    write(target / "artwork-receipt.json", receipt)
    outputs = {}
    for orientation, width, height in [("landscape", 1920, 1080), ("portrait", 1080, 1920)]:
        props = {
            "profile": profile,
            "reference": {"presetId": profile["theme"]["id"], "presetVersion": profile["revision"]},
            "source": source, "plan": plan,
            "format": {"width": width, "height": height, "fps": 30},
            "captionMode": "burned-in",
        }
        prop_path = target / f"{orientation}-props.json"
        output = target / f"{orientation}.mp4"
        write(prop_path, props)
        run("pnpm", "--filter", "@framepilot/video", "exec", "remotion", "render",
            "src/channel-semantic-preview-entry.tsx", "FramePilotChannelSemanticPreview",
            output, f"--props={prop_path}", "--codec=h264", "--pixel-format=yuv420p",
            "--concurrency=1", "--disallow-parallel-encoding", "--muted",
            "--public-dir=" + str(staging))
        probe = json.loads(run("ffprobe", "-v", "error", "-count_frames",
                               "-show_streams", "-of", "json", output, capture=True))
        require(len(probe["streams"]) == 1, "Expected silent video only.")
        video = probe["streams"][0]
        require(video["codec_type"] == "video" and video["width"] == width and
                video["height"] == height and video["r_frame_rate"] == "30/1" and
                int(video["nb_read_frames"]) == frames, "Rendered format or frame count mismatch.")
        outputs[orientation] = {"sha256": sha(output), "propsSha256": sha(prop_path),
                                "width": width, "height": height, "frames": frames}
    write(target / "verification.json", {
        "sourceCommit": run("git", "rev-parse", "HEAD", capture=True).strip(),
        "kind": "authored-silent-geometry-fixture", "measuredSpeech": False,
        "fixtureSilenceSha256": sha(silence), "artworkReceiptSha256": sha(target / "artwork-receipt.json"),
        "outputs": outputs, "creativeLlmCalls": 0, "newSpeechRequests": 0,
        "productionChanges": False, "editorialApproval": False, "publicationAllowed": False,
    })
    print("Architecture layout renders verified; silent editorial review pending.")
    print("Evidence:", target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--previous-run", type=Path,
                        help="Reuse a verified earlier A/B run, rendering only new visuals.")
    parser.add_argument("--stills-only", action="store_true",
                        help="Render representative teaching frames, without encoding video.")
    parser.add_argument("--execution-trace", action="store_true",
                        help="Render the reference-led nine-second execution trace proof.")
    parser.add_argument("--shared-execution", action="store_true",
                        help="Render caption-anchored enqueue, acknowledgement and worker pickup.")
    parser.add_argument("--standard-artwork", action="store_true",
                        help="Use exact retained standard assets on the qualified progressive proof.")
    parser.add_argument("--architecture-review", action="store_true",
                        help="Render distinct silent notification geometry in both formats.")
    parser.add_argument("--cache-review", action="store_true",
                        help="Render the distinct cache-aside teaching fixture in both formats.")
    args = parser.parse_args()
    require(not (args.architecture_review and args.cache_review), "Select one architecture proof.")
    require(not (args.architecture_review or args.cache_review) or not (args.previous_run or args.stills_only or
            args.execution_trace or args.shared_execution or args.standard_artwork),
            "Architecture review is a distinct proof.")
    require(not args.standard_artwork or (args.shared_execution and args.previous_run),
            "Standard execution artwork requires the retained progressive shared proof.")
    require(not (args.execution_trace and args.shared_execution), "Select one trace proof.")
    require(not (args.execution_trace and (args.previous_run or args.stills_only)) and
            not (args.shared_execution and args.stills_only),
            "Execution trace is a separate short proof.")
    require(not (args.stills_only and args.previous_run),
            "Use --stills-only without --previous-run.")
    require(not run("git", "status", "--porcelain", capture=True).strip(),
            "Use a clean checkout after source qualification.")
    require(shutil.disk_usage(ROOT).free >= 20 * 2**30,
            "At least 20 GiB free required for private visual review.")
    require(not run("ollama", "ps", capture=True).splitlines()[1:],
            "Unload idle Ollama models before rendering; no inference is needed.")
    if args.architecture_review or args.cache_review:
        architecture_review(cache=args.cache_review)
        return
    manifest_path = REFERENCE / "manifest.json"
    original = REFERENCE / "video.mp4"
    require(sha(manifest_path) == MANIFEST_HASH and sha(original) == VIDEO_HASH,
            "Retained manifest or video fingerprint mismatch.")
    manifest = json.loads(manifest_path.read_text())
    require(manifest["format"] == {"width": 1920, "height": 1080, "fps": 30},
            "Unexpected reference format.")
    if args.execution_trace or args.shared_execution:
        execution_trace_review(manifest, original, manifest_path, shared=args.shared_execution,
                               previous=args.previous_run, standard_artwork=args.standard_artwork)
        return
    scenes = manifest["scenes"][40:46]
    require([s["scene"]["id"] for s in scenes] ==
            [f"episode-06-scene-{i:02}" for i in range(1, 7)],
            "Unexpected chapter identities.")
    first = scenes[0]["startFrame"]
    last = scenes[-1]["startFrame"] + scenes[-1]["durationInFrames"]
    frames = last - first
    require(first == 11078 and last == 12724 and frames == 1646,
            "Unexpected measured chapter range.")
    durations = [s["durationInFrames"] for s in scenes]
    captions = []
    # Keep the original integer caption frame boundaries when moving to the
    # chapter-local timeline. The renderer uses ceil(ms * fps / 1000).
    for i, scene in enumerate(scenes):
        offset = scene["startFrame"] - first
        for j, cue in enumerate(scene["captions"]):
            bounds = [offset + math.ceil(cue[k] * 30 / 1000)
                      for k in ("startMs", "endMs")]
            captions.append({"id": f"chapter-{i+1}-cue-{j+1}",
                             "startMs": bounds[0] * 1000 // 30,
                             "endMs": bounds[1] * 1000 // 30,
                             "text": cue["text"]})
    def phase(length, title, focus="queue", rates=None):
        return {"frames": length, "title": title, "focus": focus, "rates": rates}
    fill = {"arrivals": 600, "completions": 200, "minutes": 1}
    accumulation = {**fill, "minutes": 2}
    drain = {"arrivals": 100, "completions": 400, "minutes": 4}
    # The 1,200-job result is reached by the end of its first spoken cue.
    result_frame = math.ceil(scenes[2]["captions"][0]["endMs"] * 30 / 1000)
    props = {
        "format": manifest["format"], "theme": manifest["theme"],
        "captions": captions, "initialBacklog": 0, "jobsPerTile": 100,
        "phases": [
            phase(durations[0], "A queue absorbs the difference"),
            phase(durations[1], "Arrivals exceed capacity", rates=fill),
            phase(result_frame, "Work keeps accumulating", rates=accumulation),
            phase(durations[2] - result_frame, "1,200 jobs are still waiting"),
            phase(durations[3], "Scale the consumers", "workers"),
            phase(durations[4], "The downstream bottleneck", "database"),
            phase(durations[5], "Drain the backlog", rates=drain),
        ],
    }
    require(sum(p["frames"] for p in props["phases"]) == frames,
            "Review phase duration mismatch.")
    (ROOT / "tmp").mkdir(exist_ok=True)
    target = Path(tempfile.mkdtemp(prefix="fp060-queue-motion-review-", dir=ROOT / "tmp"))
    print("Evidence:", target, flush=True)
    write(target / "props.json", props)
    if args.stills_only:
        cursor = 0
        samples = []
        for phase in props["phases"]:
            samples.append((cursor + phase["frames"] // 2, phase["title"]))
            cursor += phase["frames"]
        samples.append((frames - 1, props["phases"][-1]["title"]))
        stills = []
        for i, (frame, title) in enumerate(samples, 1):
            image = target / f"shot-{i:02}.png"
            run("pnpm", "--filter", "@framepilot/video", "exec", "remotion", "still",
                "src/channel-semantic-preview-entry.tsx", "FramePilotQueueMechanismReview",
                image, f"--props={target / 'props.json'}", f"--frame={frame}")
            stills.append({"file": image.name, "frame": frame, "title": title,
                           "sha256": sha(image)})
        inputs = [arg for item in stills for arg in ("-i", target / item["file"])]
        filters = [f"[{i}:v]scale=640:360,setsar=1[v{i}]" for i in range(len(stills))]
        stack = "".join(f"[v{i}]" for i in range(len(stills)))
        layout = "|".join(f"{i % 3 * 640}_{i // 3 * 360}" for i in range(len(stills)))
        filters.append(f"{stack}xstack=inputs={len(stills)}:layout={layout}:fill=black[out]")
        run("ffmpeg", "-nostdin", "-v", "error", "-n", *inputs,
            "-filter_complex_threads", "1", "-filter_complex", ";".join(filters),
            "-map", "[out]", "-frames:v", "1", "-q:v", "2", "-update", "1",
            target / "keyframes.jpg")
        require(sha(original) == VIDEO_HASH and sha(manifest_path) == MANIFEST_HASH,
                "Retained reference changed.")
        write(target / "keyframes-review.json", {
            "sourceCommit": run("git", "rev-parse", "HEAD", capture=True).strip(),
            "sourceManifestSha256": MANIFEST_HASH, "sourceVideoSha256": VIDEO_HASH,
            "sourceFrames": [first, last], "propsSha256": sha(target / "props.json"),
            "stills": stills, "contactSheetSha256": sha(target / "keyframes.jpg"),
            "creativeLlmCalls": 0, "newSpeechRequests": 0, "videoRenders": 0,
            "productionChanges": False, "editorialApproval": False,
        })
        print("Keyframe review only. No video or narration encoded.", flush=True)
        print("Evidence:", target, flush=True)
        if shutil.which("open"):
            run("open", target)
        return
    wav = target / "narration.wav"
    audio = target / "narration.m4a"
    previous = args.previous_run.resolve() if args.previous_run else None
    if previous:
        require(previous.parent == (ROOT / "tmp").resolve() and
                previous.name.startswith("fp060-queue-motion-review-"),
                "Expected a retained private queue comparison directory.")
        receipt = json.loads((previous / "verification.json").read_text())
        require(receipt["sourceManifestSha256"] == MANIFEST_HASH and
                receipt["sourceVideoSha256"] == VIDEO_HASH and
                receipt["sourceFrames"] == [first, last] and
                receipt["comparisonAudioIdentical"] is True and
                receipt["creativeLlmCalls"] == 0 and
                receipt["newSpeechRequests"] == 0 and
                json.loads((previous / "props.json").read_text()) == props,
                "Previous comparison source or input mismatch.")
        require(sha(previous / "narration.wav") == receipt["narrationPcmSha256"],
                "Previous narration PCM fingerprint mismatch.")
        for kind in ("old", "new"):
            media = previous / f"{kind}.mp4"
            require(sha(media) == receipt["outputs"][kind]["sha256"] and
                    audio_hash(media) == receipt["outputs"][kind]["audioStreamHash"] and
                    receipt["outputs"][kind]["frames"] == frames,
                    "Previous comparison media fingerprint mismatch.")
            shutil.copyfile(media, target / ("old.mp4" if kind == "old" else "previous.mp4"))
        require(audio_hash(target / "old.mp4") == audio_hash(target / "previous.mp4"),
                "Retained comparison audio differs.")
        shutil.copyfile(previous / "narration.wav", wav)
        run("ffmpeg", "-nostdin", "-v", "error", "-n", "-i", target / "old.mp4",
            "-map", "0:a:0", "-c", "copy", audio)
        require(audio_hash(audio) == audio_hash(target / "old.mp4"),
                "Retained audio extraction changed the encoded stream.")
    else:
        # Extract the original decoded narration at exact frame/sample boundaries.
        run("ffmpeg", "-nostdin", "-v", "error", "-n", "-i", original,
            "-map", "0:a:0", "-af",
            f"atrim=start_sample={first*800}:end_sample={last*800},asetpts=PTS-STARTPTS",
            "-c:a", "pcm_s16le", wav)
    with wave.open(str(wav), "rb") as stream:
        require(stream.getframerate() == 24000 and stream.getnchannels() == 1
                and stream.getnframes() == frames * 800,
                "Retained narration sample count mismatch.")
    if not previous:
        run("ffmpeg", "-nostdin", "-v", "error", "-n", "-i", wav,
            "-c:a", "aac", "-b:a", "128k", audio)
    run("pnpm", "--filter", "@framepilot/video", "exec", "remotion", "render",
        "src/channel-semantic-preview-entry.tsx", "FramePilotQueueMechanismReview",
        target / "new-silent.mp4", f"--props={target / 'props.json'}",
        "--codec=h264", "--pixel-format=yuv420p", "--concurrency=1",
        "--disallow-parallel-encoding", "--muted")
    if not previous:
        run("ffmpeg", "-nostdin", "-v", "error", "-n", "-i", original,
            "-map", "0:v:0", "-an", "-vf",
            f"trim=start_frame={first}:end_frame={last},setpts=PTS-STARTPTS",
            "-c:v", "libx264", "-preset", "fast", "-crf", "18",
            "-pix_fmt", "yuv420p", target / "old-silent.mp4")
    evidence = {}
    for kind in (("old", "previous", "new") if previous else ("old", "new")):
        output = target / f"{kind}.mp4"
        if not (previous and kind in ("old", "previous")):
            run("ffmpeg", "-nostdin", "-v", "error", "-n",
                "-i", target / f"{kind}-silent.mp4", "-i", audio,
                "-map", "0:v:0", "-map", "1:a:0", "-c", "copy",
                "-movflags", "+faststart", output)
        probe = json.loads(run("ffprobe", "-v", "error", "-show_streams",
                               "-of", "json", output, capture=True))
        video = next(s for s in probe["streams"] if s["codec_type"] == "video")
        sound = next(s for s in probe["streams"] if s["codec_type"] == "audio")
        require(int(video["nb_frames"]) == frames and
                video["avg_frame_rate"] == "30/1" and video["width"] == 1920
                and video["height"] == 1080 and
                abs(float(sound["duration"]) - frames / 30) <= 0.05,
                "Comparison export timing or format mismatch.")
        run("ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", output,
            "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-")
        evidence[kind] = {"sha256": sha(output), "audioStreamHash": audio_hash(output),
                          "frames": frames, "durationSec": frames / 30}
    require(len({item["audioStreamHash"] for item in evidence.values()}) == 1,
            "Comparison narration streams differ.")
    require(sha(original) == VIDEO_HASH and sha(manifest_path) == MANIFEST_HASH,
            "Retained reference changed.")
    write(target / "verification.json", {
        "sourceCommit": run("git", "rev-parse", "HEAD", capture=True).strip(),
        "sourceManifestSha256": MANIFEST_HASH, "sourceVideoSha256": VIDEO_HASH,
        "sourceFrames": [first, last], "narrationPcmSha256": sha(wav),
        "comparisonAudioIdentical": True,
        "audioReencodedOnceFromOriginal": True, "outputs": evidence,
        "previousRun": str(previous) if previous else None,
        "reusedComparisonAudio": bool(previous),
        "newAudioEncodes": 0 if previous else 1,
        "creativeLlmCalls": 0, "newSpeechRequests": 0,
        "productionChanges": False, "editorialApproval": False,
    })
    print("A/B comparison verified; same narration, different visuals.", flush=True)
    print("Evidence:", target, flush=True)
    if shutil.which("open"):
        run("open", target)


if __name__ == "__main__":
    main()
