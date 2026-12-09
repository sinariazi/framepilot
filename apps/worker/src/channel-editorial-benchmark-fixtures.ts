import {
  ChannelProfileV1Schema,
  PROCRASTINATION_PREVIEW_SEGMENTS,
  compileChannelEditorialLayoutV1,
  compileChannelSemanticPlanV1,
  compileChannelSemanticChoreographyV1,
  type ChannelSemanticPlanV1,
  type ChannelSemanticChoreographyV1,
  type ChannelEditorialLayoutV1,
  type VisualPlanningSourceV1,
} from "@framepilot/schemas";
import systemsInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanInput from "../../../examples/channel-the-human-paradox.json" with { type: "json" };

type Cue = Omit<ChannelEditorialLayoutV1["cues"][number], "captionId"> & {
  id: string;
  text: string;
  annotation: string | null;
  updates?: ChannelSemanticPlanV1["cues"][number]["updates"];
  shot?: Pick<ChannelSemanticChoreographyV1["cues"][number], "shot" | "focus">;
};
type Scene = {
  id: string;
  title: string;
  objects: ChannelSemanticPlanV1["objects"];
  cues: Cue[];
  reusePsychology?: true;
};
type Profile = "systems-of-tomorrow" | "the-human-paradox";
type Video = { id: Profile; title: string; scenes: Scene[] };

const defaultLayout = { layout: "default", order: [] } as const;
function focus(
  index: number,
): Pick<ChannelSemanticChoreographyV1["cues"][number], "shot" | "focus"> {
  return { shot: "focus", focus: index };
}
function story(
  expression: "neutral" | "happy" | "sad" | "confused" | "determined",
  pose: "neutral" | "thinking" | "pointing" | "explaining" | "concerned",
  count: number,
): Pick<Cue, "layout" | "order" | "appearance"> {
  return {
    layout: "character-story",
    order: Array.from({ length: count }, (_, i) => i),
    appearance: { kind: "person", expression, pose },
  };
}

