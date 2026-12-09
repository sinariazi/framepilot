# AI providers and model selection

The authoritative model roster, operation policy and migration gates are in
[the implementation tracker](../todo.md#ai-direction-and-spending-policy).
Only the following models are intended for new work.

| Model                 | Intended operation                                             |
| --------------------- | -------------------------------------------------------------- |
| `qwen3:4b`            | Local, simple and offline generation                           |
| `openai/gpt-oss-120b` | Economical structured generation where qualified               |
| `openai/gpt-5-mini`   | Routine hosted creative generation where qualified             |
| `openai/gpt-5.2`      | Demanding narrative, visual direction and documentary planning |

## Current implementation boundary

The pre-cleanup source has been restored after a failed provider migration.
The existing provider selection, hosted and local generation, modular
documentary engine, checkpoint and recovery contracts, and regression tests
are intact. The approved roster is the **migration target**, not a claim that
all three hosted candidates are available through every current Studio,
Worker or CLI operation. Exact-model access checks succeeded for the hosted
candidates; complete operation-specific creative qualification remains open.
The routine candidate's earlier cinematic pilot passed technical checks,
not editorial approval.

Do not execute obsolete hosted routes or prior pilot commands even if they
remain in the restored code. Do not remove a working engine to retire a
model. Migrate on a separate branch, with feature-parity and full regression
qualification before merging. Existing immutable snapshots and historical
records retain their original identities.

## Shared provider contract

- Local-only is the default and does not require cloud credentials. The
  configured Ollama model and its verified installed digest are authoritative.
- Hosted inference uses the existing Vercel AI Gateway adapter and exact
  allowlisted HTTPS origin. Confirm exact response identity, model support
  for structured output and operation limits. An unpinned remote revision
  is not a fabricated weights digest. Validate responses with the existing
  schemas and semantic compilers; no silent model or schema substitution.
- Studio/Worker selections must bind non-secret model identity, routing,
  dated conservative input/output rates, explicit external processing
  consent and a spending ceiling to an immutable job/revision. Channel
  preferences alone are not authorization.
- Persist a private durable reservation before transmission. Conservative
  nano-USD allowances are not a provider billing cap. Record actual
  reported usage separately, including reasoning tokens when counted.
  Unknown or unsettled outcomes retain reservations and block additional
  spending until the relevant approved recovery policy permits it.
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
