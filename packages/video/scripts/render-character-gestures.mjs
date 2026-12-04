import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const parent = resolve(root, "tmp/fp037");
mkdirSync(parent, { recursive: true, mode: 0o700 });
const boardMode = process.argv[2] === "--presentation-board";
const comparisonMode = process.argv[2] === "--comparison";
const whiteboardMode = process.argv[2] === "--whiteboard";
const quoteMode = process.argv[2] === "--quote";
const movementMode = process.argv[2] === "--movement";
if (
  process.argv.length >
  (boardMode || comparisonMode || whiteboardMode || quoteMode || movementMode
    ? 3
    : 2)
)
  throw new Error("Unexpected render arguments");
const out = mkdtempSync(
  resolve(
    parent,
    movementMode
      ? "movement-"
      : quoteMode
        ? "quote-"
        : whiteboardMode
          ? "whiteboard-"
          : comparisonMode
            ? "comparison-"
            : boardMode
              ? "presentation-"
              : "gesture-",
  ),
);
console.log("Evidence directory:", out);

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: resolve(root, "packages/video"),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 240_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      command + " failed: " + (result.error?.message ?? result.stderr),
    );
  }
  return result.stdout;
}

const files = [];
const reports = [];
for (const variant of movementMode
  ? ["walking-cycle", "celebrating"]
  : quoteMode
    ? ["quote", "quote-dense"]
    : whiteboardMode
      ? ["whiteboard", "whiteboard-dense"]
      : comparisonMode
        ? ["comparison", "comparison-dense"]
        : boardMode
          ? ["board", "board-dense"]
          : ["waving", "presenting"]) {
  const action = boardMode ? "presenting" : variant;
  for (const portrait of [false, true]) {
    const name = variant + "-" + (portrait ? "portrait" : "landscape");
    const props = JSON.parse(
      readFileSync(
        resolve(
          root,
          quoteMode
            ? "examples/registry/quote.json"
            : whiteboardMode
              ? "examples/registry/whiteboard.json"
              : comparisonMode
                ? "examples/registry/comparison.json"
                : "examples/registry/stick-figure.json",
        ),
        "utf8",
      ),
    );
    const width = portrait ? 1080 : 1920;
    const height = portrait ? 1920 : 1080;
    props.manifest.format = { width, height, fps: 30 };
    if (!comparisonMode && !whiteboardMode && !quoteMode)
      Object.assign(props.manifest.scenes[0].scene.props, {
        character: "guide",
        pose: action === "walking-cycle" ? "walking" : "standing",
        animation: "idle",
        emotion: "happy",
        action,
        label: action,
      });
    if (boardMode) {
      const dense = variant === "board-dense";
      const figure = props.manifest.scenes[0].scene;
      delete figure.props.label;
      figure.props.presentation = dense
        ? {
            title:
              "How systems respond to changes in their environment over time".padEnd(
                80,
                "W",
              ),
            points: [
              "W".repeat(64),
              "A process can respond to feedback without a central controller.",
              "W".repeat(64),
            ],
          }
        : {
            title: "How feedback loops work",
            points: [
              "Observe the result",
              "Compare with the goal",
              "Adjust the next action",
            ],
          };
    }
    if (comparisonMode && variant === "comparison-dense") {
      props.manifest.scenes[0].scene.props = {
        title: "W".repeat(80),
        left: {
          label: "W".repeat(40),
          detail: "W".repeat(80),
          symbol: "sequence",
        },
        right: {
          label: "Repeated steps",
          detail: "W".repeat(80),
          symbol: "cycle",
        },
        animation: "reveal",
      };
    }
    if (whiteboardMode && variant === "whiteboard-dense") {
      props.manifest.scenes[0].scene.props = {
        title: "W".repeat(80),
        steps: ["observe", "idea", "action", "check"].map((symbol) => ({
          label: "W".repeat(48),
          symbol,
        })),
        animation: "draw",
      };
    }
    if (quoteMode && variant === "quote-dense") {
      props.manifest.scenes[0].scene.props = {
        mode: "quotation",
        text: "Synthetic maximum-length test text ".padEnd(220, "W"),
        attribution: "FramePilot test fixture ".padEnd(80, "W"),
        source: "Original synthetic test text ".padEnd(100, "W"),
        animation: "reveal",
      };
    }
    props.manifest.id = "fp037-" + name;
    props.manifest.title = "Gesture fixture: " + name;
    const input = resolve(out, name + ".json");
    const video = resolve(out, name + ".mp4");
    writeFileSync(input, JSON.stringify(props, null, 2) + "\n");
    if (
      boardMode ||
      comparisonMode ||
      whiteboardMode ||
      quoteMode ||
      movementMode
    ) {
      console.log(
        run("python3", [
          "-B",
          "-c",
          "import importlib.util,sys; from pathlib import Path; p=Path(sys.argv[1]); sys.path.insert(0,str(p.parent)); spec=importlib.util.spec_from_file_location('candidate_build',p); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m); m.resources(18)",
          resolve(root, "scripts/fp036-docker-candidates.py"),
        ]).trim(),
      );
    }
    console.log("Rendering:", name);
    run("remotion", [
      "render",
      "src/entry.ts",
      "FramePilot",
      video,
      "--props=" + input,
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
    const stream = probe.streams[0];
    if (
      probe.streams.length !== 1 ||
      stream.codec_name !== "h264" ||
      stream.codec_type !== "video" ||
      stream.width !== width ||
      stream.height !== height ||
      stream.avg_frame_rate !== "30/1" ||
      Number(stream.nb_frames) !== 60
    ) {
      throw new Error("Unexpected video metadata: " + name);
    }
    run("ffmpeg", ["-v", "error", "-xerror", "-i", video, "-f", "null", "-"]);
    const frameHashes = run("ffmpeg", [
      "-v",
      "error",
      "-i",
      video,
      "-f",
      "framemd5",
      "-",
    ])
      .split("\n")
      .filter((line) => /^\s*\d+,/.test(line))
      .map((line) => line.split(",").at(-1).trim());
    if (frameHashes.length !== 60 || new Set(frameHashes).size < 10) {
      throw new Error("Insufficient decoded motion evidence: " + name);
    }
    for (const frame of boardMode ||
    comparisonMode ||
    whiteboardMode ||
    quoteMode ||
    movementMode
      ? [0, 15, 30, 59]
      : [0, 5, 15, 25]) {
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
      ...(quoteMode
        ? { sceneType: "quote", variant }
        : whiteboardMode
          ? { sceneType: "whiteboard", variant }
          : comparisonMode
            ? { sceneType: "comparison", variant }
            : { action, ...(boardMode ? { variant } : {}) }),
      width,
      height,
      fps: 30,
      frames: 60,
      distinctDecodedFrames: new Set(frameHashes).size,
      fullDecodePassed: true,
    });
    console.log(JSON.stringify(reports.at(-1)));
  }
}
const result = resolve(out, "outcome.json");
writeFileSync(
  result,
  JSON.stringify(
    {
      passed: true,
      renders: reports,
      visualReviewPending: true,
      productionDeploymentPerformed: false,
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
    .map(
      (file) =>
        createHash("sha256").update(readFileSync(file)).digest("hex") +
        "  " +
        file.slice(out.length + 1),
    )
    .join("\n") + "\n",
);
console.log("Evidence directory:", out);
console.log("Four motion renders verified; visual review still required.");
