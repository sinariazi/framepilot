import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const gate = fileURLToPath(new URL("./validate-authored-package.mjs", import.meta.url));
const fixture = fileURLToPath(new URL("../content/systems-of-tomorrow/system-design-15-concepts-v1/", import.meta.url));

const run = (root) => spawnSync(process.execPath, ["--experimental-strip-types", gate, root], { encoding: "utf8" });
test("sealed real authored package passes the source-only gate", () => {
  const result = run(fixture);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "PASS");
  assert(report.speechReformulations.some((entry) => entry.sceneId === "sd15-10" && entry.proposed.includes("oldest message has been waiting in the queue")));
  assert(report.speechAdvisories.some((entry) => entry.sceneId === "sd15-10" && entry.advisory.includes("ambiguous technical phrasing")));
});

const cases = [
  ["tampered payload", "scene-direction.json", (x) => { x[0].readHoldRationale = "tamper"; }, false, /Checksum mismatch/],
  ["direction anchor drift", "scene-direction.json", (x) => { x[0].progression[0].phrase = "wrong"; }, true, /Direction anchor drift/],
  ["missing final state", "scene-direction.json", (x) => { delete x[0].finalState; }, true, /Missing opening\/final state/],
  ["artwork drift", "artwork-selection.json", (x) => { x[0].selections[0].assetId = "contextual:cloud"; }, true, /Artwork sidecar drift/],
  ["animation drift", "animation-direction.json", (x) => { x[0].authoredMotion.anchors[0].nodeId = "wrong"; }, true, /Motion sidecar drift/],
  ["narration profile mismatch", "storyboard.json", (x) => { delete x.authoredPacingProfileId; }, true, /Receipt narration profile mismatch/],
];

for (const [label, name, mutate, reseal, expected] of cases) {
  test(`rejects ${label}`, () => {
    const tmp = mkdtempSync(join(tmpdir(), "framepilot-authoring-gate-"));
    try {
      const root = join(tmp, "package");
      cpSync(fixture, root, { recursive: true });
      const path = join(root, name);
      const data = JSON.parse(readFileSync(path, "utf8"));
      mutate(data);
      writeFileSync(path, JSON.stringify(data) + "\n");
      if (reseal) {
        const receipt = join(root, "authoring-receipt.json");
        const data = JSON.parse(readFileSync(receipt, "utf8"));
        data.fileSha256[name] = createHash("sha256").update(readFileSync(path)).digest("hex");
        writeFileSync(receipt, JSON.stringify(data) + "\n");
      }
      const result = run(root);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, expected);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
}
