import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  captionBoundaryFrame,
  compileChannelExecutionPlanV1,
  compileExecutionLayout,
} from "@framepilot/schemas";
import { executionFixture } from "../../schemas/src/channel-execution-plan.fixture.ts";
import { cacheExecutionFixture } from "../../schemas/src/channel-cache-execution.fixture.ts";
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "../../schemas/src/channel-semantic-plan.fixture.ts";
import { semanticChoreography } from "../../schemas/src/channel-semantic-choreography.fixture.ts";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";
import {
  ArchitectureExecutionDiagram,
  architectureExecutionLayout,
} from "./ArchitectureExecutionDiagram.tsx";

describe("semantic composition frame preview", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    it("renders distinct event semantics at " + format.width, () => {
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(ChannelSemanticVisualFrame, {
            profile: semanticProfile,
            reference: semanticReference,
            source: semanticSource,
            plan: semanticPlan,
            format,
            frame,
            captionMode: "sidecar",
          }),
        );
      const loss = render(90);
      expect(loss).toContain('data-semantic-loss="true"');
      expect(loss).not.toContain('data-semantic-packet="true"');
      const waiting = render(captionBoundaryFrame(6440, 30));
      expect(waiting).toContain('data-semantic-event="expected"');
      expect(waiting).toContain('data-semantic-direction="right-to-left"');
      expect(waiting).toContain('stroke-dasharray="9 7"');
      expect(waiting).not.toContain('data-semantic-packet="true"');
      expect(waiting).toContain("Acknowledgment · expected");
      expect(waiting).toContain("Sender ← Receiver");
      const retry = render(captionBoundaryFrame(11920, 30));
      expect(retry).toContain('data-semantic-event="delivered"');
      expect(retry).toContain('data-semantic-packet="true"');
      expect(retry).toContain("Retry · in transit");
      expect(retry).toContain('data-semantic-direction="left-to-right"');
      const returnStart = render(captionBoundaryFrame(13880, 30));
      const left = 95;
      const right = format.width > format.height ? 1105 : 580;
      expect(retry).toContain(`data-semantic-packet="true" cx="${left}"`);
      expect(returnStart).toContain('data-semantic-direction="right-to-left"');
      expect(returnStart).toContain(
        `data-semantic-packet="true" cx="${right}"`,
      );
      const final = render(767);
      expect(final).toContain("Acknowledgment · delivered");
      expect(final).toContain(`data-semantic-packet="true" cx="${left}"`);
      expect(final).toContain(
        'data-semantic-annotation="Automatic recovery, no manual restart"',
      );
      expect(final).toContain('data-semantic-state="ready"');
      expect(final).toContain(semanticProfile.theme.accent);
      expect(render(767)).toEqual(final);
      expect(() => render(768)).toThrow();
    });
  }

  it("honors caption mode and the frozen profile reference", () => {
    const props = {
      profile: semanticProfile,
      reference: semanticReference,
      source: semanticSource,
      plan: semanticPlan,
      format: { width: 1920, height: 1080, fps: 30 },
      frame: 0,
      captionMode: "burned-in" as const,
    };
    expect(
      renderToStaticMarkup(createElement(ChannelSemanticVisualFrame, props)),
    ).toContain(semanticSource.captions[0]!.text);
    expect(() =>
      renderToStaticMarkup(
        createElement(ChannelSemanticVisualFrame, {
          ...props,
          reference: { ...semanticReference, presetVersion: 999 },
        }),
      ),
    ).toThrow(/identity or version mismatch/);
  });
});

