# Storyboard editor (FP-025)

Slice 1 adds manual editing of generated/forked draft storyboards, separate from generation. Reorder with keyboard-accessible buttons; add, duplicate and remove scenes; edit title, narration, estimated duration and all five schema-defined visual property types. Type conversion replaces visual properties explicitly, preserving stable scene ID, narration and duration. New/duplicate IDs use random UUIDs. Diagram nodes retain IDs, removing a node removes its incident edges. Chart examples are illustrative; chart animation follows type. Schema errors block save. The existing PATCH uses the last loaded editVersion; a stale write cannot silently overwrite saved data. Uncertain save/conflict retains local draft and requires explicit reload (discard confirmation). Unsaved edits live in memory; refresh/navigation warnings are best effort, not autosave. No approval, AI scene regeneration or preview in slice 1. Existing generation and API remain unchanged.

## Verification

Run format, lint, typecheck, test, build and API regression. In Studio open existing project 50bedb9e-194b-4821-a850-5fd43e762d31 (initial generated version 2). Change scene 2 to diagram, set diagram title and labels, edit narration; move scene 3 up; duplicate a scene and delete only that duplicate; save. Reload browser and verify saved order, IDs and properties. Use another tab on the same version to verify stale save returns conflict and local edits remain; reload explicitly rather than overwrite. No worker required. Do not approve or regenerate yet. Local verification pending.

## Slice 1 verification

At 7496ded, workspace checks passed (255 tests/28 files) and handler regression passed, test project 88e8ef51-472e-479e-b739-1f7aa0895028. Application revision 7a302ec0-137a-4bc9-9552-d0bdccb2edd5 persisted order seg001, seg003, seg002 with original IDs and edited narration on seg003. Maintainer confirmed duplicate/delete, save and reload. Browser diagram conversion and stale-write rejection are still unconfirmed. API conflict tests passed. Build output partially collapsed.

## Slice 2a — isolated AI scene proposal

The AI provider generates only one strict scene replacement (type, narration, props), with the selected scene, immediate narrative neighbors, immutable brief and bounded 1000-character instructions. The application restores the original ID and estimate; a semantic schema validator rejects invalid properties or nonspoken narration. At most one repair for invalid JSON/schema; cancellation forwarded and keep_alive 0. Pure applySceneProposal checks the source scene and changes only that scene without writing data. No persisted job or UI in this slice; future integration must use the existing global worker slot, persist proposal provenance, and bind review/acceptance to the exact editVersion. The existing revision-level provenance is unchanged. Fixture smoke does not write the application database and must be run with worker idle/stopped to avoid competing local inference.

```bash
pnpm --filter @framepilot/ai scene:smoke
```

Eight additional tests cover validation, repair, cancellation, input identity and isolation. Real model output requires local verification. No new dependencies or migrations in this slice.