// Authored visual diagnostics, not a researched or automatically generated
// production screenplay. Asset labels are symbolic roles, not a literal
// depiction of an agent implementation or a medical model of psychology.
export const editorialBenchmarkVideos: Video[] = [
  {
    id: "systems-of-tomorrow",
    title: "How autonomous AI agents work",
    scenes: [
      {
        id: "agent-and-tool",
        title: "An agent and its tools",
        objects: [
          { kind: "browser", label: "Agent controller" },
          { kind: "server", label: "Tool service" },
        ],
        cues: [
          {
            id: "roles",
            text: "An AI agent can be designed to choose actions toward a goal, while a tool performs a particular operation.",
            annotation: "Controller versus tool",
            layout: "comparison",
            order: [0, 1],
          },
          {
            id: "example",
            text: "Imagine an agent asked to check whether a service is available. The controller decides what information it needs.",
            annotation: "An illustrative status-check task",
            ...defaultLayout,
            order: [],
            shot: focus(0),
            updates: [{ object: 0, state: "processing" }],
          },
          {
            id: "request",
            text: "It can send a structured request to a tool that fetches the status from the service.",
            annotation: "Request to the tool",
            stablePair: true,
            trace: true,
            layout: "cause-effect",
            order: [0, 1],
            updates: [
              { object: 0, state: "waiting" },
              { object: 1, state: "processing" },
            ],
          },
          {
            id: "response",
            text: "The tool returns data, not a guarantee that the agent's eventual conclusion will be correct.",
            annotation: "Result returns to the controller",
            stablePair: true,
            trace: true,
            layout: "cause-effect",
            order: [1, 0],
            updates: [
              { object: 0, state: "processing" },
              { object: 1, state: "completed" },
            ],
          },
        ],
      },
      {
        id: "context-and-limits",
        title: "Context and limits",
        objects: [
          { kind: "browser", label: "Agent controller" },
          { kind: "server", label: "Stored context" },
          { kind: "clock", label: "Time limit" },
        ],
        cues: [
          {
            id: "context",
            text: "The controller may receive the original goal, available tools, and relevant context from earlier steps in the task.",
            annotation: "Illustrative system components",
            layout: "internal-mechanism",
            order: [0, 1, 2],
          },
          {
            id: "retrieve",
            text: "If relevant context is stored, the controller can retrieve it rather than reconstruct everything from scratch.",
            annotation: "Reuse relevant context",
            ...defaultLayout,
            order: [],
            shot: focus(1),
            updates: [{ object: 1, state: "processing" }],
          },
          {
            id: "limit",
            text: "A time or step limit can prevent an endless run, even when the agent has not found a useful answer.",
            annotation: "Bounded execution",
            ...defaultLayout,
            order: [],
            shot: focus(2),
            updates: [
              { object: 1, state: "ready" },
              { object: 2, state: "waiting" },
            ],
          },
          {
            id: "stop",
            text: "When the limit is reached, the controller should stop or hand off rather than continue without permission.",
            annotation: "Stop or hand off",
            layout: "internal-mechanism",
            order: [0, 1, 2],
            updates: [
              { object: 0, state: "timed-out" },
              { object: 2, state: "timed-out" },
            ],
          },
        ],
      },
      {
        id: "bounded-loop",
        title: "A bounded tool-use loop",
        objects: [
          { kind: "browser", label: "Agent controller" },
          { kind: "server", label: "Tool service" },
          { kind: "clock", label: "Time budget" },
        ],
        cues: [
          {
            id: "start",
            text: "Consider a controller that checks a service repeatedly until it receives an acceptable result or reaches a limit.",
            annotation: "A bounded example",
            ...defaultLayout,
            order: [],
            shot: focus(0),
            updates: [{ object: 0, state: "processing" }],
          },
          {
            id: "loop",
            text: "It calls the service, reads the response, checks remaining time, and then chooses whether to ask again.",
            annotation: "Call, check, decide",
            trace: true,
            layout: "feedback-loop",
            order: [0, 1, 2],
            updates: [
              { object: 1, state: "completed" },
              { object: 2, state: "waiting" },
            ],
          },
          {
            id: "conditional",
            text: "The loop repeats only while another call is allowed. A timeout is not permission to spend more.",
            annotation: "Repeat only within the limit",
            trace: true,
            layout: "feedback-loop",
            order: [0, 1, 2],
          },
          {
            id: "report",
            text: "If it has enough information, it stops and reports the result, including any uncertainty that remains.",
            annotation: "Report the result and uncertainty",
            ...defaultLayout,
            order: [],
            shot: { shot: "recap", focus: null },
            updates: [
              { object: 0, state: "completed" },
              { object: 2, state: "neutral" },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "the-human-paradox",
    title: "Why starting can feel hard",
    scenes: [
      {
        id: "intention-and-avoidance",
        title: "Why starting can feel hard",
        reusePsychology: true,
        objects: [
          { kind: "person", label: "Person" },
          { kind: "brain", label: "Thoughts" },
          { kind: "browser", label: "Task" },
          { kind: "clock", label: "Time" },
        ],
        cues: PROCRASTINATION_PREVIEW_SEGMENTS.map((segment, i) => {
          const moods = [
            ["confused", "thinking"],
            ["sad", "concerned"],
            ["neutral", "pointing"],
            ["happy", "neutral"],
            ["sad", "concerned"],
            ["determined", "pointing"],
          ] as const;
          const [expression, pose] = moods[i]!;
          const annotations = [
            "Starting feels difficult",
            "Discomfort",
            "Seeking distraction",
            "Temporary relief",
            "Unfinished task, rising pressure",
            "One manageable action",
          ];
          return {
            ...segment,
            ...story(expression, pose, 4),
            deskAction:
              i === 2 || i === 3 ? "phone" : i === 5 ? "work" : "pause",
            annotation: annotations[i]!,
            ...(i === 4
              ? { updates: [{ object: 3, state: "waiting" }] }
              : i === 5
                ? {
                    updates: [
                      { object: 3, state: "neutral" },
                      { object: 2, state: "processing" },
                    ],
                  }
                : {}),
          } as Cue;
        }),
      },
      {
        id: "avoidance-cycle",
        title: "How avoidance can reinforce itself",
        objects: [
          { kind: "person", label: "Person" },
          { kind: "brain", label: "Discomfort" },
          { kind: "browser", label: "Distraction" },
        ],
        cues: [
          {
            id: "discomfort",
            text: "Imagine someone who feels discomfort before an unpleasant task, even though they understand why the task matters.",
            annotation: "An illustrative experience",
            ...story("sad", "concerned", 3),
          },
          {
            id: "temptation",
            text: "That discomfort can make a distraction tempting, and turning to it may bring brief relief.",
            annotation: "Discomfort can lead to avoidance",
            trace: true,
            personAppearance: {
              kind: "person",
              expression: "confused",
              pose: "thinking",
            },
            layout: "cause-effect",
            order: [0, 1, 2],
          },
          {
            id: "cycle",
            text: "When the person returns to the unfinished task, discomfort may come back, and the same pattern can repeat.",
            annotation: "A possible reinforcing cycle",
            trace: true,
            personAppearance: {
              kind: "person",
              expression: "sad",
              pose: "concerned",
            },
            layout: "feedback-loop",
            order: [0, 1, 2],
          },
          {
            id: "qualifier",
            text: "This is one possible explanation, not a diagnosis or a claim that everyone procrastinates for the same reason.",
            annotation: "One possible explanation",
            ...story("neutral", "explaining", 3),
          },
        ],
      },
      {
        id: "manageable-step",
        title: "Try one manageable action",
        objects: [
          { kind: "person", label: "Person" },
          { kind: "browser", label: "Task" },
          { kind: "clock", label: "Time window" },
        ],
        cues: [
          {
            id: "small",
            text: "Choose one concrete action: open the file, write one rough line, or read the first paragraph.",
            annotation: "Make the first step specific",
            deskAction: "work",
            ...story("determined", "pointing", 3),
          },
          {
            id: "time",
            text: "Give yourself a realistic time window. You do not have to finish the whole task in that time.",
            annotation: "A realistic time window",
            ...defaultLayout,
            order: [],
            shot: focus(2),
            updates: [{ object: 2, state: "waiting" }],
          },
          {
            id: "decision",
            text: "When the window ends, decide whether to continue, stop, or ask for help with what makes the task difficult.",
            annotation: "Reassess rather than force it",
            ...story("neutral", "thinking", 3),
            updates: [{ object: 2, state: "timed-out" }],
          },
          {
            id: "conclusion",
            text: "A small start may reduce friction, but it does not solve every barrier. Choose a method that fits your situation.",
            annotation: "Find a method that fits",
            ...story("neutral", "explaining", 3),
            updates: [{ object: 2, state: "neutral" }],
          },
        ],
      },
    ],
  },
];

export function compileBenchmarkScene(
  video: Video,
  scene: Scene,
  source: VisualPlanningSourceV1,
) {
  const profile = ChannelProfileV1Schema.parse(
    video.id === "systems-of-tomorrow" ? systemsInput : humanInput,
  );
  const reference = {
    presetId: profile.theme.id,
    presetVersion: profile.revision,
  };
  if (
    source.captions.length !== scene.cues.length ||
    scene.cues.some(
      (cue, i) =>
        source.captions[i]?.id !== cue.id ||
        source.captions[i]?.text !== cue.text,
    )
  )
    throw new Error(
      "Benchmark source does not match authored caption sequence.",
    );
  if (source.captions.some((cue) => cue.text.length > 120))
    throw new Error("Benchmark caption exceeds burned-in readability bound.");
  const plan: ChannelSemanticPlanV1 = {
    version: 1,
    kind: "channel-semantic-composition",
    title: scene.title,
    objects: scene.objects,
    cues: scene.cues.map((cue) => ({
      captionId: cue.id,
      updates: cue.updates ?? [],
      event: { kind: "none" },
      annotation: cue.annotation,
    })),
  };
  const choreography: ChannelSemanticChoreographyV1 = {
    version: 1,
    kind: "channel-semantic-choreography",
    cues: scene.cues.map((cue) => ({
      captionId: cue.id,
      ...(cue.shot ?? { shot: "wide", focus: null }),
    })),
  };
  const layoutTrack: ChannelEditorialLayoutV1 = {
    version: 1,
    kind: "channel-editorial-layout",
    cues: scene.cues.map((cue) => ({
      captionId: cue.id,
      layout: cue.layout,
      order: cue.order,
      ...(cue.appearance ? { appearance: cue.appearance } : {}),
      ...(cue.stablePair ? { stablePair: cue.stablePair } : {}),
      ...(cue.trace ? { trace: cue.trace } : {}),
      ...(cue.deskAction ? { deskAction: cue.deskAction } : {}),
      ...(cue.personAppearance
        ? { personAppearance: cue.personAppearance }
        : {}),
    })),
  };
  const compiled = compileChannelSemanticPlanV1(
    profile,
    reference,
    source,
    plan,
  );
  const motion = compileChannelSemanticChoreographyV1(compiled, choreography);
  const layout = compileChannelEditorialLayoutV1(compiled, motion, layoutTrack);
  return {
    profile,
    reference,
    source: compiled.source,
    plan: compiled.plan,
    choreography: motion.track,
    layoutTrack: layout.track,
    presentation: "editorial-v1" as const,
  };
}
