import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  architectureArtworkForDiagram,
  ObjectAnimationPlanSchema,
  ObjectDiagramPropsSchema,
  ThemeSchema,
  type ObjectAnimationPlan,
  type VideoFormat,
} from "@framepilot/schemas";
import { ObjectDiagramVisual } from "./ObjectDiagramVisual.tsx";
import { compileObjectAnimation } from "./object-animation-engine.ts";
import { layoutObjectDiagram } from "./object-diagram-layout.ts";
import themeInput from "../../../examples/theme.json";

const diagram = ObjectDiagramPropsSchema.parse({
  objectVersion: 1,
  title: "Request and response",
  layout: "horizontal",
  animation: "flow",
  nodes: [
    { id: "client", label: "Browser", kind: "browser" },
    { id: "api", label: "API", kind: "api", groupId: "cloud" },
  ],
  groups: [{ id: "cloud", label: "Cloud" }],
  edges: [
    { from: "client", to: "api" },
    { from: "api", to: "client" },
  ],
});
const theme = ThemeSchema.parse(themeInput);
const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];
const plan = ObjectAnimationPlanSchema.parse({
  animationVersion: 1,
  durationInFrames: 90,
  events: [
    {
      id: "enter",
      type: "enter",
      nodeId: "client",
      startFrame: 0,
      endFrame: 10,
    },
    {
      id: "draw",
      type: "draw",
      from: "client",
      to: "api",
      startFrame: 10,
      endFrame: 20,
    },
    {
      id: "request",
      type: "packet",
      from: "client",
      to: "api",
      startFrame: 20,
      endFrame: 40,
    },
    {
      id: "move",
      type: "move",
      nodeId: "api",
      direction: "up",
      startFrame: 20,
      endFrame: 40,
    },
    {
      id: "highlight",
      type: "highlight",
      nodeId: "api",
      startFrame: 20,
      endFrame: 40,
    },
    {
      id: "response",
      type: "packet",
      from: "api",
      to: "client",
      startFrame: 40,
      endFrame: 60,
    },
    {
      id: "pulse",
      type: "pulse",
      nodeId: "client",
      startFrame: 40,
      endFrame: 60,
    },
    {
      id: "exit",
      type: "exit",
      nodeId: "client",
      startFrame: 70,
      endFrame: 80,
    },
  ],
});

function render(
  format: VideoFormat,
  frame: number,
  animationPlan?: ObjectAnimationPlan,
) {
  return renderToStaticMarkup(
    createElement(ObjectDiagramVisual, {
      diagram,
      theme,
      format,
      frame,
      durationInFrames: 90,
      animationPlan,
    }),
  );
}

function group(markup: string, marker: string) {
  const opening = markup
    .split("<g")
    .find((part) => part.split(">")[0]!.includes(marker));
  if (!opening) throw new Error("Missing group: " + marker);
  return opening.split(">")[0]!;
}

describe("explicit object animation renderer", () => {
  for (const format of formats) {
    const name = format.width + "px";
    it("renders persistent entrance and exit in " + name, () => {
      const first = render(format, 0, plan);
      const entered = render(format, 9, plan);
      const exited = render(format, 89, plan);
      const node = 'data-diagram-node="client"';
      expect(first).toContain('data-animation-plan="1"');
      expect(group(first, node)).toContain('opacity="0.1"');
      expect(group(entered, node)).toContain('opacity="1"');
      expect(group(exited, node)).toContain('opacity="0"');
      expect(group(exited, 'data-diagram-edge="client:api"')).toContain(
        'opacity="0"',
      );
      expect(group(first, 'data-diagram-group="cloud"')).toContain(
        'opacity="1"',
      );
    });

    it("draws an active route then its moving packet in " + name, () => {
      const partial = render(format, 14, plan);
      expect(partial).toContain('data-active-route="client:api"');
      expect(group(partial, 'data-diagram-edge="client:api"')).toContain(
        'data-progress="0.5"',
      );
      expect(partial).not.toContain("data-object-packet");
      const request = render(format, 29, plan);
      const state = compileObjectAnimation({ diagram, plan }, format, 90).at(
        29,
      );
      const packet = state.edges[0]!.packet!;
      expect(request).toContain('data-object-packet="request"');
      expect(request).toContain('data-active-route="client:api"');
      expect(request).not.toContain('data-active-route="api:client"');
      expect(request).toContain(
        `cx="${packet.position.x}" cy="${packet.position.y}"`,
      );
      expect(request.indexOf('data-object-packet="request"')).toBeGreaterThan(
        request.indexOf('data-diagram-node="api"'),
      );
      const response = render(format, 49, plan);
      expect(response).toContain('data-packet-edge="api:client"');
      expect(response).not.toContain('data-object-packet="request"');
      expect(render(format, 60, plan)).not.toContain("data-object-packet");
    });

    it("mutes only inactive paths during visual focus in " + name, () => {
      const request = render(format, 29, plan);
      expect(group(request, 'data-diagram-edge="api:client"')).toContain(
        'data-route-muted="true"',
      );
      expect(group(request, 'data-diagram-edge="client:api"')).not.toContain(
        "data-route-muted",
      );
      expect(request).toContain('stroke-opacity="0.35"');
      expect(request).toContain('fill-opacity="0.35"');
      const response = render(format, 49, plan);
      expect(group(response, 'data-diagram-edge="client:api"')).toContain(
        'data-route-muted="true"',
      );
      for (const frame of [9, 60]) {
        expect(render(format, frame, plan)).not.toContain("data-route-muted");
      }
    });

    it(
      "uses a larger packet with unchanged route coordinates in " + name,
      () => {
        const markup = render(format, 29, plan);
        const scale = layoutObjectDiagram(diagram, format, "animated").scale;
        const packet = markup.split('data-object-packet="request"')[1]!;
        expect(packet).toContain(`r="${8 * scale}"`);
        expect(packet).toContain(`r="${3 * scale}"`);
      },
    );

    it("preserves focus for concurrent directed packets in " + name, () => {
      const concurrent = ObjectAnimationPlanSchema.parse({
        ...plan,
        events: [
          ...plan.events.filter((event) => event.id !== "response"),
          {
            id: "response",
            type: "packet",
            from: "api",
            to: "client",
            startFrame: 20,
            endFrame: 40,
          },
        ],
      });
      const markup = render(format, 29, concurrent);
      expect(markup).toContain('data-active-route="client:api"');
      expect(markup).toContain('data-active-route="api:client"');
      expect(markup).not.toContain("data-route-muted");
    });

    it("renders independent movement and emphasis in " + name, () => {
      const markup = render(format, 29, plan);
      const state = compileObjectAnimation({ diagram, plan }, format, 90).at(
        29,
      );
      expect(group(markup, 'data-diagram-node="api"')).toContain(
        `data-offset-y="${state.nodes[1]!.offset.y}"`,
      );
      expect(markup).toContain('data-object-highlight="api"');
      expect(markup).not.toContain('data-object-highlight="client"');
      expect(render(format, 49, plan)).toContain(
        'data-object-highlight="client"',
      );
      expect(render(format, 60, plan)).not.toContain("data-object-highlight");
    });

    it("reproduces markup after nonsequential seeks in " + name, () => {
      const before = structuredClone(plan);
      const first = render(format, 29, plan);
      for (const frame of [89, 0, 49, 14]) render(format, frame, plan);
      expect(render(format, 29, plan)).toBe(first);
      expect(plan).toEqual(before);
    });

    it("preserves the unplanned rendering path in " + name, () => {
      const legacy = render(format, 0);
      expect(legacy).not.toContain("data-animation-plan");
      expect(legacy).not.toContain("data-object-emphasis");
      expect(legacy).not.toContain("data-object-packet");
      expect(legacy).not.toContain("data-route-muted");
      expect(group(legacy, 'data-diagram-node="client"')).toContain(
        'opacity="0"',
      );
      const explicit = render(format, 0, { ...plan, events: [] });
      expect(group(explicit, 'data-diagram-node="client"')).toContain(
        'opacity="1"',
      );
    });
  }

  it("rejects a plan with the wrong resolved duration before rendering", () => {
    expect(() =>
      render(formats[0]!, 0, { ...plan, durationInFrames: 91 }),
    ).toThrow("does not match resolved scene duration");
  });
});

