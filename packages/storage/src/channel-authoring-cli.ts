import assert from "node:assert/strict";
import {
  nextNarrationPreference,
  preferredAuthoredNarration,
} from "./authored-narration-preference.ts";
import composedReview from "./composed-artwork-review.json" with { type: "json" };
import {
  buildAuthoringSelection,
  retainedPresentationQualification,
  historicalIntegratedQualification,
} from "./channel-authoring-metadata.ts";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
import {
  ChannelEditorialStyleV1Schema,
  StoredCreatorChannelV1Schema,
  editorialStyleMatchesChannel,
  IdSchema,
  DIAGRAM_OBJECT_KINDS,
  ILLUSTRATED_ASSET_KINDS_V1,
  ILLUSTRATED_LAYOUTS_V1,
  FIGURE_ACTIONS,
  channelEditorialAssets,
  channelEditorialWorlds,
  cinematicBackdrops,
  CinematicCastSchema,
  ArchitectureArtworkBindingSchema,
  getAuthoredStoryboardJsonSchema,
  BUNDLED_ARTWORK_V1,
  CONTEXTUAL_ARTWORK_V1,
  ACTOR_ARTWORK_ROLES,
  ACTOR_ARTWORK_TREATMENTS,
  NarrationSettingsSchema,
  AuthoredPacingProfileIdSchema,
  DEFAULT_NARRATION_SETTINGS,
  VISUAL_SOURCE_IDS,
} from "@framepilot/schemas";
import { createPool } from "./database.ts";
import { artifactHash } from "./cache.ts";
import { decodeBrandPresetRow, type PresetRow } from "./brand-presets.ts";
import {
  decodeNativeThemeRow,
  assertNativeBrandPresentation,
} from "./creator-native-themes.ts";
import { decodeChannelProfileRow } from "./channel-profiles.ts";
import {
  ChannelEditorialStyleRepository,
  readEditorialStyle,
} from "./channel-editorial-styles.ts";

const root = findWorkspaceRoot();
const run = (cmd: string, args: string[]) =>
  execFileSync(cmd, args, {
    cwd: root,
    encoding: "utf8",
    timeout: 180_000,
    maxBuffer: 32 * 1024 * 1024,
  }).trim();

function localPool() {
  const value = loadRuntimeConfig().databaseUrl;
  if (!value) throw Error("DATABASE_URL missing.");
  const url = new URL(value);
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/framepilot" ||
    url.search ||
    url.hash
  )
    throw Error("Expected local FramePilot database.");
  return createPool(value);
}

