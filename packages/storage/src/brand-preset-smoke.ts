import assert from "node:assert/strict";
import { BrandPresetSchema } from "@framepilot/schemas";
import fixture from "../../../examples/brand-preset.json" with { type: "json" };
import {
  BrandPresetConflict,
  BrandPresetRepository,
  createPool,
  migrate,
} from "./index.ts";

async function main() {
  const role = process.env.FP038_TEST_ROLE ?? "";
  const mode = process.env.FP038_TEST_MODE;
  const url = new URL(process.env.FP038_DATABASE_URL ?? "");
  assert.match(role, /^fp038_[a-f0-9]{16}$/);
  assert.ok(mode === "fresh" || mode === "upgrade");
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const pool = createPool(url.toString());
  try {
    const identity = await pool.query<{ name: string; role: string }>(
      "SELECT current_database() AS name,current_user AS role",
    );
    assert.deepEqual(identity.rows, [{ name: role, role }]);
    const applied = await migrate(pool);
    assert.deepEqual(
      applied,
      mode === "fresh" ? Array.from({ length: 13 }, (_, i) => i + 1) : [13],
    );
    assert.deepEqual(await migrate(pool), []);
    const repo = new BrandPresetRepository(pool);
    const preset = BrandPresetSchema.parse(fixture);
    const id = preset.theme.id;
    assert.equal(await repo.latest(id), undefined);
    assert.equal(await repo.get(id, 1), undefined);
    assert.deepEqual(await repo.versions(id), []);
    const first = await repo.create(preset);
    assert.deepEqual(first.preset, preset);
    assert.deepEqual(await repo.get(id, 1), first);
    await assert.rejects(repo.create(preset), BrandPresetConflict);
    await assert.rejects(
      repo.append({ ...preset, revision: 3 }, 1),
      BrandPresetConflict,
    );
    const competing = await Promise.allSettled(
      ["First change", "Second change"].map((name) =>
        repo.append(
          {
            ...preset,
            revision: 2,
            theme: { ...preset.theme, name },
          },
          1,
        ),
      ),
    );
    assert.equal(
      competing.filter((item) => item.status === "fulfilled").length,
      1,
    );
    const rejected = competing.find((item) => item.status === "rejected");
    assert.ok(rejected?.reason instanceof BrandPresetConflict);
    const latest = await repo.latest(id);
    assert.equal(latest?.preset.revision, 2);
    assert.notEqual(latest?.sha256, first.sha256);
    assert.deepEqual(await repo.get(id, 1), first);
    assert.deepEqual(await repo.versions(id), [latest, first]);
    assert.deepEqual(await repo.versions(id, 1), [latest]);
    assert.deepEqual(await repo.versions(id, 1, 2), [first]);
    assert.deepEqual(await repo.versions(id, 1, 1), []);
    await assert.rejects(repo.versions(id, 101));
    await assert.rejects(repo.get("../escape", 1));
    await assert.rejects(repo.get(id, 0));
    await assert.rejects(
      repo.append({ ...preset, revision: 3, css: "display:none" }, 2),
    );
    await assert.rejects(
      pool.query("UPDATE brand_preset_versions SET preset=preset"),
      { code: "23514" },
    );
    await assert.rejects(pool.query("DELETE FROM brand_preset_versions"), {
      code: "23514",
    });
    await assert.rejects(pool.query("TRUNCATE brand_preset_versions"), {
      code: "23514",
    });
    await assert.rejects(
      pool.query(
        "INSERT INTO brand_preset_versions(preset_id,version,preset,sha256) VALUES ($1,4,$2,$3)",
        [id, JSON.stringify({ ...preset, revision: 4 }), first.sha256],
      ),
      { code: "23514" },
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO brand_preset_versions(preset_id,version,preset,sha256) VALUES ($1,1,$2,$3)",
        ["different-id", JSON.stringify(preset), first.sha256],
      ),
      { code: "23514" },
    );
    const separate = await repo.create({
      ...preset,
      theme: { ...preset.theme, id: "second-brand" },
    });
    assert.equal(separate.preset.revision, 1);
    assert.deepEqual(await repo.get(id, 1), first);
    const reconnect = createPool(url.toString());
    try {
      assert.deepEqual(
        await new BrandPresetRepository(reconnect).get(id, 1),
        first,
      );
    } finally {
      await reconnect.end();
    }
    const corrupt = {
      ...preset,
      theme: { ...preset.theme, id: "corrupt-fixture" },
    };
    await pool.query(
      "INSERT INTO brand_preset_versions(preset_id,version,preset,sha256) VALUES ($1,1,$2,$3)",
      ["corrupt-fixture", JSON.stringify(corrupt), "0".repeat(64)],
    );
    await assert.rejects(repo.get("corrupt-fixture", 1), /digest mismatch/);
    assert.deepEqual(await repo.get(id, 1), first);
    console.log(
      JSON.stringify({
        status: "verified",
        mode,
        applied,
        repeatMigration: [],
        concurrentAppend: true,
        staleVersionRejected: true,
        exactVersionReadback: true,
        pagination: true,
        independentBrand: true,
        reconnectReadback: true,
        updateDeleteTruncateRejected: true,
        invalidDirectInsertRejected: true,
        corruptDigestRejected: true,
      }),
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  console.error(
    "Brand preset database verification failed." +
      (/^[A-Z0-9_]{1,20}$/.test(code) ? " Code: " + code : ""),
  );
  process.exitCode = 1;
});
