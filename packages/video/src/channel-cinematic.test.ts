import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  compileChannelEditorialLayoutV1,
  compileChannelSemanticChoreographyV1,
  compileChannelSemanticPlanV1,
} from "@framepilot/schemas";
import { authoredArtExcerpt } from "../../../apps/worker/src/channel-editorial-art-fixtures.ts";
import { editorialBenchmarkVideos } from "../../../apps/worker/src/channel-editorial-benchmark-fixtures.ts";
import systemsProfile from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanProfile from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import techCinematic from "../../../examples/channel-systems-of-tomorrow-cinematic.json" with { type: "json" };
import humanCinematic from "../../../examples/channel-the-human-paradox-cinematic.json" with { type: "json" };
import { ChannelProfileV1Schema } from "@framepilot/schemas";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";
import { studyPose } from "./CinematicStudy.tsx";
import { workspaceRoute } from "./SystemWorkspace.tsx";

function fixture(index: number) {
  const video = editorialBenchmarkVideos[index]!;
  const scene = video.scenes[0]!;
  return authoredArtExcerpt(
    video.id,
    index === 0 ? systemsProfile : humanProfile,
    {
      version: 1,
      revisionId: "art-test",
      sceneId: scene.id,
      audioAssetId: "art-audio",
      audioSha256: "a".repeat(64),
      audioDurationMs: scene.cues.length * 3000,
      fps: 30,
      durationInFrames: scene.cues.length * 90,
      captions: scene.cues.map(({ id, text }, i) => ({
        id,
        text,
        startMs: 3000 * i,
        endMs: 3000 * (i + 1),
      })),
    },
  );
}
function compile(props: ReturnType<typeof fixture>) {
  const scene = compileChannelSemanticPlanV1(
    props.profile,
    props.reference,
    props.source,
    props.plan,
  );
  return compileChannelEditorialLayoutV1(
    scene,
    compileChannelSemanticChoreographyV1(scene, props.choreography),
    props.layoutTrack,
  ).cinematic!;
}

