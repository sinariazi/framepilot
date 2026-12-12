import { spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { effectiveScene, type VideoManifest } from "@framepilot/schemas";

// One shared staging path for private review, standard/episode exports and
// branded rendering. The source resolver remains in the maintained Python
// artwork module. Missing catalog bytes fail closed rather than substitute.
export function standardArchitectureConcepts(manifest: VideoManifest) {
  const concepts = new Set<string>();
  for (const entry of manifest.scenes) {
    const scene = effectiveScene(entry);
    if (scene.type !== "diagram" || !("objectVersion" in scene.props)) continue;
    const binding = scene.props.artworkPresentation;
    if (binding?.version === 2)
      for (const node of binding.nodes) concepts.add(node.assetId);
  }
  return [...concepts].sort();
}

const CATALOG_SHA =
  "bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd";
const SHA = /^[a-f0-9]{64}$/;
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid standard artwork receipt");
  return value as Record<string, unknown>;
}

// Validate the provenance roster against the frozen manifest. Source-byte
// validation occurs in the maintained Python stage before rendering.
export function verifyStandardArchitectureReceipt(
  manifest: VideoManifest,
  value: unknown,
) {
  const expected = standardArchitectureConcepts(manifest);
  if (!expected.length) {
    if (value !== undefined && value !== null)
      throw Error("Unexpected standard artwork receipt");
    return undefined;
  }
  const receipt = record(value);
  if (
    receipt.catalogSha256 !== CATALOG_SHA ||
    receipt.editorialApproval !== false ||
    receipt.rightsApproval !== false ||
    receipt.publicationAllowed !== false ||
    !Array.isArray(receipt.assets) ||
    receipt.assets.length !== expected.length
  )
    throw Error("Missing or invalid standard artwork provenance");
  const assets = receipt.assets.map(record);
  const concepts = assets
    .map((asset) => {
      if (
        typeof asset.concept !== "string" ||
        typeof asset.id !== "string" ||
        !/^(?:aws|kubernetes):[a-z0-9-]+-[0-9a-f]{16}$/.test(asset.id) ||
        typeof asset.sha256 !== "string" ||
        !SHA.test(asset.sha256) ||
        typeof asset.sourceFileSha256 !== "string" ||
        !SHA.test(asset.sourceFileSha256) ||
        typeof asset.sourceMember !== "string" ||
        !asset.sourceMember ||
        asset.selectionStatus !== "HOLD" ||
        asset.editorialApproval !== false ||
        asset.rightsApproval !== false
      )
        throw Error("Invalid standard artwork source identity");
      return asset.concept;
    })
    .sort();
  if (JSON.stringify(concepts) !== JSON.stringify(expected))
    throw Error("Standard artwork concept roster mismatch");
  return receipt;
}

export async function stageStandardArchitecture(
  root: string,
  manifest: VideoManifest,
  staging: string,
) {
  const concepts = standardArchitectureConcepts(manifest);
  if (!concepts.length) return undefined;
  await mkdir(staging, { recursive: true, mode: 0o700 });
  const result = spawnSync(
    "python3",
    [
      "-B",
      resolve(root, "scripts/framepilot-stage-architecture.py"),
      staging,
      JSON.stringify(concepts),
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 120_000,
      maxBuffer: 1024 * 1024,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        PYTHONDONTWRITEBYTECODE: "1",
      },
    },
  );
  if (result.error || result.status !== 0)
    throw Error(
      "Standard architecture artwork HOLD: " +
        (result.stderr?.trim().slice(-500) ||
          result.error?.message ||
          result.status),
    );
  const receipt: unknown = JSON.parse(result.stdout);
  return verifyStandardArchitectureReceipt(manifest, receipt);
}
