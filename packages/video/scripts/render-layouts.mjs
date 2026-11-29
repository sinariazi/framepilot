import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const dir = resolve("../../data/fp028-layouts");
mkdirSync(dir, { recursive: true });
for (const type of [
  "typography",
  "stick-figure",
  "diagram",
  "line-chart",
  "bar-chart",
]) {
  for (const orientation of ["landscape", "portrait"]) {
    const props = JSON.parse(
      readFileSync(resolve("../../examples/registry", type + ".json"), "utf8"),
    );
    const manifest = props.manifest;
    manifest.format = {
      width: orientation === "portrait" ? 1080 : 1920,
      height: orientation === "portrait" ? 1920 : 1080,
      fps: 30,
    };
    const scene = manifest.scenes[0].scene;
    const long = (text, max) => (text + " ").repeat(max).slice(0, max).trim();
    if (type === "typography") {
      scene.props.headline = long("Responsive headline", 140);
      scene.props.subheadline = long("Supporting explanation", 200);
    } else if (type === "stick-figure") {
      scene.props.label = long("Character label", 80);
    } else {
      scene.props.title = long("Responsive scene title", 140);
    }
    if (type === "diagram")
      scene.props.nodes.forEach((node) => {
        node.label = long(node.label, 80);
      });
    if (type.endsWith("chart")) {
      scene.props.xLabel = long("Time period", 80);
      scene.props.yLabel = long("Measured value", 80);
    }
    const name = type + "-" + orientation;
    const input = resolve(dir, name + ".json");
    const output = resolve(dir, name + ".png");
    writeFileSync(input, JSON.stringify(props));
    const result = spawnSync(
      "remotion",
      [
        "still",
        "src/entry.ts",
        "FramePilot",
        output,
        "--props=" + input,
        "--frame=" + (manifest.durationInFrames - 1),
      ],
      { stdio: "inherit" },
    );
    if (result.error || result.status !== 0) {
      console.error(
        "Layout still failed:",
        name,
        result.error?.message ?? result.status,
      );
      process.exit(1);
    }
  }
}
console.log("Review all ten layout stills in", dir);
