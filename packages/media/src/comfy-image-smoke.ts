import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ComfyImageProvider } from "./comfy-image.ts";
import { fixturePng } from "./png-fixture.ts";
import { LocalAssetStore } from "./store.ts";

const id = "b48f8f77-85ab-4b6c-8981-398df862fb1f";
const raw = fixturePng({ width: 512, height: 512, metadata: true });
const calls: string[] = [];
const server = createServer((req, res) => {
  calls.push(req.method + " " + req.url);
  if (req.method === "POST" && req.url === "/prompt") {
    req.resume();
    req.once("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ prompt_id: id }));
    });
  } else if (req.method === "GET" && req.url === "/history/" + id) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        [id]: {
          status: { completed: true, status_str: "success" },
          outputs: {
            "7": {
              images: [
                {
                  filename: "framepilot_00001_.png",
                  subfolder: "",
                  type: "output",
                },
              ],
            },
          },
        },
      }),
    );
  } else if (
    req.method === "GET" &&
    req.url === "/view?filename=framepilot_00001_.png&subfolder=&type=output"
  ) {
    res.writeHead(200, { "content-type": "image/png" });
    res.end(raw);
  } else {
    res.writeHead(404);
    res.end();
  }
});

const dir = await mkdtemp(join(tmpdir(), "framepilot-image-smoke-"));
try {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  const provider = new ComfyImageProvider({
    origin: "http://127.0.0.1:" + address.port,
    checkpoint: "fixture.safetensors",
    checkpointSha256: "a".repeat(64),
    license: "Synthetic fixture only",
    ffmpegPath: process.env.FFMPEG_PATH ?? "ffmpeg",
    timeoutMs: 10000,
  });
  const store = await LocalAssetStore.create(dir);
  const record = await provider.generateAndStore(store, {
    prompt: "Private synthetic illustration",
    width: 512,
    height: 512,
    seed: 7,
  });
  const receipt = join(dir, "generation.json");
  await writeFile(receipt, JSON.stringify(record, null, 2), {
    flag: "wx",
    mode: 0o600,
  });
  assert.deepEqual(JSON.parse(await readFile(receipt, "utf8")), record);
  const loaded = await (
    await LocalAssetStore.create(dir)
  ).read(record.asset.id);
  assert.deepEqual(loaded.asset, record.asset);
  assert.deepEqual(loaded.bytes, fixturePng({ width: 512, height: 512 }));
  assert.equal(
    createHash("sha256").update(loaded.bytes).digest("hex"),
    record.evidence.imageSha256,
  );
  assert.equal(calls.length, 3);
  assert.equal(calls[0], "POST /prompt");
  assert.notEqual(record.evidence.sourceImageSha256, record.asset.sha256);
  console.log(
    JSON.stringify({ ...record, httpRequests: calls.length }, null, 2),
  );
  console.log("COMFY PROVIDER SYNTHETIC HTTP AND ASSET SMOKE VERIFIED");
} finally {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dir, { recursive: true, force: true });
}
