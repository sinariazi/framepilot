import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  realpath,
  rename,
  writeFile,
  lstat,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { BrandRenderPlanSchema } from "@framepilot/schemas";
import { LocalAssetStore } from "@framepilot/media";
import { artifactHash } from "@framepilot/storage";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import { prepareBrandExport } from "./brand-render-attempt.ts";
import { fingerprintExport, verifyBrandExport } from "./export-artifacts.ts";

const controller = new AbortController();
const abort = () => controller.abort();
const IMAGE = "35643cd4-976b-4126-8815-06d37109f69d";

async function absent(path: string) {
  await assert.rejects(lstat(path), { code: "ENOENT" });
}

async function main() {
  const root = findWorkspaceRoot();
  const targetArg = process.env.FP038_TARGET;
  assert(targetArg);
  const target = await realpath(targetArg);
  assert.equal(dirname(target), await realpath(resolve(root, "tmp")));
  assert.match(
    target.split("/").at(-1)!,
    /^fp038-slice3c2b1-render-[A-Za-z0-9]+$/,
  );
  const data = resolve(target, "data");
  await absent(data);
  // Never connect a database or read/write production media in this harness.
  process.env.DATABASE_URL = "";
  process.env.FRAMEPILOT_DATA_DIR = data;
  process.env.FRAMEPILOT_RENDER_CONCURRENCY = "1";
  const config = loadRuntimeConfig();
  assert.equal(config.databaseUrl, undefined);
  assert.equal(config.dataDir, data);
  const previous = resolve(root, "tmp/fp038-slice3c1-export-eZrfRE3Y");
  const source = await LocalAssetStore.create(
    resolve(root, "tmp/fp036/native-cli-verification-feany6f6/data"),
  );
  const receipt = await source.readIllustration(IMAGE);
  const image = await source.read(IMAGE);
  const store = await LocalAssetStore.create(data);
  async function save(name: string, value: unknown) {
    await writeFile(
      resolve(target, name),
      JSON.stringify(value, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  }

  const cases = [
    ["landscape-burned-in", "burned-in"],
    ["portrait-sidecar", "sidecar"],
  ] as const;
  const plans = await Promise.all(
    cases.map(async ([name]) =>
      BrandRenderPlanSchema.parse(
        JSON.parse(
          await readFile(resolve(previous, name, "props.json"), "utf8"),
        ).plan,
      ),
    ),
  );
  for (const plan of plans) {
    assert.equal(plan.durationInFrames, 300);
    assert.deepEqual(
      plan.content.assets.find((asset) => asset.id === IMAGE),
      image.asset,
    );
  }
  const audio = plans[0]!.content.assets.find(
    (asset) => asset.kind === "audio",
  );
  assert(audio);
  const wav = await readFile(
    resolve(previous, "public/narration", audio.id + ".wav"),
  );
  for (const [asset, bytes, extension] of [
    [image.asset, image.bytes, "png"],
    [audio, wav, "wav"],
  ] as const) {
    const directory = resolve(store.root, asset.id);
    await mkdir(directory, { mode: 0o700 });
    await writeFile(
      resolve(directory, "asset.json"),
      JSON.stringify(asset, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    await writeFile(resolve(directory, "content." + extension), bytes, {
      flag: "wx",
      mode: 0o600,
    });
    const readback = await store.read(asset.id);
    assert.deepEqual(readback.asset, asset);
    assert.deepEqual(Buffer.from(readback.bytes), Buffer.from(bytes));
  }
  await store.recordIllustration(receipt);
  const plan = plans[0]!;
  const snapshot = { plan, sha256: artifactHash(plan) };
  const options = (directory: string) => ({
    ...config,
    root,
    directory: resolve(target, directory),
    signal: controller.signal,
  });

  await assert.rejects(
    prepareBrandExport(
      { ...snapshot, sha256: "0".repeat(64) },
      "burned-in",
      options("bad-digest"),
    ),
    /digest mismatch/,
  );
  await absent(resolve(target, "bad-digest"));
  const generation = resolve(store.root, IMAGE, "generation.json");
  const held = resolve(target, "held-generation.json");
  await absent(held);
  await rename(generation, held);
  try {
    await assert.rejects(
      prepareBrandExport(snapshot, "burned-in", options("missing-receipt")),
    );
    await absent(resolve(target, "missing-receipt"));
  } finally {
    await rename(held, generation);
  }
  assert.deepEqual(await store.readIllustration(IMAGE), receipt);
  const audioPath = resolve(store.root, audio.id, "content.wav");
  const badAudio = Buffer.from(wav);
  badAudio[badAudio.length - 1] = badAudio[badAudio.length - 1]! ^ 1;
  await writeFile(audioPath, badAudio);
  try {
    await assert.rejects(
      prepareBrandExport(snapshot, "burned-in", options("corrupt-audio")),
    );
    await absent(resolve(target, "corrupt-audio"));
  } finally {
    await writeFile(audioPath, wav);
  }
  assert.deepEqual((await store.read(audio.id)).asset, audio);
  controller.signal.throwIfAborted();

  const results: Record<string, unknown> = {};
  for (const [index, [name, mode]] of cases.entries()) {
    const selected = plans[index]!;
    const frozen = { plan: selected, sha256: artifactHash(selected) };
    const opts = options(name);
    console.log("Rendering verified branded attempt:", name);
    const metadata = await prepareBrandExport(frozen, mode, opts);
    assert.equal(metadata.brandPlanSha256, frozen.sha256);
    assert.equal(metadata.video.frames, 300);
    assert.equal(metadata.captionMode, mode);
    assert.equal(Object.keys(metadata.files).length, 8);
    assert.deepEqual(await fingerprintExport(opts.directory), metadata.files);
    for (const file of ["captions.srt", "captions.vtt"]) {
      assert.deepEqual(
        await readFile(resolve(opts.directory, file)),
        await readFile(resolve(previous, name, file)),
      );
    }
    await assert.rejects(prepareBrandExport(frozen, mode, opts), {
      code: "EEXIST",
    });
    assert.deepEqual(await fingerprintExport(opts.directory), metadata.files);
    for (const [file, changed, expected] of [
      ["captions.srt", "changed\n", /subtitle artifact mismatch/],
      ["render-props.json", "{}", /render props mismatch/],
      ["approval.json", "{}", /approval mismatch/],
    ] as const) {
      const path = resolve(opts.directory, file);
      const original = await readFile(path);
      try {
        await writeFile(path, changed);
        await assert.rejects(
          verifyBrandExport(
            opts.directory,
            selected,
            frozen.sha256,
            mode,
            config,
            controller.signal,
          ),
          expected,
        );
      } finally {
        await writeFile(path, original);
      }
      assert.deepEqual(
        await fingerprintExport(opts.directory),
        metadata.files,
      );
    }
    await save(name + "-verified.json", metadata);
    results[name] = metadata;
    console.log("PASS:", name, "eight verified artifacts, 300 frames");
  }
  await save("render-result.json", {
    passed: true,
    results,
    wrongDigestRejected: true,
    missingReceiptRejected: true,
    corruptAudioRejected: true,
    existingAttemptPreserved: true,
    tamperedSidecarRejected: true,
    tamperedPropsRejected: true,
    tamperedApprovalRejected: true,
    registeredJobs: 0,
    publicationPerformed: false,
  });
  console.log("FP-038 SUPERVISED BRAND ATTEMPTS VERIFIED");
}

process.once("SIGINT", abort);
process.once("SIGTERM", abort);
main()
  .catch((error: unknown) => {
    console.error(
      error instanceof Error ? error.message : "Brand qualification failed.",
    );
    process.exitCode = 1;
  })
  .finally(() => {
    process.removeListener("SIGINT", abort);
    process.removeListener("SIGTERM", abort);
  });
