# FP-060 private visual coverage review

This review is separate from semantic schema validation, rendering qualification
and publication approval. It applies to a particular retained plan and rendered
artifact, not to all outputs of a model or renderer.

## Required evidence

Record the plan/source fingerprint, renderer composition and commit, video
fingerprint, orientation, measured caption IDs/times and reviewer. Review the
video continuously with narration when available; sampled frames can establish
specific findings but do not constitute full audiovisual approval. A silent
authored fixture tests rendering capability, not automated planning or narration.

For every caption (or an explicitly grouped sequence of related captions),
record the narrated participants, causal action or conceptual distinction, the
actual visible actors and action/state evidence, and one coverage result:

- covered: the relevant mechanism is intelligible from the actual visual;
- partial: a relevant participant or distinction is present but important
  information is conveyed only by narration or text;
- missing: a required participant, action or relationship is not depicted;
- misleading: a visible event contradicts the narration or invents causality;
- not-applicable: an intentional non-mechanism beat, with a specific rationale.

Separate a plan omission from a renderer limitation. Do not repair a retained
plan invisibly or treat a schema-valid state update as proof of the narrated
action. Verify persistent visual identity, direction, timing, expected/lost
distinctions, readable labels, crop/subtitle safety, and meaningful composition
changes. A missing or misleading essential mechanism blocks editorial approval.
A reviewer must explicitly approve the exact video; technical success cannot
grant approval. No new hosted planning is authorized by this review.

## Retained GPT-5 mini pilot: pre-render plan audit

Exact retained props SHA-256:
`5354e1d73fcec76baa6e9b528337d4486e4eb8b6a8a87d9bcb2b4fd91e8b9879`.

This is a plan-level assessment, not an assessment of an unrendered cinematic
preview. Roster: Controller (0), StatusTool (1), ContextStore (2).

| Cue   | Time (s)    | Narrated concept or action                   | Actual plan evidence                      | Preliminary coverage                                               |
| ----- | ----------- | -------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| cue-1 | 0–3.80      | Agent chooses actions toward a goal          | Controller ready; role annotation         | Partial: no explicit goal/action selection                         |
| cue-2 | 3.80–6.84   | Tool performs a particular operation         | Tool processing                           | Partial: no depicted specific operation                            |
| cue-3 | 6.84–10.68  | Agent asked to check service availability    | Controller waiting; goal annotation       | Partial: service absent                                            |
| cue-4 | 10.68–13.52 | Controller decides needed information        | Controller processing; annotation         | Partial: decision mechanism unspecified                            |
| cue-5 | 13.52–16.35 | Structured request to tool                   | Delivered 0→1 request                     | Candidate for covered, subject to rendered review                  |
| cue-6 | 16.35–18.22 | Tool fetches status from service             | No event or state update; annotation only | Missing: external service and fetch interaction                    |
| cue-7 | 18.22–21.54 | Tool returns data                            | Delivered 1→0 response; tool completed    | Candidate for covered, subject to rendered review                  |
| cue-8 | 21.54–23.36 | Data does not guarantee a correct conclusion | Controller uncertain; annotation          | Partial: uncertainty shown, reasoning distinction not demonstrated |

**Plan-level decision:** Editorial approval blocked by cue-6. Preserve the plan
as accepted technical evidence; use a separately labeled authored fixture to
test whether the renderer can stage the missing mechanism. Only an explicitly
authorized reviewed plan revision or later generation can address this omission.

## Authored fixture

`examples/qualification/fp060-mechanism-fixture.json` includes the agent, tool,
external service and context, an agent-to-tool request, a tool-to-service
request, a held event, a lost return and an expected result. The invented test
scenario is deliberately separate from the retained pilot. Its captions and
placeholder audio metadata are test inputs, not synthesized narration. Assess
spatial stability, transfer readability and distinct illustrations in both
orientations; do not infer that this fixture qualifies the AI director.
