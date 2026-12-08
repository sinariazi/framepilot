import {
  compileProcrastinationPreviewV1,
  type IllustratedAssetAppearanceV1,
  type IllustratedChoreographyV1,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { themeTokens } from "./layout.ts";

type Person = Extract<IllustratedAssetAppearanceV1, { kind: "person" }>;

const phases: {
  title: string;
  detail: string;
  expression: Person["expression"];
  pose: Person["pose"];
}[] = [
  {
    title: "Intention",
    detail: "I should start.",
    expression: "determined",
    pose: "neutral",
  },
  {
    title: "Discomfort",
    detail: "This feels hard.",
    expression: "confused",
    pose: "thinking",
  },
  {
    title: "Avoidance",
    detail: "Something else first.",
    expression: "neutral",
    pose: "pointing",
  },
  {
    title: "Temporary relief",
    detail: "That feels easier.",
    expression: "happy",
    pose: "neutral",
  },
  {
    title: "Growing pressure",
    detail: "The task is still here.",
    expression: "sad",
    pose: "concerned",
  },
  {
    title: "One small action",
    detail: "Start with one step.",
    expression: "determined",
    pose: "pointing",
  },
];

export function PsychologyStoryVisualV1({
  choreography,
  format,
  theme,
  frame,
}: {
  choreography: IllustratedChoreographyV1;
  format: VideoFormat;
  theme: Theme;
  frame: number;
}) {
  const story = compileProcrastinationPreviewV1(choreography);
  const beat = story.at(frame);
  const phase = phases[beat.index]!;
  const { foreground, background, accent, fontFamily } = themeTokens(theme);
  const portrait = format.height > format.width;
  const width = portrait ? 675 : 1200;
  const height = portrait ? 1200 : 675;
  const personX = portrait ? 180 : 260;
  const personY = portrait ? 310 : 255;
  const taskX = portrait ? 485 : 790;
  const taskY = personY;
  const unit = portrait ? 0.94 : 1.15;
  const activeTask = beat.index === 0 || beat.index === 5;
  const distraction = beat.index === 2 || beat.index === 3;
  const waitingStart = story.beats[2]!.startFrame;
  const waitingEnd = story.beats[5]!.startFrame;
  const elapsed = Math.max(0, Math.min(frame, waitingEnd) - waitingStart);
  const progress = elapsed / (waitingEnd - waitingStart);
  const lowerY = portrait ? 665 : 438;
  const clockX = portrait ? 500 : 1000;
  const brainX = portrait ? 175 : 610;
  const lift = Math.sin(Math.PI * beat.progress) * 8;
  const palette = { foreground, background, accent };
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: "100%", height: "100%", fontFamily }}
      role="img"
      aria-label={phase.title}
      data-psychology-beat={beat.id}
    >
      <rect width={width} height={height} fill={background} />
      <text
        x={width / 2}
        y={portrait ? 90 : 65}
        fontSize={portrait ? 43 : 48}
        textAnchor="middle"
        fontWeight={700}
        fill={foreground}
      >
        Why we procrastinate
      </text>
      <text
        x={width / 2}
        y={portrait ? 146 : 116}
        textAnchor="middle"
        fontSize={portrait ? 34 : 34}
        fill={accent}
        fontWeight={700}
      >
        {phase.title}
      </text>
      <g transform={`translate(${personX} ${personY - lift}) scale(${unit})`}>
        <ExpressiveIllustratedAssetV1
          {...palette}
          kind="person"
          appearance={{
            kind: "person",
            expression: phase.expression,
            pose: phase.pose,
          }}
        />
      </g>
      <g
        transform={`translate(${taskX} ${taskY}) scale(${unit})`}
        data-focus={distraction ? "distraction" : "task"}
      >
        <ExpressiveIllustratedAssetV1
          {...palette}
          kind="browser"
          appearance={{
            kind: "browser",
            state: beat.index === 5 ? "loaded" : "idle",
          }}
        />
        {distraction && (
          <g transform="translate(-2 -4)">
            <rect
              x={-36}
              y={-37}
              width={72}
              height={96}
              rx={12}
              fill={background}
              stroke={foreground}
              strokeWidth={4}
            />
            {[0, 1, 2].map((row) => (
              <rect
                key={row}
                x={-25}
                y={-24 + row * 23}
                width={50}
                height={15}
                rx={4}
                fill={accent}
                opacity={0.45 + row * 0.15}
              />
            ))}
          </g>
        )}
      </g>
      <path
        d={`M${personX + 108 * unit} ${personY + 10} H${taskX - 115 * unit}`}
        stroke={accent}
        strokeWidth={activeTask ? 6 : 3}
        strokeDasharray={activeTask ? undefined : "8 8"}
        opacity={activeTask ? 1 : 0.4}
      />
      <text
        x={personX}
        y={personY + 100 * unit + 38}
        textAnchor="middle"
        fontSize={portrait ? 24 : 28}
        fontWeight={700}
        fill={foreground}
      >
        {phase.detail}
      </text>
      <text
        x={taskX}
        y={taskY + 100 * unit + 38}
        textAnchor="middle"
        fontSize={28}
        fontWeight={700}
        fill={foreground}
      >
        {distraction ? "Distraction" : "Task"}
      </text>
      <g transform={`translate(${brainX} ${lowerY}) scale(0.65)`}>
        <ExpressiveIllustratedAssetV1
          {...palette}
          kind="brain"
          appearance={{
            kind: "brain",
            state: beat.index === 1 || beat.index === 4 ? "active" : "neutral",
          }}
        />
      </g>
      <g transform={`translate(${clockX} ${lowerY}) scale(0.65)`}>
        <ExpressiveIllustratedAssetV1
          {...palette}
          kind="clock"
          clockAngle={(elapsed * 180) / format.fps}
          appearance={{
            kind: "clock",
            state: beat.index >= 2 && beat.index <= 4 ? "running" : "idle",
          }}
        />
      </g>
      <text
        x={brainX}
        y={lowerY + 80}
        textAnchor="middle"
        fontSize={23}
        fill={foreground}
      >
        Thoughts (symbolic)
      </text>
      <text
        x={clockX}
        y={lowerY + 80}
        textAnchor="middle"
        fontSize={23}
        fill={foreground}
      >
        Time passing
      </text>
      <rect
        x={portrait ? 75 : 360}
        y={portrait ? 810 : 535}
        width={portrait ? 525 : 480}
        height={12}
        rx={6}
        fill={foreground}
        opacity={0.15}
      />
      <rect
        x={portrait ? 75 : 360}
        y={portrait ? 810 : 535}
        width={(portrait ? 525 : 480) * progress}
        height={12}
        rx={6}
        fill={accent}
      />
      {beat.index === 5 && (
        <g transform={`translate(${taskX + 70} ${taskY - 112})`}>
          <circle r={22} fill={background} stroke={accent} strokeWidth={4} />
          <path
            d="M-10 0 L-3 8 L12 -10"
            stroke={foreground}
            strokeWidth={4}
            fill="none"
          />
        </g>
      )}
    </svg>
  );
}
