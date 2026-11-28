import { loadRuntimeConfig } from "@framepilot/runtime";
import { AssetError, LocalAssetStore } from "./index.ts";
import { fixtureWav } from "./fixture.ts";

async function main() {
  const config = loadRuntimeConfig();
  const store = await LocalAssetStore.create(config.dataDir);
  const asset = await store.put(fixtureWav(), {
    kind: "audio",
    mimeType: "audio/wav",
    durationMs: 250,
    provenance: { source: "built-in", provider: "framepilot-fixture" },
  });
  const reopened = await LocalAssetStore.create(config.dataDir);
  const resolved = await reopened.resolve(asset.id);
  const loaded = await reopened.read(asset.id);
  if (
    loaded.asset.sha256 !== asset.sha256 ||
    loaded.bytes.length !== asset.sizeBytes
  )
    throw new Error("Fixture verification failed.");
  for (const [id, code] of [
    ["../escape", "INVALID_ID"],
    ["https://example.com/a", "INVALID_ID"],
    ["missing-asset", "NOT_FOUND"],
  ] as const) {
    try {
      await reopened.resolve(id);
      throw new Error("Unsafe or missing asset unexpectedly resolved.");
    } catch (error) {
      if (!(error instanceof AssetError) || error.code !== code) throw error;
    }
  }
  console.log(
    JSON.stringify(
      {
        status: "verified",
        asset,
        path: resolved.path,
        checks: [
          "stored",
          "reopened",
          "hash verified",
          "path traversal rejected",
          "remote URL rejected",
          "missing ID rejected",
        ],
      },
      null,
      2,
    ),
  );
}
main().catch((error: unknown) => {
  console.error(
    error instanceof AssetError
      ? error.code + ": " + error.message
      : "Asset smoke failed.",
  );
  process.exitCode = 1;
});
