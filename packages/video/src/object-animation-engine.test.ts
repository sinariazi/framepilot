import { describe, expect, it } from "vitest";
import type { VideoFormat } from "@framepilot/schemas";
import {
  compileObjectAnimation,
  sampleObjectRoute,
} from "./object-animation-engine.ts";
import {
  layoutObjectDiagram,
  segmentCrossesDiagramRect,
} from "./object-diagram-layout.ts";
import agent from "../../../examples/object-diagram-agent.json";
import distributed from "../../../examples/object-diagram-distributed.json";

const landscape: VideoFormat = { width: 1920, height: 1080, fps: 30 };
const portrait: VideoFormat = { width: 1080, height: 1920, fps: 30 };
const diagram = {
  objectVersion: 1,
  title: "Request and response",
  layout: "horizontal",
  animation: "flow",
  nodes: [
    { id: "client", label: "Browser", kind: "browser" },
    { id: "api", label: "API", kind: "api" },
  ],
  groups: [],
  edges: [
    { from: "client", to: "api" },
    { from: "api", to: "client" },
  ],
};

const enter = {
  id: "enter",
  type: "enter",
  nodeId: "client",
  startFrame: 10,
  endFrame: 20,
};
const exit = {
  ...enter,
  id: "exit",
  type: "exit",
  startFrame: 70,
  endFrame: 80,
};
const draw = {
  id: "draw",
  type: "draw",
  from: "client",
  to: "api",
  startFrame: 20,
  endFrame: 30,
};
const packet = {
  ...draw,
  id: "request",
  type: "packet",
  startFrame: 30,
  endFrame: 40,
};
const response = {
  ...packet,
  id: "response",
  from: "api",
  to: "client",
  startFrame: 40,
  endFrame: 50,
};

function compile(events: unknown[], format = landscape) {
  return compileObjectAnimation(
    {
      diagram,
      plan: { animationVersion: 1, durationInFrames: 90, events },
    },
    format,
    90,
  );
}

