import { mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const types = [
  "typography",
  "stick-figure",
  "diagram",
  "line-chart",
  "bar-chart",
];
const data = resolve("../../data");
mkdirSync(data, { recursive: true });
for (const type of types) {
  const output = resolve(data, "fp007-" + type + ".mp4");
  const props = resolve("../../examples/registry", type + ".json");
  const command = "remotion";
  const result = spawnSync(
    command,
    [
      "render",
      "src/entry.ts",
      "FramePilot",
      output,
      "--props=" + props,
      "--codec=h264",
      "--pixel-format=yuv420p",
      "--concurrency=1",
      "--disallow-parallel-encoding",
      "--muted",
    ],
    { stdio: "inherit" },
  );
  if (result.error || result.status !== 0) {
    console.error(
      "Render failed for " + type,
      result.error?.message ?? result.status,
    );
    process.exit(1);
  }
}
