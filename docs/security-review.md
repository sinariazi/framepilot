# FP-032 — Security and privacy review

Started 2026-12-01. Baseline: FP-031 verified at 475cd26. Scope is a single-user local creator workstation, not a hosted multi-user service.

## Trust boundaries and initial findings

| ID     | Severity       | Finding                                                                                                                                                                           | Status                                                                       |
| ------ | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| SEC-01 | Medium         | Health route previously bypassed the versioned API's local origin guard, exposing infrastructure diagnostics and triggering probes on nonlocal Host/Origin requests if reachable. | Shared guard implemented; verification pending                               |
| SEC-02 | Medium         | Every overlapping health request launched a separate probe set; discovery parsed an unbounded provider JSON body.                                                                 | In-flight coalescing and bounded discovery implemented; verification pending |
| SEC-03 | Review pending | Operator-configured Ollama endpoint can be remote; local defaults do not enforce explicit consent for remote inference.                                                           | Audit next                                                                   |
| SEC-04 | Review pending | Dependency advisories, container packages and external model artifacts.                                                                                                           | Audit pending                                                                |
| SEC-05 | Review pending | Storage lifecycle, deletion, subprocess arguments, generated content, logs and cumulative resource bounds.                                                                        | Audit pending                                                                |

Severity is provisional and considers the default loopback-only deployment. Host/Origin checks are defense in depth against browser-origin abuse, not authentication or a proof of socket peer identity. Local processes and a malicious or misconfigured proxy can forge headers. Do not expose Studio, PostgreSQL or Ollama to the public internet; no remote access or multi-user isolation is supported.

## Slice 1 — Diagnostics boundary

Default Compose publishes Studio and PostgreSQL only on 127.0.0.1; the worker has no published ports. Native Studio scripts bind loopback. Inside Compose, Studio binds 0.0.0.0:3000 with a narrowly scoped internal URL exception requiring a loopback Host. Models mount read-only. Runtime containers run as node; Docker/host filesystem access remains trusted operator access.

Extract the existing local API guard unchanged into a shared predicate and apply it to /api/health before any probes. Both API boundaries use no-store and nosniff headers. Preserve native CLI and container healthcheck behavior, including absence of Origin. Concurrent accepted health requests share one active diagnostic operation per handler instance, without a persistent result cache. Unexpected probe failure returns a sanitized invalid report; subsequent requests can retry. This limits overlapping expensive work, not all request rates or cross-process concurrency.

Bound health model discovery separately from inference: 2 MiB declared and actual byte cap, strict UTF-8, 1000-model limit, discard invalid/overlong names and cancel rejected response bodies. Keep existing fetch timeout and redirect refusal. This does not make an operator-configured untrusted endpoint safe.

Verification: nine new tests (five health handler tests and four diagnostic stream tests) plus existing local API guards. Expected 471 Vitest tests in 53 files. Run formatting, lint, typecheck, full Vitest, browser tests and isolated API smoke; verify the real rebuilt Studio health endpoint and rejected requests without running another production worker. Record actual results. No schema migrations, model changes or new dependencies. Security review is incomplete until remaining risk areas are audited.
