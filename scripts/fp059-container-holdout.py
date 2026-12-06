#!/usr/bin/env python3
"""Measure retained narration using the exact deployed Worker speech runtime.

The disposable container has no network, production media, database or credentials.
This qualifies timing on three holdout samples, not universal runtime equivalence.
"""
import base64
import fcntl
import importlib.util
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import wave
from datetime import date
from pathlib import Path

os.umask(0o077)
ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "calibration", ROOT / "scripts/fp059-narration-calibration.py")
cal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cal)
post = cal.post
run, require, save, r = post.run, post.require, post.save, post.r

BASE = "b41680c637e08c6b3279ad708e1c1dedf9859d87"
DURABLE = ROOT / "tmp/fp059-durable-pacing-xsmYZGFv"
DURABLE_HASH = "6d532319ee1edaf5f34314665e9342b9d09d691450cab2363120fb1001acafef"
NATIVE = ROOT / "tmp/fp059-calibration-6qfec42v"
NATIVE_HASH = "9288e882d6de6191a33ecfa46e4bf605a9232c6b999d4270988f0fa3f72371c5"
IDENTITY = ROOT / "tmp/fp059-speech-identity-lNR1Kzco"
IDENTITY_HASH = "fead70d927fe7354a862ab4f754fe1e56cd3ee13222f147e984e8cfb1bf52924"
FAILED = ROOT / "tmp/fp059-container-holdout-i9ohi42b"
FAILED_HASH = "5217c0a1292938efa077277339e57a3347366796f4a7de5810dc8fbf67242772"
LABEL = "framepilot.fp059.speech-holdout"
IMAGE = post.ready.IMAGES["worker"]
WPM = 162.22523884841604
MODEL_PATHS = ("models/kokoro/kokoro-v1.0.onnx", "models/kokoro/voices-v1.0.bin")

NODE = r"""
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KokoroSpeechProvider, inspectPcmWav } from "@framepilot/media";
import { fileDigest, speechFingerprint } from "./src/artifact-cache.ts";
const input = JSON.parse(process.argv[1]);
const root = "/app";
const python = "/opt/kokoro/bin/python";
const scriptPath = root + "/packages/media/python/kokoro_synthesize.py";
const modelPath = root + "/models/kokoro/kokoro-v1.0.onnx";
const voicesPath = root + "/models/kokoro/voices-v1.0.bin";
const signal = new AbortController().signal;
assert.equal(process.platform, "linux");
assert.equal(process.arch, "arm64");
assert.equal(process.getuid(), 1000);
assert.equal(process.env.KOKORO_PYTHON_PATH, python);
assert.equal(process.env.AI_GATEWAY_API_KEY, "");
assert.equal(process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION, "0");
assert.equal(process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING, "0");
assert(!process.env.DATABASE_URL);
const fingerprint = async () => ({
  modelSha256: await fileDigest(modelPath, signal),
  voicesSha256: await fileDigest(voicesPath, signal),
  adapterSha256: await fileDigest(scriptPath, signal),
});
assert.deepEqual(await fingerprint(), input.hashes);
const runtimeBefore = await speechFingerprint(root, signal);
const pythonInfo = JSON.parse(execFileSync(python, ["-c",
  "import sys, importlib.metadata as m, json; print(json.dumps([sys.version, sorted((d.metadata.get('Name',''), d.version) for d in m.distributions())]))"
], {encoding:"utf8", timeout:15000}));
const provider = new KokoroSpeechProvider({pythonPath:python, scriptPath, modelPath, voicesPath});
// Diagnostic replay is confined to the same disposable, networkless container
// and synthetic text. Do not change the production adapter's privacy boundary.
// Invoke its main() directly only to expose the Python exception for this fixture.
async function diagnose(scene) {
  const dir = await mkdtemp(join(tmpdir(), "fp059-speech-diagnostic-"));
  try {
    const request = join(dir, "request.json");
    await writeFile(request, JSON.stringify({
      text:scene.narration, language:"en-us", voiceId:"af_sarah", speed:1
    }), {mode:0o600, flag:"wx"});
    const diagnostic = spawnSync(python, ["-c",
      "import runpy,sys; p=sys.argv[1]; sys.argv=sys.argv[1:]; runpy.run_path(p,run_name='fp059_diagnostic')['main']()",
      scriptPath,modelPath,voicesPath,request,join(dir,"diagnostic.wav")
    ], {encoding:"utf8",timeout:120000,maxBuffer:256*1024,
      killSignal:"SIGKILL",env:{...process.env,ONNX_PROVIDER:"CPUExecutionProvider"}});
    console.error("PYTHON_DIAGNOSTIC " + JSON.stringify({
      sceneId:scene.sceneId,exitCode:diagnostic.status,signal:diagnostic.signal,
      errorCode:diagnostic.error?.code ?? null,
      stdout:(diagnostic.stdout ?? "").slice(-4000),
      stderr:(diagnostic.stderr ?? "").slice(-12000),
      diagnosticOnly:true
    }));
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}
const rows = [];
for (const scene of input.scenes) {
  const started = performance.now();
  console.error("SYNTHESIS_BEGIN " + scene.sceneId);
  let audio;
  try {
    audio = await provider.synthesize({
      text:scene.narration, language:"en-us", voiceId:"af_sarah", speed:1, signal
    });
  } catch (error) {
    if (error?.code === "SYNTHESIS_FAILED") {
      try { await diagnose(scene); }
      catch (diagnosticError) {
        console.error("PYTHON_DIAGNOSTIC_UNAVAILABLE " + (diagnosticError?.code ?? diagnosticError?.name ?? "unknown"));
      }
    }
    throw error;
  }
  console.error("SYNTHESIS_COMPLETE " + scene.sceneId);
  const info = inspectPcmWav(audio.bytes);
  assert(info.sampleRate === 24000 && info.peak > 0);
  assert.equal(audio.description.durationMs, info.durationMs);
  rows.push({sceneId:scene.sceneId, info, audioBase64:Buffer.from(audio.bytes).toString("base64"),
    elapsedMs:Math.round(performance.now()-started)});
}
assert.deepEqual(await fingerprint(), input.hashes);
assert.equal(await speechFingerprint(root, signal), runtimeBefore);
console.log(JSON.stringify({runtimeFingerprint:runtimeBefore,pythonInfo,
  hashes:input.hashes,platform:process.platform,arch:process.arch,rows}));
"""


