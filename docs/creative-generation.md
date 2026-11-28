# Creative generation (FP-005)

`@framepilot/ai` exposes `generateScript`, `generateStoryboard` and `generateDraft`. Versioned prompts live in prompts.ts. No media preparation, approval or persistence happens during generation. Draft results have status "review"; a caller may edit the script and regenerate the visual plan independently. Studio review controls and durable revisions are later tasks.

The script is generated with a count-constrained JSON Schema and validated with ScriptSchema plus brief-specific checks. The visual plan uses a smaller JSON Schema derived from SceneWireSchema, excluding duration and narration. FramePilot assigns the original narration, scene IDs, theme and output format, and allocates estimated duration in tenths of seconds according to relative narration length. Full semantic scene/storyboard validation follows. The actual duration will be derived from measured audio in the timeline compiler.

Initial policy: 5–120 second briefs, 2–8 segments, approx. 120 words/minute, acceptable word count 55–150% of target. Intl.Segmenter counts word-like segments; this is a rough multilingual pacing heuristic, not actual TTS timing or language detection. Longer videos need section-based generation and benchmarking. The general domain contracts still allow 30-minute videos.

Each stage permits one repair (two calls maximum) for invalid JSON or semantic/schema validation errors. HTTP errors, timeouts and cancellation do not trigger creative repairs. Retry feedback includes application-controlled error messages, not rejected model text. Both requests default to keep_alive=0 to release memory even if a stage fails; no process-wide resource scheduler exists yet. Maximum 2048 output tokens per call. Prompts request grounded facts and explicitly illustrative chart data; editorial factual review remains required.

## Verification

Run the normal workspace checks, then with native Ollama running:

```bash
pnpm --filter @framepilot/ai draft:smoke
ollama ps
```

The smoke uses examples/creative-brief.json by default. To test another brief, pass its path relative to the repository root (or an absolute path) after draft:smoke. It prints progress to stderr and valid draft JSON to stdout, with a nonzero exit code on failure. For a local output artifact, use a gitignored directory:

```bash
mkdir -p data
pnpm --filter @framepilot/ai draft:smoke > data/generated-draft.json
```

pnpm may print its command banner to stdout; to capture clean JSON use `pnpm --filter @framepilot/ai exec tsx src/draft-smoke.ts > data/generated-draft.json`. Review the generated narrative, exact scene IDs, scene variety, durations, and generation metrics. Do not commit generated private drafts.

Status: verified (FP-005). The real 30-second brief on Qwen3 4B produced three valid scenes in 23.222 seconds total. The narration estimate was 42 seconds and the chart did not faithfully depict compounding or label illustrative numbers. These quality limitations are tracked in FP-047 and FP-048; schema validity is not editorial approval.
