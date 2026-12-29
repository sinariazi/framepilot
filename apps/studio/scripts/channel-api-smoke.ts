import assert from "node:assert/strict";
import {
  APPROVED_LOCAL_MODEL,
  ChannelProfileV1Schema,
  StoredChannelProfileSchema,
  ChannelProfileListResponseSchema,
  ChannelProfileHistoryResponseSchema,
  CreateChannelDraftResponseSchema,
  StoredCreatorChannelV1Schema,
  StoredNativeThemeV1Schema,
  StoredBrandPresetSchema,
  nativeBrandPresentationFromPreset,
  CreateNativeVideoResponseSchema,
  CreateNativeVideoRequestSchema,
  AUTHORED_TECHNICAL_STORYBOARD_VERSION,
  AUTHORED_NATIVE_VISUAL_POLICY,
  MICHAEL_AUTHORED_PACING_PROFILE_ID, MICHAEL_AUTHORED_STORYBOARD_VERSION,
  QWEN_AUTHORED_PACING_PROFILE_ID, QWEN_AUTHORED_STORYBOARD_VERSION,
  RevisionDetailResponseSchema,
  NativeThemeListResponseSchema,
  CreatorChannelListResponseSchema,
  ProjectListResponseSchema,
} from "@framepilot/schemas";
import { createPool, migrate } from "@framepilot/storage";
import themeInput from "../../../examples/theme.json" with { type: "json" };
import brandInput from "../../../examples/brand-preset.json" with { type: "json" };
import briefInput from "../../../examples/creative-brief.json" with { type: "json" };
import techInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanInput from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import { createLocalApi } from "../lib/local-api.ts";
import authoredFilm from "../../../content/systems-of-tomorrow/message-queues-authored-v1.json" with { type: "json" };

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
      Array.from({ length: 28 }, (_, i) => i + 1),
    );
    const api = createLocalApi(() => pool);
    async function call(
      path: string,
      status: number,
      body?: unknown,
      method = "POST",
    ) {
      const request = new Request(
        "http://127.0.0.1:3000/api/v1/" + path,
        body === undefined
          ? {}
          : {
              method,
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
    process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW = "0";
    await call("creator-channels", 404);
    await call("creator-standalone-projects", 404);
    process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW = "1";
    const techRef = { ...draft.request.profile, sha256: first.sha256 };
    const humanRef = {
      presetId: human.theme.id,
      presetVersion: 1,
      sha256: other.sha256,
    };
    const group = {
      schemaVersion: 1,
      id: "systems",
      name: "Systems",
      themes: [techRef],
      defaultPresetId: techRef.presetId,
    };
    const humanGroup = {
      schemaVersion: 1,
      id: "human",
      name: "Human",
      themes: [humanRef],
      defaultPresetId: humanRef.presetId,
    };
    const saved = StoredCreatorChannelV1Schema.parse(
      await call("creator-channels", 201, { channel: group }),
    );
    const savedHuman = StoredCreatorChannelV1Schema.parse(
      await call("creator-channels", 201, { channel: humanGroup }),
    );
    await call("creator-channels", 409, { channel: group });
    await call("creator-channels", 409, {
      channel: {
        ...group,
        id: "wrong-digest",
        themes: [{ ...techRef, sha256: "0".repeat(64) }],
      },
    });
    const groupPage = CreatorChannelListResponseSchema.parse(
      await call("creator-channels?limit=1", 200),
    );
    assert.deepEqual(groupPage, {
      channels: [savedHuman],
      nextCursor: "human",
    });
    assert.deepEqual(
      CreatorChannelListResponseSchema.parse(
        await call("creator-channels?limit=1&after=human", 200),
      ).channels,
      [saved],
    );
    const updated = {
      ...group,
      themes: [techRef, humanRef],
      defaultPresetId: humanRef.presetId,
    };
    const replacement = StoredCreatorChannelV1Schema.parse(
      await call(
        "creator-channels/systems",
        200,
        { channel: updated, expectedEditVersion: 1 },
        "PATCH",
      ),
    );
    assert.deepEqual(replacement, { channel: updated, editVersion: 2 });
    await call(
      "creator-channels/systems",
      409,
      { channel: group, expectedEditVersion: 1 },
      "PATCH",
    );
    assert.deepEqual(await call("creator-channels/systems", 200), replacement);
    await call("creator-channels/missing", 404);
    await call("creator-channels/missing/projects", 404);
    await call("creator-channels/human/drafts", 409, draft);
    const grouped = CreateChannelDraftResponseSchema.parse(
      await call("creator-channels/systems/drafts", 201, draft),
    );
    assert.deepEqual(grouped.binding, first);
    await call("creator-channels/systems/drafts", 409, {
      ...draft,
      request: {
        ...draft.request,
        profile: { presetId: tech.theme.id, presetVersion: 2 },
      },
      expectedSha256: next.sha256,
    });
    const ids = (data: unknown) =>
      ProjectListResponseSchema.parse(data).projects.map((p) => p.id);
    assert.deepEqual(
      ids(await call("creator-channels/systems/projects", 200)),
      [grouped.projectId],
    );
    assert.deepEqual(
      ids(await call("creator-channels/human/projects", 200)),
      [],
    );
    assert.deepEqual(ids(await call("creator-standalone-projects", 200)), [
      created.projectId,
    ]);
    assert.deepEqual(
      new Set(ids(await call("projects", 200))),
      new Set([created.projectId, grouped.projectId]),
    );
    await call("revisions/" + grouped.revisionId + "/jobs", 409, {
      kind: "generate-storyboard",
    });
    assert.deepEqual(
      (
        await pool.query(
          "SELECT (SELECT count(*)::int FROM projects) AS projects,(SELECT count(*)::int FROM jobs) AS jobs",
        )
      ).rows,
      [{ projects: 2, jobs: 0 }],
    );
    const source = StoredBrandPresetSchema.parse(
      await call("brand-presets", 201, { preset: brandInput }),
    );
    const brandPresentation = nativeBrandPresentationFromPreset(
      source.preset,
      source.sha256,
    );
    const nativePreset = {
      schemaVersion: 1,
      nativeWorkflow: 1,
      revision: 1,
      theme: {
        ...themeInput,
        id: "native-technical-test",
        name: "Native technical test",
        brandPresentation,
      },
    };
    for (const invalid of [
      {
        ...brandPresentation,
        source: { ...brandPresentation.source, sha256: "0".repeat(64) },
      },
      {
        ...brandPresentation,
        source: { ...brandPresentation.source, presetId: "missing-source" },
      },
      {
        ...brandPresentation,
        captions: {
          ...brandPresentation.captions,
          size:
            brandPresentation.captions.size === "large" ? "compact" : "large",
        },
      },
    ]) {
      await call("creator-native-themes", 409, {
        preset: {
          ...nativePreset,
          theme: { ...nativePreset.theme, brandPresentation: invalid },
        },
      });
    }
    const native = StoredNativeThemeV1Schema.parse(
      await call("creator-native-themes", 201, { preset: nativePreset }),
    );
    const nativeRef = {
      presetId: nativePreset.theme.id,
      presetVersion: 1,
      sha256: native.sha256,
    };
    await call("creator-native-themes", 409, { preset: nativePreset });
    assert.deepEqual(
      NativeThemeListResponseSchema.parse(
        await call("creator-native-themes", 200),
      ).presets,
      [native],
    );
    await call("brand-presets/" + source.preset.theme.id + "/versions", 201, {
      preset: {
        ...source.preset,
        revision: 2,
        captions: { ...source.preset.captions, size: "large" },
      },
      expectedVersion: 1,
    });
    const nextNative = StoredNativeThemeV1Schema.parse(
      await call(
        "creator-native-themes/" + nativeRef.presetId + "/versions",
        201,
        {
          expectedVersion: 1,
          preset: {
            ...nativePreset,
            revision: 2,
            theme: { ...nativePreset.theme, accent: "#123456" },
          },
        },
      ),
    );
    assert.deepEqual(
      await call(
        "creator-native-themes/" + nativeRef.presetId + "/versions/1",
        200,
      ),
      native,
    );
    await call("brand-presets/" + nativeRef.presetId, 404);
    await call("channel-profiles/" + nativeRef.presetId, 404);
    const nativeGroup = {
      ...updated,
      themes: [...updated.themes, nativeRef],
      defaultPresetId: nativeRef.presetId,
    };
    await call(
      "creator-channels/systems",
      200,
      { channel: nativeGroup, expectedEditVersion: 2 },
      "PATCH",
    );
    const nativeRequest = {
      title: "Native production",
      brief: {
        ...briefInput,
        themeId: nativeRef.presetId,
        targetDurationSec: 60,
      },
      reference: nativeRef,
    };
    await call("creator-native-videos", 409, {
      ...nativeRequest,
      reference: { ...nativeRef, sha256: "0".repeat(64) },
    });
    await call("creator-native-videos", 409, {
      ...nativeRequest,
      channelId: "human",
    });
    await call("creator-native-videos", 409, {
      ...nativeRequest,
      channelId: "systems",
      reference: { ...nativeRef, presetVersion: 2, sha256: nextNative.sha256 },
    });
    await call("projects", 400, {
      title: nativeRequest.title,
      brief: nativeRequest.brief,
      theme: native.preset.theme,
    });
    await call("creator-native-videos", 409, {
      ...nativeRequest,
      brief: { ...nativeRequest.brief, targetDurationSec: 900 },
    });
    const nativeManual = CreateNativeVideoResponseSchema.parse(
      await call("creator-native-videos", 201, {
        ...nativeRequest,
        channelId: "systems",
      }),
    );
    const nativeFast = CreateNativeVideoResponseSchema.parse(
      await call("creator-native-videos", 201, {
        ...nativeRequest,
        automaticPrivateExport: true,
      }),
    );
    for (const saved of [nativeManual, nativeFast]) {
      assert.deepEqual(saved.binding, native);
      assert.deepEqual(
        await call("projects/" + saved.projectId + "/native-theme", 200),
        native,
      );
      const state = RevisionDetailResponseSchema.parse(
        await call("revisions/" + saved.revisionId, 200),
      );
      assert.deepEqual(state.theme, native.preset.theme);
      assert.equal(state.automaticPrivateExport ?? false, saved === nativeFast);
      assert.equal(
        state.generation?.status ?? null,
        saved === nativeFast ? "queued" : null,
      );
      await assert.rejects(
        pool.query(
          "UPDATE workflow_runs SET theme=jsonb_set(theme,'{accent}',to_jsonb('#654321'::text)) WHERE revision_id=$1",
          [saved.revisionId],
        ),
        { code: "23514" },
      );
      await assert.rejects(
        pool.query(
          "UPDATE revisions SET brief=jsonb_set(brief,'{themeId}',to_jsonb('changed'::text)) WHERE id=$1",
          [saved.revisionId],
        ),
        { code: "23514" },
      );
      await assert.rejects(
        pool.query(
          "DELETE FROM creator_native_project_themes WHERE project_id=$1",
          [saved.projectId],
        ),
        { code: "23514" },
      );
    }
    await call("revisions/" + nativeManual.revisionId + "/jobs", 202, {
      kind: "generate-storyboard",
    });
    const jobs = await pool.query<{
      input: {
        automaticPrivateExport?: boolean;
        generationSelection?: { provider: string };
      };
      status: string;
    }>("SELECT input,status FROM jobs WHERE project_id=$1", [
      nativeFast.projectId,
    ]);
    assert.equal(jobs.rows.length, 1);
    assert.equal(jobs.rows[0]!.status, "queued");
    assert.equal(jobs.rows[0]!.input.automaticPrivateExport, true);
    assert.equal(jobs.rows[0]!.input.generationSelection?.provider, "ollama");
    assert.deepEqual(
      new Set(ids(await call("creator-channels/systems/projects", 200))),
      new Set([grouped.projectId, nativeManual.projectId]),
    );
    assert.deepEqual(
      new Set(ids(await call("creator-standalone-projects", 200))),
      new Set([created.projectId, nativeFast.projectId]),
    );
    assert.deepEqual(
      (
        await pool.query(
          "SELECT (SELECT count(*)::int FROM projects) AS projects,(SELECT count(*)::int FROM jobs) AS jobs",
        )
      ).rows,
      [{ projects: 4, jobs: 2 }],
    );
    // Real PostgreSQL regression: migration 025 only permits binding a
    // pristine native draft. Use the complete authored package, not a fake
    // generation completion or a mock repository. No Worker is started.
    const authoredTheme = StoredNativeThemeV1Schema.parse(
      await call("creator-native-themes", 201, {
        preset: {
          schemaVersion: 1,
          nativeWorkflow: 1,
          revision: 1,
          theme: {
            ...themeInput,
            id: authoredFilm.reference.presetId,
            name: "Authored documentary test",
          },
        },
      }),
    );
    const authoredRef = {
      presetId: authoredTheme.preset.theme.id,
      presetVersion: 1,
      sha256: authoredTheme.sha256,
    };
    await call("creator-channels", 201, {
      channel: {
        schemaVersion: 1,
        id: authoredFilm.channelId,
        name: "Authored documentary test channel",
        themes: [authoredRef],
        defaultPresetId: authoredRef.presetId,
      },
    });
    const importRequest = CreateNativeVideoRequestSchema.parse({
      ...authoredFilm,
      reference: authoredRef,
    });
    const imported = CreateNativeVideoResponseSchema.parse(
      await call("creator-native-videos", 201, importRequest),
    );
    const revisionPath = "revisions/" + imported.revisionId;
    const draftState = RevisionDetailResponseSchema.parse(
      await call(revisionPath, 200),
    );
    assert.equal(draftState.revision.status, "draft");
    assert.equal(draftState.authoredStoryboard, true);
    assert.deepEqual(
      draftState.revision.storyboard,
      importRequest.authoredStoryboard,
    );
    assert.deepEqual(draftState.revision.brief, importRequest.brief);
    assert.equal(
      draftState.provenance.promptVersion,
      AUTHORED_TECHNICAL_STORYBOARD_VERSION,
    );
    assert.equal(draftState.generation, null);
    assert.equal(draftState.media, null);
    assert.deepEqual(
      ids(
        await call(
          "creator-channels/" + authoredFilm.channelId + "/projects",
          200,
        ),
      ),
      [imported.projectId],
    );
    assert.equal(
      (
        await pool.query("SELECT 1 FROM jobs WHERE project_id=$1", [
          imported.projectId,
        ])
      ).rowCount,
      0,
    );
    await call(revisionPath + "/jobs", 409, { kind: "prepare-media" });
    const edited = RevisionDetailResponseSchema.parse(
      await (async () => {
        await call(
          revisionPath,
          200,
          {
            expectedVersion: draftState.editVersion,
            storyboard: importRequest.authoredStoryboard,
          },
          "PATCH",
        );
        return call(revisionPath, 200);
      })(),
    );
    assert.equal(edited.authoredStoryboard, true);
    assert.ok(edited.editVersion > draftState.editVersion);
    await call(revisionPath + "/approve", 200, {
      expectedVersion: edited.editVersion,
    });
    const approved = RevisionDetailResponseSchema.parse(
      await call(revisionPath, 200),
    );
    assert.equal(approved.revision.status, "approved");
    assert.deepEqual(
      approved.revision.storyboard,
      importRequest.authoredStoryboard,
    );
    assert.equal(approved.generation, null);
    await call(revisionPath + "/jobs", 202, {
      kind: "prepare-media",
      narrationSettings: { voiceId: "af_sarah", speed: 1 },
    });
    const importedJobs = await pool.query(
      "SELECT kind,status FROM jobs WHERE project_id=$1",
      [imported.projectId],
    );
    assert.deepEqual(importedJobs.rows, [
      { kind: "prepare-media", status: "queued" },
    ]);
    // Portability API/queue fixtures, not completed films: two themes,
    // a grouped portrait Short and a standalone intermediate-duration video.
    const portableTheme = StoredNativeThemeV1Schema.parse(
      await call("creator-native-themes", 201, {
        preset: {
          schemaVersion: 1, nativeWorkflow: 1, revision: 1,
          theme: {...themeInput,id:"portable-human-test",name:"Portable human test",accent:"#785634"},
        },
      }),
    );
    const portableRef = {
      presetId:portableTheme.preset.theme.id,presetVersion:1,sha256:portableTheme.sha256,
    };
    await call("creator-channels", 201, {
      channel: {schemaVersion:1,id:"portable-human-channel",name:"Portable human channel",
        themes:[portableRef],defaultPresetId:portableRef.presetId},
    });
    const michaelTest = process.env.FP060_TEST_MICHAEL === "1";
    const qwenTest = process.env.FP060_TEST_QWEN === "1";
    assert.ok(!(michaelTest && qwenTest), "Select one authored narration fixture");
    const voiceTest = michaelTest || qwenTest;
    const voiceProfile = qwenTest ? QWEN_AUTHORED_PACING_PROFILE_ID : MICHAEL_AUTHORED_PACING_PROFILE_ID;
    const voiceMarker = qwenTest ? QWEN_AUTHORED_STORYBOARD_VERSION : MICHAEL_AUTHORED_STORYBOARD_VERSION;
    const voice = qwenTest ? "sina_clone_v1" : "am_michael";
    const voiceFlag = qwenTest ? "FRAMEPILOT_ENABLE_QWEN_NARRATION" : "FRAMEPILOT_ENABLE_MICHAEL_NARRATION";
    const newIds: string[] = [];
    for (const portrait of [true,false]) {
      const seconds = portrait ? 60 : 600;
      const ref = portrait ? portableRef : authoredRef;
      const format = portrait ? {width:1080,height:1920,fps:30} : {width:1920,height:1080,fps:30};
      const scenes = Array.from({length:seconds/30}, (_,i) => ({
        id:"portable-"+i, estimatedDurationSec:30,
        ...(i%2 === 0 ? {
          type:"typography",
          narration:portrait ? "A habit becomes easier when the next action is obvious." : "Work can accumulate while a service is busy.",
          props:{headline:portrait ? "Make the next action obvious" : "Work can accumulate",animation:"fade-up"},
        } : {
          type:"line-chart",
          narration:portrait ? "These illustrative values represent three practice sessions." : "These illustrative values represent work waiting over three intervals.",
          props:{title:"Illustrative example",xLabel:"Interval",yLabel:"Illustrative count",
            values:[2,3,4],labels:["A","B","C"],provenance:"illustrative",animation:"draw-line"},
        }),
      }));
      const portable = CreateNativeVideoRequestSchema.parse({
        title:portrait ? "Practice habits fixture" : "Workload fixture",
        reference:ref,
        ...(portrait ? {channelId:"portable-human-channel"} : {}),
        brief:{...importRequest.brief,topic:portrait ? "Practice habits" : "Network architecture",
          targetDurationSec:seconds,themeId:ref.presetId,format,
          documentaryVisualPolicy:AUTHORED_NATIVE_VISUAL_POLICY},
        authoredStoryboard:{...importRequest.authoredStoryboard!,themeId:ref.presetId,format,scenes},
        ...(voiceTest ? {authoredPacingProfileId:voiceProfile} : {}),
      });
      await call("projects",400,{title:portable.title,brief:portable.brief,
        theme:portrait ? portableTheme.preset.theme : authoredTheme.preset.theme});
      await call("creator-native-videos",400,{...portable,authoredStoryboard:undefined});
      await call("creator-native-videos",409,{...portable,reference:{...ref,sha256:"0".repeat(64)}});
      if (portrait) {
        await call("creator-native-videos",409,{...portable,channelId:authoredFilm.channelId});
        await call("creator-native-videos",409,{
          ...portable,channelId:undefined,reference:nativeRef,
          brief:{...portable.brief,themeId:nativeRef.presetId},
          authoredStoryboard:{...portable.authoredStoryboard!,themeId:nativeRef.presetId},
        });
      }
      if (voiceTest) {
        process.env[voiceFlag] = "0";
        await call("creator-native-videos",409,portable);
        process.env[voiceFlag] = "1";
      }
      const saved = CreateNativeVideoResponseSchema.parse(await call("creator-native-videos",201,portable));
      newIds.push(saved.projectId);
      const path = "revisions/"+saved.revisionId;
      const draft = RevisionDetailResponseSchema.parse(await call(path,200));
      assert.equal(draft.authoredStoryboard,true);
      if (voiceTest) {
        assert.equal(draft.authoredPacingProfileId,voiceProfile);
        assert.equal(draft.provenance.promptVersion,voiceMarker);
        assert.deepEqual(draft.narrationSettings,{voiceId:voice,speed:1});
      }
      assert.equal(draft.revision.status,"draft");
      assert.deepEqual(draft.revision.brief,portable.brief);
      assert.deepEqual(draft.revision.storyboard,portable.authoredStoryboard);
      assert.equal(draft.generation,null);
      assert.equal(draft.media,null);
      assert.deepEqual(saved.binding,portrait ? portableTheme : authoredTheme);
      await call(path+"/jobs",409,{kind:"generate-storyboard"});
      await call(path+"/jobs",409,{kind:"prepare-media"});
      await call(path,200,{expectedVersion:draft.editVersion,storyboard:portable.authoredStoryboard},"PATCH");
      const editedPortable = RevisionDetailResponseSchema.parse(await call(path,200));
      assert.ok(editedPortable.editVersion>draft.editVersion);
      await call(path+"/approve",200,{expectedVersion:editedPortable.editVersion});
      const approvedPortable = RevisionDetailResponseSchema.parse(await call(path,200));
      assert.equal(approvedPortable.revision.status,"approved");
      assert.deepEqual(approvedPortable.revision.storyboard,portable.authoredStoryboard);
      await call(path+"/jobs",409,{kind:"prepare-media",narrationSettings:{voiceId:"af_sarah",speed:1.1}});
      if (voiceTest) {
        await call(path+"/jobs",409,{kind:"prepare-media",narrationSettings:{voiceId:"af_sarah",speed:1}});
        process.env[voiceFlag] = "0";
        await call(path+"/jobs",409,{kind:"prepare-media"});
        process.env[voiceFlag] = "1";
      }
      await call(path+"/jobs",202,{kind:"prepare-media",...(voiceTest ? {} : {narrationSettings:{voiceId:"af_sarah",speed:1}})});
      if (voiceTest) {
        const queued = await pool.query("SELECT input FROM jobs WHERE project_id=$1",[saved.projectId]);
        assert.deepEqual(queued.rows[0].input.narrationSettings,{voiceId:voice,speed:1});
      }
      assert.deepEqual((await pool.query("SELECT kind,status FROM jobs WHERE project_id=$1",[saved.projectId])).rows,
        [{kind:"prepare-media",status:"queued"}]);
      const library = portrait ? "creator-channels/portable-human-channel/projects" : "creator-standalone-projects";
      assert.ok(ids(await call(library,200)).includes(saved.projectId));
    }
    assert.equal(new Set(newIds).size,2);
    assert.deepEqual((await pool.query(
      "SELECT (SELECT count(*)::int FROM projects) AS projects,(SELECT count(*)::int FROM jobs) AS jobs"
    )).rows,[{projects:7,jobs:5}]);
    process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW = "0";
    await call("creator-channels/systems", 404);
    await call("creator-native-themes", 404);
    await call("creator-standalone-projects", 404);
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
        creatorChannelCrud: true,
        groupedAndStandaloneLibraries: true,
        staleMembershipRejected: true,
        creatorFeatureFlag: true,
        nativeThemeIdentity: true,
        nativeFastAndManualQueue: true,
        nativeThemeDriftRejected: true,
        exactBrandPresentation: true,
        historicalBrandSourceAfterAppend: true,
        invalidBrandPresentationRejected: true,
        authoredNativeImport: true,
        authoredEditApproveAndMediaQueue: true,
        authoredNativePortability: {portraitChannelSeconds:60,landscapeStandaloneSeconds:600,distinctThemes:true,
          exactBindings:true,directCreationRejected:true,generationRejected:true,invalidVoiceRejected:true},
        michaelAuthoredProfile: michaelTest,
        qwenAuthoredProfile: qwenTest,
        projects: 7,
        jobs: 5,
        workerStarted: false,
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
