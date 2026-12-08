import { describe, expect, it } from "vitest";
import { compileAudioTimeline } from "@framepilot/timeline";
import {
  compileVisualRevision,
  uniqueCaptionWindow,
  resolveCaptionAnchors,
  type VisualEdit,
} from "./documentary-visual-revision.ts";
import theme from "../../../examples/theme.json" with { type: "json" };

const narration = "The client sends a request. The server replies.";
const captions = [
  { id: "c1", startMs: 0, endMs: 1000, text: "The client" },
  { id: "c2", startMs: 1000, endMs: 2000, text: "sends a request." },
  { id: "c3", startMs: 2000, endMs: 3000, text: "The server replies." },
];
const source = () =>
  compileAudioTimeline(
    {
      schemaVersion: 1,
      title: "Test",
      themeId: theme.id,
      format: { width: 1920, height: 1080, fps: 30 },
      scenes: [
        {
          id: "s",
          type: "typography",
          narration,
          estimatedDurationSec: 3,
          props: { headline: "Request", animation: "fade-up" },
        },
      ],
    },
    theme,
    [
      {
        sceneId: "s",
        asset: {
          schemaVersion: 1,
          id: "audio",
          kind: "audio",
          mimeType: "audio/wav",
          durationMs: 3000,
          sha256: "a".repeat(64),
          sizeBytes: 1000,
          createdAt: "2026-12-05T00:00:00Z",
          provenance: { source: "generated" },
        },
        captions,
        pauseAfterMs: 0,
      },
    ],
    {
      manifestId: "original",
      projectId: "project",
      revisionId: "original-revision",
      componentVersion: "0.1.0",
      seed: 42,
    },
  );
const edit: VisualEdit = {
  sceneId: "s",
  expectedNarration: narration,
  visual: {
    type: "diagram",
    props: {
      objectVersion: 1,
      title: "Request and reply",
      layout: "horizontal",
      nodes: [
        { id: "client", label: "Client", kind: "browser" },
        { id: "server", label: "Server", kind: "server" },
      ],
      groups: [],
      edges: [
        { from: "client", to: "server" },
        { from: "server", to: "client" },
      ],
      animation: "reveal",
    },
  },
  cueAnchors: [
    { type: "packet", edge: "client:server", phrase: "client sends" },
    { type: "packet", edge: "server:client", phrase: "server replies" },
  ],
};
const identity = { id: "new-manifest", revisionId: "new-revision" };

describe("measured visual-only revisions", () => {
  it("finds unique token windows even across adjacent captions", () => {
    expect(uniqueCaptionWindow(captions, "CLIENT sends")).toEqual({
      startCaptionId: "c1",
      endCaptionId: "c2",
    });
    expect(() => uniqueCaptionWindow(captions, "the")).toThrow("Ambiguous");
    expect(() => uniqueCaptionWindow(captions, "invented")).toThrow("absent");
    expect(() => uniqueCaptionWindow(captions, "send")).toThrow("absent");
  });
  it("merges shared caption windows only in verified spoken phrase order", () => {
    const shared = [{ id: "shared", startMs: 0, endMs: 3000, text: narration }];
    const anchors = edit.cueAnchors!;
    expect(resolveCaptionAnchors(shared, anchors)).toEqual([
      {
        type: "packet",
        edge: "client:server",
        startCaptionId: "shared",
        endCaptionId: "shared",
      },
      {
        type: "packet",
        edge: "server:client",
        startCaptionId: "shared",
        endCaptionId: "shared",
      },
    ]);
    expect(() => resolveCaptionAnchors(shared, [...anchors].reverse())).toThrow(
      "spoken order",
    );
  });
  it("preserves exact audio, captions and clock while binding directed packets", () => {
    const old = source();
    const before = structuredClone(old);
    const result = compileVisualRevision(old, [edit], identity);
    expect(old).toEqual(before);
    expect(result.manifest.assets).toEqual(old.assets);
    expect(result.manifest.durationInFrames).toBe(90);
    const entry = result.manifest.scenes[0]!;
    expect(entry.audioAssetId).toBe("audio");
    expect(entry.audioDurationMs).toBe(3000);
    expect(entry.captions).toEqual(captions);
    expect(entry.scene.narration).toBe(narration);
    expect(entry.scene.type).toBe("diagram");
    expect(entry.choreography?.source.revisionId).toBe(identity.revisionId);
    expect(entry.choreography?.objectAnimation.plan.events).toMatchObject([
      {
        type: "packet",
        from: "client",
        to: "server",
        startFrame: 0,
        endFrame: 60,
      },
      {
        type: "packet",
        from: "server",
        to: "client",
        startFrame: 60,
        endFrame: 90,
      },
    ]);
    expect(result.results).toEqual([
      { sceneId: "s", status: "bound", cues: 2 },
    ]);
  });
  it("retains a static diagram when timing cannot be proven", () => {
    const result = compileVisualRevision(
      source(),
      [
        {
          ...edit,
          cueAnchors: [
            { type: "packet", edge: "client:server", phrase: "the" },
          ],
        },
      ],
      identity,
    );
    expect(result.results[0]?.status).toBe("unresolved");
    expect(result.manifest.scenes[0]?.choreography).toBeUndefined();
  });
  it("rejects changed source text, duplicate edits, and reuse of the frozen identity", () => {
    expect(() =>
      compileVisualRevision(
        source(),
        [{ ...edit, expectedNarration: "Changed" }],
        identity,
      ),
    ).toThrow("binding changed");
    expect(() =>
      compileVisualRevision(source(), [edit, edit], identity),
    ).toThrow("Unique");
    expect(() =>
      compileVisualRevision(source(), [edit], { ...identity, id: "original" }),
    ).toThrow("New revision");
  });
});
