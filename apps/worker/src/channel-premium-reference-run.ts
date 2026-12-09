import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  AiError,
  loadGatewayApiKey,
  reconcileMicroUsage,
  PREMIUM_GATEWAY_MODEL,
  DEEPSEEK_DIRECTOR_MODEL,
  GPT52_DIRECTOR_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT_OSS_DIRECTOR_MODEL,
  advancedDirectorModels,
  CHANNEL_EDITORIAL_DIRECTOR_VERSION,
} from "@framepilot/ai";
import { LocalAssetStore, KOKORO_ID, WHISPER_ID } from "@framepilot/media";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  ChannelNarrationBindingRepository,
  createPool,
} from "@framepilot/storage";
import { createChannelNarrationProducer } from "./channel-narration-producer.ts";
import { createChannelNarrationWorkflow } from "./channel-narration-workflow.ts";
import { runPremiumChannelReferenceBatch } from "./channel-premium-reference-batch.ts";
import { readReferenceAuthorization } from "./channel-reference-authorization.ts";
import { renderChannelEditorialScenePreview } from "./channel-editorial-video.ts";
import {
  runChannelEditorialDirector,
  recoverChannelEditorialScene,
} from "./channel-quality-director.ts";

const digest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const preparedName = "fp060-reference-preparation-ZCxqgNNU";
const preparedReportSha =
  "e3c13fdf423bec0f63d9b1812782ffa7ec856d592e4c78636f12e13f53bd5211";
const preparedDumpSha =
  "7079cd2dc4529590ce06cac30c96b0ca8dc25e983f4605f90f146f29fb7183a4";
const oldRates = {
  inputNanoUsd: 60,
  outputNanoUsd: 480,
  verifiedDate: "2026-12-09",
};
const premiumRates = {
  inputNanoUsd: 2000,
  outputNanoUsd: 10000,
  verifiedDate: "2026-12-09",
};
const sceneBudget = 1_000_000_000;

// Separately authorized, one-shot allocations for the same measured scene.
// No automatic switch from a rejected pilot to a different model.
const openAiPilots = {
  "--authorize-gpt-5-mini-pilot": {
    slug: "gpt-5-mini",
    model: GPT5_MINI_DIRECTOR_MODEL,
    budgetNanoUsd: 150_000_000,
  },
  "--authorize-gpt-oss-120b-pilot": {
    slug: "gpt-oss-120b",
    model: GPT_OSS_DIRECTOR_MODEL,
    budgetNanoUsd: 100_000_000,
  },
  "--authorize-gpt-5.2-pilot": {
    slug: "gpt-5.2",
    model: GPT52_DIRECTOR_MODEL,
    budgetNanoUsd: 750_000_000,
  },
} as const;

type Preparation = {
  status: "narration-prepared";
  results: {
    channel: string;
    scope: { projectId: string; revisionId: string };
    revisionSha256: string;
    profileSha256: string;
    frames: number;
    seconds: number;
    scenes: {
      sceneId: string;
      narrationReceiptSha256: string;
      frames: number;
      captions: number;
      audioSha256: string;
    }[];
  }[];
};

async function privateFile(path: string) {
  const stat = await lstat(path);
  assert(
    stat.isFile() && stat.nlink === 1 && (stat.mode & 0o077) === 0,
    "Private regular file required.",
  );
  assert(!process.getuid || stat.uid === process.getuid());
  return readFile(path);
}