describe("source-backed stateful architecture treatment", () => {
  const base = ObjectDiagramPropsSchema.parse({
    ...diagram,
    nodes: [
      { id: "gate", label: "API gateway", kind: "api" },
      { id: "service", label: "Backend service", kind: "server" },
    ],
    groups: [],
    edges: [{ from: "gate", to: "service" }],
  });
  const source = ObjectDiagramPropsSchema.parse({
    ...base,
    artworkPresentation: architectureArtworkForDiagram(base),
  });
  const events = [
    {
      id: "blocked",
      type: "state",
      nodeId: "gate",
      status: "blocked",
      startFrame: 0,
      endFrame: 5,
    },
    {
      id: "reject",
      type: "reject",
      nodeId: "gate",
      startFrame: 5,
      endFrame: 30,
    },
    {
      id: "trial",
      type: "state",
      nodeId: "gate",
      status: "trial",
      startFrame: 30,
      endFrame: 40,
    },
    {
      id: "probe",
      type: "probe",
      from: "gate",
      to: "service",
      startFrame: 40,
      endFrame: 65,
    },
    {
      id: "ready",
      type: "state",
      nodeId: "gate",
      status: "succeeded",
      startFrame: 65,
      endFrame: 70,
    },
  ];
  const animationPlan = ObjectAnimationPlanSchema.parse({
    animationVersion: 1,
    durationInFrames: 90,
    events,
  });
  for (const format of formats) {
    it(
      "renders source artwork and distinct states at " + format.width + "px",
      () => {
        const renderAt = (frame: number) =>
          renderToStaticMarkup(
            createElement(ObjectDiagramVisual, {
              diagram: source,
              theme,
              format,
              durationInFrames: 90,
              frame,
              animationPlan,
            }),
          );
        const blocked = renderAt(20);
        expect(blocked).toContain(
          'data-architecture-artwork="framepilot:gateway-v1"',
        );
        expect(blocked).toContain('data-architecture-artwork="tabler:server"');
        expect(blocked).toContain(
          'data-artwork-source-blob="a209cf7fbeef01661e1a84c33dff2478be717e45"',
        );
        expect(blocked).toContain('data-object-status="blocked"');
        expect(blocked).toContain('data-request-rejected="true"');
        expect(blocked).toContain('data-route-blocked="true"');
        expect(blocked).not.toContain("data-object-packet");
        expect(renderAt(50)).toContain('data-packet-kind="probe"');
        expect(renderAt(89)).toContain('data-object-status="succeeded"');
      },
    );
  }
  it("rejects traffic from a blocked object and probes without trial", () => {
    const bad = { ...events[3]!, type: "packet", startFrame: 10, endFrame: 20 };
    expect(() =>
      compileObjectAnimation(
        {
          diagram: source,
          plan: { ...animationPlan, events: [events[0], bad] },
        },
        formats[0]!,
        90,
      ),
    ).toThrow();
    expect(() =>
      compileObjectAnimation(
        { diagram: source, plan: { ...animationPlan, events: [events[3]] } },
        formats[0]!,
        90,
      ),
    ).toThrow();
  });
});