def evaluate(native, measured):
    require(len(native) == len(measured) == 3, "Expected three holdout scenes")
    rows = []
    for a, b in zip(native, measured):
        require(a["sceneId"] == b["sceneId"] and a["words"] == b["words"]
                and a["audioSeconds"] > 0 and b["audioSeconds"] > 0,
                "Holdout sample identity differs")
        delta = b["audioSeconds"] - a["audioSeconds"]
        rows.append({"sceneId": a["sceneId"], "nativeSeconds": a["audioSeconds"],
                     "containerSeconds": b["audioSeconds"], "deltaSeconds": delta,
                     "absoluteDeltaSeconds": abs(delta),
                     "withinSceneTolerance": abs(delta) <= max(0.5, 0.05*a["audioSeconds"])})
    n, m = cal.total_duration(native), cal.total_duration(measured)
    native_delta = 100 * (m-n)/n
    baseline, candidate = cal.metrics(measured, 120), cal.metrics(measured, WPM)
    checks = {
        "aggregateRuntimeDeltaWithinThreePercent": abs(native_delta) <= 3,
        "eachSceneWithinHalfSecondOrFivePercent": all(x["withinSceneTolerance"] for x in rows),
        "calibratedPredictionWithinTenPercent": abs(candidate["signedAggregateErrorPercent"]) <= 10,
        "calibrationImprovesBothMetrics":
            abs(candidate["signedAggregateErrorPercent"]) < abs(baseline["signedAggregateErrorPercent"])
            and candidate["meanAbsoluteSceneErrorSeconds"] < baseline["meanAbsoluteSceneErrorSeconds"],
    }
    return {"passed": all(checks.values()), "checks": checks, "scenes": rows,
            "nativeSecondsWithPlannedPauses": n, "containerSecondsWithPlannedPauses": m,
            "runtimeAggregateDeltaPercent": native_delta, "baseline": baseline,
            "candidate": candidate, "planningWordsPerMinute": WPM,
            "planningPauseSeconds": cal.PAUSE_SEC, "refitted": False}


def self_test():
    sample = [{"sceneId": str(i), "words": 27, "audioSeconds": 10.0} for i in range(3)]
    require(evaluate(sample, sample)["passed"], "Identical runtime test failed")
    longer = [dict(x, audioSeconds=12.0) for x in sample]
    require(not evaluate(sample, longer)["passed"], "Runtime drift gate failed")
    require(not evaluate(sample, [dict(sample[0], audioSeconds=11.0), sample[1], sample[2]])["passed"],
            "Scene drift gate failed")
    print("Runtime comparison self-tests: 3/3 passed.", flush=True)


