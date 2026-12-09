import assert from "node:assert/strict";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { artifactHash } from "@framepilot/storage";
import { openChannelQualityJournal } from "./channel-narration-journal.ts";

// Historical inspection only. Decode completed runs and candidates left
// by an interrupted run without credentials, new reservations or writes.
async function main() {
  assert.deepEqual(process.argv.slice(2), ["--verify"]);
  const tmp = await realpath(resolve(findWorkspaceRoot(), "tmp"));
  const out = await realpath(join(tmp, "fp060-channel-quality-benchmark-v3"));
  assert.equal(out, join(tmp, "fp060-channel-quality-benchmark-v3"));
  const keyPath = join(out, "private-quality.key");
  const info = await lstat(keyPath);
  assert(
    info.isFile() &&
      info.nlink === 1 &&
      info.size === 32 &&
      (info.mode & 0o077) === 0,
  );
  assert(!process.getuid || info.uid === process.getuid());
  const key = await readFile(keyPath);
  try {
    const results = [];
    for (const name of ["local", "hosted"]) {
      const dir = join(out, name);
      const journal = await openChannelQualityJournal(dir, key);
      const marker = JSON.parse(
        await readFile(join(dir, "quality-run.json"), "utf8"),
      );
      const entries = [];
      for (const file of (await readdir(dir))
        .filter((file) => /^[a-f0-9]{64}\.json$/.test(file))
        .sort()) {
        const sha256 = file.slice(0, -5);
        const evidence = (await journal.read(sha256)) as {
          kind: string;
          identity: unknown;
        };
        assert.equal(artifactHash(evidence), sha256);
        assert.deepEqual(evidence.identity, marker);
        assert(
          ["channel-quality-run", "channel-quality-candidate"].includes(
            evidence.kind,
          ),
        );
        entries.push({ sha256, kind: evidence.kind });
      }
      assert(entries.length > 0);
      results.push({ name, entries });
    }
    console.log(
      JSON.stringify(
        {
          status: "historical-receipts-authenticated",
          results,
          newHostedRequests: 0,
        },
        null,
        2,
      ),
    );
  } finally {
    key.fill(0);
  }
}
main().catch(() => {
  console.error(
    "Historical verification failed or mode retired. Use --verify without inference.",
  );
  process.exitCode = 1;
});
