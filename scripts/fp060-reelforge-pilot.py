#!/usr/bin/env python3
"""One local, ReelForge-guided free-scene authoring pilot; offline rendering only.

This is a custom local agent adapter, not execution of the full D1-D5/Swarm
workflow. Generated HTML is untrusted and is never executed on the host.
"""
import argparse
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "experiments/hyperframes"))
sys.path.insert(0, str(ROOT / "packages/video/python"))
from framepilot_video.runtime import checked_json, require, sha, strict_json, write_json
from local_ai_architecture import request_local
from pattern_ai_director import candidate_digest

BENCH = runpy.run_path(str(ROOT / "scripts/fp060-external-benchmark.py"))
REV = "740bf70dc1f068734e054e922c0a602e50f69ebd"
IMAGE = "sha256:84b659f9ac29981088a588dfd84be9341945de403643263f9bf42418012f0522"
MODEL = "gemma4:12b"
DIGEST = "c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6"
REFERENCE_FILES = (
    "skills/reelforge/references/scene-authoring.md",
    "skills/reelforge/references/gallery/fragments/object/connector-tree-cascade.html",
    "skills/reelforge/references/gallery/fragments/object/trace-then-fill.html",
)

# Only this trusted shell is passed to the container's command interpreter.
# Model output enters solely as a file, and runs only inside the isolated browser.
RENDER = r'''set -euo pipefail
cd /work
export PATH="/work/node_modules/.bin:$PATH"
mkdir -p tmp/fp060-local-pilot
cp -R fixtures/gallery-harness/project/. tmp/fp060-local-pilot/
p=/work/tmp/fp060-local-pilot
cp /tmp/fp060-generated.html "$p/scenes-src/s01-free.html"
node - "$p" <<'JS'
const fs = require("node:fs");
const path = require("node:path");
const p = process.argv[2];
const specPath = path.join(p, "scene_specs.json");
const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
spec.projectId = "fp060-local-pilot";
spec.scenes[0].headline = "From request to execution";
spec.scenes[0].altText = "Illustrative API Gateway request, integration event transfer and Lambda processing.";
spec.scenes[0].source = "FramePilot private fixed-input local model pilot";
fs.writeFileSync(specPath, JSON.stringify(spec, null, 2));
const audioPath = path.join(p, "audio_meta.json");
const audio = JSON.parse(fs.readFileSync(audioPath, "utf8"));
audio.scenes[0].audioDurationSec = 10;
fs.writeFileSync(audioPath, JSON.stringify(audio, null, 2));
JS
ffmpeg -nostdin -v error -y -f lavfi -i anullsrc=r=24000:cl=mono -t 10 -q:a 9 "$p/assets/audio/s01.mock.mp3"
node bin/vf compile "$p" --preset fixtures/presets/linear.json --fps 30 --format 16:9 --json | tee "$p/compile.json"
test -s "$p/build/blocks/free/s01.html"
if grep -E 'free-missing-source|free-missing|free-invalid' "$p/compile.json"; then
  echo "Free scene degraded; refusing fallback" >&2
  exit 1
fi
hyperframes render "$p/build" --quality draft --output "$p/raw.mp4" --workers 1 --no-low-memory-mode
ffmpeg -nostdin -v error -xerror -n -i "$p/raw.mp4" -map 0:v:0 -an -c:v copy "$p/silent.mp4"
ffprobe -v error -count_frames -show_streams -show_format -of json "$p/silent.mp4"
'''


def command(args, *, capture=False, timeout=60):
    return subprocess.run([str(x) for x in args], check=True, timeout=timeout,
                          stdout=subprocess.PIPE if capture else None,
                          stdin=subprocess.DEVNULL).stdout


def git_text(source, path):
    return command(["git", "-C", source, "show", f"{REV}:{path}"], capture=True).decode("utf-8")


def response_metadata(response):
    require(type(response) is dict, "Invalid local response object")
    return {
        "model": response.get("model"),
        "done": response.get("done"),
        "doneReason": response.get("done_reason"),
        "remoteHostPresent": bool(response.get("remote_host")),
        "remoteModelPresent": bool(response.get("remote_model")),
        "promptEvalCount": response.get("prompt_eval_count"),
        "evalCount": response.get("eval_count"),
        "responseChars": len(response.get("response") or ""),
        "thinkingChars": len(response.get("thinking") or ""),
    }


