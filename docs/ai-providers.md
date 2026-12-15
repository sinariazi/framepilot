# AI providers and model selection

This document records the intended model roster and authorization policy. See the [current capability catalog](capability-catalog.md) and [active roadmap](../todo.md) for current scope and outstanding qualification. Historical model names and receipts are not new authorizations.
Only the following models are intended for new ordinary work.

| Model                 | Intended operation                                             |
| --------------------- | -------------------------------------------------------------- |
| `gemma4:12b`          | Sole active local model for all new creative generation        |
| `openai/gpt-oss-120b` | Economical structured generation where qualified               |
| `openai/gpt-5-mini`   | Routine hosted creative generation where qualified             |
| `openai/gpt-5`        | Technical documentary authoring; live structured-output probe passed |
| `openai/gpt-5.2`      | Demanding narrative, visual direction and documentary planning |

## Selection and qualification

Studio defaults to local generation. A hosted job explicitly selects one of
a catalog Gateway model and records its dated rates, budget and consent.
Short, section-based, micro and modular generation continue to use their
existing engines and feature gates. The private channel editorial director
uses the same Gateway adapter and an operation-specific grant.
Historical jobs and receipts retain their original model and routing
identities and can be inspected and replayed offline where supported.
Exact-model access checks succeeded for the hosted candidates in earlier
qualification. Live creative reliability on the migrated paths and editorial
quality of the two prepared references remain open.

## Shared provider contract

- Local-only is the default and does not require cloud credentials. The
  configured Ollama model and its verified installed digest are authoritative.
