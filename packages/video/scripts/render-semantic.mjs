import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const dir = resolve("../../data/fp048-visuals");
mkdirSync(dir, { recursive: true });
for (const [type, variant] of [
  ["stick-figure", "reading"],
  ["stick-figure", "watering"],
  ["stick-figure", "computer-work"],
  ["line-chart", "illustrative"],
  ["bar-chart", "creator-provided"],
]) {
  for (const orientation of ["landscape", "portrait"]) {
    const props = JSON.parse(
      readFileSync(resolve("../../examples/registry", type + ".json"), "utf8"),
    );
    props.manifest.format = {
      width: orientation === "portrait" ? 1080 : 1920,
      height: orientation === "portrait" ? 1920 : 1080,
      fps: 30,
    };
    const scene = props.manifest.scenes[0].scene;
    if (type === "stick-figure")
      Object.assign(scene.props, {
        action: variant,
        pose: variant === "watering" ? "standing" : "sitting",
        animation: "idle",
        label: variant.replaceAll("-", " "),
      });
    else Object.assign(scene.props, { provenance: variant });
    const name = variant + "-" + orientation;
    const input = resolve(dir, name + ".json");
    writeFileSync(input, JSON.stringify(props));
    const result = spawnSync(
      "remotion",
      [
        "still",
        "src/entry.ts",
        "FramePilot",
        resolve(dir, name + ".png"),
        "--props=" + input,
        "--frame=30",
      ],
      { stdio: "inherit" },
    );
    if (result.error || result.status !== 0)
      throw new Error("Semantic still failed: " + name);
  }
}
console.log("Review ten semantic stills in", dir);