def validate_response(response, dest):
    metadata = response_metadata(response)
    write_json(dest/"response-metadata.json", metadata)
    print("Local response metadata:", json.dumps(metadata), flush=True)
    require(metadata["model"] == MODEL, "Unexpected local response model")
    require(not metadata["remoteHostPresent"] and not metadata["remoteModelPresent"],
            "Remote response rejected")
    require(metadata["done"] is True, "Local response incomplete")
    require(metadata["doneReason"] == "stop",
            "Local response did not stop normally: " + str(metadata["doneReason"]))
    require(type(response.get("response")) is str and response["response"].strip(),
            "Missing local response content")


def generate(source, baseline, dest, report):
    require(command(["git", "-C", source, "rev-parse", "HEAD"], capture=True).decode().strip() == REV,
            "Unexpected upstream revision")
    baseline_report, _ = BENCH["check_baseline"](baseline)
    cues, _ = checked_json(baseline, "cues.json", baseline_report["cuesSha256"])
    refs = {p: git_text(source, p) for p in REFERENCE_FILES}
    write_json(dest / "references.json", {p: hashlib.sha256(v.encode()).hexdigest() for p,v in refs.items()})
    prompt = (
        "You are the director and animator for an educational technical film. "
        "Create a single 10-second 1920x1080 ReelForge free-scene HTML document. "
        "Use the supplied exact narration cues as timing authority, never rewrite speech. "
        "Visualize the incoming request, API Gateway receiving and preparing an illustrative "
        "integration event, its transfer to Lambda, and function processing. "
        "This is a configured illustrative integration, not live telemetry. No invented outcomes, "
        "services, credentials, security guarantees or actual API calls. "
        "Direction before copy: one dominant visual mechanism, intentional spatial continuity, "
        "meaningful state changes, large readable labels (at least 36 px), clear hierarchy. "
        "Avoid generic cards, huge decorative headlines, faint lines, strobe effects and gratuitous movement. "
        "Adapt the upstream connector and trace/fill animation vocabulary; do not copy the baseline. "
        "This 10s scene is outside normal gallery duration ranges: it is sketch-authored, not gallery-certified. "
        "Keep the HTML compact: aim for 2500-4500 output tokens, reuse CSS classes and simple SVG shapes. "
        "Return a JSON object with direction (short explanation of events and timings) and html "
        "(complete document, body containing one template with style, main and script). "
        "The main root must declare data-rf-fragment-version='1.0' and data-composition-id='free-s01'. "
        "Use one synchronous gsap.timeline({paused:true}), "
        "register window.__timelines['free-s01'], finish with tl.seek(0). "
        "Timeline duration must reach exactly 10s; use deterministic timed tweens with absolute positions. "
        "Keep all elements in safe margins, reserve bottom 160px for captions; show no new narration. "
        "Only inline SVG, HTML, CSS and GSAP already supplied by ReelForge. No external resources, "
        "network, storage, media, dynamic evaluation, iframes or browser APIs unrelated to animation. "
        "No dependency on real time. Code is executed only in a disposable offline container. "
        "Timing cues (frames at 30 fps):\n" + json.dumps(cues, ensure_ascii=False) +
        "\nReviewed upstream authoring references (examples, not new requirements):\n" +
        "\n".join(f"--- {p} ---\n{v}" for p,v in refs.items())
    )
    body = {"model":MODEL, "prompt":prompt, "stream":False, "think":False, "keep_alive":0,
            "format":{"type":"object","properties":{"direction":{"type":"string"},"html":{"type":"string"}},
                      "required":["direction","html"],"additionalProperties":False},
            "options":{"temperature":0.3,"seed":42,"num_ctx":24576,"num_predict":8192}}
    write_json(dest/"request.json",body)
    candidate_digest(request_local("/api/tags"),DIGEST)
    report["localGenerationAttempts"]=1
    response = request_local("/api/generate",body,timeout=900)
    write_json(dest/"response.json",response)
    candidate_digest(request_local("/api/tags"),DIGEST)
    validate_response(response, dest)
    retain_proposal(response, dest)


def retain_proposal(response, dest):
    proposal = strict_json(response["response"])
    require(type(proposal) is dict and set(proposal)=={"direction","html"}
            and all(type(v) is str and v.strip() for v in proposal.values()),"Invalid proposal")
    html = proposal["html"]
    require(0 < len(html.encode()) <= 65536 and len(proposal["direction"]) <= 4000,
            "Model output exceeds budget")
    require("<template" in html and "free-s01" in html and "gsap.timeline" in html,
            "Missing free-scene contract")
    write_json(dest/"proposal.json",proposal)
    (dest/"generated.html").write_text(html,encoding="utf-8")
    print("Local authored scene retained:",dest/"generated.html",flush=True)


