# FramePilot contributor instructions

Read the working agreement and current focus in `todo.md` and the architecture in `README.md` before making changes.

## Required formatting and verification

- Use the repository-pinned Prettier to format every added or changed supported source and documentation file before committing.
- Verify formatting with `pnpm exec prettier --check <changed files>` and whitespace integrity with `git diff --check`. Run the relevant tests, typecheck and lint.
- Limit formatting to intended changes. Do not rewrite unrelated files or bypass the formatting gate.
- If working through a connector without an executable checkout, disclose that formatting could not be run. Correct any host-reported differences and require a passing formatting check before rendering, paid inference or deployment.
- Keep `todo.md` current with actual results and outstanding qualification. Never present unexecuted checks as passed.
