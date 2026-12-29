import { createQwenProvider, computeQwenFingerprint } from "./qwen-runtime.ts";
import { findWorkspaceRoot } from "@framepilot/runtime";
import { inspectPcmWav, QWEN_VOICE } from "@framepilot/media";

// Explicit native source qualification only; never updates runtime flags,
// saved assets, database, channel defaults or production projects.
const root = findWorkspaceRoot();
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());
const signal = controller.signal;
const fingerprint = await computeQwenFingerprint(root, signal);
const provider = createQwenProvider(root);
const started = performance.now();
const audio = await provider.synthesizeBatch(
  [
    {
      text: "An application can receive two requests at the same time. It must preserve the correct result even if one of those requests is retried.",
      language: "en",
      voiceId: QWEN_VOICE,
      speed: 1,
    },
    {
      text: "A useful mental model divides a complicated problem into smaller decisions. Each decision should be understandable, measurable, and safe to repeat.",
      language: "en",
      voiceId: QWEN_VOICE,
      speed: 1,
    },
  ],
  signal,
);
if ((await computeQwenFingerprint(root, signal)) !== fingerprint)
  throw new Error("Qwen runtime changed during qualification.");
console.log(
  JSON.stringify(
    {
      candidate: provider.id,
      runtimeSha256: fingerprint,
      elapsedMs: Math.round(performance.now() - started),
      audio: audio.map((item) => inspectPcmWav(item.bytes)),
      productionModified: false,
      editorialApproved: false,
      paidInferenceRequests: 0,
    },
    null,
    2,
  ),
);