describe("deterministic object animation frame evaluation", () => {
  it("uses a static fully visible diagram for an explicit empty plan", () => {
    const engine = compile([]);
    expect(engine.at(0).nodes.map((node) => node.opacity)).toEqual([1, 1]);
    expect(engine.at(0).edges.map((edge) => edge.progress)).toEqual([1, 1]);
    expect(engine.at(89)).toEqual({ ...engine.at(0), frame: 89 });
  });

  it("keeps entry and exit state across event boundaries", () => {
    const engine = compile([exit, enter]);
    const opacity = (frame: number) => engine.at(frame).nodes[0]!.opacity;
    expect(opacity(0)).toBe(0);
    expect(opacity(9)).toBe(0);
    expect(opacity(10)).toBeCloseTo(0.1);
    expect(opacity(19)).toBe(1);
    expect(opacity(69)).toBe(1);
    expect(opacity(70)).toBeCloseTo(0.9);
    expect(opacity(79)).toBe(0);
    expect(opacity(89)).toBe(0);
    expect(engine.at(89).edges.every((edge) => edge.opacity === 0)).toBe(true);
  });

  it("preserves completed edge drawing and samples directed packets", () => {
    const engine = compile([enter, draw, packet, response]);
    const edge = (frame: number) => engine.at(frame).edges[0]!;
    expect(edge(19).progress).toBe(0);
    expect(edge(20).progress).toBeCloseTo(0.1);
    expect(edge(29).progress).toBe(1);
    expect(edge(30).packet?.position).toEqual(edge(30).points[0]);
    expect(edge(39).packet?.position).toEqual(edge(39).points.at(-1));
    expect(edge(40).packet).toBeNull();
    const back = engine.at(40).edges[1]!;
    expect(back.packet?.eventId).toBe("response");
    expect(back.packet?.position).toEqual(back.points[0]);
    expect(engine.at(89).edges[0]!.progress).toBe(1);
  });

  it("samples one-frame events at their completed state", () => {
    const engine = compile([
      { ...enter, startFrame: 0, endFrame: 1 },
      { ...packet, startFrame: 1, endFrame: 2 },
    ]);
    expect(engine.at(0).nodes[0]!.opacity).toBe(1);
    expect(engine.at(1).edges[0]!.packet?.progress).toBe(1);
    expect(engine.at(2).edges[0]!.packet).toBeNull();
  });

  it("supports transient emphasis independently of visibility", () => {
    const engine = compile([
      enter,
      { ...enter, id: "highlight", type: "highlight" },
      {
        ...enter,
        id: "pulse",
        type: "pulse",
        startFrame: 20,
        endFrame: 29,
      },
    ]);
    expect(engine.at(9).nodes[0]!.emphasis).toBe(0);
    expect(engine.at(10).nodes[0]!.emphasis).toBe(1);
    expect(engine.at(24).nodes[0]!.emphasis).toBeCloseTo(1);
    expect(engine.at(29).nodes[0]!.emphasis).toBe(0);
  });

  it("rejects repeated visibility transitions", () => {
    expect(() =>
      compile([
        enter,
        { ...enter, id: "repeat", startFrame: 20, endFrame: 30 },
      ]),
    ).toThrow("must alternate");
  });

  it("rejects repeated drawing of one edge", () => {
    expect(() =>
      compile([draw, { ...draw, id: "again", startFrame: 30, endFrame: 40 }]),
    ).toThrow("only once");
  });

  it("rejects packets before an edge is drawn", () => {
    expect(() =>
      compile([draw, { ...packet, startFrame: 0, endFrame: 10 }]),
    ).toThrow("fully drawn");
  });

  it.each([draw, packet])(
    "rejects an invisible endpoint for $type",
    (event) => {
      expect(() =>
        compile([{ ...enter, startFrame: 50, endFrame: 60 }, event]),
      ).toThrow("visible endpoint");
    },
  );

  it("rejects an exit during a packet", () => {
    expect(() =>
      compile([packet, { ...exit, startFrame: 35, endFrame: 45 }]),
    ).toThrow("visible endpoint");
  });

  it.each([-1, 90, 1.5, NaN])("rejects invalid seek frame %s", (frame) => {
    expect(() => compile([]).at(frame)).toThrow(
      "Invalid object animation frame",
    );
  });

  it("enforces the actual frame rate duration bound", () => {
    expect(() =>
      compileObjectAnimation(
        {
          diagram,
          plan: { animationVersion: 1, durationInFrames: 7200, events: [] },
        },
        landscape,
        7200,
      ),
    ).toThrow("format-specific");
  });

  it("does not depend on seek order or mutate input or subsequent states", () => {
    const events = [enter, draw, packet, response];
    const before = structuredClone(events);
    const engine = compile(events);
    const expected = engine.at(35);
    for (const frame of [89, 0, 40, 35, 10, 35]) engine.at(frame);
    const changed = engine.at(35);
    changed.nodes[0]!.rect.x = -999;
    changed.edges[0]!.points[0]!.x = -999;
    expect(engine.at(35)).toEqual(expected);
    expect(events).toEqual(before);
  });

  it("samples physical path length, including duplicate points", () => {
    const path = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 },
    ];
    expect(sampleObjectRoute(path, 0.5)).toEqual({ x: 20, y: 0 });
    expect(sampleObjectRoute(path, 0.875)).toEqual({ x: 30, y: 5 });
    expect(sampleObjectRoute(path, 1)).toEqual({ x: 30, y: 10 });
    expect(() => sampleObjectRoute([], 0)).toThrow();
    expect(() => sampleObjectRoute(path, NaN)).toThrow();
  });

  for (const format of [landscape, portrait]) {
    it("tracks moving ports in " + format.width + "px output", () => {
      const engine = compile(
        [
          { ...enter, type: "move", direction: "up" },
          {
            ...enter,
            id: "move-api",
            type: "move",
            nodeId: "api",
            direction: "right",
          },
        ],
        format,
      );
      const original = engine.at(0);
      const moved = engine.at(14);
      expect(moved.nodes[0]!.offset.y).toBeLessThan(0);
      expect(moved.nodes[1]!.offset.x).toBeGreaterThan(0);
      for (const [index, edge] of moved.edges.entries()) {
        const from = moved.nodes[index]!.offset;
        const to = moved.nodes[1 - index]!.offset;
        const a = original.edges[index]!.points[0]!;
        const b = original.edges[index]!.points.at(-1)!;
        expect(edge.points[0]).toEqual({ x: a.x + from.x, y: a.y + from.y });
        expect(edge.points.at(-1)).toEqual({ x: b.x + to.x, y: b.y + to.y });
        for (const [i, point] of edge.points.slice(1).entries()) {
          for (const node of moved.nodes)
            expect(
              segmentCrossesDiagramRect(edge.points[i]!, point, node.rect),
            ).toBe(false);
        }
      }
      expect(engine.at(20).nodes).toEqual(original.nodes);
    });

    for (const fixture of [agent, distributed]) {
      const name = fixture.title + " " + format.width;
      it("keeps moving architecture routes clear: " + name, () => {
        const layout = layoutObjectDiagram(fixture, format, "animated");
        for (const direction of ["left", "right", "up", "down"]) {
          const events = fixture.nodes.map((node) => ({
            id: "move-" + node.id,
            nodeId: node.id,
            type: "move",
            direction,
            startFrame: 0,
            endFrame: 9,
          }));
          const engine = compileObjectAnimation(
            {
              diagram: fixture,
              plan: { animationVersion: 1, durationInFrames: 90, events },
            },
            format,
            90,
          );
          for (const frame of [0, 4, 8, 9]) {
            const state = engine.at(frame);
            for (const node of state.nodes) {
              const distance = Math.hypot(node.offset.x, node.offset.y);
              expect(distance).toBeLessThanOrEqual(4 * layout.scale);
            }
            for (const edge of state.edges) {
              for (const [i, point] of edge.points.slice(1).entries()) {
                for (const node of state.nodes)
                  expect(
                    segmentCrossesDiagramRect(
                      edge.points[i]!,
                      point,
                      node.rect,
                    ),
                  ).toBe(false);
              }
            }
          }
        }
      });
    }
  }
});

