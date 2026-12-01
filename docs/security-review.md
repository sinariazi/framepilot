# FP-032 — Security and privacy review

Started 2026-12-01. Baseline: FP-031 verified at 475cd26. Scope is a single-user local creator workstation, not a hosted multi-user service.

## Trust boundaries and initial findings

| ID     | Severity       | Finding                                                                                                                                                                           | Status                                       |
| ------ | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| SEC-01 | Medium         | Health route previously bypassed the versioned API's local origin guard, exposing infrastructure diagnostics and triggering probes on nonlocal Host/Origin requests if reachable. | Local verification passed; container pending |
| SEC-02 | Medium         | Every overlapping health request launched a separate probe set; discovery parsed an unbounded provider JSON body.                                                                 | Local verification passed; container pending |
| SEC-03 | Medium         | Operator-configured Ollama endpoint can be remote; local defaults do not enforce explicit consent for remote inference.                                                           | Local verification passed; container pending |
| SEC-04 | Review pending | Dependency advisories, container packages and external model artifacts.                                                                                                           | Audit pending                                |
| SEC-05 | Review pending | Storage lifecycle, deletion, subprocess arguments, generated content, logs and cumulative resource bounds.                                                                        | Audit pending                                |

Severity is provisional and considers the default loopback-only deployment. Host/Origin checks are defense in depth against browser-origin abuse, not authentication or a proof of socket peer identity. Local processes and a malicious or misconfigured proxy can forge headers. Do not expose Studio, PostgreSQL or Ollama to the public internet; no remote access or multi-user isolation is supported.

## Slice 1 — Diagnostics boundary

Default Compose publishes Studio and PostgreSQL only on 127.0.0.1; the worker has no published ports. Native Studio scripts bind loopback. Inside Compose, Studio binds 0.0.0.0:3000 with a narrowly scoped internal URL exception requiring a loopback Host. Models mount read-only. Runtime containers run as node; Docker/host filesystem access remains trusted operator access.

Extract the existing local API guard unchanged into a shared predicate and apply it to /api/health before any probes. Both API boundaries use no-store and nosniff headers. Preserve native CLI and container healthcheck behavior, including absence of Origin. Concurrent accepted health requests share one active diagnostic operation per handler instance, without a persistent result cache. Unexpected probe failure returns a sanitized invalid report; subsequent requests can retry. This limits overlapping expensive work, not all request rates or cross-process concurrency.

Bound health model discovery separately from inference: 2 MiB declared and actual byte cap, strict UTF-8, 1000-model limit, discard invalid/overlong names and cancel rejected response bodies. Keep existing fetch timeout and redirect refusal. This does not make an operator-configured untrusted endpoint safe.

Verification: nine new tests (five health handler tests and four diagnostic stream tests) plus existing local API guards. Expected 471 Vitest tests in 53 files. Run formatting, lint, typecheck, full Vitest, browser tests and isolated API smoke; verify the real rebuilt Studio health endpoint and rejected requests without running another production worker. Record actual results. No schema migrations, model changes or new dependencies. Security review is incomplete until remaining risk areas are audited.

Maintainer verified slice 1 at cf09be9: formatting, 17/17 focused tests (267ms), integrated lint/typecheck, 471/471 Vitest (53 files, 3.95s), all workspace builds, isolated API smoke (project 3e92002b-9092-44a0-92d5-5d082d972bcf) and 24/24 Playwright (2.0m). Synchronized cdcd324. Live container acceptance deferred to consolidated deployment.

## Slice 2 — Explicit inference privacy policy

SEC-03: previously any configured HTTP(S) origin was accepted by runtime and adapter. Add shared endpoint/model policy with strict 0/1 environment flags; default to recognized loopback, allow exact host.docker.internal only under explicit Compose host-bridge permission, require opt-in and HTTPS for other destinations, reject recognizable cloud tags without opt-in even when calling the adapter directly or overriding the request model. Pass validated policy to worker generation/proposal/release, CLI and provider smoke call sites. Diagnostics uses validated configuration, warns when remote/cloud access is enabled and no longer equates a model list with local installation. Settings explains data transmission and the upstream trust boundary. Existing default native qwen3:4b remains unchanged; remote HTTP LAN endpoints intentionally unsupported. No new dependencies. Eleven new tests (six configuration, five adapter); expected 482 Vitest across 53 files. Verify focused/static/full/build and local model smoke separately; consolidated Compose rebuild/health/model verification remains pending.

This is an endpoint and recognizable-name policy, not an egress firewall or proof of local execution. The native Ollama service can forward through aliases or cloud functionality; operator must disable cloud on that service and verify its logs for local-only inference. See [provider privacy documentation](ollama-provider.md). No third-party provider receives test prompts. Remote support is opt-in, not an endorsement of a provider or a compliance certification.

Maintainer verified Slice 2 on 2026-12-01, based on a9047abb with local formatting corrections and HEAD 5c36913: 47/47 focused tests (268ms), formatting, integrated lint/typecheck, 482/482 Vitest tests (53 files, 3.89s), and all workspace builds passed. Real native Ollama qwen3:4b smoke passed with remote and host-bridge permissions disabled: 6797ms elapsed, 2565ms loading, 35.72 tokens/s, one attempt, valid script and empty ollama ps afterward. No remote inference test performed. Consolidated container acceptance remains pending.

## Slice 3a — Render-attempt directory containment

SEC-05a (provisional Medium): worker preparation and reconciliation previously checked only the final CLI and export directories. A static symlink at the intermediate repository data directory could redirect recursive creation or deletion outside the intended workspace. Validate each managed child before descending; create managed directories one level at a time, check both parent chains before cleanup, and retain idempotent cleanup for missing directories. The repository and explicitly configured data root remain trusted operator inputs (including their platform-specific aliases). No migrations or dependencies.

Five new temporary-filesystem tests cover intermediate and terminal symlink rejection, preservation of files outside the intended attempt directory, prevention of partial cleanup when the exports parent is unsafe, and absent-directory cleanup. Expected 487 Vitest tests across 53 files. Focused and full workspace verification pending; real render/reconciliation regression remains necessary. This addresses static directory substitution in worker preparation and cleanup, not concurrent local filesystem mutation, fingerprint/read races, standalone CLI paths or a compromised local operator. Continue those reviews separately.

Maintainer verified Slice 3a on 2026-12-01 at 990a49c with local formatting corrections: 50/50 focused tests across four files (3.90s), including 10/10 export artifact tests. Formatting, integrated lint/typecheck, 487/487 Vitest tests (53 files, 3.95s), all workspace builds and git diff checks passed. Real render/reconciliation regression and consolidated container acceptance remain pending.
