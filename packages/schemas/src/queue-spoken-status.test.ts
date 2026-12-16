import { describe, expect, it } from "vitest";
import { SceneSchema } from "./scenes.ts";
import {
  queueExampleIssue,
  queueExampleNarration,
  queueExamplePlan,
} from "./queue-worked-example.ts";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v1.json" with { type: "json" };
import correction from "../../../content/systems-of-tomorrow/message-queues-authored-v1.scene-04-correction.json" with { type: "json" };

describe("speech-friendly HTTP Accepted worked example", () => {
  const original = SceneSchema.parse(film.authoredStoryboard.scenes[3]);
  if (original.type !== "diagram" || !original.queueExample)
    throw Error("Missing authored queue example");
  const example = { ...original.queueExample, acknowledge: correction.after };

  it("preserves the previous canonical numeric contract and permits the exact spoken variant", () => {
    expect(queueExampleIssue(original.queueExample!)).toBeUndefined();
    expect(queueExampleIssue(example)).toBeUndefined();
    const scene = SceneSchema.parse({
      ...original,
      queueExample: example,
      narration: queueExampleNarration(example),
    });
    expect(scene.props).toEqual(original.props);
    const captions = [
      example.request,
      example.enqueue,
      example.acknowledge,
      example.receive,
      example.process,
    ].map((text, i) => ({
      id: "cue-" + i,
      text,
      startMs: i * 1000,
      endMs: (i + 1) * 1000,
    }));
    const plan = queueExamplePlan(
      "Accept work before completion",
      example,
      captions,
    );
    expect(plan.operations.find((op) => op.id === "acknowledge")?.text).toBe(
      "202 Accepted",
    );
    expect(
      plan.events.find((event) => event.action === "acknowledge")?.captionId,
    ).toBe("cue-2");
  });

  it.each([
    "The API returns 200 Accepted to the client.",
    "The API returns an HTTP OK response to the client.",
    "The API returns an HTTP Accepted response to the client. Status 200.",
    "The API returns an accepted response to the client.",
  ])("rejects other or ambiguous statuses: %s", (acknowledge) => {
    expect(queueExampleIssue({ ...example, acknowledge })).toBeDefined();
  });
});
