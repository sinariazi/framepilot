import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  SceneSchema, ThemeSchema, architectureArtworkForDiagram,
  queueBufferingWindows, conceptualDetailCandidates,
  type QueueBufferingDetail, type VideoFormat,
} from "@framepilot/schemas";
import { DiagramVisual } from "./DiagramScene.tsx";
import { bufferingState, bufferingRouteProgress } from "./QueueBufferingVisual.tsx";
import film from "../../../content/systems-of-tomorrow/message-queues-authored-v2.json";
import themeInput from "../../../examples/theme.json";

vi.mock("remotion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("remotion")>();
  return {
    ...actual,
    Img: ({ src, alt, style }: ComponentProps<typeof actual.Img>) =>
      createElement("img", { src, alt, style }),
  };
});

const detail: QueueBufferingDetail = {
  kind: "queue-buffering-v1",
  producerId: "order",
  queueId: "queue",
  consumerId: "worker",
  anchor: "the backlog grows",
  drainAnchor: "consumers can catch up",
};
const old = SceneSchema.parse(film.authoredStoryboard.scenes.find(s => s.id === "authored-05"));
if (old.type !== "diagram" || !("objectVersion" in old.props))
  throw Error("Expected existing documentary diagram.");
const scene = SceneSchema.parse({
  ...old,
  conceptualDetail: detail,
  props: { ...old.props, artworkPresentation: architectureArtworkForDiagram(old.props, 2) },
});
if (scene.type !== "diagram") throw Error("Expected diagram.");
const theme = ThemeSchema.parse(themeInput);
const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];
// Synthetic timing only. Actual retained captions are qualified separately.
const captions = [
  { id: "a", startMs: 2000, endMs: 5000, text: "During a temporary spike, the backlog grows;" },
  { id: "b", startMs: 5000, endMs: 8000, text: "afterward, consumers can catch up." },
];
const timing = queueBufferingWindows(detail, captions, 30, 300);

describe("opt-in qualitative queue buffering", () => {
  it("uses the actual approved narration and graph, without changing ordinary scene meaning", () => {
    expect(scene.narration).toBe(old.narration);
    expect(scene.props.nodes).toEqual(old.props.nodes);
    expect(scene.props.edges).toEqual(old.props.edges);
    expect(old.conceptualDetail).toBeUndefined();
    expect(conceptualDetailCandidates(old.narration)).toEqual([]);
  });
  it("rejects missing roles, incorrect routes, invented phrases and reversed phases", () => {
    for (const bad of [
      { ...scene, conceptualDetail: { ...detail, queueId: "order" } },
      { ...scene, conceptualDetail: { ...detail, drainAnchor: "invented recovery" } },
      { ...scene, conceptualDetail: { ...detail, anchor: detail.drainAnchor, drainAnchor: detail.anchor } },
      { ...scene, props: { ...scene.props, edges: [{ from: "queue", to: "order" }, { from: "queue", to: "worker" }] } },
      { ...scene, visualIntent: undefined },
    ]) expect(SceneSchema.safeParse(bad).success).toBe(false);
  });
  it("allocates measured windows, including two phases in one caption", () => {
    expect(timing).toEqual({ growth: { startFrame: 60, endFrame: 150 }, drain: { startFrame: 150, endFrame: 240 } });
    expect(queueBufferingWindows(detail, [{
      id: "merged", startMs: 2000, endMs: 8000,
      text: captions.map(c => c.text).join(" "),
    }], 30, 300)).toEqual(timing);
    expect(() => queueBufferingWindows(detail, captions.slice(0, 1), 30, 300)).toThrow();
    expect(() => queueBufferingWindows(detail, captions, 30, 150)).toThrow();
  });
  it("accumulates then drains deterministically, without claiming an empty queue", () => {
    expect(bufferingState(timing, 59)).toEqual({ phase: "baseline", amount: 1 });
    expect(bufferingState(timing, 149)).toEqual({ phase: "growth", amount: 5 });
    expect(bufferingState(timing, 239)).toEqual({ phase: "drain", amount: 2 });
    expect(bufferingState(timing, 299)).toEqual(bufferingState(timing, 239));
    expect(bufferingState(undefined, 299)).toEqual({ phase: "baseline", amount: 1 });
  });
  it("shows direction only within measured half-open windows", () => {
    expect(bufferingRouteProgress(timing.growth, 59)).toBeUndefined();
    expect(bufferingRouteProgress(timing.growth, 60)).toBe(0);
    expect(bufferingRouteProgress(timing.growth, 149)).toBe(1);
    expect(bufferingRouteProgress(timing.growth, 150)).toBeUndefined();
    expect(bufferingRouteProgress(undefined, 60)).toBeUndefined();
  });
  it.each(formats)("renders the explicit treatment through the canonical DiagramVisual at $width", format => {
    const render = (frame: number) => renderToStaticMarkup(createElement(DiagramVisual, {
      scene, theme, format, frame, durationInFrames: 300, seed: 1, captions,
    }));
    const growth = render(149), drain = render(239);
    expect(growth).toContain('data-conceptual-composition="queue-buffering-v1"');
    expect(growth).toContain('data-buffer-phase="growth"');
    expect(drain).toContain('data-buffer-phase="drain"');
    expect(growth.match(/data-buffer-route=/g)).toHaveLength(2);
    expect(growth.match(/data-architecture-artwork=/g)).toHaveLength(3);
    expect(growth).toContain("Illustrative workload");
    expect(drain).toContain("Consumers can catch up when capacity permits");
    expect(growth).toContain('data-buffer-flow-marker="order:queue"');
    expect(drain).toContain('data-buffer-flow-marker="queue:worker"');
    const end = render(299);
    expect(end).not.toContain("data-buffer-flow-marker");
    expect(end).toContain("Buffering buys time, not capacity");
  });
});