- Hosted inference uses the existing Vercel AI Gateway adapter and exact
  allowlisted HTTPS origin. Confirm exact response identity, model support
  for structured output and operation limits. An unpinned remote revision
  is recorded as `unpinned-upstream`. For compatible schemas, the adapter
  requests strict JSON Schema. Other schemas are sent with JSON mode and
  validated with the original local contracts. The response format is
  chosen before transmission. See
  [Gateway structured outputs](https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-chat-completions/structured-outputs)
  and [OpenAI's required field rules](https://developers.openai.com/api/docs/guides/structured-outputs#all-fields-must-be-required).
- Studio/Worker selections must bind non-secret model identity, routing,
  dated conservative input/output rates, explicit external processing
  consent and a spending ceiling to an immutable job/revision. Channel
  preferences alone are not authorization.
- Persist a private durable reservation before transmission. Conservative
  nano-USD allowances are not a provider billing cap. Record actual
  reported usage separately, including reasoning tokens when counted.
  Unknown or unsettled outcomes retain reservations and block additional
  spending until the relevant approved recovery policy permits it.
- The new generation grant can express a cumulative cap above the old $1
  input limit because a full documentary makes many conservatively reserved
  requests. The technical maximum is $100. Studio leaves the budget blank
  until the operator supplies a cap. Historical jobs retain their recorded
  caps, and the separate director per-scene and aggregate limits still apply.
- Reuse the existing lease, cancellation, checkpoint, original-cap and
  transactional publication guarantees. Preserve completed chapters,
  accepted artifacts and historical readback. See
  [documentary generation](documentary-generation.md).
- No automatic paid fallback, silent model change, automatic renewal of an
  old grant or unsupported operation. Display availability, qualification
  and costs distinctly; do not promise a free quota or verified invoice.

## Credentials and authorization

If separately authorized for a qualified hosted operation, store the
dedicated Gateway credential as `AI_GATEWAY_API_KEY` in the ignored
workspace-root `.env`, or supply it through the existing private process
environment. The process environment takes precedence. Keep the file
readable only by the local account (mode 0600); never commit the secret,
put it in a job payload, expose it to client code or upload it with
qualification evidence. The template is only a placeholder. Local-only
operations must not require or load this secret.

Merely possessing a key or enabling a feature flag does not permit paid
inference. A fresh operation-specific grant, current dated rates and
qualified model identity are required. No production flag changes,
migrations or deployments are authorized by this guide.

## Qualification path

Use the existing reusable reference inspection command for read-only
preflight, when needed:

```bash
bash scripts/fp060-premium-reference-run.sh --inspect-reusable-reference
```

This checks prepared narration and reconciliation evidence. It does not
authorize a new run. Complete the active-model migration and all offline
regressions first. A subsequent explicitly authorized reference must bind
the preparation, reconciliation, director version and scene/video/aggregate
caps, and reuse the authenticated selections for both export orientations.

## Historical records

All original provider experiments, completed qualifications, credentials
guidance, detailed deployment and security evidence, prior commands and
usage-accounting explanations are preserved in the
[immutable original provider guide](https://github.com/sinariazi/framepilot/blob/4e2cc6a347f805e2ddabad93d94c57353215377b/docs/ai-providers.md)
and [historical tracker](https://github.com/sinariazi/framepilot/blob/4e2cc6a347f805e2ddabad93d94c57353215377b/todo.md). They are evidence only, not
current model choices, instructions or live authorizations.

Historical Qwen artifacts remain readable. Qwen live generation is retired; old pinned benchmark commands must not be rerun as new Gemma qualification. The Gemma core cutover requires a full local workspace regression and new runtime qualification before replacing deployed images.

## GPT-5 live qualification and first-film route (2026-12-15)

Owner verified 60 focused Gateway/schema tests at `41d1f4da`. Live probe `tmp/gpt5-live-probe-4gfff0` reached the exact model but exhausted 2,048 output tokens (1,856 reasoning). Corrected probe `tmp/gpt5-live-probe-4Lshx3` passed strict structured output, 128 input and 4,541 output tokens, 59,494 ms, one settled request and no unknowns; reported-usage estimate USD 0.04557, reservation USD 0.12288. Combined probe estimate USD 0.06621. Owner reports free-credit eligibility; remaining credit and invoice not verified. Do not repeat generic probes.

For the first technical documentary, reuse `ActiveGenerationSelectionSchema`, Studio's existing explicit budget/consent controls, `WorkflowService.submit`, `hostedGeneration`, `GatewayProvider` and its original private fsynced journal. The exact model is `openai/gpt-5`, catalog floors USD 1.25/10 per million tokens (Vercel catalog, 2026-12-15), 8,192 output-token allowance for outline/script and 16,384 for storyboard requests. GPT-5 uses medium reasoning for the outline and low for section authoring, with one explicitly settled output-length repair within the existing stage attempt and cumulative reservation ceilings (minimal reasoning, up to 16,384 section output tokens). A length repair never resets the grant or restarts accepted chapters. The 16,384-token request context allowance is 32,768. GPT-5 non-thinking requests use minimal rather than unsupported none; other models and local limits remain unchanged. The shared technical slot planner stays in use; the old property-only hosted generator remains for unmarked projects. The provider identity, per-stage metrics and budget are stored normally. A fresh revision is required; Gemma's five-section checkpoint remains unchanged. No cross-model resume or automatic paid recovery, no new credential/authorization/billing architecture. GPT-5.2 is the existing alternative, not a fallback. GPT-5 mini retirement cleanup remains deferred. No further generic model experiments before the actual film.

## Current technical authoring allocation

The marked GPT-5 technical documentary path now uses explicit `technical-hybrid-v1` authoring evidence. Keep hosted requests for the outline and chapter narrative, where the original local editorial review demonstrated material deficiencies. Reuse the existing micro-scene word allocation and narration-edit contract for out-of-range prose: Gemma edits only the scenes needed to reach the chapter range, and the same authorized Gateway may handle an individual scene if local validation fails. The existing technical single-scene slot planner and continuity validator plan visual scenes individually, locally first; only a bounded rejected local scene is escalated. No additional authorization, provider, budget or billing system is introduced. Paid escalation uses the existing job identity, durable journal and cumulative reservation; no automatic renewal or transport retry. Local model digest and accepted per-scene model/metrics are recorded; the revision provenance explicitly identifies the combined authoring route. The existing technical artwork/pacing contract and deterministic assembly remain unchanged. No model probes, new paid requests or production activation for this change. Local structural acceptance is not editorial verification. Ordinary hosted cross-job recovery remains unsupported; retain the earlier accepted chapter and journal rather than silently restarting it.