def accepted():
    for path, digest, count in ((DURABLE, DURABLE_HASH, 5), (NATIVE, NATIVE_HASH, 39),
                                (IDENTITY, IDENTITY_HASH, 6)):
        require(len(post.b.verify_manifest(path, digest)) == count, "Accepted evidence differs")
        outcome = r.read(path / "outcome.json")
        require(outcome["passed"] and outcome["newHostedRequests"] == 0,
                "Earlier qualification not accepted")
        require((path / "production-before.json").read_bytes()
                == (path / "production-after.json").read_bytes(), "Earlier production differs")
    require(len(post.b.verify_manifest(FAILED, FAILED_HASH)) == 6,
            "Previous failed evidence differs")
    failed = r.read(FAILED / "outcome.json")
    diagnostic = r.read(FAILED / "container-diagnostics.json")
    require(failed["passed"] is False and failed["failure"] == "Container speech failed"
            and failed["workerImage"] == IMAGE and failed["checks"]["productionUnchanged"]
            and not failed["cleanupErrors"] and failed["newHostedRequests"] == 0
            and diagnostic["exitCode"] == diagnostic["containerExitCode"] == 1
            and not diagnostic["oomKilled"] and "SYNTHESIS_FAILED" in diagnostic["stderr"]
            and (FAILED / "production-before.json").read_bytes()
                == (FAILED / "production-after.json").read_bytes(),
            "Previous failed qualification binding differs")
    outcome = r.read(DURABLE / "outcome.json")
    require(outcome["commit"] == BASE and outcome["fullTestsPassed"] == 1270
            and outcome["focusedTestsPassed"] == 127
            and not outcome["productionPacingPolicyActivated"], "Source acceptance differs")
    profile = r.read(IDENTITY / "speech-identity.json")["profile"]
    provenance = r.read(NATIVE / "provenance.json")
    hashes = {k: profile[k] for k in ("modelSha256","voicesSha256","adapterSha256")}
    require(all(provenance[k] == v for k,v in hashes.items()) and profile["wordsPerMinute"] == WPM
            and profile["voiceId"] == "af_sarah" and profile["speed"] == 1
            and profile["evidenceManifestSha256"] == NATIVE_HASH, "Calibration identity differs")
    report = r.read(NATIVE / "calibration-report.json")
    require(report["candidateForFurtherQualification"] and report["fittedWordsPerMinute"] == WPM,
            "Native calibration not accepted")
    native = report["samples"]["holdout"]
    board = r.read(NATIVE / "sources.json")["holdout"]
    require(board == r.read(post.LIVE / "storyboard.json"), "Holdout source differs")
    scenes = []
    for i, (scene, row) in enumerate(zip(board["scenes"], native), 1):
        require(row == r.read(NATIVE / f"holdout-{i:02d}-measurement.json")
                and row["sceneId"] == scene["id"]
                and row["narrationSha256"] == cal.sha_text(scene["narration"])
                and r.digest(NATIVE / f"holdout-{i:02d}.wav") == row["audioSha256"],
                "Native holdout identity differs")
        scenes.append({"sceneId": scene["id"], "narration": scene["narration"]})
    require(len(scenes) == len(native) == len(board["scenes"]) == 3, "Unexpected holdout size")
    return native, scenes, hashes


