# Domain contracts — version 1

The shared package `@framepilot/schemas` defines the boundary between creative generation, editorial review, persistence and deterministic rendering. It is independent of Next.js, Ollama and Remotion.

## Pipeline

CreativeBrief → Script → Storyboard → ResolvedScene[] → VideoManifest.

- Creative briefs and scripts describe intent; a storyboard contains ordered estimated scenes and trusted component properties.
- Supported scene types: typography, stick-figure, diagram, line-chart, bar-chart. These are contracts only; rendering components are FP-006/007.
- `getScriptJsonSchema()` and `getStoryboardJsonSchema()` return JSON Schema draft 2020-12 for provider structured outputs. These structural schemas cannot enforce every cross-field constraint. Always parse the returned JSON with the corresponding Zod semantic schema. Actual Ollama compatibility and repair behavior belong to FP-004/005.
- Frame indices are zero-based. Scene duration is a positive integer number of frames. Ranges are half-open [startFrame, startFrame + durationInFrames). Version 1 uses contiguous non-overlapping scenes; fades are within scene boundaries. Cross-scene overlap is deferred.
- Caption times are integer milliseconds relative to scene start. Captions must not overlap or extend beyond audio or scene duration. The timeline compiler will convert these to frame timing in FP-008/014.
- Assets are referenced by IDs, not paths or arbitrary URLs; actual safe path resolution is FP-010. Manifest assets include content hashes and metadata. Approved revision immutability and manifest freezing are enforced by future persistence/orchestration, not by TypeScript alone.
- `schemaVersion: 1` is mandatory on top-level records. Unknown versions and extra keys are rejected. Introduce explicit migration functions when adding incompatible future versions. Do not silently reinterpret older data.
- Initial guardrails: 120 scenes, up to 120 seconds per scene, 30 minutes total, 1080p landscape/portrait, 24/30/60 FPS, 2,400 narration characters per scene. These are validation ceilings, not a promise of rendering performance on the target Mac.
- Font tokens, theme colors and animation names map to trusted components. No generated executable code is accepted.
- Chart data in examples are illustrative, not measured evidence.

## Fixtures and tests

`examples/storyboard.json` and `examples/theme.json` are reference fixtures. Run `pnpm test` or `pnpm exec vitest run packages/schemas/src/contracts.test.ts` from the root after installing dependencies. The tests cover valid examples, structural JSON Schema export, duplicate identifiers, unsupported fields, limits, scene properties, references, frame ranges and caption timing.

Status: implementation pending local dependency installation and verification (FP-003).