describe("cinematic editorial presentation", () => {
  it("uses sparse shots with continuous prop ownership and deterministic seeking", () => {
    const cinematic = compile(fixture(1));
    expect(cinematic.cutFrames).toEqual([0, 90, 180, 270, 360, 450]);
    const workspace = compile(fixture(0));
    expect(workspace.at(278).shot).toEqual(workspace.at(185).shot);
    const readPose = (frame: number) => {
      const state = cinematic.at(frame);
      if (state.world !== "illustrated-study-v1")
        throw Error("Unexpected test world.");
      return studyPose(state);
    };
    expect(readPose(92).gaze).toBeLessThan(readPose(123).gaze);
    expect(readPose(123).phoneAttached).toBe(false);
    expect(readPose(180).phoneAttached).toBe(false);
    expect(readPose(180).gaze).toBeCloseTo(readPose(179).gaze);
    expect(readPose(221).phoneAttached).toBe(true);
    expect(readPose(269).phone).toEqual(readPose(270).phone);
    expect(readPose(360).phoneAttached).toBe(true);
    expect(readPose(415).phoneAttached).toBe(false);
    expect(readPose(450).work).toBe(0);
    expect(readPose(500).work).toBe(1);
    const attachment = readPose(226);
    expect(attachment.phone).toEqual(attachment.right);
    readPose(501);
    expect(readPose(226)).toEqual(attachment);
  });

  it("rejects teleporting props, unsorted shot times and cross-profile worlds", () => {
    const props = fixture(1);
    const track = props.layoutTrack.cinematic!;
    if (track.world !== "illustrated-study-v1")
      throw Error("Unexpected test world.");
    const shots = track.shots;
    track.shots = shots.filter(({ action }) => action !== "pick-up");
    expect(() => compile(props)).toThrow("prop continuity");
    track.shots = [shots[0]!, shots[2]!, shots[1]!];
    expect(() => compile(props)).toThrow("ordered measured captions");
    track.shots = shots;
    delete props.profile.channel.visual.editorialPack!.allowedWorlds;
    expect(() => compile(props)).toThrow("not allowed by the channel");
  });

  it("samples travel from exact ports in both directions", () => {
    const route = [
      [2, 20],
      [2, 30],
      [32, 30],
    ] as const;
    expect(workspaceRoute(route, 0)).toMatchObject({ x: 2, y: 20 });
    expect(workspaceRoute(route, 1)).toMatchObject({ x: 32, y: 30 });
    expect(workspaceRoute(route, 0.5)).toMatchObject({ x: 12, y: 30 });
    expect(workspaceRoute([...route].reverse(), 0.5)).toMatchObject({
      x: 12,
      y: 30,
      angle: 180,
    });
  });

  it.each([false, true])(
    "renders two distinct worlds and a compatible legacy path (portrait: %s)",
    (portrait) => {
      const format = portrait
        ? { width: 1080, height: 1920, fps: 30 }
        : { width: 1920, height: 1080, fps: 30 };
      const render = (props: ReturnType<typeof fixture>, frame: number) =>
        renderToStaticMarkup(
          createElement(ChannelSemanticVisualFrame, {
            ...props,
            format,
            frame,
            captionMode: "burned-in",
          }),
        );
      const tech = fixture(0);
      const room = fixture(1);
      const request = render(tech, 201);
      const response = render(tech, 280);
      expect(request).toContain('data-system-transfer="0:1"');
      expect(response).toContain('data-system-transfer="1:0"');
      expect(response).toContain('data-system-callout="upper"');
      expect(response.replace(/<\/text><text[^>]+>/g, " ")).toContain(
        "Status data, not a conclusion",
      );
      expect(response).not.toContain("data-editorial-shot");
      const phone = render(room, 250);
      expect(phone).toContain('data-character-rig="person-v1-study"');
      expect(phone).toContain('data-phone="in-hand"');
      expect(phone).not.toMatch(/NaN|Infinity|data-system-unit/);
      expect(render(room, 485)).toContain('data-phone="on-desk"');
      delete tech.layoutTrack.cinematic;
      expect(render(tech, 201)).toContain('data-semantic-editorial="1"');
      expect(render(tech, 201)).not.toContain("data-cinematic-world");
    },
  );
});

function configuredFixture(index: number) {
  const props = fixture(index);
  props.profile = ChannelProfileV1Schema.parse(
    index === 0 ? techCinematic : humanCinematic,
  );
  props.reference.presetVersion = props.profile.revision;
  const track = props.layoutTrack.cinematic!;
  if (track.world === "system-workspace-v1") {
    props.plan.objects[0]!.kind = "gateway";
    props.plan.objects[1]!.kind = "queue";
    props.layoutTrack.cinematic = {
      world: "system-workspace-v2",
      backdrop: "equipment-hall-v1",
      shots: track.shots,
    };
  } else if (track.world === "illustrated-study-v1") {
    props.plan.objects[1]!.kind = "notebook";
    props.plan.objects[2]!.kind = "mug";
    props.layoutTrack.cinematic = {
      world: "illustrated-study-v2",
      backdrop: "reading-room-v1",
      cast: "person-v1-study",
      task: "notebook",
      prop: "mug",
      shots: track.shots.map(({ camera, action, ...shot }) => ({
        ...shot,
        camera: camera === "phone" ? "prop" : camera,
        action:
          action === "notice-phone"
            ? "notice-prop"
            : action === "use-phone"
              ? "use-prop"
              : action,
      })),
    };
  }
  return props;
}