describe("caption-bound state reveal", () => {
  it("reveals and persists state without inventing outgoing traffic", () => {
    const engine = compile([
      {
        id: "blocked",
        type: "state",
        nodeId: "client",
        status: "blocked",
        startFrame: 0,
        endFrame: 30,
      },
      {
        id: "local-reject",
        type: "reject",
        nodeId: "client",
        startFrame: 30,
        endFrame: 60,
      },
      {
        id: "trial",
        type: "state",
        nodeId: "client",
        status: "trial",
        startFrame: 60,
        endFrame: 70,
      },
      {
        id: "trial-request",
        type: "probe",
        from: "client",
        to: "api",
        startFrame: 70,
        endFrame: 80,
      },
      {
        id: "success",
        type: "state",
        nodeId: "client",
        status: "succeeded",
        startFrame: 80,
        endFrame: 90,
      },
    ]);
    const node = (frame: number) => engine.at(frame).nodes[0]!;
    expect(node(0).stateProgress).toBeCloseTo(1 / 30);
    expect(node(14).stateProgress).toBeCloseTo(0.5);
    expect(node(29).stateProgress).toBe(1);
    expect(node(45).stateProgress).toBe(1);
    expect(node(45).rejection).toBeCloseTo(16 / 30);
    expect(engine.at(45).edges.every((edge) => edge.packet === null)).toBe(
      true,
    );
    expect(node(60).status).toBe("trial");
    expect(node(60).stateProgress).toBeCloseTo(0.1);
    expect(engine.at(75).edges[0]!.packet?.kind).toBe("probe");
    expect(node(89).status).toBe("succeeded");
    expect(node(89).stateProgress).toBe(1);
    expect(node(14).stateProgress).toBeCloseTo(0.5);
  });
});

describe("persistent technical architecture frame evaluation", () => {
  const standardDiagram = {
    ...diagram,
    nodes: [
      { id: "client", label: "API Gateway", kind: "api" },
      { id: "api", label: "Inventory Service", kind: "server" },
    ],
    artworkPresentation: {
      version: 2,
      nodes: [
        { nodeId: "client", assetId: "generic:application" },
        { nodeId: "api", assetId: "generic:server" },
      ],
    },
  };
  const failed = [{ nodeId: "api", status: "failed" as const }];
  const ready = {
    id: "ready",
    type: "state",
    nodeId: "api",
    status: "ready",
    startFrame: 10,
    endFrame: 20,
  };
  const trial = { ...ready, id: "trial", nodeId: "client", status: "trial" };
  function persistent(events: unknown[], format = landscape) {
    return compileObjectAnimation(
      {
        diagram: standardDiagram,
        plan: { animationVersion: 1, durationInFrames: 90, events },
      },
      format,
      90,
      failed,
    );
  }

  it.each([landscape, portrait])(
    "retains failed state and stable geometry when seeking in $width output",
    (format) => {
      const engine = persistent([ready, packet], format);
      const initial = engine.at(0);
      expect(initial.nodes[1]).toMatchObject({
        status: "failed",
        stateProgress: 1,
        opacity: 1,
      });
      expect(initial.edges[0]?.blocked).toBe(true);
      expect(engine.at(29).nodes[1]?.status).toBe("ready");
      expect(engine.at(35).edges[0]?.packet?.eventId).toBe("request");
      expect(engine.at(89).nodes.map((node) => node.rect)).toEqual(
        initial.nodes.map((node) => node.rect),
      );
      expect(engine.at(89).edges.map((edge) => edge.points)).toEqual(
        initial.edges.map((edge) => edge.points),
      );
      expect(engine.at(0)).toEqual(initial);
    },
  );

  it("rejects traffic to failed receivers, including failures mid-transfer", () => {
    expect(() => persistent([packet])).toThrow("Ordinary delivered traffic");
    expect(() =>
      persistent([
        ready,
        packet,
        {
          ...ready,
          id: "failed",
          status: "failed",
          startFrame: 35,
          endFrame: 39,
        },
      ]),
    ).toThrow("Ordinary delivered traffic");
  });

  it("permits a limited trial probe without silently recovering the receiver", () => {
    const probe = { ...packet, type: "probe" };
    const engine = persistent([trial, probe]);
    expect(engine.at(35).edges[0]?.packet?.kind).toBe("probe");
    expect(engine.at(35).edges[0]?.blocked).not.toBe(true);
    expect(engine.at(89).nodes[1]?.status).toBe("failed");
    expect(engine.at(89).edges[0]?.blocked).toBe(true);
    expect(() => persistent([probe])).toThrow("trial state");
  });

  it("rejects node movement and invalid initial node identities", () => {
    expect(() =>
      persistent([{ ...enter, type: "move", direction: "up" }]),
    ).toThrow("fixed visible nodes");
    expect(() =>
      compileObjectAnimation(
        {
          diagram: standardDiagram,
          plan: { animationVersion: 1, durationInFrames: 90, events: [] },
        },
        landscape,
        90,
        [{ nodeId: "missing", status: "failed" }],
      ),
    ).toThrow("Invalid derived technical state");
  });
});
