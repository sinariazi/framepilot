import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { LocalAssetStore } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  ChannelProfileV1Schema,
  ProjectRevisionSchema,
  resolveChannelVideoV1,
} from "@framepilot/schemas";
import { artifactHash } from "@framepilot/storage";
import { createLocalChannelNarrationProducer } from "./channel-narration-producer.ts";
import profileInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };

const profile = ChannelProfileV1Schema.parse(profileInput);
const profileSha256 = artifactHash(profile);
const format = { width: 1920, height: 1080, fps: 30 };
const { brief } = resolveChannelVideoV1(profile, {
  profile: { presetId: profile.theme.id, presetVersion: profile.revision },
  topic: "Why reliable networks retry",
  kind: "short",
  format,
});
const revision = ProjectRevisionSchema.parse({
  schemaVersion: 1,
  id: "local-narration-qualification",
  projectId: "isolated-channel-narration",
  revisionNumber: 1,
  status: "draft",
  createdAt: "2026-12-08T10:00:00Z",
  brief,
  storyboard: {
    schemaVersion: 1,
    title: "Why reliable networks retry",
    themeId: profile.theme.id,
    format,
    scenes: [
      {
        id: "retry-explanation",
        type: "typography",
        estimatedDurationSec: 30,
        narration:
          "A network can lose a packet for many different reasons. A sender cannot always tell whether the packet arrived. It waits for an acknowledgment from the receiver. If the acknowledgment does not arrive before the timeout, the sender can try again. A successful retry allows the conversation to continue. Reliable protocols use this basic idea to recover from temporary failures without requiring a person to restart the connection.",
        props: { headline: "Why networks retry", animation: "fade-up" },
      },
    ],
  },
});

const save = (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });

async function main() {
  const mode = process.argv[2];
  assert.deepEqual(process.argv.slice(2), [mode]);
  assert(mode === "--issue" || mode === "--recover");
  const root = findWorkspaceRoot();
  const tmp = await realpath(resolve(root, "tmp"));
  const out = await realpath(
    process.env.FRAMEPILOT_CHANNEL_NARRATION_TARGET ?? "",
  );
  assert.equal(dirname(out), tmp);
  assert.match(basename(out), /^fp060-channel-local-narration-[A-Za-z0-9_-]+$/);
  const info = await lstat(out);
  assert(info.isDirectory() && (info.mode & 0o077) === 0);
  const receipts = join(out, "receipts");
  const keyPath = join(out, "private-receipt.key");
  if (mode === "--issue") {
    assert.deepEqual(await readdir(out), []);
    await mkdir(receipts, { mode: 0o700 });
    await writeFile(keyPath, randomBytes(32), { flag: "wx", mode: 0o600 });
  }
  const keyInfo = await lstat(keyPath);
  assert(keyInfo.isFile() && keyInfo.nlink === 1 && keyInfo.size === 32);
  assert.equal(keyInfo.mode & 0o077, 0);
  const key = await readFile(keyPath);
  assert.equal(key.byteLength, 32);
  const store = await LocalAssetStore.create(join(out, "isolated-store"));
  const producer = createLocalChannelNarrationProducer(root, store, "ffmpeg");
  const signal = AbortSignal.timeout(600000);
  if (mode === "--issue") {
    const issued = await producer.issue(
      revision,
      profile,
      profileSha256,
      "retry-explanation",
      signal,
    );
    const sha256 = await producer.persist(issued.handle, receipts, key, signal);
    await save(join(out, "issue.json"), {
      mode: "real-local-kokoro-whisper",
      sha256,
      pid: process.pid,
      receipt: issued.receipt,
      paidRequests: 0,
      databasePublication: false,
      productionChanges: false,
    });
    console.log("Real local narration issued:", sha256);
  } else {
    const issue = JSON.parse(
      await readFile(join(out, "issue.json"), "utf8"),
    ) as {
      sha256: string;
      receipt: unknown;
    };
    const recovered = await producer.recover(
      receipts,
      key,
      issue.sha256,
      revision,
      profile,
      signal,
    );
    assert.equal(artifactHash(recovered.receipt), issue.sha256);
    assert.deepEqual(recovered.receipt, issue.receipt);
    await save(join(out, "recovery.json"), {
      mode: "authenticated-recovery-only",
      sha256: recovered.sha256,
      pid: process.pid,
      source: recovered.receipt.source,
      measured: recovered.audio.measured,
      audioSha256: recovered.audio.asset.sha256,
      newSpeech: false,
      newCaptions: false,
      paidRequests: 0,
      databasePublication: false,
      productionChanges: false,
    });
    console.log("Durable narration recovered:", recovered.sha256);
  }
  key.fill(0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
