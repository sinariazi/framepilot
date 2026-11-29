# FP-028 responsive layouts

The renderer and Studio Player share the same composition. Dimensions are read from the approved manifest; this change does not alter a frozen manifest or convert a revision to another aspect ratio.

Portrait horizontal diagrams use vertical reading order. Explicit vertical and radial diagrams keep their selected layout. Charts use orientation-specific plot dimensions and bounded label spacing; dense category labels are selectively shortened. Typography, titles, diagram nodes and character labels use deterministic conservative text fitting. Burned-in subtitles reserve a separate band (including extra bottom clearance in portrait), with uniform scene scaling and text fitting. This is not a platform-specific safe-zone guarantee.

## Verification

Run workspace checks, then:

```sh
pnpm --filter @framepilot/video render:layouts
open data/fp028-layouts
```

Inspect the ten generated PNGs (five scene types × two orientations) for clipped titles, labels, overlapping nodes and readable text. Generated files stay in the local data directory. Review actual narrated landscape and portrait previews separately for caption fit and synchronization. Still images alone do not establish preview/export equivalence. Dense diagrams and extreme labels may still be visually small; do not mark FP-028 complete until the real visual review passes.

## Visual review correction

The initial ten stills rendered successfully, but extreme chart axis labels were too small. Axis descriptions now wrap horizontally at a fixed 20 SVG units, with plot margins calculated from the number of lines. This preserves the full description rather than shrinking it indefinitely. The portrait figure uses a narrower viewport while retaining the walking range and label area. Re-render all ten stills after this correction; visual acceptance remains pending.
