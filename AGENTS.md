# FramePilot contributor instructions

Read [todo.md](todo.md) first; it is the sole active roadmap. Read [README.md](README.md) for architecture. Historical qualification documents do not supersede the active queue.

- First complete storage recovery per [storage cleanup](docs/storage-cleanup.md). Audit physical disk space before builds/renders; stop heavy work below the provisional floor after expected scratch use. Use one heavy workload at a time, retain compact evidence and clean only explicitly verified disposable intermediates.
- Product goal: repeatable, automated, low-cost YouTube-quality videos on fresh topics, not a manually authored film. Blender/Snow/Cycles work is retired. No new rendering engines, video generation APIs, broad model/asset downloads or infrastructure without a new owner decision. Keep the supported Remotion path; optional existing technical components only where needed.
- Protect live database/volumes, registered assets, credentials, exact deployed and necessary rollback images, backups, approved models, source rights and evidence. No blanket deletion, `git clean -fdx`, global prune, Docker volume pruning or forced image removal. Preserve uncommitted changes. Identify exact targets and ask for review if ownership, references or retention are uncertain.
- Work on the first unfinished deliverable. Use existing code and local tools; consolidate changes, run relevant checks and inspect actual rendered video. No topic-specific production code or hidden manual fallback. Do not repeat unrelated qualifications or report tests as creative approval.
- Keep local/hosted model consent and budget, isolation, provenance, immutable revisions, rights and human publication approval. No unauthorized paid requests, destructive DB/media actions, deployment or publishing.

## Required formatting and verification

- Use repository-pinned Prettier on changed supported files; run `pnpm exec prettier --check <changed files>`, `git diff --check` and applicable tests/typecheck/lint. Limit formatting to intended files.
- If working through a connector without an executable checkout, disclose unexecuted checks and require local formatting verification before heavy work. No unexecuted check may be reported passed.
- Update todo.md concisely with result, evidence, remaining blocker and next action. Do not accumulate duplicate historical logs; retain detailed evidence separately. Commit verified changes.