class FragmentRoot(HTMLParser):
    """Locate only the actual composition start tag, never text or JS strings."""
    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.roots = []
        self.templates = 0
        self.template_count = 0

    def handle_starttag(self, tag, attrs):
        if tag == "template":
            self.templates += 1
            self.template_count += 1
        if any(key == "data-composition-id" and value == "free-s01" for key,value in attrs):
            line, col = self.getpos()
            start = sum(len(s) for s in self.source.splitlines(keepends=True)[:line-1]) + col
            self.roots.append((tag, attrs, start, self.get_starttag_text(), self.templates))

    def handle_endtag(self, tag):
        if tag == "template":
            self.templates -= 1


def normalize_fragment(html):
    parser = FragmentRoot(html)
    parser.feed(html)
    parser.close()
    require(len(parser.roots) == 1 and parser.template_count == 1 and parser.templates == 0,
            "Expected one template and one free-s01 composition root")
    tag, attrs, offset, raw, depth = parser.roots[0]
    require(depth == 1, "Composition root must be inside the template")
    require(tag in ("main","div","section") and raw.endswith(">") and not raw.endswith("/>")
            and len({key for key,_ in attrs}) == len(attrs), "Invalid composition root")
    versions = [v for k,v in attrs if k == "data-rf-fragment-version"]
    if versions:
        require(versions == ["1.0"], "Unsupported fragment version")
        return html, False
    require(html[offset:offset+len(raw)] == raw, "Root source offset mismatch")
    end = offset + len(raw) - 1
    return html[:end] + ' data-rf-fragment-version="1.0"' + html[end:], True


def stage_fragment(dest):
    original = (dest/"generated.html").read_bytes()
    html, repaired = normalize_fragment(original.decode("utf-8"))
    (dest/"staged.html").write_bytes(html.encode("utf-8"))
    write_json(dest/"fragment-repair.json", {
        "sourceSha256": hashlib.sha256(original).hexdigest(),
        "stagedSha256": sha(dest/"staged.html"),
        "addedFragmentVersion": repaired,
        "visualOrTimelineChanges": False,
    })


def reuse_proposal(previous, source, baseline, dest, report, expected_sha):
    require(previous.parent == (ROOT/"tmp").resolve() and
            previous.name.startswith("fp060-reelforge-local-pilot-"), "Unexpected retained pilot path")
    old, _ = checked_json(previous,"pilot-report.json",expected_sha)
    require(old["scope"] == report["scope"] and old["upstreamRevision"] == REV
            and old["imageId"] == IMAGE and old["model"] == MODEL and old["modelDigest"] == DIGEST
            and old["status"] == "BLOCKED" and old["hostedModelRequests"] == 0
            and old["publicationAllowed"] is False, "Unexpected retained pilot report")
    require(command(["git","-C",source,"rev-parse","HEAD"],capture=True).decode().strip() == REV,
            "Unexpected upstream revision")
    baseline_report, _ = BENCH["check_baseline"](baseline)
    cues, _ = checked_json(baseline,"cues.json",baseline_report["cuesSha256"])
    refs, _ = checked_json(previous,"references.json",old["artifacts"]["references.json"])
    require(refs == {p:hashlib.sha256(git_text(source,p).encode()).hexdigest() for p in REFERENCE_FILES},
            "Upstream references changed")
    request, _ = checked_json(previous,"request.json",old["artifacts"]["request.json"])
    require(request["model"] == MODEL and request["think"] is False
            and json.dumps(cues,ensure_ascii=False) in request["prompt"], "Retained request mismatch")
    response, _ = checked_json(previous,"response.json",old["artifacts"]["response.json"])
    validate_response(response,dest)
    proposal, _ = checked_json(previous,"proposal.json",old["artifacts"]["proposal.json"])
    require(strict_json(response["response"]) == proposal,"Retained proposal changed")
    original = previous/"generated.html"
    require(original.is_file() and not original.is_symlink() and
            sha(original) == old["artifacts"]["generated.html"] and
            original.read_bytes() == proposal["html"].encode("utf-8"),"Retained generated HTML changed")
    for name in ("request.json","response.json","references.json","proposal.json","generated.html"):
        (dest/name).write_bytes((previous/name).read_bytes())
        require(sha(dest/name) == old["artifacts"][name],"Retained copy mismatch")
    report.update(reusedLocalGeneration=True, sourcePilotReportSha256=expected_sha,
                  historicalLocalGenerationAttempts=1)


