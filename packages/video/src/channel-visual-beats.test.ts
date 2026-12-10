import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  compileChannelEditorialLayoutV1,
  compileChannelSemanticChoreographyV1,
  compileChannelSemanticPlanV1,
  compileChannelVisualBeats,
  type VideoFormat,
} from "@framepilot/schemas";
import {
  directorContractRegressionFixture,
  explicitTransferReviewFixture,
} from "../../schemas/src/channel-director-regression.fixture.ts";
import { reusableBeatFixture } from "../../schemas/src/channel-visual-beats.fixture.ts";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";

type Props = ReturnType<typeof reusableBeatFixture>;
function compile(props: Props) {
  const composition = compileChannelSemanticPlanV1(
    props.profile,
    props.reference,
    props.source,
    props.plan,
  );
  return compileChannelEditorialLayoutV1(
    composition,
    compileChannelSemanticChoreographyV1(composition, props.choreography),
    props.layoutTrack,
  ).visualBeats!;
}
describe("reusable measured visual beats", () => {
  it.each<VideoFormat>([
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ])(
    "matches compiled review evidence to rendered transfers ($width x $height)",
    (format) => {
      const { profile, reference, source, proposal } =
        explicitTransferReviewFixture();
      const plan = {
        version: 1,
        kind: "channel-semantic-composition",
        title: proposal.title,
        objects: proposal.objects,
        cues: proposal.cues.map(
          ({ captionId, updates, event, annotation }) => ({
            captionId,
            updates,
            event,
            annotation,
          }),
        ),
      };
      const composition = compileChannelSemanticPlanV1(
        profile,
        reference,
        source,
        plan,
      );
      const compiled = compileChannelVisualBeats(
        composition,
        proposal.visualBeats,
      );
      const choreography = {
        version: 1,
        kind: "channel-semantic-choreography",
        cues: source.captions.map(({ id }) => ({
          captionId: id,
          shot: "wide",
          focus: null,
        })),
      };
      const layoutTrack = {
        version: 1,
        kind: "channel-editorial-layout",
        cues: source.captions.map(({ id }) => ({
          captionId: id,
          layout: "default",
          order: [],
        })),
        visualBeats: proposal.visualBeats,
      };
      const segments = compiled
        .captionEvidence()
        .flatMap(({ segments }) => segments);
      const visible = segments.filter(({ transfer }) => transfer);
      expect(
        visible.map(({ transfer }) => [transfer!.from, transfer!.to]),
      ).toEqual([
        [0, 1],
        [1, 2],
        [1, 2],
        [2, 1],
        [1, 0],
      ]);
      for (const segment of visible) {
        const { fromFrame, toFrameExclusive, transfer } = segment;
        const event = transfer!;
        for (const frame of [fromFrame, toFrameExclusive - 1]) {
          expect(compiled.at(frame).directed?.event).toMatchObject({
            from: event.from,
            to: event.to,
            kind: event.kind,
          });
          const markup = renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              profile,
              reference,
              source,
              plan,
              choreography,
              layoutTrack,
              presentation: "editorial-v1",
              format,
              frame,
              captionMode: "burned-in",
            }),
          );
          expect(markup).toContain(
            'data-cinematic-mechanism-transfer="' +
              event.from +
              ":" +
              event.to +
              '"',
          );
          const portrait = format.height > format.width;
          const center = portrait ? "360 480" : "600 275";
          const offset = portrait ? "-360 -480" : "-600 -275";
          expect(markup).toContain(
            `translate(${center}) scale(1) translate(${offset})`,
          );
          expect(markup).not.toMatch(/NaN|Infinity/);
        }
      }
    },
  );

  it.each<VideoFormat>([
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ])(
    "stages the full three-actor causal chain ($width x $height)",
    (format) => {
      const { profile, reference, source, corrected } =
        directorContractRegressionFixture();
      const plan = {
        version: 1,
        kind: "channel-semantic-composition",
        title: corrected.title,
        objects: corrected.objects,
        cues: corrected.cues.map(
          ({ captionId, updates, event, annotation }) => ({
            captionId,
            updates,
            event,
            annotation,
          }),
        ),
      };
      const composition = compileChannelSemanticPlanV1(
        profile,
        reference,
        source,
        plan,
      );
      const choreography = {
        version: 1,
        kind: "channel-semantic-choreography",
        cues: composition.phases.map(({ event }, i) => ({
          captionId: source.captions[i]!.id,
          shot: event ? "event" : "wide",
          focus: null,
        })),
      };
      const layoutTrack = {
        version: 1,
        kind: "channel-editorial-layout",
        cues: source.captions.map(({ id }) => ({
          captionId: id,
          layout: "default",
          order: [],
        })),
        visualBeats: corrected.visualBeats,
      };
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(ChannelSemanticVisualFrame, {
            profile,
            reference,
            source,
            plan,
            choreography,
            layoutTrack,
            presentation: "editorial-v1",
            format,
            frame,
            captionMode: "burned-in",
          }),
        );
      expect(render(150)).toContain('data-visual-beat="operation"');
      for (const [frame, route] of [
        [450, "0:1"],
        [505, "1:2"],
        [533, "2:1"],
        [600, "1:0"],
      ] as const) {
        const markup = render(frame);
        expect(markup).toContain('data-system-unit="external-server"');
        expect(markup).toContain(
          'data-cinematic-mechanism-transfer="' + route + '"',
        );
        expect(markup).not.toMatch(/NaN|Infinity/);
      }
      expect(render(675)).toContain(
        'data-visual-beat-label="Conclusion not guaranteed"',
      );
    },
  );

  it("uses half-open subcue intervals and preserves direction across seeks", () => {
    const compiled = compile(reusableBeatFixture(0));
    expect(compiled.windows.map(({ start }) => start)).toEqual([
      0, 120, 240, 360, 480,
    ]);
    const outbound = compiled.at(419);
    expect(outbound.directed).toMatchObject({
      event: { from: 0, to: 1 },
      progress: 1,
    });
    expect(compiled.at(420).directed).toMatchObject({
      event: { from: 1, to: 0 },
      progress: 0,
    });
    expect(compiled.at(480).directed).toBeNull();
    expect(compiled.at(419)).toEqual(outbound);
    const study = compile(reusableBeatFixture(1));
    expect(study.windows.map(({ start }) => start)).toEqual([
      0, 180, 240, 300, 360,
    ]);
    expect(study.at(179).beat.kind).toBe("establish");
    expect(study.at(180).beat.kind).toBe("choice");
  });

  it("rejects unstaged actors, covering live transfers and unreadably short text", () => {
    const props = reusableBeatFixture(0);
    const beats = props.layoutTrack.visualBeats!.beats;
    props.layoutTrack.visualBeats!.beats = [
      {
        kind: "choice",
        captionId: "beat-1",
        boundary: "start",
        options: [0, 0],
        selected: 0,
      },
      ...beats.slice(1),
    ];
    expect(() => compile(props)).toThrow("two distinct staged options");
    props.layoutTrack.visualBeats!.beats = beats;
    props.plan.cues[1]!.event = {
      kind: "delivered",
      from: 0,
      to: 1,
      label: "Read sensor",
    };
    expect(() => compile(props)).toThrow("cannot obscure a semantic transfer");
    props.plan.cues[1]!.event = { kind: "none" };
    props.source.captions[4]!.startMs = 19600;
    props.source.captions[3]!.endMs = 19600;
    expect(() => compile(props)).toThrow("insufficient display time");
  });

  it.each<VideoFormat>([
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ])(
    "renders rotated diverse scenes through the normal review component ($width x $height)",
    (format) => {
      const system = reusableBeatFixture(0);
      const study = reusableBeatFixture(1);
      const render = (props: Props, frame: number) =>
        renderToStaticMarkup(
          createElement(ChannelSemanticVisualFrame, {
            ...props,
            format,
            frame,
            captionMode: "burned-in",
          }),
        );
      expect(render(system, 70)).toContain('data-beat-goal-slip="true"');
      expect(render(system, 162)).toContain('data-visual-beat="operation"');
      expect(render(system, 298)).toContain(
        'data-beat-option="2" data-beat-selected="true"',
      );
      expect(render(system, 400)).toContain(
        'data-cinematic-mechanism-transfer="0:1"',
      );
      expect(render(system, 444)).toContain(
        'data-cinematic-mechanism-transfer="1:0"',
      );
      expect(render(study, 144)).toContain("reading-room-v1");
      expect(render(study, 205)).toContain('data-visual-beat="choice"');
      expect(render(study, 270)).toContain(
        'data-character-rig="person-v1-study"',
      );
      const evidence = render(study, 415);
      expect(evidence).toContain(
        'data-visual-beat-label="Tomorrow still unknown"',
      );
      expect(evidence).not.toMatch(
        /NaN|Infinity|fp060-authored-story-exemplar/,
      );
      study.layoutTrack.visualBeats!.version = 2;
      const abstraction = render(study, 415);
      expect(abstraction).toContain('data-contextual-beat="evidence"');
      expect(abstraction).toContain('data-contextual-boundary="true"');
      expect(abstraction).toContain(
        'data-cinematic-backdrop="reading-room-v1"',
      );
      const cutaway = render(study, 205);
      expect(cutaway).toContain(
        'data-contextual-insert="illustrated-study-v2"',
      );
      expect(cutaway).toContain('data-visual-beat-asset="book"');
      expect(cutaway).toContain('data-cinematic-backdrop="reading-room-v1"');
      system.layoutTrack.visualBeats!.version = 2;
      expect(render(system, 70)).toContain('data-beat-goal-slip="true"');
      expect(render(system, 400)).toContain(
        'data-cinematic-mechanism-transfer="0:1"',
      );
    },
  );
});