describe("opt-in semantic choreography", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ]) {
    it(
      "animates focus and waiting without inventing packet delivery at " +
        format.width,
      () => {
        const render = (frame: number, animated = true) =>
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              profile: semanticProfile,
              reference: semanticReference,
              source: semanticSource,
              plan: semanticPlan,
              format,
              frame,
              captionMode: "sidecar",
              ...(animated ? { choreography: semanticChoreography } : {}),
            }),
          );
        const start = captionBoundaryFrame(6440, 30);
        const waiting = render(start);
        const later = render(start + 20);
        expect(waiting).toContain('data-semantic-shot="focus"');
        expect(waiting).toContain('data-semantic-clock-progress="0"');
        expect(later).not.toContain('data-semantic-clock-progress="0"');
        expect(later).not.toEqual(waiting);
        expect(render(captionBoundaryFrame(20560, 30))).toContain(
          'data-semantic-recap="true"',
        );
        expect(later).toContain('data-semantic-event="expected"');
        expect(later).not.toContain('data-semantic-packet="true"');
        expect(render(captionBoundaryFrame(9160, 30))).toContain(
          'data-semantic-clock-progress="1"',
        );
        expect(render(767)).toContain('data-semantic-state="ready"');
        expect(render(767)).toContain("Acknowledgment · delivered");
        expect(render(start + 20)).toEqual(later);
        expect(render(start, false)).not.toContain("data-semantic-shot");
        expect(render(start, false)).not.toContain(
          "data-semantic-clock-progress",
        );
      },
    );
  }
});

describe("editorial composition cuts", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ]) {
    it(
      "reframes the same semantic plan with independent state motion at " +
        format.width,
      () => {
        const render = (
          frame: number,
          presentation: unknown = "editorial-v1",
        ) =>
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              profile: semanticProfile,
              reference: semanticReference,
              source: semanticSource,
              plan: semanticPlan,
              format,
              frame,
              captionMode: "burned-in",
              choreography: semanticChoreography,
              presentation,
            }),
          );
        const loss = render(90);
        expect(loss).toContain('data-editorial-shot="event"');
        expect(loss).toContain('data-semantic-loss="true"');
        const waiting = render(captionBoundaryFrame(6440, 30) + 10);
        expect(waiting).toContain('data-editorial-shot="focus"');
        expect(waiting).toContain("data-editorial-pulse=");
        expect(waiting).toContain(
          `data-editorial-scale="${format.width > format.height ? 0.88 : 0.94}"`,
        );
        expect(waiting).toContain("data-semantic-clock-progress=");
        expect(waiting).toContain('data-semantic-event="expected"');
        expect(waiting).not.toContain('data-semantic-packet="true"');
        const delivered = render(767);
        expect(delivered).toContain("Acknowledgment · delivered");
        expect(delivered).toContain('data-semantic-direction="right-to-left"');
        expect(delivered).toContain('data-semantic-state="ready"');
        expect(delivered).toContain(
          'data-semantic-annotation="Automatic recovery, no manual restart"',
        );
        const recap = render(captionBoundaryFrame(20560, 30));
        expect(recap).toContain('data-editorial-shot="recap"');
        const left = format.width > format.height ? 240 : 135;
        const right = format.width > format.height ? 960 : 540;
        for (const [ms, from, to] of [
          [0, left, right],
          [3160, left, right],
          [6440, right, left],
          [9160, right, left],
          [11920, left, right],
          [13880, right, left],
          [17760, right, left],
          [20560, right, left],
          [22720, right, left],
        ] as const) {
          const markup = render(captionBoundaryFrame(ms, 30));
          const anchors = Array.from(
            markup.matchAll(/data-editorial-anchor-x="([^"]+)"/g),
            (match) => Number(match[1]),
          );
          expect(anchors.slice(0, 2)).toEqual([left, right]);
          expect(markup).toContain(`data-editorial-lane-from="${from}"`);
          expect(markup).toContain(`data-editorial-lane-to="${to}"`);
          const lane = Number(
            markup.match(/data-editorial-lane-label-y="([^"]+)"/)?.[1],
          );
          const bottoms = Array.from(
            markup.matchAll(/data-editorial-label-bottom="([^"]+)"/g),
            (match) => Number(match[1]),
          );
          const titleBottom = Number(
            markup.match(/data-editorial-title-bottom="([^"]+)"/)?.[1],
          );
          const tops = Array.from(
            markup.matchAll(/data-editorial-object-top="([^"]+)"/g),
            (match) => Number(match[1]),
          );
          expect(tops).toHaveLength(3);
          expect(Math.min(...tops) - titleBottom).toBeGreaterThan(8);
          expect(bottoms).toHaveLength(3);
          expect(lane - Math.max(...bottoms)).toBeGreaterThan(20);
        }
        expect(render(captionBoundaryFrame(17760, 30))).toContain(
          'data-editorial-shot="wide"',
        );
        expect(render(767)).toEqual(delivered);
        expect(() => render(767, "unknown")).toThrow(/editorial presentation/i);
      },
    );
  }

  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ]) {
    it(
      "renders non-transfer overview and focus layouts at " + format.width,
      () => {
        const plan = {
          ...semanticPlan,
          cues: semanticPlan.cues.map((cue) => ({
            ...cue,
            event: { kind: "none" as const },
          })),
        };
        const choreography = {
          ...semanticChoreography,
          cues: semanticChoreography.cues.map((cue) =>
            cue.shot === "event" ? { ...cue, shot: "wide" as const } : cue,
          ),
        };
        const render = (frame: number) =>
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              profile: semanticProfile,
              reference: semanticReference,
              source: semanticSource,
              plan,
              format,
              frame,
              captionMode: "burned-in",
              choreography,
              presentation: "editorial-v1",
            }),
          );
        const overview = render(0);
        const focus = render(captionBoundaryFrame(6440, 30) + 10);
        expect(overview).toContain('data-editorial-shot="wide"');
        expect(focus).toContain('data-editorial-shot="focus"');
        expect(focus).not.toContain("data-semantic-event=");
        expect(focus).toContain("data-semantic-clock-progress=");
        const scales = Array.from(
          focus.matchAll(/data-editorial-scale="([^"]+)"/g),
          (match) => Number(match[1]),
        );
        expect(scales).toHaveLength(3);
        expect(scales[2]!).toBeGreaterThan(scales[0]!);
        expect(scales[2]!).toBeGreaterThan(scales[1]!);
        expect(render(0)).toEqual(overview);
      },
    );
  }

  it("requires a validated motion track and preserves legacy selection", () => {
    const props = {
      profile: semanticProfile,
      reference: semanticReference,
      source: semanticSource,
      plan: semanticPlan,
      format: { width: 1920, height: 1080, fps: 30 },
      frame: 0,
      captionMode: "sidecar" as const,
    };
    expect(() =>
      renderToStaticMarkup(
        createElement(ChannelSemanticVisualFrame, {
          ...props,
          presentation: "editorial-v1",
        }),
      ),
    ).toThrow(/requires valid choreography/);
    expect(
      renderToStaticMarkup(createElement(ChannelSemanticVisualFrame, props)),
    ).not.toContain("data-semantic-editorial");
  });
});