def render(dest):
    image = command(["docker","image","inspect","framepilot-eval-reelforge:740bf70-headless",
                     "--format","{{.Id}}"],capture=True).decode().strip()
    require(image==IMAGE,"Unexpected qualified image identity")
    cid = command(["docker","create","--network","none","--cap-drop","ALL",
                   "--security-opt","no-new-privileges","--memory","4g","--cpus","2",
                   "--pids-limit","256","--shm-size","512m","--init","--user","node",
                   "--env","PRODUCER_MAX_WORKERS=1","--env","PRODUCER_LOW_MEMORY_MODE=false",
                   *[arg for key in ("HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","FTP_PROXY","NO_PROXY",
                                    "http_proxy","https_proxy","all_proxy","ftp_proxy","no_proxy")
                     for arg in ("--env",key+"=")],
                   image,"bash","-c",RENDER],capture=True).decode().strip()
    try:
        inspection = json.loads(command(["docker","inspect",cid],capture=True))[0]
        require(inspection["HostConfig"]["NetworkMode"]=="none"
                and not inspection["HostConfig"]["Privileged"]
                and not inspection["Mounts"] and inspection["Config"]["User"]=="node",
                "Container isolation mismatch")
        write_json(dest/"container.json",inspection)
        # docker cp defaults to root ownership in the container. A mode-0600
        # input would be unreadable by the non-root node user. The host parent
        # remains private (0700); restore the file mode after copying.
        generated = dest/"staged.html"
        generated.chmod(0o644)
        try:
            command(["docker","cp",generated,cid+":/tmp/fp060-generated.html"])
        finally:
            generated.chmod(0o600)
        with (dest/"render.log").open("w") as log:
            try:
                subprocess.run(["docker","start","-a",cid],check=True,stdout=log,
                               stderr=subprocess.STDOUT,timeout=720)
            finally:
                print((dest/"render.log").read_text(errors="replace"),flush=True)
        for name in ("silent.mp4","compile.json"):
            command(["docker","cp",cid+":/work/tmp/fp060-local-pilot/"+name,dest/name])
    finally:
        subprocess.run(["docker","rm","-f",cid],stdout=subprocess.DEVNULL,timeout=60,check=False)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source",type=Path,required=True)
    parser.add_argument("--baseline-dir",type=Path,required=True)
    parser.add_argument("--private-review-preview",action="store_true",required=True)
    parser.add_argument("--reuse-pilot",type=Path)
    parser.add_argument("--reuse-report-sha256")
    args=parser.parse_args()
    require(bool(args.reuse_pilot) == bool(args.reuse_report_sha256),"Reuse requires both path and report SHA")
    os.umask(0o077)
    source=args.source.resolve(strict=True)
    baseline=args.baseline_dir.resolve(strict=True)
    # Verify the runtime before any model request.
    require(command(["docker","image","inspect","framepilot-eval-reelforge:740bf70-headless",
                     "--format","{{.Id}}"],capture=True).decode().strip()==IMAGE,"Unexpected image")
    dest=Path(tempfile.mkdtemp(prefix="fp060-reelforge-local-pilot-",dir=ROOT/"tmp"))
    print("FP-060 REELFORGE PILOT EVIDENCE:",dest,flush=True)
    start=time.monotonic()
    report={"scope":"private ReelForge-guided local agent adapter pilot",
            "upstreamRevision":REV,"imageId":IMAGE,"model":MODEL,"modelDigest":DIGEST,
            "localGenerationAttempts":0,"hostedModelRequests":0,"newSpeechChunks":0,"creativeApproval":False,
            "rightsApproval":False,"publicationAllowed":False,"status":"HOLD"}
    try:
        if args.reuse_pilot:
            require(not args.reuse_pilot.is_symlink(),"Invalid retained pilot symlink")
            reuse_proposal(args.reuse_pilot.resolve(strict=True),source,baseline,dest,report,args.reuse_report_sha256)
        else:
            generate(source,baseline,dest,report)
        stage_fragment(dest)
        render(dest)
        result=BENCH["compare"](baseline,dest/"silent.mp4","reelforge")
        report.update(status="TECHNICAL_PASS_CREATIVE_HOLD",comparisonDirectory=str(result),
                      comparisonSha256=sha(result/"comparison.json"))
        print("FP-060 REELFORGE COMPARISON:",result,flush=True)
    except Exception as error:
        report.update(status="BLOCKED",reason=str(error)[:500])
        raise
    finally:
        report["elapsedSeconds"]=round(time.monotonic()-start,3)
        report["artifacts"]={p.name:sha(p) for p in dest.iterdir() if p.is_file()}
        write_json(dest/"pilot-report.json",report)


if __name__=="__main__":
    main()