describe("configurable cinematic worlds", () => {
  it.each([false, true])(
    "renders interchangeable roles and props in both orientations (portrait: %s)",
    (portrait) => {
      const format = portrait
        ? { width: 1080, height: 1920, fps: 30 }
        : { width: 1920, height: 1080, fps: 30 };
      const render = (props: ReturnType<typeof fixture>, frame: number) =>
        renderToStaticMarkup(
          createElement(ChannelSemanticVisualFrame, {
            ...props,
            format,
            frame,
            captionMode: "burned-in",
          }),
        );
      const tech = configuredFixture(0);
      const human = configuredFixture(1);
      expect(compile(tech).at(201).world).toBe("system-workspace-v2");
      expect(render(tech, 201)).toContain(
        'data-cinematic-backdrop="equipment-hall-v1"',
      );
      expect(render(tech, 201)).toContain('data-system-unit="gateway"');
      expect(render(tech, 280)).toContain('data-system-unit="queue"');
      expect(render(tech, 280)).toContain('data-system-transfer="1:0"');
      expect(render(human, 250)).toContain(
        'data-cinematic-backdrop="reading-room-v1"',
      );
      expect(render(human, 250)).toContain('data-study-task="notebook"');
      expect(render(human, 250)).toContain('data-prop-position="in-hand"');
      expect(render(human, 485)).toContain('data-prop-position="on-desk"');
      expect(render(human, 250)).not.toContain("data-phone=");
      expect(render(human, 250)).not.toMatch(/NaN|Infinity/);
      const track = human.layoutTrack.cinematic!;
      if (track.world !== "illustrated-study-v2")
        throw Error("Unexpected test world.");
      track.backdrop = "rainy-cafe-v1";
      expect(render(human, 250)).toContain(
        'data-cinematic-backdrop="rainy-cafe-v1"',
      );
    },
  );
  it("rejects scene configurations outside the locked profile and roster", () => {
    const props = configuredFixture(1);
    const track = props.layoutTrack.cinematic!;
    if (track.world !== "illustrated-study-v2")
      throw Error("Unexpected test world.");
    track.cast = "person-v2-study";
    expect(() => compile(props)).toThrow("cast or prop");
    track.cast = "person-v1-study";
    track.backdrop = "equipment-hall-v1";
    expect(() => compile(props)).toThrow("backdrop");
    track.backdrop = "reading-room-v1";
    track.prop = null;
    expect(() => compile(props)).toThrow("cast or prop");
  });
});

describe("opt-in state-directed system preview", () => {
  it.each([false, true])(
    "reframes a sparse plan without modifying the model or transfer clock (portrait: %s)",
    (portrait) => {
      const props = configuredFixture(0);
      const track = props.layoutTrack.cinematic!;
      if (track.world !== "system-workspace-v2")
        throw Error("Unexpected test world.");
      track.shots = [
        {
          fromCaptionId: props.source.captions[0]!.id,
          camera: "workspace",
          intake: false,
        },
      ];
      const example = props.plan.cues.find(
        (cue) => cue.captionId === "example",
      )!;
      expect(example).toBeDefined();
      const before = JSON.stringify(props);
      const format = portrait
        ? { width: 1080, height: 1920, fps: 30 }
        : { width: 1920, height: 1080, fps: 30 };
      const frameFor = (id: string) =>
        Math.ceil(
          (props.source.captions.find((cue) => cue.id === id)!.startMs * 30) /
            1000,
        ) + 25;
      const render = (frame: number, polished: boolean) =>
        renderToStaticMarkup(
          createElement(ChannelSemanticVisualFrame, {
            ...props,
            format,
            frame,
            captionMode: "burned-in",
            stateDirectedPreview: polished,
          }),
        );
      const first = render(15, true);
      const focus = render(frameFor("example"), true);
      expect(first).toContain('data-cinematic-camera="workspace"');
      expect(focus).toContain('data-cinematic-camera="controller"');
      expect(focus).toContain('data-workspace-activity="processing"');
      expect(focus).toContain('data-workspace-state="processing"');
      const request = render(frameFor("request"), true);
      expect(request).toContain('data-cinematic-camera="exchange"');
      expect(request).toContain('data-system-transfer="0:1"');
      const response = render(frameFor("response"), true);
      expect(response).toContain('data-system-transfer="1:0"');
      expect(response).toContain('data-cinematic-camera="exchange"');
      expect(render(frameFor("example"), true)).toBe(focus);
      expect(render(frameFor("example"), false)).toContain(
        'data-cinematic-camera="workspace"',
      );
      expect(render(frameFor("example"), false)).not.toContain(
        "data-cinematic-polish",
      );
      expect([first, focus, request, response].join("")).not.toMatch(
        /NaN|Infinity/,
      );
      expect(JSON.stringify(props)).toBe(before);
    },
  );
  it("does not apply the new camera treatment to an unqualified world", () => {
    const props = fixture(1);
    expect(() =>
      renderToStaticMarkup(
        createElement(ChannelSemanticVisualFrame, {
          ...props,
          format: { width: 1920, height: 1080, fps: 30 },
          frame: 90,
          captionMode: "burned-in",
          stateDirectedPreview: true,
        }),
      ),
    ).toThrow("requires system-workspace-v2");
  });
});