describe("execution-driven channel visual frame", () => {
  const f = executionFixture();
  const profile = structuredClone(semanticProfile);
  profile.revision++;
  profile.channel.visual.editorialPack = {
    version: 1,
    allowedAssets: ["queue"],
  };
  const reference = { ...semanticReference, presetVersion: profile.revision };
  const props = {
    profile,
    reference,
    source: f.source,
    plan: f.plan,
    format: { width: 1920, height: 1080, fps: 30 },
    captionMode: "sidecar" as const,
    frame: 0,
  };
  const render = (frame: number) =>
    renderToStaticMarkup(
      createElement(ChannelSemanticVisualFrame, { ...props, frame }),
    );
  it("uses the same measured execution clock for client, queue, code and worker", () => {
    const result = compileChannelExecutionPlanV1(f.source, f.plan);
    const ack = result.events.find((e) => e.action === "acknowledge")!;
    const start = result.events.find((e) => e.action === "start-work")!;
    const pending = render(ack.frame);
    expect(pending).toContain('data-execution-state="pending"');
    expect(pending).toContain('data-execution-state="queued"');
    const accepted = render(ack.endFrame - 1);
    expect(accepted).toContain('data-execution-state="acknowledged"');
    expect(accepted).toContain('data-execution-state="queued"');
    expect(accepted).toContain(
      'data-execution-operation="reply" data-line-active="true"',
    );
    const running = render(start.endFrame - 1);
    expect(running).toContain('data-execution-state="acknowledged"');
    expect(running).toContain('data-execution-state="running"');
    expect(running).not.toContain('data-execution-state="queued"');
    expect(render(f.source.durationInFrames - 1)).toContain(
      'data-execution-state="completed"',
    );
    expect(render(ack.endFrame - 1)).toEqual(accepted);
  });
  it("reveals participants and their code only at the authored caption anchor", () => {
    const plan = {
      ...f.plan,
      introductions: [{ actor: "worker", captionId: f.source.captions[3]!.id }],
    };
    const result = compileChannelExecutionPlanV1(f.source, plan);
    const start = result.events.find((e) => e.action === "start-work")!;
    const markup = (frame: number) =>
      renderToStaticMarkup(
        createElement(ChannelSemanticVisualFrame, { ...props, plan, frame }),
      );
    expect(markup(start.frame - 1)).not.toContain(
      'data-execution-actor="worker"',
    );
    expect(markup(start.frame - 1)).not.toContain(
      'data-execution-operation="process"',
    );
    expect(markup(start.frame)).toContain('data-execution-actor="worker"');
    expect(markup(start.frame)).toContain('data-execution-operation="process"');
    const ack = result.events.find((e) => e.action === "acknowledge")!;
    expect(markup(ack.frame)).toContain(">ACK</text>");
    expect(markup(start.endFrame - 1)).toContain(
      'data-execution-state="running"',
    );
    expect(markup(start.frame - 1)).toEqual(markup(start.frame - 1));
  });

  it("rejects unapproved assets, incompatible presentation and unsupported formats", () => {
    const markup = (
      patch: Partial<Parameters<typeof ChannelSemanticVisualFrame>[0]>,
    ) =>
      renderToStaticMarkup(
        createElement(ChannelSemanticVisualFrame, { ...props, ...patch }),
      );
    expect(() =>
      markup({ profile: semanticProfile, reference: semanticReference }),
    ).toThrow(/Unsupported execution preview/);
    expect(() =>
      markup({ format: { width: 1080, height: 1920, fps: 30 } }),
    ).toThrow(/Unsupported execution preview/);
    expect(() => markup({ presentation: "editorial-v1" })).toThrow(
      /legacy presentation/,
    );
    expect(markup({ captionMode: "burned-in" })).toContain(
      f.source.captions[0]!.text,
    );
  });
});

