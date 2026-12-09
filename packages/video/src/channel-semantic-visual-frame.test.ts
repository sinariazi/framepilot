import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { captionBoundaryFrame } from "@framepilot/schemas";
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "../../schemas/src/channel-semantic-plan.fixture.ts";
import { semanticChoreography } from "../../schemas/src/channel-semantic-choreography.fixture.ts";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";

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
