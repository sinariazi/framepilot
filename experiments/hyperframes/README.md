# FP-060 historical qualification and research

The active implementation lives in [the maintained video package](../../packages/video/python/framepilot_video/README.md). Use its CLI for new private previews, not historical benchmark commands.

## Retained research

- Source-backed HyperFrames architecture, narration and documentary runners and their regression tests remain available for evidence replay and compatibility.
- Catalog-constrained Gemma v3 planning and full AWS rendering are technically qualified, with creative quality HOLD. No rejected historical proposal is promoted.
- Compatibility imports delegate to the maintained package; do not reintroduce duplicate implementations.

The original and revised authored Manim comparison are complete. Their one-off benchmark and dedicated reference scene are retired from the active tree, superseded by the maintained data-driven graph renderer. Exact original code, commands and full research history remain at the [frozen research snapshot](https://github.com/sinariazi/framepilot/tree/17cab2e1a7054fa282fb0e07a4a2df585d1ba554/experiments/hyperframes) and [historical research documentation](https://github.com/sinariazi/framepilot/blob/17cab2e1a7054fa282fb0e07a4a2df585d1ba554/experiments/hyperframes/README.md). Do not rerun superseded commands on main.

The fixed rejected-candidate HyperFrames comparison and silent technical/human studies are also retired (seven files, 1,325 lines). Exact pre-cleanup versions remain on the [archive branch](https://github.com/sinariazi/framepilot/tree/archive/fp060-before-external-evaluation). The architecture study and its dependent tests remain. Use [external visual evaluation](../../docs/external-visual-evaluation.md) for the next milestone; no third-party execution or integration is yet qualified.

## Current entry points

```bash
pnpm video:local --help
pnpm test:video:python
```

See [active tracker](../../todo.md) for current qualification results, retained local evidence and next tasks. Tests in this directory still exercise retained research contracts. Keep source identities, notices, prior receipts and private media intact. No publication or deployment is approved.