describe("architecture-first execution composition", () => {
  function example() {
    const f = executionFixture();
    f.plan.composition = "architecture-v1";
    f.plan.title = "Background notification delivery";
    // Synthetic fixture captions, not an actual narration or generated plan.
    const captions = [
      "Two clients submit notification requests.",
      "The service publishes both messages to the queue.",
      "Both clients receive an accepted response.",
      "The worker receives the queued messages.",
      "The illustrative jobs complete.",
      "Both requests have been acknowledged.",
      "No messages remain available in the queue.",
      "The example shows completed background work.",
      "Acknowledgement and completion are separate events.",
    ];
    f.source.captions.forEach((c, i) => {
      c.text = captions[i]!;
    });
    f.plan.actors[1]!.label = "Notification service";
    f.plan.actors[3]!.label = "Notification worker";
    f.plan.requests[0]!.label = "Email A";
    f.plan.actors.push({
      id: "client-b",
      label: "Second client",
      kind: "client",
    });
    f.plan.routes.push(
      { from: "client-b", to: "service" },
      { from: "service", to: "client-b" },
    );
    f.plan.requests.push({
      ...f.plan.requests[0]!,
      id: "b",
      client: "client-b",
      label: "Email B",
    });
    f.plan.events = f.plan.events.flatMap((e) => [e, { ...e, request: "b" }]);
    f.plan.introductions = [
      { actor: "worker", captionId: f.source.captions[3]!.id },
    ];
    const profile = structuredClone(semanticProfile);
    profile.revision++;
    profile.channel.visual.editorialPack = {
      version: 1,
      allowedAssets: ["queue"],
    };
    return {
      ...f,
      profile,
      reference: { ...semanticReference, presetVersion: profile.revision },
    };
  }
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ]) {
    it(
      "keeps grouped clients, queue contents and actor positions synchronized at " +
        format.width,
      () => {
        const f = example();
        const compiled = compileChannelExecutionPlanV1(f.source, f.plan);
        const render = (frame: number) =>
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              ...f,
              format,
              frame,
              captionMode: "sidecar",
            }),
          );
        const enqueue = compiled.events.filter((e) => e.action === "enqueue");
        const delivery = compiled.events.filter(
          (e) => e.action === "start-work",
        );
        const first = render(enqueue[0]!.frame);
        const filled = render(enqueue[1]!.endFrame - 1);
        expect(first).toContain('data-queue-occupancy="0"');
        expect(filled).toContain('data-queue-occupancy="2"');
        expect(filled).toContain('data-execution-actor="client-b"');
        expect(filled).not.toContain('data-execution-actor="worker"');
        expect(render(delivery[0]!.endFrame - 1)).toContain(
          'data-queue-occupancy="1"',
        );
        const drained = render(delivery[1]!.endFrame - 1);
        expect(drained).toContain('data-queue-occupancy="0"');
        expect(drained).toContain('data-execution-state="running"');
        expect(drained).toContain('data-execution-actor="worker"');
        const position = (markup: string) =>
          markup.match(
            /data-execution-actor="service" data-execution-position="([^"]+)"/,
          )?.[1];
        expect(position(first)).toBeDefined();
        expect(position(first)).toBe(position(drained));
        expect(render(enqueue[1]!.endFrame - 1)).toEqual(filled);
        expect(first).toContain('data-execution-composition="architecture-v1"');
        expect(render(0)).not.toContain('data-trace-code="true"');
      },
    );
  }
  it("rejects unsupported extra routes instead of inventing layout connections", () => {
    const f = example();
    f.plan.routes.push({ from: "client-b", to: "queue" });
    expect(() =>
      renderToStaticMarkup(
        createElement(ChannelSemanticVisualFrame, {
          ...f,
          format: { width: 1920, height: 1080, fps: 30 },
          frame: 0,
          captionMode: "sidecar",
        }),
      ),
    ).toThrow(/Unsupported execution preview/);
  });
});

