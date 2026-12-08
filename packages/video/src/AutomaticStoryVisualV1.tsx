import {
  compileVisualPlanV1,
  compileVisualPlanV2,
  type Theme,
  type VideoFormat,
  type VisualPlanV1,
  type VisualPlanV2,
  type VisualPlanningSourceV1,
  type VisualActionV1,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";
import { fitIllustratedText } from "./illustrated-text-v1.ts";
import { themeTokens } from "./layout.ts";

// V2 prefers smaller complete words over breaking ordinary labels.
export function fitWholeWords(
  value: string,
  width: number,
  maximum: number,
  maxLines: number,
) {
  const normalized = value.trim().replace(/\s+/g, " ");
  for (let size = maximum; size >= 1; size--) {
    const fitted = fitIllustratedText(value, width, size, maxLines);
    if (fitted.lines.join(" ") === normalized) return fitted;
  }
  return fitIllustratedText(value, width, maximum, maxLines);
}

const actionLabels: Record<VisualActionV1, string> = {
  show: "",
  think: "Thinking",
  worry: "Concern",
  relief: "Relief",
  avoid: "Avoidance",
  begin: "Starting",
  load: "Loading",
  ready: "Ready",
  fail: "Error",
  process: "Processing",
  complete: "Completed",
  activate: "Activity",
  overload: "Overload",
  wait: "Waiting",
  stop: "Time paused",
  send: "Transfer",
  lose: "Lost transfer",
};

export function AutomaticStoryVisualV1({
  source,
  plan,
  theme,
  format,
  frame,
}: {
  source: VisualPlanningSourceV1;
  plan: VisualPlanV1 | VisualPlanV2;
  theme: Theme;
  format: VideoFormat;
  frame: number;
}) {
  const compiled =
    plan.version === 2
      ? compileVisualPlanV2(source, plan)
      : compileVisualPlanV1(source, plan);
  if (compiled.source.fps !== format.fps)
    throw new Error("Visual plan and format frame rates differ.");
  const beat = compiled.at(frame);
  const { foreground, background, accent, fontFamily } = themeTokens(theme);
  const palette = { foreground, background, accent };
  const portrait = format.height > format.width;
  const width = portrait ? 675 : 1200;
  const height = portrait ? 1200 : 675;
  const pair = beat.target !== null;
  const selected = beat.objects[beat.object]!;
  const target = beat.target === null ? undefined : beat.objects[beat.target];
  const context = beat.objects.filter(
    (_, index) => index !== beat.object && index !== beat.target,
  );
  const title = fitIllustratedText(plan.title, width - 110, 42, 2);
  const mainY = portrait ? 385 : 265;
  const mainX = pair ? (portrait ? 145 : 245) : width / 2;
  const otherX = portrait ? 530 : 955;
  const scale = pair ? (portrait ? 0.9 : 1.02) : portrait ? 1.7 : 1.05;
  const action = beat.action;
  const transfer = action === "send" || action === "lose";
  const lost = action === "lose" && beat.progress >= 0.55;
  const routeStart = mainX + 112 * scale + 18;
  const routeEnd = otherX - 112 * scale - 18;
  const packetX =
    routeStart +
    (routeEnd - routeStart) *
      (action === "lose" ? Math.min(0.5, beat.progress / 1.1) : beat.progress);
  const contextY = portrait ? 746 : 465;
  const contextScale = portrait ? 0.64 : 0.38;

  function asset(
    object: (typeof beat.objects)[number],
    x: number,
    y: number,
    size: number,
    labelSize: number,
    opacity = 1,
  ) {
    const labelWidth = Math.max(130, 224 * size);
    const label =
      plan.version === 2
        ? fitWholeWords(object.label, labelWidth, labelSize, 2)
        : fitIllustratedText(object.label, labelWidth, labelSize, 2);
    return (
      <g key={object.id} data-visual-object={object.id} opacity={opacity}>
        <g transform={`translate(${x} ${y}) scale(${size})`}>
          <ExpressiveIllustratedAssetV1
            {...palette}
            kind={object.kind}
            appearance={object.appearance}
            clockAngle={object.clockAngle}
          />
        </g>
        {label.lines.map((line, i) => (
          <text
            key={i}
            x={x}
            y={y + 105 * size + 22 + i * (label.size + 4)}
            textAnchor="middle"
            fontSize={label.size}
            fontWeight={700}
            fill={foreground}
          >
            {line}
          </text>
        ))}
      </g>
    );
  }
  const actionText = actionLabels[action] || selected.label;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: "100%", height: "100%", fontFamily }}
      role="img"
      aria-label={actionText}
      data-automatic-action={action}
      data-framing={pair ? "pair" : "focus"}
    >
      <rect width={width} height={height} fill={background} />
      {title.lines.map((line, i) => (
        <text
          key={i}
          x={width / 2}
          y={65 + i * (title.size + 6)}
          textAnchor="middle"
          fontSize={title.size}
          fontWeight={700}
          fill={foreground}
        >
          {line}
        </text>
      ))}
      <text
        x={width / 2}
        y={portrait ? 178 : 153}
        textAnchor="middle"
        fontSize={28}
        fontWeight={700}
        fill={accent}
      >
        {actionText}
      </text>
      {pair && (
        <g stroke={accent} fill="none" strokeWidth={4}>
          <path
            d={`M${routeStart} ${mainY} H${routeEnd} m-12 -9 l12 9 -12 9`}
            strokeDasharray={action === "avoid" || lost ? "8 6" : undefined}
            opacity={action === "avoid" ? 0.4 : 1}
          />
          {transfer && !lost && (
            <rect
              data-transfer="in-transit"
              x={packetX - 13}
              y={mainY - 12}
              width={26}
              height={24}
              rx={5}
              fill={accent}
              stroke={foreground}
            />
          )}
          {(lost || action === "avoid") && (
            <g
              data-transfer={lost ? "lost" : undefined}
              transform={`translate(${(routeStart + routeEnd) / 2} ${mainY})`}
            >
              <circle r={20} fill={background} stroke={foreground} />
              <path d="M-9 -9 L9 9 M9 -9 L-9 9" stroke={foreground} />
            </g>
          )}
          {action === "begin" && (
            <circle
              cx={routeStart + (routeEnd - routeStart) * beat.progress}
              cy={mainY}
              r={8}
              fill={accent}
            />
          )}
        </g>
      )}
      {asset(selected, mainX, mainY, scale, 26)}
      {target &&
        asset(target, otherX, mainY, scale, 26, action === "avoid" ? 0.6 : 1)}
      {context.map((object, i) =>
        asset(
          object,
          width / 2 + (i - (context.length - 1) / 2) * (portrait ? 190 : 220),
          contextY,
          contextScale,
          18,
        ),
      )}
    </svg>
  );
}
