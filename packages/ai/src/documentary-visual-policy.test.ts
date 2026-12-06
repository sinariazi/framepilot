import { describe, expect, it } from "vitest";
import {
  FormatSchema,
  SceneSchema,
  type Storyboard,
} from "@framepilot/schemas";
import {
  documentaryTechnicalType,
  documentaryVisualIssues,
  hasDirectedTransferCue,
  summarizeDocumentaryVisuals,
  validateDocumentaryVisuals,
} from "./documentary-visual-policy.ts";

const landscape = FormatSchema.parse({ width: 1920, height: 1080, fps: 30 });
const portrait = FormatSchema.parse({ width: 1080, height: 1920, fps: 30 });
const diagram = SceneSchema.parse({
  id: "request",
  type: "diagram",
  narration: "The browser sends a request to the server.",
  estimatedDurationSec: 8,
  props: {
    objectVersion: 1,
    title: "Request",
    layout: "horizontal",
    nodes: [
      { id: "browser", label: "Browser", kind: "browser" },
      { id: "server", label: "Server", kind: "server" },
    ],
    groups: [],
    edges: [{ from: "browser", to: "server" }],
    animation: "flow",
  },
});
if (diagram.type !== "diagram" || !("objectVersion" in diagram.props))
  throw new Error("Invalid diagram fixture");
const props = diagram.props;
const board = (scenes: Storyboard["scenes"]): Storyboard => ({
  schemaVersion: 1,
  title: "HTTP",
  themeId: "minimal-ink",
  format: landscape,
  scenes,
});

describe("documentary visual intent", () => {
  it.each([
    ["A request is an HTTP message.", "typography"],
    ["Network performance matters for users.", "typography"],
    ["The server does not send data to the client.", "typography"],
    ["The browser sends a request to the server.", "diagram"],
    ["The client receives data from the server.", "diagram"],
    ["The service consists of a gateway and a database.", "diagram"],
    ["Unlike polling, a subscription waits for updates.", "comparison"],
    ["First inspect the payload, then validate the fields.", "whiteboard"],
    ["Reliability is important.", "typography"],
  ] as const)("selects only supported intent cues (%#)", (narration, type) => {
    expect(documentaryTechnicalType(narration)).toBe(type);
  });

  it("does not treat a topic noun as a directed transfer", () => {
    expect(
      hasDirectedTransferCue("Request and response are HTTP concepts."),
    ).toBe(false);
    expect(
      hasDirectedTransferCue("The server returns a response to the client."),
    ).toBe(true);
    expect(
      hasDirectedTransferCue(
        "The server never sends a response to the client.",
      ),
    ).toBe(false);
    expect(
      hasDirectedTransferCue("The server doesn’t send data to the client."),
    ).toBe(false);
    expect(hasDirectedTransferCue("No data is sent to the server.")).toBe(
      false,
    );
    expect(
      hasDirectedTransferCue(
        "No request is needed. The server sends data to the client.",
      ),
    ).toBe(true);
  });
});

describe("documentary visual invariants", () => {
  it("requires orientation-matched diagrams in both supported formats", () => {
    expect(documentaryVisualIssues(diagram, landscape)).toEqual([]);
    expect(documentaryVisualIssues(diagram, portrait)).toContain(
      "Use vertical layout for this video orientation.",
    );
    const vertical = {
      ...diagram,
      props: { ...props, layout: "vertical" as const },
    };
    expect(documentaryVisualIssues(vertical, portrait)).toEqual([]);
    expect(documentaryVisualIssues(vertical, landscape)).toContain(
      "Use horizontal layout for this video orientation.",
    );
  });

  it("rejects unsupported square format at the shared schema boundary", () => {
    expect(
      FormatSchema.safeParse({ width: 1080, height: 1080, fps: 30 }).success,
    ).toBe(false);
  });

  it("rejects flow with no transfer cue or no edge", () => {
    expect(
      documentaryVisualIssues(
        { ...diagram, narration: "HTTP is a protocol." },
        landscape,
      ),
    ).toHaveLength(1);
    expect(
      documentaryVisualIssues(
        { ...diagram, props: { ...props, edges: [] } },
        landscape,
      ),
    ).toHaveLength(1);
    expect(
      documentaryVisualIssues(
        {
          ...diagram,
          narration: "HTTP is a protocol.",
          props: { ...props, animation: "reveal" },
        },
        landscape,
      ),
    ).toEqual([]);
  });

  it("rejects duplicate normalized node labels", () => {
    const value = {
      ...diagram,
      props: {
        ...props,
        nodes: props.nodes.map((node) => ({
          ...node,
          label: node.id === "browser" ? "Server" : " server ",
        })),
      },
    };
    expect(() => validateDocumentaryVisuals(board([value]))).toThrow(
      "distinct audience-facing",
    );
  });

  it("rejects duplicate comparison sides and whiteboard steps", () => {
    const comparison = SceneSchema.parse({
      id: "comparison",
      type: "comparison",
      narration: "Compare alternatives.",
      estimatedDurationSec: 8,
      props: {
        title: "Compare",
        left: { label: "Same", detail: "A", symbol: "hub" },
        right: { label: " same ", detail: "B", symbol: "sequence" },
        animation: "reveal",
      },
    });
    const steps = SceneSchema.parse({
      id: "steps",
      type: "whiteboard",
      narration: "First act, then check.",
      estimatedDurationSec: 8,
      props: {
        title: "Steps",
        steps: [
          { label: "Check", symbol: "action" },
          { label: "check", symbol: "check" },
        ],
        animation: "draw",
      },
    });
    expect(documentaryVisualIssues(comparison, landscape)).toHaveLength(1);
    expect(documentaryVisualIssues(steps, landscape)).toHaveLength(1);
  });

  it("reports visual repetition without certifying editorial quality", () => {
    expect(
      summarizeDocumentaryVisuals(
        board([diagram, { ...diagram, id: "second" }]),
      ),
    ).toMatchObject({
      types: { diagram: 2 },
      longestSameTypeRun: 2,
      flowDiagrams: 2,
      semanticEquivalenceVerified: false,
      editorialApproval: false,
    });
  });
});