describe("versioned contextual visual beats", () => {
  it.each([
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ])("holds the staged world through inserts in $width x $height", (format) => {
    const tech = configuredFixture(0);
    const human = configuredFixture(1);
    tech.layoutTrack.visualBeats = {
      version: 2,
      beats: [
        {
          captionId: tech.source.captions[0]!.id,
          boundary: "start",
          kind: "operation",
          object: 1,
          action: "inspect",
        },
        {
          captionId: "example",
          boundary: "start",
          kind: "goal",
          actor: 0,
          assignment: "Check service status",
        },
        {
          captionId: "request",
          boundary: "start",
          kind: "communication",
          transfers: null,
        },
      ],
    };
    human.layoutTrack.visualBeats = {
      version: 2,
      beats: [
        {
          captionId: human.source.captions[0]!.id,
          boundary: "start",
          kind: "choice",
          options: [2, 1],
          selected: 2,
        },
        {
          captionId: human.source.captions[3]!.id,
          boundary: "start",
          kind: "operation",
          object: 2,
          action: "inspect",
        },
        {
          captionId: human.source.captions[5]!.id,
          boundary: "start",
          kind: "operation",
          object: 1,
          action: "assemble",
        },
      ],
    };
    const render = (props: ReturnType<typeof fixture>, frame: number) =>
      renderToStaticMarkup(
        createElement(ChannelSemanticVisualFrame, {
          ...props,
          format,
          frame,
          captionMode: "burned-in",
        }),
      );
    const report = render(tech, 46);
    expect(report).toContain('data-cinematic-backdrop="equipment-hall-v1"');
    expect(report).toContain('data-workspace-scan="tool"');
    expect(report).not.toContain("data-visual-beat-asset");
    const goal = render(tech, 140);
    expect(goal).toContain('data-cinematic-camera="controller"');
    expect(goal).toContain('data-contextual-note="Check service status"');
    expect(render(tech, 207)).toContain('data-system-transfer="0:1"');
    expect(render(tech, 304)).toContain('data-system-transfer="1:0"');
    expect(render(tech, 46)).toBe(report);
    tech.layoutTrack.visualBeats.version = 1;
    expect(render(tech, 46)).not.toContain("data-contextual-beat");
    expect(render(tech, 207)).toContain(
      'data-cinematic-mechanism-transfer="0:1"',
    );
    const legacyWorkspace = fixture(0);
    legacyWorkspace.layoutTrack.visualBeats = {
      ...tech.layoutTrack.visualBeats,
      version: 2,
    };
    expect(render(legacyWorkspace, 207)).toContain(
      'data-cinematic-mechanism-transfer="0:1"',
    );

    const choice = render(human, 40);
    expect(choice).toContain('data-study-cutaway="desk"');
    expect(choice).toContain('data-study-highlight="prop"');
    expect(choice).toContain('data-contextual-selected="true"');
    expect(choice).toContain('data-prop-position="on-desk"');
    expect(choice).toContain('data-cinematic-backdrop="reading-room-v1"');
    const prop = render(human, 294);
    expect(prop).toContain('data-study-cutaway="prop"');
    expect(prop).toContain('data-prop-position="in-hand"');
    const task = render(human, 482);
    expect(task).toContain('data-study-cutaway="task"');
    expect(task).toContain('data-study-task="notebook"');
    expect(task).toContain('data-prop-position="on-desk"');
    expect(task).toContain(human.source.captions[5]!.text);
    expect([choice, prop, task].join("")).not.toMatch(/NaN|Infinity/);
    human.layoutTrack.visualBeats.version = 1;
    expect(render(human, 40)).not.toContain(
      'data-character-rig="person-v1-study"',
    );
  });
});
