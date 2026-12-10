import assert from "node:assert/strict";
import {
  APPROVED_LOCAL_MODEL,
  ChannelProfileV1Schema,
  StoredChannelProfileSchema,
  ChannelProfileListResponseSchema,
  ChannelProfileHistoryResponseSchema,
  CreateChannelDraftResponseSchema,
} from "@framepilot/schemas";
import { createPool, migrate } from "@framepilot/storage";
import techInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanInput from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import { createLocalApi } from "../lib/local-api.ts";

async function main() {
  const role = process.env.FP060_TEST_ROLE ?? "";
  const url = new URL(process.env.FP060_TEST_DATABASE_URL ?? "");
  assert.match(role, /^fp060_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert.match(url.password, /^[a-f0-9]{48}$/);
  assert.equal(url.search + url.hash, "");
  const pool = createPool(url.toString());
  try {
    assert.deepEqual(
      (
        await pool.query(
          "SELECT current_database() AS name,current_user AS role",
        )
      ).rows,
      [{ name: role, role }],
    );
    assert.equal(
      (
        await pool.query(
          "SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1",
        )
      ).rowCount,
      0,
    );
    const migrations = await migrate(pool);
    assert.deepEqual(
      migrations,
      Array.from({ length: 23 }, (_, i) => i + 1),
    );
    const api = createLocalApi(() => pool);
    async function call(path: string, status: number, body?: unknown) {
      const request = new Request(
        "http://127.0.0.1:3000/api/v1/" + path,
        body === undefined
          ? {}
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      const response = await api(request, path.split("?")[0]!.split("/"));
      assert.equal(response.status, status, path);
      assert.equal(response.headers.get("cache-control"), "no-store");
      return response.json() as Promise<unknown>;
    }
    process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING = "0";
    await call("channel-profiles", 404);
    process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING = "1";
    await call("channel-profiles", 400, { profile: techInput });
    const tech = ChannelProfileV1Schema.parse({
      ...techInput,
      channel: {
        ...techInput.channel,
        preferredVisualModel: APPROVED_LOCAL_MODEL,
      },
    });
    const human = ChannelProfileV1Schema.parse({
      ...humanInput,
      channel: {
        ...humanInput.channel,
        preferredVisualModel: APPROVED_LOCAL_MODEL,
      },
    });
    const first = StoredChannelProfileSchema.parse(
      await call("channel-profiles", 201, { profile: tech }),
    );
    const other = StoredChannelProfileSchema.parse(
      await call("channel-profiles", 201, { profile: human }),
    );
    const page = ChannelProfileListResponseSchema.parse(
      await call("channel-profiles?limit=1", 200),
    );
    assert.deepEqual(page.profiles, [first]);
    assert.equal(page.nextCursor, tech.theme.id);
    assert.deepEqual(
      ChannelProfileListResponseSchema.parse(
        await call("channel-profiles?limit=1&after=" + tech.theme.id, 200),
      ).profiles,
      [other],
    );
    const successor = {
      ...tech,
      revision: 2,
      theme: { ...tech.theme, accent: "#ABCDEF" },
    };
    const next = StoredChannelProfileSchema.parse(
      await call("channel-profiles/" + tech.theme.id + "/versions", 201, {
        profile: successor,
        expectedVersion: 1,
      }),
    );
    await call("channel-profiles/" + tech.theme.id + "/versions", 409, {
      profile: successor,
      expectedVersion: 1,
    });
    assert.deepEqual(
      ChannelProfileHistoryResponseSchema.parse(
        await call(
          "channel-profiles/" + tech.theme.id + "/versions?limit=1",
          200,
        ),
      ),
      { versions: [next], nextBefore: 2 },
    );
    assert.deepEqual(
      StoredChannelProfileSchema.parse(
        await call("channel-profiles/" + tech.theme.id + "/versions/1", 200),
      ),
      first,
    );
    const draft = {
      title: "Historic channel draft",
      request: {
        profile: { presetId: tech.theme.id, presetVersion: 1 },
        topic: "Why networks retry",
        kind: "short",
        format: { width: 1080, height: 1920, fps: 30 },
      },
      expectedSha256: first.sha256,
    };
    await call("channel-drafts", 409, {
      ...draft,
      expectedSha256: next.sha256,
    });
    const created = CreateChannelDraftResponseSchema.parse(
      await call("channel-drafts", 201, draft),
    );
    assert.deepEqual(created.binding, first);
    assert.deepEqual(
      StoredChannelProfileSchema.parse(
        await call("revisions/" + created.revisionId + "/channel-profile", 200),
      ),
      first,
    );
    await call("revisions/" + created.revisionId + "/jobs", 409, {
      kind: "generate-storyboard",
    });
    const records = await pool.query<{ projects: number; jobs: number }>(
      "SELECT (SELECT count(*)::int FROM projects) AS projects,(SELECT count(*)::int FROM jobs) AS jobs",
    );
    assert.deepEqual(records.rows, [{ projects: 1, jobs: 0 }]);
    process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING = "0";
    await call("revisions/" + created.revisionId + "/channel-profile", 404);
    console.log(
      JSON.stringify({
        status: "verified",
        migrations,
        disabledByDefault: true,
        profileCreateAndAppend: true,
        pagination: true,
        staleWriteRejected: true,
        exactVersionRead: true,
        wrongDigestRejected: true,
        draftBinding: true,
        legacyJobRejected: true,
        projects: 1,
        jobs: 0,
        browser: false,
      }),
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    "Channel API qualification failed:",
    error instanceof assert.AssertionError
      ? error.message
      : "Database or contract failure.",
  );
  process.exitCode = 1;
});
