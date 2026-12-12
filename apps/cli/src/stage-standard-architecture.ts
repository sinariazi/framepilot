import { spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { effectiveScene, type VideoManifest } from "@framepilot/schemas";

// One shared staging path for private review, standard/episode exports and
// branded rendering. The source resolver remains in the maintained Python
// artwork module. Missing catalog bytes fail closed rather than substitute.
export async function stageStandardArchitecture(root: string, manifest: VideoManifest, staging: string) {
  const concepts = new Set<string>();
  for (const entry of manifest.scenes) {
    const scene = effectiveScene(entry);
    if (scene.type !== "diagram" || !("objectVersion" in scene.props)) continue;
    const binding = scene.props.artworkPresentation;
    if (binding?.version === 2)
      for (const node of binding.nodes) concepts.add(node.assetId);
  }
  if (!concepts.size) return undefined;
  await mkdir(staging, { recursive: true, mode: 0o700 });
  const result = spawnSync("python3", ["-B", resolve(root, "scripts/framepilot-stage-architecture.py"), staging, JSON.stringify([...concepts].sort())], {
    cwd: root, encoding: "utf8", timeout: 120_000, maxBuffer: 1024 * 1024,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PYTHONDONTWRITEBYTECODE: "1" },
  });
  if (result.error || result.status !== 0)
    throw Error("Standard architecture artwork HOLD: " + (result.stderr?.trim().slice(-500) || result.error?.message || result.status));
  const receipt: unknown = JSON.parse(result.stdout);
  return receipt;
}