def main():
    require(sys.argv[1:] == ["--measure-container-holdout"], "Explicit measurement required")
    require(date.today() < date(2027,1,5), "Local-use security exception requires review")
    require(run("uname","-m") == "arm64" and run("docker","context","show") == "desktop-linux"
            and not os.environ.get("DOCKER_HOST"), "Unexpected Docker environment")
    require(not any(os.environ.get(k) for k in ("COMPOSE_FILE","COMPOSE_ENV_FILES",
                                               "COMPOSE_PROJECT_NAME","COMPOSE_PROFILES")),
            "Unexpected Compose environment")
    head = run("git","rev-parse","HEAD")
    require(head == run("git","rev-parse","origin/main") and run("git","branch","--show-current") == "main"
            and not run("git","status","--porcelain"), "Expected clean synchronized main")
    require(not run("git","diff","--name-only",BASE,head,"--","apps","packages","Dockerfile",
                    "compose.yaml","package.json","pnpm-lock.yaml","pnpm-workspace.yaml"),
            "Qualified source changed")
    self_test()
    observed, deployed = post.accepted_evidence()
    native, scenes, hashes = accepted()
    post.binding.build.resources(18)
    before = post.production_fingerprint(observed, deployed)
    require(before == r.read(DURABLE / "production-after.json"), "Production changed since acceptance")
    require(not run("docker","ps","-aq","--filter","label="+LABEL), "Existing speech fixture")
    img = json.loads(run("docker","image","inspect",IMAGE))[0]
    require(img["Id"] == IMAGE and img["Os"] == "linux" and img["Architecture"] == "arm64"
            and img["Config"]["User"] == "node", "Exact Worker image required")
    for rel,key in zip(MODEL_PATHS,("modelSha256","voicesSha256")):
        require((ROOT/rel).is_file() and not (ROOT/rel).is_symlink()
                and r.digest(ROOT/rel) == hashes[key], "Host model identity differs")
    out = Path(tempfile.mkdtemp(prefix="fp059-container-holdout-",dir=ROOT/"tmp"))
    print("Evidence directory:",out,flush=True)
    save(out/"production-before.json",before)
    save(out/"source-binding.json",{"sourceCommit":BASE,"workerImage":IMAGE,
        "nativeManifest":NATIVE_HASH,"speechIdentityManifest":IDENTITY_HASH,
        "durableManifest":DURABLE_HASH,"failedAttemptManifest":FAILED_HASH,
        "hashes":hashes,"native":native,
        "sceneNarrationHashes":[cal.sha_text(s["narration"]) for s in scenes]})
    nonce = secrets.token_hex(8)
    name = "fp059-speech-" + nonce
    cid = None
    failure = None
    cleanup = []
    comparison = None
    checks = {}
    def owned():
        obj = post.old.info(cid)
        require(obj["Id"] == cid and obj["Image"] == IMAGE and obj["Name"] == "/"+name
                and obj["Config"]["Labels"].get(LABEL) == nonce
                and cid not in [before[k]["id"] for k in ("db","studio","worker")],
                "Unsafe fixture identity")
        return obj
    try:
        args = ["docker","create","--pull=never","--name",name,"--label",LABEL+"="+nonce,
                "--network","none",
                "--init","--memory","2g","--cpus","2","--cap-drop","ALL",
                "--security-opt","no-new-privileges",
                "--env","AI_GATEWAY_API_KEY=","--env","FRAMEPILOT_ENABLE_HOSTED_GENERATION=0",
                "--env","FRAMEPILOT_ENABLE_CALIBRATED_PACING=0","--env","FRAMEPILOT_ALLOW_REMOTE_OLLAMA=0",
                "--env","PYTHONDONTWRITEBYTECODE=1","--env","ONNX_PROVIDER=CPUExecutionProvider"]
        for rel in MODEL_PATHS:
            args += ["--mount",f"type=bind,source={ROOT/rel},target=/app/{rel},readonly"]
        args += ["--entrypoint","node","--workdir","/app/apps/worker",IMAGE,
                 "--import","tsx","--input-type=module","-e",NODE,
                 json.dumps({"hashes":hashes,"scenes":scenes})]
        cid = run(*args,timeout=60)
        require(re.fullmatch(r"[a-f0-9]{64}",cid),"Invalid fixture identity")
        obj = owned()
        host = obj["HostConfig"]
        env = post.old.environment(obj)
        binds = {m["Destination"]:(m["Source"],m["RW"],m["Type"]) for m in obj["Mounts"]}
        require(binds == {"/app/"+rel:(str(ROOT/rel),False,"bind") for rel in MODEL_PATHS}
                and host["NetworkMode"] == "none" and not host["PortBindings"]
                and not host["ReadonlyRootfs"] and not host["Privileged"] and host["Memory"] == 2*1024**3
                and "ALL" in host["CapDrop"] and obj["Config"]["User"] == "node"
                and not env.get("DATABASE_URL") and not env.get("AI_GATEWAY_API_KEY")
                and env.get("FRAMEPILOT_ENABLE_HOSTED_GENERATION") == "0"
                and env.get("FRAMEPILOT_ENABLE_CALIBRATED_PACING") == "0"
                and env.get("FRAMEPILOT_ALLOW_REMOTE_OLLAMA") == "0"
                and host["NetworkMode"] == "none"
                and not host.get("Tmpfs")
                and env.get("HOME") != "/tmp",
                "Unsafe private speech runtime")
        save(out/"container-boundary.json",{"id":cid,"image":IMAGE,"network":"none",
             "readOnlyRoot":False,"disposableWritableLayer":True,
             "temporaryHomeOverride":False,"temporaryFilesystemOverride":False,
             "modelMountsReadOnly":True,"user":"node","memoryBytes":host["Memory"],
             "databaseConfigured":False,"gatewayKeyConfigured":False,"productionMediaMounted":False})
        checks["isolatedRuntime"] = True
        proc = subprocess.run(["docker","start","-a",cid],stdin=subprocess.DEVNULL,
                              capture_output=True,timeout=780)
        state = owned()["State"]
        save(out/"container-diagnostics.json",{"exitCode":proc.returncode,
             "containerExitCode":state["ExitCode"],"oomKilled":state["OOMKilled"],
             "stderr":proc.stderr.decode(errors="replace")[-32000:]})
        require(proc.returncode == state["ExitCode"] == 0 and not state["OOMKilled"]
                and not state["Running"],"Container speech failed")
        result = json.loads(proc.stdout)
        require(result["hashes"] == hashes and result["platform"] == "linux" and result["arch"] == "arm64"
                and re.fullmatch(r"[a-f0-9]{64}",result["runtimeFingerprint"])
                and len(result["rows"]) == 3, "Container provenance differs")
        measured = []
        for i,(source,row) in enumerate(zip(native,result.pop("rows")),1):
            require(row["sceneId"] == source["sceneId"],"Scene identity differs")
            audio = base64.b64decode(row.pop("audioBase64"),validate=True)
            require(44 < len(audio) <= 16*1024*1024,"Unexpected audio size")
            path = out/f"holdout-{i:02d}.wav"
            path.write_bytes(audio)
            with wave.open(str(path),"rb") as wav:
                frames,rate=wav.getnframes(),wav.getframerate()
                require(wav.getnchannels()==1 and wav.getsampwidth()==2 and wav.getcomptype()=="NONE"
                        and rate==24000 and frames>0,"Invalid measured WAV")
                pcm=wav.readframes(frames)
                require(len(pcm)==frames*2 and any(pcm),"Silent or incomplete WAV")
            require(row["info"]["frames"]==frames and row["info"]["sampleRate"]==rate,
                    "Container and host PCM measurements differ")
            measured.append({"sceneId":source["sceneId"],"words":source["words"],
                 "audioSeconds":frames/rate,"pcmFrames":frames,"sampleRate":rate,
                 "audioSha256":r.digest(path),"nativeAudioSha256":source["audioSha256"],
                 "byteIdenticalToNative":r.digest(path)==source["audioSha256"],
                 "elapsedMs":row["elapsedMs"]})
        save(out/"runtime-provenance.json",result)
        save(out/"measurements.json",measured)
        checks["actualSpeechMeasured"] = True
        comparison = evaluate(native,measured)
        save(out/"comparison.json",comparison)
        checks["holdoutTimingAccepted"] = comparison["passed"]
        print(json.dumps(comparison,indent=2),flush=True)
    except BaseException as error:
        failure = str(error) if isinstance(error,RuntimeError) else type(error).__name__
        print("Qualification failure:",failure,flush=True)
    finally:
        if cid:
            try:
                owned()
                run("docker","rm","-f",cid,timeout=60)
            except BaseException as error:
                cleanup.append("Fixture cleanup: "+type(error).__name__)
        try:
            require(not run("docker","ps","-aq","--filter","label="+LABEL),"Fixture remains")
            checks["cleanupVerified"]=True
            after=post.production_fingerprint(observed,deployed)
            save(out/"production-after.json",after)
            checks["productionUnchanged"]=after==before
            accepted()
            post.accepted_evidence()
            require(head==run("git","rev-parse","HEAD") and not run("git","status","--porcelain"),
                    "Repository changed")
            checks["sourceAndEvidenceUnchanged"]=True
        except BaseException as error:
            cleanup.append("Final verification: "+type(error).__name__)
        passed=failure is None and not cleanup and len(checks)==6 and all(checks.values())
        save(out/"outcome.json",{"task":"FP-059","slice":"container-speech-holdout",
             "commit":head,"passed":passed,"failure":failure,"cleanupErrors":cleanup,
             "checks":checks,"workerImage":IMAGE,"newHostedRequests":0,"newLanguageModelRequests":0,
             "productionDeploymentPerformed":False,"productionPacingPolicyActivated":False,
             "candidateImageQualificationPerformed":False,"editorialApproval":False,
             "fixtureMode":"production-like-disposable-writable-layer"})
        with (out/"SHA256SUMS").open("x") as stream:
            for path in sorted(out.iterdir()):
                if path.is_file() and not path.is_symlink() and path.name!="SHA256SUMS":
                    stream.write(r.digest(path)+"  "+path.name+"\n")
        print((out/"outcome.json").read_text(),flush=True)
        print("Evidence directory:",out,flush=True)
        print("Manifest SHA-256:",r.digest(out/"SHA256SUMS"),flush=True)
    require(passed,"Container holdout did not pass; keep calibrated pacing disabled")


if __name__=="__main__":
    if sys.argv[1:]==["--self-test"]:
        self_test()
    else:
        with (ROOT/"tmp/fp061-maintenance.lock").open("a") as lock:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            main()
