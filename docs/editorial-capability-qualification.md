# Illustrated capability qualification

Run the isolated renderer probes before a new documentary. The probes use the existing DirectedEditorialV1 and authored cue compiler, with synthetic caption timing. They do not constitute a new production renderer or measured narration qualification.

1. Run repository typecheck, lint and tests.
2. Render landscape and portrait probes with scripts/qualify-editorial-capabilities.py.
3. Review each motion clip continuously and inspect extracted frames for anatomy, ground contact, attachment, occlusion, readability and framing. Record pass/fail per case. A successful decode is not a visual pass.
4. Unsupported poses, orientations and camera actions remain HOLD; add fixtures as they are implemented. Never approve an unsupported capability by omission.
5. After capability approval, author a new documentary and qualify actual measured narration and the full Studio/Worker export separately.

No change to the technical channel production path. No automatic editorial approval. Do not overwrite approved historical references.