describe("cache and database presentation", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ]) {
    it("renders stored data only after arrival at " + format.width, () => {
      const fixture = cacheExecutionFixture();
      // Static rendering tests use original eligible glyphs; source assets are
      // staged only for actual playback.
      delete fixture.plan.artworkPresentation;
      const profile = structuredClone(semanticProfile);
      profile.revision++;
      profile.channel.visual.editorialPack = {
        version: 1,
        allowedAssets: ["database"],
      };
      const reference = {
        ...semanticReference,
        presetVersion: profile.revision,
      };
      const compiled = compileChannelExecutionPlanV1(
        fixture.source,
        fixture.plan,
      );
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(ChannelSemanticVisualFrame, {
            ...fixture,
            profile,
            reference,
            format,
            frame,
            captionMode: "sidecar",
          }),
        );
      const fill = compiled.events.find((e) => e.action === "cache-fill")!;
      const hit = compiled.events.find((e) => e.action === "cache-hit")!;
      expect(render(fill.frame)).toContain(
        'data-execution-store="cache" data-record-count="0"',
      );
      expect(render(fill.endFrame - 1)).toContain(
        'data-execution-store="cache" data-record-count="1"',
      );
      expect(render(hit.endFrame - 1)).toContain(">HIT</text>");
      expect(render(0)).not.toContain('data-execution-actor="db"');
      expect(render(fill.frame)).toContain(
        'data-execution-store="database" data-record-count="1"',
      );
    });
  }
});

