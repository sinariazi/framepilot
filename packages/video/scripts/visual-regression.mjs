import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { release } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  comparePixels,
  foregroundFraction,
  limits,
} from "./visual-metrics.mjs";

const videoRoot = fileURLToPath(new URL("..", import.meta.url));
const root = resolve(videoRoot, "../..");
const isolated = process.env.FP037_ISOLATED_VISUAL === "1";
const work = isolated
  ? join(root, "tmp", "fp037", "legacy-visual")
  : join(root, "data", "fp031-visual");
const platform = process.platform + "-" + process.arch;
const reference = join(root, "examples", "visual-regression", platform);
const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
const browser = process.env.REMOTION_BROWSER_EXECUTABLE
  ? "explicit"
  : "remotion-managed";
const remotion = JSON.parse(
  readFileSync(join(videoRoot, "package.json"), "utf8"),
).dependencies.remotion;
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, value) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
const types = [
  "typography",
  "stick-figure",
  "diagram",
  "line-chart",
  "bar-chart",
];
const samples = [
  ["caption-before", 29],
  ["caption-after", 30],
  ["typography-end", 59],
  ["fade-start", 60],
  ["fade-mid", 65],
  ["figure-end", 119],
  ["diagram-end", 179],
  ["line-end", 239],
  ["bar-end", 299],
];
const formats = [
  ["landscape", { width: 1920, height: 1080, fps: 30 }],
  ["portrait", { width: 1080, height: 1920, fps: 30 }],
];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: videoRoot,
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
  if (result.error || result.status !== 0)
    throw new Error(
      command +
        " failed: " +
        (result.error?.message ??
          result.stderr?.toString().slice(-1500) ??
          result.status),
    );
  return result.stdout;
}

function wavFixture() {
  const bytes = Buffer.alloc(44 + 96000);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24000, 24);
  bytes.writeUInt32LE(48000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(96000, 40);
  return bytes;
}

const wav = wavFixture();
const fixtureId = "visual-fixture-audio";
const asset = {
  schemaVersion: 1,
  id: fixtureId,
  kind: "audio",
  mimeType: "audio/wav",
  durationMs: 2000,
  sizeBytes: wav.length,
  sha256: sha(wav),
  createdAt: "2026-12-01T00:00:00Z",
  provenance: { source: "built-in" },
};
function fixture(format) {
  const manifests = types.map(
    (type) =>
      readJson(join(root, "examples", "registry", type + ".json")).manifest,
  );
  const scenes = manifests.map((manifest, index) => {
    const entry = manifest.scenes[0];
    const props = entry.scene.props;
    if (index === 0) {
      props.headline =
        "Small consistent actions build lasting progress, one deliberate step at a time";
      props.subheadline =
        "A fixed supporting explanation exercises wrapping and subtitle clearance in both orientations.";
    } else if (index === 1) {
      Object.assign(props, {
        action: "reading",
        pose: "sitting",
        animation: "idle",
        label: "Practice every day",
      });
    } else if (index === 3 || index === 4) {
      props.provenance = index === 3 ? "illustrative" : "creator-provided";
      props.xLabel = "Time period for the illustrative comparison";
      props.yLabel = "Measured value in the example";
    }
    const captions =
      index === 0
        ? [
            { id: "first", startMs: 0, endMs: 1000, text: "Short cue." },
            {
              id: "second",
              startMs: 1000,
              endMs: 2000,
              text: "A longer caption shows the next cue at its exact frame boundary.",
            },
          ]
        : [{ id: "cue", startMs: 0, endMs: 2000, text: entry.scene.narration }];
    return {
      ...entry,
      startFrame: index * 60,
      durationInFrames: 60,
      audioAssetId: fixtureId,
      audioDurationMs: 2000,
      captions,
      transition:
        index === 1 ? { type: "fade", durationFrames: 12 } : { type: "cut" },
    };
  });
  return {
    manifest: {
      ...manifests[0],
      id: "fp031-visual",
      title: "Visual regression fixture",
      format,
      durationInFrames: 300,
      scenes,
      assets: [asset],
    },
    captionMode: "burned-in",
  };
}
const cases = formats.flatMap(([orientation, format]) =>
  samples.map(([name, frame]) => ({
    name: orientation + "-" + name + ".png",
    orientation,
    frame,
    ...format,
  })),
);
const inputHashes = Object.fromEntries(
  formats.map(([orientation, format]) => [
    orientation,
    sha(JSON.stringify(fixture(format))),
  ]),
);