async function exportContext(channelId: string, bootstrap = false) {
  const pool = localPool();
  const client = await pool.connect();
  let snapshot;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const ledger = (
      await client.query<{ version: number; sha256: string }>(
        "SELECT version,sha256 FROM framepilot_migrations ORDER BY version",
      )
    ).rows;
    assert.ok(
      ledger.some((row) => row.version === 25),
      "Native channel schema unavailable.",
    );
    const row = (
      await client.query<{
        id: string;
        name: string;
        default_preset_id: string;
        edit_version: number;
      }>(
        "SELECT id,name,default_preset_id,edit_version FROM creator_channels WHERE id=$1",
        [channelId],
      )
    ).rows[0];
    if (bootstrap && row)
      throw Error("Channel already exists. Use export instead.");
    if (!bootstrap && !row)
      throw Error(
        "Channel not found. Use its saved ID or bootstrap for a new channel.",
      );
    const rows = bootstrap
      ? (
          await client.query<PresetRow>(
            `SELECT DISTINCT ON (preset_id) preset_id,version,preset,sha256,created_at
       FROM brand_preset_versions ORDER BY preset_id,version DESC LIMIT 1001`,
          )
        ).rows
      : (
          await client.query<PresetRow>(
            `SELECT p.preset_id,p.version,p.preset,p.sha256,p.created_at
       FROM creator_channel_themes t JOIN brand_preset_versions p
       ON p.preset_id=t.preset_id AND p.version=t.version AND p.sha256=t.sha256
       WHERE t.channel_id=$1 ORDER BY t.position`,
            [channelId],
          )
        ).rows;
    const themes = rows.map((r) => ({
      presetId: r.preset_id,
      presetVersion: r.version,
      sha256: r.sha256,
    }));
    const count = (
      await client.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM creator_channel_themes WHERE channel_id=$1",
        [channelId],
      )
    ).rows[0]!.count;
    if (!bootstrap)
      assert.equal(themes.length, count, "Channel theme digest mismatch.");
    assert.ok(
      !bootstrap || rows.length <= 1000,
      "Preset inventory exceeds bootstrap limit; select a bounded roster first.",
    );
    const channel = row
      ? StoredCreatorChannelV1Schema.parse({
          channel: {
            schemaVersion: 1,
            id: row.id,
            name: row.name,
            defaultPresetId: row.default_preset_id,
            themes,
          },
          editVersion: row.edit_version,
        })
      : null;
    const presets = [];
    for (const presetRow of rows) {
      const value = presetRow.preset;
      if (typeof value !== "object" || value === null)
        throw Error("Invalid preset.");
      if ("nativeWorkflow" in value) {
        const saved = decodeNativeThemeRow(presetRow);
        await assertNativeBrandPresentation(client, saved.preset.theme);
        const source = saved.preset.theme.brandPresentation?.source;
        const legacy = source
          ? (
              await client.query<PresetRow>(
                "SELECT preset_id,version,preset,sha256,created_at FROM brand_preset_versions WHERE preset_id=$1 AND version=$2",
                [source.presetId, source.presetVersion],
              )
            ).rows[0]
          : undefined;
        presets.push({
          kind: "native",
          ...saved,
          brandSource: legacy ? decodeBrandPresetRow(legacy) : null,
        });
      } else if ("channel" in value) {
        presets.push({
          kind: "channel-profile",
          ...decodeChannelProfileRow(presetRow),
        });
      } else {
        presets.push({ kind: "brand", ...decodeBrandPresetRow(presetRow) });
      }
    }
    const hasStyle = ledger.some((r) => r.version === 26);
    const editorial =
      hasStyle && channel
        ? await readEditorialStyle(client, channelId)
        : undefined;
    const status = !channel
      ? "new-channel"
      : !hasStyle
        ? "migration-pending"
        : !editorial
          ? "missing"
          : !editorialStyleMatchesChannel(editorial.style, channel)
            ? "stale"
            : editorial.style.reviewStatus === "approved"
              ? "approved"
              : "draft";
    const projects = (
      await client.query(
        `SELECT p.id,p.title,r.id AS "latestApprovedRevisionId",r.revision_number AS "revisionNumber",
        r.brief, r.storyboard->>'title' AS "storyboardTitle",
        (SELECT coalesce(jsonb_agg(jsonb_build_object('id',s->>'id','type',s->>'type','title',s->'props'->>'title',
          'treatment',s->'conceptualDetail'->>'kind',
          'presentation',s->'conceptualDetail'->>'presentation',
          'direction',s->'conceptualDetail'->>'direction',
          'actorArtwork',s->'actorArtwork',
          'plannedDurationSec',s->'estimatedDurationSec') ORDER BY ord),'[]'::jsonb)
          FROM jsonb_array_elements(coalesce(r.storyboard->'scenes','[]'::jsonb)) WITH ORDINALITY AS scene(s,ord)) AS scenes
       FROM creator_channel_projects m JOIN projects p ON p.id=m.project_id
       LEFT JOIN LATERAL (SELECT id,revision_number,brief,storyboard FROM revisions
         WHERE project_id=p.id AND status='approved' ORDER BY revision_number DESC LIMIT 1) r ON true
       WHERE m.channel_id=$1 ${ledger.some((r) => r.version === 27) ? "AND NOT EXISTS (SELECT 1 FROM project_trash t WHERE t.project_id=p.id)" : ""} ORDER BY p.updated_at DESC,p.id LIMIT 30`,
        [channelId],
      )
    ).rows;
    // Metadata only; uploaded/generated media is not a reusable approved
    // character or artwork merely because an asset exists in storage.
    const imageInventory = (
      await client.query(
        "SELECT id,sha256,metadata->>'mimeType' AS \"mimeType\",metadata->'provenance' AS provenance FROM assets WHERE kind='image' ORDER BY id LIMIT 10001",
      )
    ).rows;
    const existingChannelIds = bootstrap
      ? (
          await client.query<{ id: string; name: string }>(
            "SELECT id,name FROM creator_channels ORDER BY id LIMIT 1001",
          )
        ).rows
      : [];
    assert.ok(
      existingChannelIds.length <= 1000,
      "Channel inventory exceeds bootstrap limit.",
    );
    snapshot = {
      channel,
      presets,
      editorialStyle: editorial ?? null,
      editorialStyleStatus: status,
      preferredAuthoredNarration: preferredAuthoredNarration(
        editorial?.style,
        status,
      ),
      contextMode: bootstrap ? "bootstrap" : "existing-channel",
      proposedChannelId: bootstrap ? channelId : null,
      presetScope: bootstrap
        ? "latest-version-of-each-existing-preset"
        : "exact-channel-roster",
      existingChannelIds,
      editorialStyleSchemaInstalled: hasStyle,
      ledger,
      recentProjects: projects,
      recentProjectsLimit: 30,
      registeredImageInventory: imageInventory.slice(0, 10000),
      registeredImageInventoryTruncated: imageInventory.length > 10000,
    };
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
  const gitHead = run("git", ["rev-parse", "HEAD"]);
  assert.equal(
    run("git", ["status", "--porcelain"]),
    "",
    "Commit source changes before exporting context.",
  );
  const activeImages: Record<string, unknown> = {};
  for (const service of ["studio", "worker"]) {
    try {
      const info = run("docker", [
        "inspect",
        "--format",
        '{{json .Config.Image}} {{json .Image}} {{json .State.Running}} {{json (index .Config.Labels "org.opencontainers.image.revision")}}',
        "framepilot-" + service + "-1",
      ]);
      const [tag, id, running, source] = info
        .split(" ")
        .map((item) => JSON.parse(item));
      activeImages[service] = { tag, id, running, sourceRevision: source };
    } catch {
      activeImages[service] = null;
    }
  }
  const artwork = JSON.parse(
    run("python3", ["-B", "scripts/framepilot-authoring-artwork-inventory.py"]),
  );
  const selection = buildAuthoringSelection(artwork);
  // Keep the full source inventory for provenance, but put the executable
  // role/family shortlist up front. It is not artwork rights approval.
  artwork.authoredSelection = selection;
  const schema = getAuthoredStoryboardJsonSchema();
  let qualifiedAncestor = false;
  try {
    run("git", [
      "merge-base",
      "--is-ancestor",
      retainedPresentationQualification.sourceRevision,
      gitHead,
    ]);
    qualifiedAncestor = true;
  } catch {
    // A disconnected or older checkout cannot inherit this receipt.
  }
  const authoringGuidance = [];
  if (!bootstrap) {
    for (const name of [
      "video-package.md",
      "style/visual-authoring-standard.md",
    ]) {
      const path = "content/" + channelId + "/" + name;
      try {
        const content = run("git", ["show", gitHead + ":" + path]);
        authoringGuidance.push({
          path,
          content,
          sha256: artifactHash(content),
        });
      } catch {
        // Other channels may not yet have a committed supplemental guide.
      }
    }
  }
  const capabilities = {
    note: "Source vocabulary, not a guarantee of deployed or workflow eligibility. Verify the exact selected brief, schema and runtime.",
    visualSources: VISUAL_SOURCE_IDS,
    authoredArtworkV2: {
      ...composedReview,
      historicalEditorialReview: composedReview,
      historicalIntegratedEngineeringQualification:
        historicalIntegratedQualification,
      retainedEngineeringQualification: {
        ...retainedPresentationQualification,
        sourceIsAncestorOfExport: qualifiedAncestor,
        note: "Retained engineering evidence only; descendants require scoped regression verification. Does not remove editorial HOLD or establish native process identity.",
      },
      selectionSummary: selection.summary,
      guidance:
        "Use the wire schema and source contracts, not historical style capability descriptions, for executable options. Retain the approved channel creative identity. Use current authoring guidance and the role/family shortlist.",
      catalog: BUNDLED_ARTWORK_V1,
      contextualCatalog: CONTEXTUAL_ARTWORK_V1,
      contextualGuidance:
        "Original technical illustrations require actor artwork version 2. Prefer when the subject fits; preserve state in measured overlays, not baked-in art.",
      roles: ACTOR_ARTWORK_ROLES,
      treatments: ACTOR_ARTWORK_TREATMENTS,
      minimumComposedSceneFraction: 1 / 3,
      legacySketchesAllowed: false,
      oneStylePerScene: true,
      recommendedActorArtworkVersion: 2,
      flowTokenIntroduction:
        "Optional introducedInPhase: one-based existing measured phase; omit for initial inventory.",
    },
    authoredArtworkV1: {
      policy: "authored-native-artwork-v1",
      status:
        "historical only; failed Mac editorial still review; do not author new videos",
      catalog: BUNDLED_ARTWORK_V1,
      minimumSceneFraction: 1 / 3,
      legacySketchesAllowed: false,
    },
    diagramKinds: DIAGRAM_OBJECT_KINDS,
    architectureAssetIds:
      ArchitectureArtworkBindingSchema.shape.nodes.element.shape.assetId
        .options,
    illustratedAssetKinds: ILLUSTRATED_ASSET_KINDS_V1,
    illustratedLayouts: ILLUSTRATED_LAYOUTS_V1,
    figureActions: FIGURE_ACTIONS,
    editorialAssets: channelEditorialAssets,
    editorialWorlds: channelEditorialWorlds,
    backdrops: cinematicBackdrops,
    cast: CinematicCastSchema.options,
    narrationVoices: NarrationSettingsSchema.shape.voiceId.options.filter(
      (v) => v !== "am_michael" && v !== "sina_clone_v1",
    ),
    authoredNarrationProfiles: {
      legacyDefault: "kokoro-af-sarah-en-us-1.0-fp059-v1",
      qwen: {
        id: "qwen-sina-clone-en-us-1.0-authored-v1",
        voiceId: "sina_clone_v1",
        speed: 1,
        language: "en-us",
        runtimeOptIn: "FRAMEPILOT_ENABLE_QWEN_NARRATION=1",
        status:
          "Owner-approved actual Systems of Tomorrow long-form production; native and API qualification passed. Verify current runtime; actual Shorts qualification remains separate.",
        benchmarkWpm: (687 * 60) / 312.68004166666674,
        selection:
          "explicit authoredPacingProfileId on a new complete ordinary native storyboard; never change previously imported revisions",
      },
      michael: {
        id: "kokoro-am-michael-en-us-1.0-authored-v1",
        voiceId: "am_michael",
        speed: 1,
        language: "en-us",
        runtimeOptIn: "FRAMEPILOT_ENABLE_MICHAEL_NARRATION=1",
        status:
          "versioned source candidate; native and editorial qualification required",
        trainingWpm: 126.99885006129838,
        holdoutWpm: (158 * 60) / 82.574,
        realShortPacingEvidence: {
          words: 111,
          measuredAudioSeconds: 47.997,
          renderedSeconds: 49.266666666666666,
          plannedSeconds: 60,
          note: "One actual six-scene Short; not a new qualified universal rate. For similar scripts, approximately 135 words is a provisional 60-second planning estimate; measure speech before final render. Never change voice speed, add empty padding or alter the immutable calibration profile to force the target.",
        },
        selection:
          "explicit authoredPacingProfileId on a new complete ordinary native storyboard, channel or standalone; never change previously imported revisions",
      },
    },
    defaultNarration: DEFAULT_NARRATION_SETTINGS,
    currentAuthoredImport:
      "Source-only authored-native-video-v1: 5–1200s English, exact ordinary native theme, channel or standalone, portrait or landscape, complete mixed storyboard, omitted profile retains legacy calibrated Kokoro af_sarah speed 1; new channel packages explicitly bind the current approved preferredAuthoredNarration profile. Michael and Qwen require verified runtime opt-in. Same per-scene eligibility as authored documentary v2; source and isolated native API qualified at 1ab38905; browser, deployed runtime and actual cross-channel production pending. No special cartoon or brand presentation, AI scene proposals or automatic generation. Verify deployed revision before use.",
    authoredMotionV1: ["highlight", "packet"],
    authoredMotionV2: [
      "highlight",
      "packet",
      "enter",
      "exit",
      "pulse",
      "reject",
      "state",
      "move",
      "draw",
      "probe",
    ],
    productionLine: {
      audioMastering:
        "Adapter qualified at f1ee7b3f, not deployed: narration-master-v1 for final native standard/modular worker exports: measured -16 LUFS ±1, peak ≤ -1 dBTP, 48 kHz and original channel count. No per-video mastering flags; verify actual deployment and export receipt. Actual retained clip measured -16.02 LUFS, -1.98 dBTP with unchanged picture and exact timeline. Standard native worker lifecycle qualified at c317375c on actual retained speech: -16.02 LUFS, -1.98 dBTP, atomic export and artifact rejection passed. Modular native worker qualified at af984495 on a short synthetic 64-scene/eight-episode fixture: -16.01 LUFS, exact 982 frames and tamper rejection passed. Release qualification pending; existing completed exports and brand exports unchanged.",
      contract: "docs/production-line.md",
      authoredDocumentaryV2:
        "Source-only authored-technical-documentary-v2: 900–1200s English ordinary-theme native import with complete storyboard, explicit standard-artwork diagrams and authored motion/structured mechanism, existing line/bar charts with labels and provenance, typography, comparison, whiteboard and takeaways. No generative storyboard or scene proposals. Source qualified at cb207e81; deployment pending. Do not use until deployed.",
      editorialPresentation:
        "Design each shot around the spoken cause and effect: show the contextual subject in the opening, use a visible result as the closing payoff, keep labels and decorative copy minimal, and reserve an explicit narrated reading beat for the complete code before moving on. Choose only supported role-eligible art; an absent contextual subject is an authoring or artwork-library gap, not permission to invent a visual. Verify final captions, code and motion at phone width. New authored composed-diagram caption preparation may join short sentence tails only if measured phase windows remain identical; raw evidence is preserved. Source candidate, not runtime or editorial approval.",
      routineProduction:
        "Data-only seven-file authored package, ordinary Studio lifecycle. No per-video renderer or build.",
      portabilityGate: "bash scripts/qualify-production-line.sh",
      comparisonV2:
        "Source-qualified at dbf1eb0c, not deployed: comparison-v2: existing caption-bound comparison renderer plus full-width inert code (up to six lines), record tables (2–3 columns, up to four rows, explicit provenance), and up to three descriptive metric definitions. No execution, verified source claims, live data or numerical readings. Combined actual visual technical review passed; editorial and deployment approval pending.",
      foregroundCompositionV1:
        "Optional framing:'foreground-v1' on guided flow-v2 or comparison-v2 integrated-v1, with exact actor artwork v2. Uses open, larger semantic subjects, protected actor/inventory lanes, and adjacent code/statement geometry. Preserves measured phases, token conservation, routes, focus, captions and historical defaults. For new shots prefer motion:'action-only-v1' on flow-v2, state-sequence-v1 and comparison-v2 (static framing and art scale, semantic action retained); use null adaptive camera groups. Only use a camera move when an otherwise unreadable specific action needs it. Match visual families to the topic; do not repeat fixture sequences. No arbitrary coordinates or invented animation. Source candidate; verify actual runtime and phone-size review.",
      integratedOpenFocusV1:
        "Optional framing:'open-focus-v1' on comparison-v2 integrated-v1 only. Removes actor cards, uses bounded measured artwork emphasis on the declared focus actor and compact stable code/statement geometry. Existing directed transfer and code highlight contract unchanged; code never executed. Verify runtime and playback.",
      adaptiveMechanismCompositionV1:
        "Optional mechanism.composition {version:1,layout:'adaptive-open',focus:[actorId or null per spoken phase],camera:[one or two distinct actor IDs or null per spoken phase]}. Stable orientation-aware actor slots, bounded measured focus and camera transform fitted to the entire mechanism; title, note and captions stay fixed. No free camera coordinates, cropping, invented motion or universal camera support. Continuations preserve layout. Verify runtime and playback.",
      openMechanismCompositionV1:
        "Optional mechanism.composition {version:1,layout:'open',focus:[actorId or null per spoken phase]}. Removes enclosing actor panels, enlarges pinned artwork and applies bounded transient artwork focus inside stable slots; continued scenes preserve layout. No arbitrary camera or inferred action. Verify active runtime and actual playback.",
      connectedMechanismV1:
        "Optional mechanism {version:1,links,occupancy} on state-sequence-v1 mechanism-board-v1 with pinned artwork v2. Two or three ordered actors, exactly adjacent directed links, per-step mode idle/pass/blocked/trial and packets 0–3 (idle 0, trial at most 1); optional explicit illustrative occupancy capacity 1–6, per-step used counts. Continued boards require exact openingMode/openingUsed matching preceding final values. No runtime execution, arbitrary coordinates or invented quantitative claims. Verify active runtime and actual authored playback.",
      integratedV1:
        "Opt-in comparison-v2 presentation integrated-v1: exactly two pinned artwork v2 actors and one directed edge, one code or statement panel per phase, focus.actorId explicitly identifies an actor and optional focus.transfer {from,to} must match the declared edge and reach that actor. Current measured phase controls focus, code highlights and illustrative transfer; no invented execution, arbitrary placement or timestamps. See retainedEngineeringQualification for fixture evidence; actual runtime and real authored acceptance remain separate.",
      instructionalV1:
        "Opt-in comparison-v2 presentation instructional-v1: one caption-bound statement or code panel per phase, pinned artwork v2, short printable ASCII code lines (34 chars, up to 6), basic SQL/Python/JS/TS/pseudocode lexical styling, authored line highlights and progressive phase content. Display only. See retainedEngineeringQualification for fixture evidence; actual runtime and real authored acceptance remain separate.",
      layeredActorStatesV1:
        "Opt-in state-sequence-v1 presentation layered-actors-v1; pinned actor artwork v2, stable illustrated actors, only current and actually changed prior states, reached step labels. See retainedEngineeringQualification for fixture evidence; actual runtime and real authored acceptance remain separate.",
      guidedDirectionV1:
        "Opt-in direction guided-v1 on flow-v2 or mechanism-board-v1 with pinned artwork v2. Flow reveals actors on authored participation; optional initialActorIds lists distinct existing actors already present at scene entry (use it for explanatory opening holds; never introduce a token early to reveal an actor). Every actor must be initially visible or participate in a token/transfer. Omission preserves historical reveal. Guided flow widens routing corridors and safely reframes the entire stage; boards pulse changed actors in persistent slots. Continued boards must use identical direction. No arbitrary camera coordinates or unspoken events. See retainedEngineeringQualification for fixture evidence; actual runtime and real authored acceptance remain separate.",
      mechanismBoardV1:
        "Opt-in state-sequence-v1 presentation mechanism-board-v1: pinned artwork v2, large actors in stable slots, reached state only, change emphasis. Optional continuity: previousSceneId and ordered opening [{nodeId,cell:{text,tone}}] exactly match the immediately preceding mechanism board final cells, identity, artwork and relationships. See retainedEngineeringQualification for fixture evidence; actual runtime and real authored acceptance remain separate.",
      unitStackV1:
        "Opt-in comparison-v2 full-width unit-stack-v1 in every phase. One to three stable ordered rows, integer counts 0–16, invariant authored unit/title/provenance; exact spoken phrases introduce counts. Illustrative examples or explicit creator-provided source; no inferred metrics. See retainedEngineeringQualification for fixture evidence; actual runtime and real authored acceptance remain separate.",
      flowV2:
        "Source-qualified at e4e26ab3, not deployed: flow-v2: same finite tokens and exact measured phases; nonadjacent declared routes, up to two disjoint presentation-only groups and two or three simultaneous transfers. Existing obstacle-aware layout; original graph and artwork preserved. No new execution semantics. Combined actual visual technical review passed; editorial and deployment approval pending.",
      flowV1:
        "Source-qualified at d7029e5f, not deployed: generic flow-v1: 2–4 ordered flat graph actors, 1–6 uniquely identified illustrative tokens, 2–6 exact spoken transfer/hold phases, adjacent directed edges and measured windows. No measured workload, queue capacity or delivery semantics. Combined actual visual technical review passed; editorial and deployment approval pending.",
      comparisonV1:
        "Source-qualified at 8e8a19b4, not deployed: generic comparison-v1: 2–4 measured spoken phases, 1–2 timeline or statement panels per phase, normalized illustrative event positions and semantic tones. Combined actual visual technical review passed; editorial and deployment approval pending.",
      stateSequenceV1:
        "Source-qualified at c7b47132, not deployed: generic state-sequence-v1: 2–4 exact spoken steps, 2–3 graph actor rows, authored summaries/cells and semantic tones. Verify actual deployed runtime and qualification. Existing review-specific treatments are compatibility evidence, not the preferred generic vocabulary.",
    },
    commitRedeliveryDetailV1:
      "Source-only illustrative ordered state lanes for a committed transaction, crash before acknowledgement, possible redelivery and duplicate handling. Exact graph and caption phrases required; no inferred outcomes or measured data. Qualification and deployment pending.",
    retryTimingDetailV1:
      "Source-only explicit illustrative retry schedule comparisons, broker/worker/dependency routes, four exact measured narration phases. No actual delay values, retry counts or guarantees. Local qualification and deployment pending.",
    queueBufferingDetailV1:
      "Source-only explicit illustrative producer/queue/consumer graph, two exact growth/catch-up anchors, canonical measured windows and original panel geometry with retained standard artwork badges. Requires local qualification and deployed runtime.",
    authoredMotionV2Scope:
      "Explicit nonconceptual authored diagrams; conceptual remains highlight-only. Source vocabulary only; check deployed revision and qualification. No queue occupancy, code/data panels or cross-scene state implied.",
    contracts: [
      "packages/schemas/src/scenes.ts",
      "packages/schemas/src/storyboard.ts",
      "packages/schemas/src/creator-native-theme.ts",
      "packages/schemas/src/authored-motion.ts",
      "packages/schemas/src/choreography.ts",
      "packages/schemas/src/diagram-objects.ts",
      "packages/schemas/src/illustrated-composition.ts",
      "packages/schemas/src/object-animations.ts",
    ],
  };
  await mkdir(resolve(root, "tmp"), { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(
    resolve(root, "tmp", "channel-authoring-" + channelId + "-"),
  );
  const write = async (name: string, data: unknown) =>
    writeFile(resolve(dir, name), JSON.stringify(data, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  await write("artwork-inventory.json", artwork);
  await write("storyboard-wire-schema.json", schema);
  await write("context.json", {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    sourceRevision: gitHead,
    activeImages,
    runtimeVerification: {
      nativeStudioAndWorker: "not verified by this CLI",
      dockerImages:
        "Inspect running and sourceRevision; stopped containers are not the active runtime.",
      note: "A source revision, health check, or Docker image tag alone does not establish native worker/Studio revision. Verify idle processes and restart from the exact clean checkout before real production.",
    },
    authoringGuidance,
    ...snapshot,
    capabilities,
    artworkSummary: artwork.summary,
    authoredArtworkSelectionSummary: selection.summary,
    hashConvention: "SHA-256 of canonical JSON for JSON file/record digests",
    files: {
      artwork: {
        name: "artwork-inventory.json",
        sha256: artifactHash(artwork),
      },
      storyboardWire: {
        name: "storyboard-wire-schema.json",
        sha256: artifactHash(schema),
      },
    },
    notes: [
      "Approved storyboards are not proof of accepted editorial style.",
      "Registered images are global metadata only, not a rights approval or supported renderer asset.",
      "The wire schema is supplementary; domain validation in source is authoritative.",
    ],
  });
  console.log(
    JSON.stringify(
      {
        directory: dir,
        channelId,
        editorialStyleStatus: snapshot.editorialStyleStatus,
        preferredAuthoredNarration: snapshot.preferredAuthoredNarration,
        files: [
          "context.json",
          "artwork-inventory.json",
          "storyboard-wire-schema.json",
        ],
        databaseModifications: false,
        newInferenceRequests: 0,
      },
      null,
      2,
    ),
  );
}

async function main() {
  const [command, arg, expected, approval, ...extra] = process.argv.slice(2);
  if (command === "prefer-narration") {
    assert.ok(
      arg &&
        expected &&
        /^[1-9][0-9]{0,9}$/.test(expected) &&
        extra.length === 1 &&
        extra[0] === "--approve",
      "Expected prefer-narration <channel-id> <expected-version> <profile-id> --approve.",
    );
    const channelId = IdSchema.parse(arg);
    const profile = AuthoredPacingProfileIdSchema.parse(approval);
    const pool = localPool();
    try {
      const ledger = await pool.query(
        "SELECT 1 FROM framepilot_migrations WHERE version=26",
      );
      assert.equal(ledger.rowCount, 1, "Migration 026 is not installed.");
      const repository = new ChannelEditorialStyleRepository(pool);
      const current = await repository.get(channelId);
      assert.ok(current, "Channel editorial style not found.");
      const successor = nextNarrationPreference(
        current.style,
        Number(expected),
        profile,
      );
      const saved = await repository.append(successor, Number(expected));
      console.log(
        JSON.stringify(
          {
            channelId,
            previousVersion: current.style.version,
            version: saved.style.version,
            sha256: saved.sha256,
            preferredAuthoredNarration: preferredAuthoredNarration(
              saved.style,
              "approved",
            ),
            newInferenceRequests: 0,
          },
          null,
          2,
        ),
      );
    } finally {
      await pool.end();
    }
    return;
  }
  if (extra.length || !arg)
    throw Error(
      "Expected export <channel-id>, bootstrap <new-channel-id>, or save <style.json> <expected-version> --approve|--draft.",
    );
  if (
    (command === "export" || command === "bootstrap") &&
    expected === undefined
  ) {
    await exportContext(IdSchema.parse(arg), command === "bootstrap");
    return;
  }
  if (
    command !== "save" ||
    !expected ||
    !/^(0|[1-9][0-9]{0,9})$/.test(expected) ||
    !["--approve", "--draft"].includes(approval ?? "")
  )
    throw Error("Expected explicit style save mode and version.");
  const style = ChannelEditorialStyleV1Schema.parse(
    JSON.parse(await readFile(resolve(arg), "utf8")),
  );
  if ((approval === "--approve") !== (style.reviewStatus === "approved"))
    throw Error("Explicit approval must match the saved style review status.");
  const pool = localPool();
  try {
    const ledger = await pool.query(
      "SELECT 1 FROM framepilot_migrations WHERE version=26",
    );
    if (ledger.rowCount !== 1)
      throw Error(
        "Migration 026 is not installed; do not bypass the migration gate.",
      );
    const saved = await new ChannelEditorialStyleRepository(pool).append(
      style,
      Number(expected),
    );
    console.log(JSON.stringify(saved, null, 2));
  } finally {
    await pool.end();
  }
}
main().catch((error: unknown) => {
  // Avoid printing credentials or raw DB connection errors.
  console.error(
    error instanceof assert.AssertionError
      ? error.message
      : "Channel authoring command failed. Check local channel identity, schema, files and expected version.",
  );
  process.exitCode = 1;
});
