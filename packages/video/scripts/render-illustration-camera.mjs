import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const parent = resolve(root, "tmp/fp037");
mkdirSync(parent, { recursive: true, mode: 0o700 });
if (process.argv.length !== 2) throw new Error("Unexpected arguments");
const out = mkdtempSync(resolve(parent, "camera-"));
console.log("Evidence directory:", out);
const source = resolve(root, "tmp/fp036/native-cli-verification-feany6f6");
const assetId = "35643cd4-976b-4126-8815-06d37109f69d";
const digest =
  "0c975c2de037da52354694f0f59cc24d5fdd71892c2160b3a34a218bfa9c7fcf";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
function run(
  command,
  args,
  cwd = resolve(root, "packages/video"),
  env = process.env,
) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 240_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0)
    throw new Error(
      command + " failed: " + (result.error?.message ?? result.stderr),
    );
  return result.stdout;
}
function gate() {
  console.log(
    run("python3", [
      "-B",
      "-c",
      "import importlib.util,sys; from pathlib import Path; p=Path(sys.argv[1]); sys.path.insert(0,str(p.parent)); spec=importlib.util.spec_from_file_location('candidate_build',p); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m); m.resources(18)",
      resolve(root, "scripts/fp036-docker-candidates.py"),
    ]).trim(),
  );
}
gate();
run("shasum", ["-a", "256", "-c", "SHA256SUMS"], source);
console.log("PASS: Retained native evidence checksums.");
console.log(
  run(
    "pnpm",
    [
      "--filter",
      "@framepilot/media",
      "exec",
      "tsx",
      "src/illustration-render-smoke.ts",
    ],
    root,
    {
      ...process.env,
      FP036_SOURCE: source,
      FP036_TARGET: out,
      FP036_ASSET_ID: assetId,
      FFMPEG_PATH: "ffmpeg",
    },
  ).trim(),
);
const publicDir = resolve(out, "public");
const png = resolve(publicDir, "illustrations", assetId + ".png");
const bytes = readFileSync(png);
if (bytes.length !== 443624 || sha(bytes) !== digest)
  throw new Error("Staged image differs from accepted native asset");
console.log("PASS: Exact previously verified PNG staged, no inference.");
const files = [
  png,
  ...["landscape", "portrait", "fallback"].map((name) =>
    resolve(out, name + ".json"),
  ),
];
const reports = [];
for (const orientation of ["landscape", "portrait"]) {
  const original = JSON.parse(
    readFileSync(resolve(out, orientation + ".json"), "utf8"),
  );
  const asset = original.manifest.assets[0];
  const entry = original.manifest.scenes[0];
  if (
    original.manifest.assets.length !== 1 ||
    original.manifest.scenes.length !== 1 ||
    asset.id !== assetId ||
    asset.sha256 !== digest ||
    asset.sizeBytes !== bytes.length ||
    asset.width !== 512 ||
    asset.height !== 512 ||
    entry.illustration.assetId !== assetId ||
    Object.hasOwn(entry.illustration, "motion")
  )
    throw new Error("Unexpected staged fixture");
  for (const motion of [
    "static",
    "push-in",
    "pull-out",
    "pan-left",
    "pan-right",
  ]) {
    gate();
    const props = structuredClone(original);
    const name = motion + "-" + orientation;
    props.manifest.id = "fp037-" + name;
    if (motion !== "static")
      props.manifest.scenes[0].illustration.motion = motion;
    const input = resolve(out, name + ".json"),
      video = resolve(out, name + ".mp4");
    writeFileSync(input, JSON.stringify(props, null, 2) + "\n");
    console.log("Rendering:", name);
    run("remotion", [
      "render",
      "src/entry.ts",
      "FramePilotIllustrated",
      video,
      "--props=" + input,
      "--public-dir=" + publicDir,
      "--codec=h264",
      "--pixel-format=yuv420p",
      "--concurrency=1",
      "--disallow-parallel-encoding",
      "--muted",
    ]);
    const probe = JSON.parse(
      run("ffprobe", [
        "-v",
        "error",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        video,
      ]),
    );
    const stream = probe.streams[0],
      { width, height, fps } = props.manifest.format;
    if (
      probe.streams.length !== 1 ||
      stream.codec_name !== "h264" ||
      stream.codec_type !== "video" ||
      stream.width !== width ||
      stream.height !== height ||
      stream.avg_frame_rate !== "30/1" ||
      Number(stream.nb_frames) !== 60
    )
      throw new Error("Unexpected render metadata " + name);
    run("ffmpeg", ["-v", "error", "-xerror", "-i", video, "-f", "null", "-"]);
    const hashes = run("ffmpeg", [
      "-v",
      "error",
      "-i",
      video,
      "-f",
      "framemd5",
      "-",
    ])
      .split("\n")
      .filter((l) => /^\s*\d+,/.test(l))
      .map((l) => l.split(",").at(-1).trim());
    if (
      hashes.length !== 60 ||
      (motion !== "static" &&
        (new Set(hashes).size < 10 || hashes[0] === hashes.at(-1)))
    )
      throw new Error("Missing motion evidence " + name);
    for (const frame of [0, 30, 59]) {
      const still = resolve(out, name + "-frame-" + frame + ".png");
      run("ffmpeg", [
        "-v",
        "error",
        "-i",
        video,
        "-vf",
        "select=eq(n\\," + frame + ")",
        "-frames:v",
        "1",
        still,
      ]);
      files.push(still);
    }
    const report = resolve(out, name + "-ffprobe.json");
    writeFileSync(report, JSON.stringify(probe, null, 2) + "\n");
    files.push(input, video, report);
    reports.push({
      motion,
      orientation,
      width,
      height,
      fps,
      frames: 60,
      distinctDecodedFrames: new Set(hashes).size,
      endpointChanged: hashes[0] !== hashes.at(-1),
      fullDecodePassed: true,
    });
    console.log(JSON.stringify(reports.at(-1)));
  }
}
if (sha(readFileSync(png)) !== digest) throw new Error("Staged image changed");
const result = resolve(out, "outcome.json");
writeFileSync(
  result,
  JSON.stringify(
    {
      passed: true,
      assetId,
      sha256: digest,
      sourceBytesVerified: true,
      additionalInference: false,
      productionDeploymentPerformed: false,
      visualReviewPending: true,
      renders: reports,
    },
    null,
    2,
  ) + "\n",
);
files.push(result);
writeFileSync(
  resolve(out, "SHA256SUMS"),
  files
    .sort()
    .map((file) => sha(readFileSync(file)) + "  " + file.slice(out.length + 1))
    .join("\n") + "\n",
);
console.log("Evidence directory:", out);
console.log("Ten static and motion renders verified; visual review pending.");