function decode(path, width, height) {
  const png = readFileSync(path);
  assert.ok(
    png.length > 24 &&
      png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "Expected PNG: " + path,
  );
  assert.equal(png.toString("ascii", 12, 16), "IHDR");
  assert.equal(png.readUInt32BE(16), width, path);
  assert.equal(png.readUInt32BE(20), height, path);
  const bytes = run(ffmpeg, [
    "-v",
    "error",
    "-i",
    path,
    "-frames:v",
    "1",
    "-threads",
    "1",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "pipe:1",
  ]);
  assert.equal(bytes.length, width * height * 3, path);
  return { bytes, sha256: sha(png) };
}

function inspectFrames(directory, expectedFiles) {
  const files = {};
  const captions = new Map();
  for (const entry of cases) {
    const { name, width, height, orientation, frame } = entry;
    const { bytes, sha256 } = decode(join(directory, name), width, height);
    if (expectedFiles)
      assert.equal(
        sha256,
        expectedFiles[name],
        "Changed reference bytes: " + name,
      );
    files[name] = sha256;
    // These fixed fixtures use the existing minimal-ink background and caption band.
    // Compute the expected band independently of the renderer to catch regressions.
    const top =
      height -
      Math.round(height * (orientation === "portrait" ? 0.1 : 0.035)) -
      Math.round(height * 0.15);
    const bottom = top + Math.round(height * 0.15);
    const bg = [245, 242, 234];
    const scene = foregroundFraction(bytes, width, height, bg, 0, top);
    const caption = foregroundFraction(bytes, width, height, bg, top, bottom);
    assert.ok(caption > 0.002, "Missing caption foreground: " + name);
    if (frame === 60)
      assert.ok(scene < 0.001, "Fade must begin with hidden scene: " + name);
    else assert.ok(scene > 0.001, "Missing scene foreground: " + name);
    if (frame === 29)
      captions.set(
        orientation,
        bytes.subarray(top * width * 3, bottom * width * 3),
      );
    if (frame === 30) {
      const prior = captions.get(orientation);
      const current = bytes.subarray(top * width * 3, bottom * width * 3);
      assert.ok(
        prior &&
          comparePixels(prior, current, width, bottom - top).changedFraction >
            0.002,
        "Caption did not change at frame 30: " + name,
      );
      captions.delete(orientation);
    }
    console.log(
      JSON.stringify({
        name,
        frame,
        sceneForeground: scene,
        captionForeground: caption,
      }),
    );
  }
  return files;
}

function capture() {
  mkdirSync(work, { recursive: true });
  const directory = mkdtempSync(join(work, "run-"));
  const publicDir = join(directory, "public");
  mkdirSync(join(publicDir, "narration"), { recursive: true });
  writeFileSync(join(publicDir, "narration", fixtureId + ".wav"), wav);
  const ffmpegVersion = run(ffmpeg, ["-version"], { encoding: "utf8" }).split(
    "\n",
  )[0];
  for (const [orientation, format] of formats) {
    const propsPath = join(directory, orientation + ".json");
    writeJson(propsPath, fixture(format));
    for (const entry of cases.filter(
      (entry) => entry.orientation === orientation,
    )) {
      if (isolated) {
        console.log(
          run(
            "python3",
            [
              "-B",
              "-c",
              "import importlib.util,sys; from pathlib import Path; p=Path(sys.argv[1]); sys.path.insert(0,str(p.parent)); spec=importlib.util.spec_from_file_location('candidate_build',p); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m); m.resources(18)",
              join(root, "scripts", "fp036-docker-candidates.py"),
            ],
            { encoding: "utf8" },
          ).trim(),
        );
      }
      console.log("Rendering " + entry.name + " at frame " + entry.frame);
      run(
        "remotion",
        [
          "still",
          "src/entry.ts",
          "FramePilot",
          join(directory, entry.name),
          "--props=" + propsPath,
          "--public-dir=" + publicDir,
          "--frame=" + entry.frame,
          ...(process.env.REMOTION_BROWSER_EXECUTABLE
            ? [
                "--browser-executable=" +
                  process.env.REMOTION_BROWSER_EXECUTABLE,
              ]
            : []),
        ],
        { stdio: "inherit" },
      );
    }
  }
  const files = inspectFrames(directory);
  writeJson(join(directory, "reference.json"), {
    schemaVersion: 1,
    platform,
    osRelease: release(),
    node: process.version,
    remotion,
    browser,
    ffmpeg: ffmpegVersion,
    inputHashes,
    cases,
    files,
  });
  console.log(
    JSON.stringify({ status: "captured", frames: cases.length, directory }),
  );
  return directory;
}