describe("connected architecture execution presentation", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ]) {
    it(
      "anchors opposing directions to separate visible participant ports at " +
        format.width,
      () => {
        const f = cacheExecutionFixture();
        const resolved = {
          ...compileExecutionLayout(f.source, f.plan, format, "sidecar"),
          profile: semanticProfile,
        };
        const layout = architectureExecutionLayout(resolved);
        for (const { from, to } of f.plan.routes) {
          const lane = layout.route(from, to);
          const boundary = (id: string, p: { x: number; y: number }) => {
            const center = layout.points.get(id)!;
            return Math.max(
              Math.abs(p.x - center.x) / layout.halfWidth,
              Math.abs(p.y - center.y) / layout.halfHeight,
            );
          };
          expect(boundary(from, lane.start)).toBeCloseTo(1, 10);
          expect(boundary(to, lane.end)).toBeCloseTo(1, 10);
          expect(lane.at(0)).toEqual(lane.start);
          expect(lane.at(1)).toEqual(lane.end);
          const reverse = layout.route(to, from);
          expect(
            Math.hypot(
              lane.start.x - reverse.end.x,
              lane.start.y - reverse.end.y,
            ),
          ).toBeGreaterThan(15);
        }
        const points = [...layout.points.values()];
        for (const point of points) {
          expect(point.x - layout.halfWidth).toBeGreaterThan(0);
          expect(point.x + layout.halfWidth).toBeLessThan(layout.width);
          expect(point.y - layout.halfHeight).toBeGreaterThan(92);
          expect(point.y + layout.halfHeight).toBeLessThan(
            layout.portrait ? 1108 : 740,
          );
        }
        for (let i = 0; i < points.length; i++)
          for (let j = i + 1; j < points.length; j++) {
            const a = points[i]!,
              b = points[j]!;
            expect(
              Math.abs(a.x - b.x) >= 2 * layout.halfWidth ||
                Math.abs(a.y - b.y) >= 2 * layout.halfHeight,
            ).toBe(true);
          }
      },
    );
    it(
      "emphasizes actual events without changing cache state or the authored plan at " +
        format.width,
      () => {
        const f = cacheExecutionFixture();
        delete f.plan.artworkPresentation;
        const before = structuredClone(f);
        const resolved = {
          ...compileExecutionLayout(f.source, f.plan, format, "sidecar"),
          profile: semanticProfile,
        };
        const render = (frame: number) =>
          renderToStaticMarkup(
            createElement(ArchitectureExecutionDiagram, {
              resolved,
              current: resolved.compiled.at(frame),
              frame,
              captionMode: "sidecar",
            }),
          );
        const miss = resolved.compiled.events.find(
          (e) => e.action === "cache-miss",
        )!;
        const fill = resolved.compiled.events.find(
          (e) => e.action === "cache-fill",
        )!;
        const hit = resolved.compiled.events.find(
          (e) => e.action === "cache-hit",
        )!;
        const duringMiss = render(miss.frame);
        expect(duringMiss).toContain(
          'data-execution-participant-boundary="true"',
        );
        expect(duringMiss).toContain('data-execution-phase="cache-miss"');
        expect(duringMiss).toContain("Cache miss response");
        expect(duringMiss).toContain('data-execution-role="cache"');
        expect(duringMiss).toContain("CACHE STORAGE");
        expect(duringMiss).toContain('data-execution-focus="active"');
        expect(duringMiss).toContain("ACTIVE OPERATIONS");
        expect(duringMiss).not.toContain("ACTIVE PSEUDOCODE");
        expect(render(fill.frame)).toContain(
          'data-execution-store="cache" data-record-count="0"',
        );
        expect(render(fill.endFrame - 1)).toContain(
          'data-execution-store="cache" data-record-count="1"',
        );
        expect(render(hit.frame)).toContain('data-execution-phase="cache-hit"');
        expect(render(hit.frame)).toContain("Cache hit response");
        expect(render(hit.frame)).not.toContain(
          'data-execution-transfer="call"',
        );
        expect(render(miss.frame)).toEqual(duringMiss);
        expect(f).toEqual(before);
      },
    );
  }
});