async function preflight(root: string) {
  const tmp = await realpath(resolve(root, "tmp"));
  const prepared = join(tmp, preparedName);
  const bytes = await privateFile(join(prepared, "preparation-report.json"));
  assert.equal(digest(bytes), preparedReportSha);
  assert.equal(
    digest(await privateFile(join(prepared, "isolated-database.sql"))),
    preparedDumpSha,
  );
  const report = JSON.parse(bytes.toString("utf8")) as Preparation;
  assert.equal(report.status, "narration-prepared");
  assert.equal(report.results.length, 2);
  assert.equal(
    report.results.map(({ channel }) => channel).join(","),
    "systems-of-tomorrow,the-human-paradox",
  );
  for (const result of report.results) {
    assert.equal(result.scenes.length, 3);
    assert(result.seconds >= 60 && result.seconds <= 90);
    assert.equal(
      result.scenes.reduce((n, scene) => n + scene.frames, 0),
      result.frames,
    );
  }
  const journalPath = join(
    tmp,
    "fp060-channel-quality-benchmark-v3",
    "hosted",
    "quality-usage.jsonl",
  );
  const journal = await privateFile(journalPath);
  const raw = journal.toString("utf8");
  assert(raw.endsWith("\n"));
  const lines = raw.trimEnd().split("\n");
  assert.equal(lines.length, 12);
  const settled = reconcileMicroUsage(
    lines.slice(0, 10).join("\n") + "\n",
    oldRates,
    30_000_000,
  );
  assert.equal(settled.requests, 5);
  assert.equal(settled.estimatedNanoUsd, 1_347_180);
  const reservation = JSON.parse(lines[10]!) as {
    event: string;
    request: number;
    inputTokenAllowance: number;
    outputTokenAllowance: number;
    reservedNanoUsd: number;
  };
  assert.equal(reservation.event, "reserved");
  assert.equal(reservation.request, 6);
  assert(
    Number.isSafeInteger(reservation.inputTokenAllowance) &&
      reservation.inputTokenAllowance >= 32768,
  );
  assert(
    Number.isSafeInteger(reservation.outputTokenAllowance) &&
      reservation.outputTokenAllowance > 0 &&
      reservation.outputTokenAllowance <= 16384,
  );
  assert.equal(
    reservation.reservedNanoUsd,
    reservation.inputTokenAllowance * oldRates.inputNanoUsd +
      reservation.outputTokenAllowance * oldRates.outputNanoUsd,
  );
  assert.equal(reservation.reservedNanoUsd, 3932160);
  assert.deepEqual(JSON.parse(lines[11]!), {
    event: "unknown",
    request: 6,
    code: "HTTP_ERROR",
  });
  assert.equal(settled.reservedNanoUsd + 3932160, 23_592_960);
  const journalSha = digest(journal);
  assert.equal(
    journalSha,
    "d483854e4075bbe4ef0bffd1e530a1d22436a36076cdcc3b00a99907ee7b1f37",
  );
  const billing = {
    priorJournalSha256: journalSha,
    settledRequests: settled.requests,
    settledEstimatedNanoUsd: settled.estimatedNanoUsd,
    unresolvedRequest: 6,
    unknownReservedNanoUsd: 3932160,
    providerSettlement: "not established",
    journalModifiedAt: (await lstat(journalPath)).mtime.toISOString(),
  };
  return { tmp, prepared, report, journalSha, billing };
}