function validateReference(directory) {
  const meta = readJson(join(directory, "reference.json"));
  assert.equal(meta.schemaVersion, 1);
  assert.equal(meta.platform, platform, "Reference platform mismatch");
  assert.equal(meta.remotion, remotion, "Reference Remotion version mismatch");
  assert.equal(
    meta.browser,
    browser,
    "Reference browser configuration mismatch",
  );
  assert.deepEqual(
    meta.inputHashes,
    inputHashes,
    "Fixture inputs changed; review reference explicitly",
  );
  assert.deepEqual(meta.cases, cases);
  assert.deepEqual(
    Object.keys(meta.files).sort(),
    cases.map((entry) => entry.name).sort(),
  );
  inspectFrames(directory, meta.files);
  return meta;
}

function record(directory) {
  assert.ok(
    directory,
    "Pass the captured run directory after visually reviewing its PNGs.",
  );
  const candidate = realpathSync(resolve(directory));
  assert.equal(
    dirname(candidate),
    realpathSync(work),
    "Expected a captured run in data/fp031-visual.",
  );
  assert.ok(
    !existsSync(reference),
    "Reference already exists; refuse automatic baseline overwrite.",
  );
  validateReference(candidate);
  mkdirSync(dirname(reference), { recursive: true });
  const stage = mkdtempSync(join(dirname(reference), ".pending-"));
  try {
    for (const name of ["reference.json", ...cases.map((entry) => entry.name)])
      copyFileSync(join(candidate, name), join(stage, name));
    assert.ok(!existsSync(reference), "Reference already exists.");
    renameSync(stage, reference);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  console.log(
    JSON.stringify({ status: "recorded", frames: cases.length, reference }),
  );
}

function verify() {
  assert.ok(
    existsSync(reference),
    "No approved reference for this platform. Capture, review and record first.",
  );
  const meta = validateReference(reference);
  const directory = capture();
  const actual = readJson(join(directory, "reference.json"));
  if (
    actual.osRelease !== meta.osRelease ||
    actual.node !== meta.node ||
    actual.ffmpeg !== meta.ffmpeg
  )
    console.warn(
      "Reference environment differs; review failures rather than widening thresholds automatically.",
    );
  const results = cases.map(({ name, width, height }) => ({
    name,
    ...comparePixels(
      decode(join(reference, name), width, height).bytes,
      decode(join(directory, name), width, height).bytes,
      width,
      height,
    ),
  }));
  const passed = results.filter((result) => result.pass).length;
  const report = {
    status: passed === cases.length ? "verified" : "failed",
    platform,
    limits,
    passed,
    total: cases.length,
    results,
  };
  writeJson(join(directory, "comparison.json"), report);
  console.log(JSON.stringify({ ...report, directory }, null, 2));
  assert.equal(
    passed,
    cases.length,
    "Visual comparison failed; inspect actual and reference images.",
  );
}

const [mode, directory, ...extra] = process.argv.slice(2);
assert.ok(
  !extra.length &&
    ["capture", "record", "verify"].includes(mode) &&
    (mode === "record" || directory === undefined),
  "Use capture, record <run-directory>, or verify.",
);
if (isolated && mode !== "verify")
  throw Error(
    "Isolated FP-037 mode is verification only; never record a baseline.",
  );
if (mode === "capture") capture();
else if (mode === "record") record(directory);
else verify();
