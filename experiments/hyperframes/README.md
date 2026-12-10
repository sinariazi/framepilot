# FP-060 historical qualification and research

The active implementation lives in [the maintained video package](../../packages/video/python/framepilot_video/README.md). Use its CLI for new private previews, not historical benchmark commands.

## Retained research

- Source-backed HyperFrames architecture, narration and documentary runners and their regression tests remain available for evidence replay and compatibility.
- Catalog-constrained Gemma story proposal v2 remains an experimental AI planning path; the next independent proposal and visual review are pending.
- Compatibility imports delegate to the maintained package; do not reintroduce duplicate implementations.

The original and revised authored Manim comparison are complete. Their one-off benchmark and dedicated reference scene are retired from the active tree, superseded by the maintained data-driven graph renderer. Exact original code, commands and full research history remain at the [frozen research snapshot](https://github.com/sinariazi/framepilot/tree/17cab2e1a7054fa282fb0e07a4a2df585d1ba554/experiments/hyperframes) and [historical research documentation](https://github.com/sinariazi/framepilot/blob/17cab2e1a7054fa282fb0e07a4a2df585d1ba554/experiments/hyperframes/README.md). Do not rerun superseded commands on main.

## Current entry points

```bash
pnpm video:local --help
pnpm test:video:python
```

See [active tracker](../../todo.md) for current qualification results, retained local evidence and next tasks. Tests in this directory still exercise retained research contracts. Keep source identities, notices, prior receipts and private media intact. No publication or deployment is approved.