async function main() {
  const mode = process.argv[2];
  const grantPath =
    mode === "--run-reusable-reference" ? process.argv[3] : undefined;
  const inspectReusable = mode === "--inspect-reusable-reference";
  assert.deepEqual(
    process.argv.slice(2),
    grantPath ? [mode, grantPath] : [mode],
  );
  const openAiPilot =
    mode && Object.hasOwn(openAiPilots, mode)
      ? openAiPilots[mode as keyof typeof openAiPilots]
      : undefined;
  const inspectOpenAi = mode === "--inspect-openai-pilots";
  assert(
    mode === "--inspect" ||
      mode === "--authorize-6-usd" ||
      mode === "--inspect-deepseek" ||
      mode === "--authorize-deepseek-pilot" ||
      inspectOpenAi ||
      inspectReusable ||
      Boolean(grantPath) ||
      openAiPilot !== undefined,
  );
  const root = findWorkspaceRoot();
  const { tmp, prepared, report, journalSha, billing } = await preflight(root);
  const deepseek =
    mode === "--inspect-deepseek" || mode === "--authorize-deepseek-pilot";
  const needsSolReconciliation =
    deepseek ||
    inspectOpenAi ||
    Boolean(openAiPilot) ||
    inspectReusable ||
    Boolean(grantPath);
  let deepseekJournalSha: string | undefined;
  let deepseekEvidenceSha: string | undefined;
  let solJournalSha: string | undefined;
  let solEvidenceSha: string | undefined;
  if (needsSolReconciliation) {
    const path = join(
      tmp,
      "fp060-premium-batch-ZCxqgNNU",
      "video-1-scene-1",
      "premium-usage.jsonl",
    );
    const prior = await privateFile(path);
    assert.deepEqual(
      prior
        .toString("utf8")
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line)),
      [
        {
          event: "reserved",
          request: 1,
          inputTokenAllowance: 32768,
          outputTokenAllowance: 8192,
          reservedNanoUsd: 147456000,
        },
        { event: "unknown", request: 1, code: "HTTP_ERROR" },
      ],
    );
    solJournalSha = digest(prior);
    if (mode === "--inspect-deepseek") {
      console.log(
        JSON.stringify(
          {
            model: DEEPSEEK_DIRECTOR_MODEL,
            solJournalSha256: solJournalSha,
            solJournalModifiedAt: (await lstat(path)).mtime.toISOString(),
            retainedSolReservationUsd: 0.147456,
            proposedPilotReservationUsd: 0.1,
            newHostedRequests: 0,
          },
          null,
          2,
        ),
      );
      return;
    }
    const solEvidence = await privateFile(
      join(prepared, "sol-provider-reconciliation.json"),
    );
    solEvidenceSha = digest(solEvidence);
    const settlement = JSON.parse(solEvidence.toString("utf8"));
    assert.equal(settlement.priorJournalSha256, solJournalSha);
    assert.equal(settlement.model, PREMIUM_GATEWAY_MODEL);
    assert.equal(settlement.disposition, "reconciled");
    assert.equal(settlement.operatorApproved, true);
    assert(
      typeof settlement.providerEvidence === "string" &&
        settlement.providerEvidence.trim().length >= 20,
    );
    assert(
      typeof settlement.reportedCostUsd === "number" &&
        Number.isFinite(settlement.reportedCostUsd) &&
        settlement.reportedCostUsd >= 0 &&
        settlement.reportedCostUsd <= 0.147456,
    );
  }
  if (inspectOpenAi || openAiPilot || inspectReusable || grantPath) {
    const previous = await privateFile(
      join(tmp, "fp060-deepseek-pilot-ZCxqgNNU", "premium-usage.jsonl"),
    );
    deepseekJournalSha = digest(previous);
    assert.equal(
      deepseekJournalSha,
      "466da54fdd307b68b5d5c6db621703b796967e0afc59c3d7834f3bf03e16a5e5",
    );
    assert.deepEqual(
      previous
        .toString("utf8")
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line)),
      [
        {
          event: "reserved",
          request: 1,
          inputTokenAllowance: 32768,
          outputTokenAllowance: 8000,
          reservedNanoUsd: 11559680,
        },
        { event: "unknown", request: 1, code: "HTTP_ERROR" },
      ],
    );
    const probe = await privateFile(
      join(tmp, "fp060-deepseek-team-access-probe.jsonl"),
    );
    const probeEvents = probe
      .toString("utf8")
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(probeEvents.length, 2);
    assert.equal(probeEvents[0].model, DEEPSEEK_DIRECTOR_MODEL);
    assert.equal(probeEvents[1].status, 403);
    assert.equal(probeEvents[1].error?.param?.name, "RestrictedModelsError");
    if (inspectOpenAi) {
      console.log(
        JSON.stringify(
          {
            status: "openai-pilots-prepared",
            newHostedRequests: 0,
            solJournalSha256: solJournalSha,
            deepseekJournalSha256: deepseekJournalSha,
            deepseekProbeSha256: digest(probe),
            pilotOptions: Object.values(openAiPilots),
          },
          null,
          2,
        ),
      );
      return;
    }
    const evidence = await privateFile(
      join(prepared, "deepseek-provider-reconciliation.json"),
    );
    deepseekEvidenceSha = digest(evidence);
    const settlement = JSON.parse(evidence.toString("utf8"));
    assert.equal(settlement.disposition, "reconciled");
    assert.equal(settlement.model, DEEPSEEK_DIRECTOR_MODEL);
    assert.equal(settlement.priorJournalSha256, deepseekJournalSha);
    assert.equal(settlement.probeJournalSha256, digest(probe));
    assert.equal(settlement.operatorApproved, true);
    assert.equal(settlement.httpStatus, 403);
    assert.equal(settlement.reportedCostUsd, 0);
    assert(
      typeof settlement.providerEvidence === "string" &&
        settlement.providerEvidence.trim().length >= 20,
    );
  }
  if (mode === "--inspect") {
    console.log(
      JSON.stringify(
        {
          status: "prepared-for-operator-reconciliation",
          preparedReportSha,
          preparedDumpSha,
          referenceDurations: report.results.map(({ channel, seconds }) => ({
            channel,
            seconds,
          })),
          ...billing,
          newHostedRequests: 0,
        },
        null,
        2,
      ),
    );
    return;
  }
  // Evidence is operator-attested, not inferred from local estimates or an
  // absent log row. The original journal is never modified.
  const evidence = await privateFile(
    join(prepared, "provider-reconciliation.json"),
  );
  const receipt = JSON.parse(evidence.toString("utf8")) as {
    disposition?: string;
    priorJournalSha256?: string;
    requestCorrelation?: {
      observedAt: string;
      model: string;
      provider: string;
      authentication: string;
      httpStatus: number;
      reportedUsage: string;
      durationSeconds: number;
    };
    screenshotSha256?: string;
    settlementEvidence?: string;
    reportedCostUsd?: number;
    operatorApproved?: boolean;
  };
  assert.equal(receipt.disposition, "reconciled");
  assert.equal(receipt.priorJournalSha256, journalSha);
  assert.equal(receipt.operatorApproved, true);
  // The provider log list exposes no request ID. Correlate its visible row
  // with the exact pinned local journal instead of fabricating an ID.
  assert.deepEqual(receipt.requestCorrelation, {
    observedAt: "2026-12-09T12:13:32+01:00",
    model: "alibaba/qwen4-35b-a3b",
    provider: "Alibaba Cloud",
    authentication: "FramePilot",
    httpStatus: 429,
    reportedUsage: "not displayed",
    durationSeconds: 0.04,
  });
  assert.equal(
    receipt.screenshotSha256,
    "4d95f50ceba548638ef9ebf4dc58bf033e7a00e2abc5b4f02120f068852af7ba",
  );
  assert(
    typeof receipt.settlementEvidence === "string" &&
      receipt.settlementEvidence.trim().length >= 20,
  );
  // Record the displayed cost, not a claim of an independently audited
  // invoice. Preserve the historical reservation and never retry request 6.
  assert.equal(receipt.reportedCostUsd, 0);
  // Inspect the exact, operator-attested historical settlements without
  // rewriting reservations, contacting a provider, or allocating new spend.
  let fresh: ReturnType<typeof readReferenceAuthorization> | undefined;
  let freshSha: string | undefined;
  let reconciliationSha = digest(evidence);
  if (inspectReusable || grantPath) {
    assert(
      solEvidenceSha &&
        deepseekEvidenceSha &&
        solJournalSha &&
        deepseekJournalSha,
    );
    const mini = await privateFile(
      join(tmp, "fp060-gpt-5-mini-pilot-ZCxqgNNU", "premium-usage.jsonl"),
    );
    const miniConfig = advancedDirectorModels[GPT5_MINI_DIRECTOR_MODEL];
    const checkedMini = reconcileMicroUsage(
      mini.toString("utf8"),
      {
        inputNanoUsd: miniConfig.inputNanoUsd,
        outputNanoUsd: miniConfig.outputNanoUsd,
        verifiedDate: "2026-12-09",
      },
      150_000_000,
    );
    assert.equal(checkedMini.requests, 4);
    assert.equal(checkedMini.reservedNanoUsd, 98_304_000);
    reconciliationSha = digest(
      Buffer.from(
        JSON.stringify({
          original: { journal: journalSha, evidence: digest(evidence) },
          sol: { journal: solJournalSha, evidence: solEvidenceSha },
          deepseek: {
            journal: deepseekJournalSha,
            evidence: deepseekEvidenceSha,
          },
          miniSettledJournal: digest(mini),
        }),
      ),
    );
    if (inspectReusable) {
      console.log(
        JSON.stringify(
          {
            status:
              "reference-preparation-verified; fresh authorization required",
            preparationSha256: preparedReportSha,
            reconciliationSha256: reconciliationSha,
            directorVersion: CHANNEL_EDITORIAL_DIRECTOR_VERSION,
            references: report.results.map(({ channel, seconds, scenes }) => ({
              channel,
              seconds,
              scenes: scenes.length,
            })),
            newHostedRequests: 0,
          },
          null,
          2,
        ),
      );
      return;
    }
    const grant = await privateFile(resolve(root, grantPath!));
    freshSha = digest(grant);
    fresh = readReferenceAuthorization(JSON.parse(grant.toString("utf8")), {
      preparationSha256: preparedReportSha,
      reconciliationSha256: reconciliationSha,
      sceneCounts: report.results.map(({ scenes }) => scenes.length),
    });
  }
  const role = process.env.FP060_TEST_ROLE ?? "";
  const url = new URL(process.env.FP060_TEST_DATABASE_URL ?? "");
  assert.match(role, /^fp060_[a-f0-9]{16}$/);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 1024 && Number(url.port) !== 5433);
  assert.equal(url.username, role);
  assert.equal(url.pathname, "/" + role);
  assert(
    /^[a-f0-9]{48}$/.test(url.password),
    "Invalid isolated database credential.",
  );
  assert.equal(url.search + url.hash, "");
  const key = await privateFile(join(prepared, "private-receipt.key"));
  assert.equal(key.byteLength, 32);
  const store = await LocalAssetStore.create(join(prepared, "isolated-store"));
  async function forbidden(): Promise<never> {
    throw new Error("New speech or caption generation forbidden.");
  }
  const producer = createChannelNarrationProducer({
    store,
    speech: { id: KOKORO_ID, synthesize: forbidden },
    captions: { id: WHISPER_ID, align: forbidden },
    fingerprints: forbidden,
  });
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
    const boards = new ChannelNarrationBindingRepository(pool);
    const narration = createChannelNarrationWorkflow(
      boards,
      producer,
      join(prepared, "receipts"),
      key,
    );
    for (const result of report.results) {
      const board = await boards.getStoryboard(result.scope);
      assert(board && board.profile.revision === 3);
      assert.equal(board.revisionSha256, result.revisionSha256);
      assert.equal(board.profileSha256, result.profileSha256);
      for (const scene of result.scenes) {
        const bound = await narration.get(
          { ...result.scope, sceneId: scene.sceneId },
          scene.narrationReceiptSha256,
        );
        assert(bound);
        assert.equal(bound.receipt.source.audioSha256, scene.audioSha256);
        assert.equal(bound.receipt.source.durationInFrames, scene.frames);
        assert.equal(bound.receipt.source.captions.length, scene.captions);
      }
    }
    const apiKey = loadGatewayApiKey(root);
    if (deepseek || openAiPilot) {
      const model = openAiPilot?.model ?? DEEPSEEK_DIRECTOR_MODEL;
      const modelConfig = advancedDirectorModels[model];
      const slug = openAiPilot?.slug ?? "deepseek";
      const directory = join(tmp, "fp060-" + slug + "-pilot-ZCxqgNNU");
      const previewTarget = join(
        tmp,
        "fp060-editorial-video-ZCxqgNNU-" +
          slug.replaceAll(".", "-") +
          "-pilot",
      );
      await mkdir(directory, { mode: 0o700 });
      const directorKey = randomBytes(32);
      try {
        await writeFile(directory + ".key", directorKey, {
          flag: "wx",
          mode: 0o600,
        });
        const video = report.results[0]!,
          scene = video.scenes[0]!;
        const budgetNanoUsd = openAiPilot?.budgetNanoUsd ?? 100_000_000;
        const scope = { ...video.scope, sceneId: scene.sceneId };
        const config = {
          model,
          provider: "vercel-ai-gateway",
          upstream: modelConfig.upstream,
          authorized: true,
          budgetNanoUsd,
          rates: {
            inputNanoUsd: modelConfig.inputNanoUsd,
            outputNanoUsd: modelConfig.outputNanoUsd,
            verifiedDate: "2026-12-09",
          },
        };
        // Outside the scene journal directory, which must be empty at entry.
        // Exclusive marker retains authorization evidence even on HTTP failure.
        await writeFile(
          directory + "-authorization.json",
          JSON.stringify(
            {
              scope,
              selection: config,
              priorSolJournalSha256: solJournalSha,
              priorSolProviderEvidenceSha256: solEvidenceSha,
              retainedSolReservationNanoUsd: 147456000,
              ...(openAiPilot
                ? {
                    priorDeepseekJournalSha256: deepseekJournalSha,
                    priorDeepseekProviderEvidenceSha256: deepseekEvidenceSha,
                    retainedDeepseekReservationNanoUsd: 11559680,
                  }
                : {}),
              narrationReceiptSha256: scene.narrationReceiptSha256,
            },
            null,
            2,
          ) + "\n",
          { flag: "wx", mode: 0o600 },
        );
        const run = await runChannelEditorialDirector({
          narration,
          scope,
          narrationReceiptSha256: scene.narrationReceiptSha256,
          mode: "premium-first",
          premiumSelection: config,
          combinedBudgetNanoUsd: budgetNanoUsd,
          apiKey,
          directory,
          key: directorKey,
        });
        const result = {
          status: run.result.status,
          model,
          scope,
          runSha256: run.sha256,
          narrationReceiptSha256: scene.narrationReceiptSha256,
          premiumSummary: run.premiumSummary,
          candidates: run.result.candidates,
          retainedSolReservationNanoUsd: 147456000,
          solJournalSha256: solJournalSha,
          ...(openAiPilot
            ? {
                deepseekJournalSha256: deepseekJournalSha,
                retainedDeepseekReservationNanoUsd: 11559680,
              }
            : {}),
        };
        await writeFile(
          directory + "-result.json",
          JSON.stringify(result, null, 2) + "\n",
          { flag: "wx", mode: 0o600 },
        );
        if (run.result.status !== "review-required")
          throw new Error("Selected director pilot rejected.");
        const recovered = await recoverChannelEditorialScene({
          directory,
          key: directorKey,
          narration,
          scope,
          narrationReceiptSha256: scene.narrationReceiptSha256,
          runSha256: run.sha256,
        });
        await writeFile(
          directory + "-props.json",
          JSON.stringify(recovered.props, null, 2) + "\n",
          { flag: "wx", mode: 0o600 },
        );
        // Render the exact authenticated scene locally, using the existing
        // editorial master renderer and measured narration, not a fixture.
        // Old pilot entry points remain available for evidence recovery.
        const preview = openAiPilot
          ? await (async () => {
              await mkdir(previewTarget, { mode: 0o700 });
              return renderChannelEditorialScenePreview(
                {
                  boards,
                  narration,
                  key: directorKey,
                  scope: video.scope,
                  captionMode: "burned-in",
                  scenes: [
                    {
                      sceneId: scene.sceneId,
                      directory,
                      narrationReceiptSha256: scene.narrationReceiptSha256,
                      runSha256: run.sha256,
                    },
                  ],
                },
                store,
                previewTarget,
              );
            })()
          : undefined;
        console.log(
          JSON.stringify(
            {
              status: "director-pilot-review-required",
              model,
              ...(preview
                ? {
                    preview: join(previewTarget, "video.mp4"),
                    verification: preview,
                  }
                : {}),
              directory,
              runSha256: run.sha256,
              premiumSummary: run.premiumSummary,
              sceneId: scene.sceneId,
            },
            null,
            2,
          ),
        );
      } finally {
        directorKey.fill(0);
      }
      return;
    }
    // Fixed directory for this exact preparation: no fresh run/budget after
    // an ambiguous request. Retain the directory even if execution fails.
    // The address is bound to the exact preparation, not to mutable
    // whitespace, model choice, or caps in an authorization document.
    const batchSlug = fresh
      ? "reuse-" + preparedReportSha.slice(0, 24)
      : "ZCxqgNNU";
    const directory = join(tmp, "fp060-premium-batch-" + batchSlug);
    await mkdir(directory, { mode: 0o700 });
    const directorKey = randomBytes(32);
    // The existing batch requires an empty directory; keep the key beside it.
    const directorKeyPath = directory + ".key";
    await writeFile(directorKeyPath, directorKey, { flag: "wx", mode: 0o600 });
    const references = report.results.map((result) => ({
      scope: result.scope,
      scenes: result.scenes.map(({ sceneId, narrationReceiptSha256 }) => ({
        sceneId,
        narrationReceiptSha256,
        budgetNanoUsd: fresh?.selection.budgetNanoUsd ?? sceneBudget,
      })),
      budgetNanoUsd: fresh?.videoBudgetNanoUsd ?? 3 * sceneBudget,
      target: join(
        tmp,
        "fp060-editorial-video-" + batchSlug + "-" + result.channel,
      ),
      ...(fresh
        ? {
            portraitTarget: join(
              tmp,
              "fp060-editorial-video-" +
                batchSlug +
                "-" +
                result.channel +
                "-portrait",
            ),
          }
        : {}),
    }));
    try {
      for (const reference of references) {
        await mkdir(reference.target, { mode: 0o700 });
        if (reference.portraitTarget)
          await mkdir(reference.portraitTarget, { mode: 0o700 });
      }
      console.log("Private premium batch:", directory);
      const reports = await runPremiumChannelReferenceBatch({
        boards,
        narration,
        key: directorKey,
        captionMode: "burned-in",
        references,
        aggregateBudgetNanoUsd:
          fresh?.aggregateBudgetNanoUsd ?? 6 * sceneBudget,
        ...(freshSha ? { authorizationSha256: freshSha } : {}),
        premiumSelection: fresh?.selection ?? {
          model: PREMIUM_GATEWAY_MODEL,
          provider: "vercel-ai-gateway",
          upstream: "openai",
          authorized: true,
          budgetNanoUsd: sceneBudget,
          rates: premiumRates,
        },
        priorUsage: {
          disposition: "reconciled",
          priorJournalSha256: journalSha,
          providerEvidenceSha256: reconciliationSha,
          operatorApproved: true,
        },
        directory,
        apiKey,
        store,
      });
      console.log(
        JSON.stringify(
          {
            status: "owner-review-required",
            directory,
            outputs: references.flatMap(({ target, portraitTarget }) =>
              portraitTarget
                ? [join(target, "video.mp4"), join(portraitTarget, "video.mp4")]
                : [join(target, "video.mp4")],
            ),
            reports,
          },
          null,
          2,
        ),
      );
    } finally {
      directorKey.fill(0);
    }
  } finally {
    key.fill(0);
    await pool.end();
  }
}
main().catch((error: unknown) => {
  // No raw transport or database errors, credentials, or key bytes.
  if (error instanceof AiError) {
    console.error(
      "Reference execution stopped:",
      JSON.stringify({
        name: "AiError",
        code: error.code,
        ...(Number.isInteger(error.status) &&
        error.status! >= 100 &&
        error.status! <= 599
          ? { httpStatus: error.status }
          : {}),
        ...(error.completionReason === "length"
          ? { completionReason: "length" }
          : {}),
      }),
    );
  } else {
    console.error(
      "Reference execution stopped:",
      error instanceof Error ? error.name : "unknown",
      "Inspect the private run evidence before any further attempt.",
    );
  }
  process.exitCode = 1;
});
