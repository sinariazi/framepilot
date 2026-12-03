import { basename } from "node:path";
import { ComfyImageProvider, LocalAssetStore } from "@framepilot/media";
import { IdSchema } from "@framepilot/schemas";
import { AssetRepository, createPool } from "@framepilot/storage";
import { NativeIllustrationService } from "./native-illustration.ts";
import {
  nativeModelConfig,
  nativeRunnerConfig,
  readNativePrompt,
  verifyNativeCheckpoint,
  withNativeGenerationLock,
} from "./native-illustration-runner.ts";

const controller = new AbortController();
const abort = () => controller.abort();
const noInference = {
  async generateAndStore(): Promise<never> {
    throw new Error("Inference unavailable in registration recovery.");
  },
};

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (
    (command !== "generate" || args.length !== 1) &&
    (command !== "register" || args.length !== 2)
  )
    throw new Error(
      "Usage: native-illustration-cli generate <prompt.json> | register <asset-id> <sha256>",
    );
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new Error("Native runner requires Apple Silicon macOS.");
  const config = nativeRunnerConfig(process.env);
  const signal = controller.signal;
  const input =
    command === "generate" ? await readNativePrompt(args[0]!) : undefined;
  const model =
    command === "generate" ? nativeModelConfig(process.env) : undefined;
  if (command === "register") {
    IdSchema.parse(args[0]);
    if (!/^[a-f0-9]{64}$/.test(args[1]!))
      throw new Error("Expected exact SHA-256.");
  }
  const pool = createPool(config.databaseUrl);
  try {
    const identity = await pool.query<{ name: string; role: string }>(
      "SELECT current_database() AS name, current_user AS role",
    );
    if (
      identity.rows[0]?.name !== config.databaseName ||
      identity.rows[0]?.role !== config.databaseRole
    )
      throw new Error("Native database identity mismatch.");
    const store = await LocalAssetStore.create(config.dataDir);
    const repository = new AssetRepository(pool);
    const provider = model
      ? new ComfyImageProvider({
          origin: model.origin,
          checkpoint: basename(model.checkpointPath),
          checkpointSha256: model.checkpointSha256,
          license: model.license,
          ffmpegPath: config.ffmpegPath,
        })
      : noInference;
    const service = new NativeIllustrationService(
      store,
      repository,
      provider,
      config.ffmpegPath,
    );
    if (command === "register") {
      const result = await service.register(args[0]!, args[1]!, signal);
      console.log(
        JSON.stringify({ status: "registered", asset: result.asset }),
      );
      return;
    }
    if (!model || !input) throw new Error("Missing generation configuration.");
    console.log("Verifying local checkpoint bytes.");
    await verifyNativeCheckpoint(
      model.checkpointPath,
      model.checkpointSha256,
      signal,
    );
    const active = await pool.query<{ count: string }>(
      "SELECT count(*) FROM jobs WHERE status IN ('queued','running')",
    );
    if (active.rows[0]?.count !== "0")
      throw new Error("Existing workflow queue is not idle.");
    signal.throwIfAborted();
    console.log(
      "Generating one illustration; ambiguous failure retains the generation lock.",
    );
    const receipt = await withNativeGenerationLock(config.dataDir, async () => {
      const saved = await service.generateReceipt({ ...input, signal });
      console.log(
        JSON.stringify({
          status: "receipt-persisted",
          assetId: saved.asset.id,
          sha256: saved.asset.sha256,
        }),
      );
      return saved;
    });
    const result = await service.register(
      receipt.asset.id,
      receipt.asset.sha256,
      signal,
    );
    console.log(JSON.stringify({ status: "registered", asset: result.asset }));
  } finally {
    await pool.end();
  }
}

process.once("SIGINT", abort);
process.once("SIGTERM", abort);
main()
  .catch(() => {
    // Never echo raw database/transport errors, credentials or prompts.
    console.error(
      "Native illustration command failed. Inspect local configuration, service and generation lock before retrying. Recover a persisted receipt with register; do not repeat inference automatically.",
    );
    process.exitCode = 1;
  })
  .finally(() => {
    process.removeListener("SIGINT", abort);
    process.removeListener("SIGTERM", abort);
  });
