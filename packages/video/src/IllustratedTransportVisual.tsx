import { useMemo } from "react";
import {
  ObjectDiagramPropsSchema,
  validateObjectAnimationBinding,
  type ObjectAnimationPlan,
  type ObjectDiagramProps,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";
import { SceneCanvas } from "./SceneCanvas.tsx";
import { themeTokens } from "./layout.ts";

// Original renderer-owned SVG artwork. No downloaded icons, generated SVG,
// external resources or user-provided coordinates. The versioned opt-in
// leaves all historical diagram props and rendering paths unchanged.
type Props = {
  diagram: ObjectDiagramProps;
  theme: Theme;
  format: VideoFormat;
  durationInFrames: number;
  frame: number;
  animationPlan?: ObjectAnimationPlan;
};

export function transportFrame(
  plan: ObjectAnimationPlan | undefined,
  frame: number,
  duration: number,
) {
  if (
    !Number.isInteger(frame) ||
    frame < 0 ||
    frame >= duration ||
    !Number.isInteger(duration)
  )
    throw new Error("Invalid transport frame.");
  const events = [...(plan?.events ?? [])].sort(
    (a, b) => a.startFrame - b.startFrame,
  );
  const completed = events.filter((event) => frame >= event.endFrame).length;
  const index = events.findIndex(
    (event) => frame >= event.startFrame && frame < event.endFrame,
  );
  const event = events[index];
  const progress = event
    ? event.endFrame - event.startFrame === 1
      ? 1
      : (frame - event.startFrame) / (event.endFrame - event.startFrame - 1)
    : 0;
  return { completed, index, progress };
}

export function IllustratedTransportVisual({
  diagram,
  theme,
  format,
  durationInFrames,
  frame,
  animationPlan,
}: Props) {
  const props = useMemo(() => {
    const parsed = ObjectDiagramPropsSchema.parse(diagram);
    if (!parsed.transportPresentation)
      throw new Error("Explicit transport presentation required.");
    if (animationPlan)
      validateObjectAnimationBinding(
        { diagram: parsed, plan: animationPlan },
        durationInFrames,
      );
    return parsed;
  }, [diagram, animationPlan, durationInFrames]);
  const { messages } = props.transportPresentation!;
  const state = transportFrame(animationPlan, frame, durationInFrames);
  const portrait = format.height > format.width;
  const width = portrait ? 600 : 1000,
    height = portrait ? 1000 : 600;
  const actors = portrait
    ? [
        { x: 300, y: 150 },
        { x: 300, y: 650 },
      ]
    : [
        { x: 180, y: 245 },
        { x: 820, y: 245 },
      ];
  const ports = portrait
    ? [
        { x: 300, y: 295 },
        { x: 300, y: 505 },
      ]
    : [
        { x: 365, y: 245 },
        { x: 635, y: 245 },
      ];
  const active = messages[state.index];
  const sender = active
    ? props.nodes.findIndex((node) => node.id === active.from)
    : 0;
  const receiver = sender === 0 ? 1 : 0;
  const start = ports[sender]!,
    end = ports[receiver]!;
  const x = start.x + (end.x - start.x) * state.progress,
    y = start.y + (end.y - start.y) * state.progress;
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const status = active
    ? "Transfer " + (state.index + 1) + " of " + messages.length
    : !animationPlan
      ? "Timing not assigned"
      : state.completed === messages.length
        ? "Exchange complete"
        : state.completed === 0
          ? "Ready to exchange"
          : "Message " + state.completed + " received";
  const indicatorY = portrait ? 805 : 455;
  const indicatorGap = portrait ? 104 : 150;
  return (
    <SceneCanvas theme={theme} format={format} title={props.title}>
      <svg
        data-transport-presentation="1"
        data-transport-completed={state.completed}
        data-transport-active={state.index}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={props.title}
        style={{ width: "100%", height: "100%", display: "block", fontFamily }}
      >
        <text
          x={width / 2}
          y={portrait ? 36 : 55}
          fontSize={30}
          fontWeight={700}
          textAnchor="middle"
          fill={foreground}
        >
          {status}
        </text>
        <line
          x1={ports[0]!.x}
          y1={ports[0]!.y}
          x2={ports[1]!.x}
          y2={ports[1]!.y}
          stroke={accent}
          strokeWidth={8}
          strokeOpacity={0.3}
          strokeDasharray="12 12"
          strokeLinecap="round"
        />
        {actors.map((position, index) => {
          const sending = !!active && index === sender,
            receiving = !!active && index === receiver;
          const engaged = sending || receiving;
          return (
            <g
              key={props.nodes[index]!.id}
              transform={`translate(${position.x} ${position.y})`}
              data-transport-actor={props.nodes[index]!.id}
              data-transport-role={
                sending ? "sending" : receiving ? "receiving" : "idle"
              }
            >
              <ellipse
                cx={0}
                cy={95}
                rx={110}
                ry={16}
                fill={foreground}
                opacity={0.09}
              />
              <rect
                x={-121}
                y={-102}
                width={242}
                height={200}
                rx={36}
                fill={accent}
                opacity={engaged ? 0.12 : 0.045}
              />
              {index === 0 ? (
                <g stroke={foreground} strokeWidth={5} strokeLinejoin="round">
                  <rect
                    x={-106}
                    y={-86}
                    width={212}
                    height={145}
                    rx={17}
                    fill={background}
                  />
                  <path d="M-104 -49 H104" fill="none" />
                  {[-84, -66, -48].map((cx) => (
                    <circle
                      key={cx}
                      cx={cx}
                      cy={-68}
                      r={5}
                      fill={accent}
                      stroke="none"
                    />
                  ))}
                  <rect
                    x={-84}
                    y={-27}
                    width={80}
                    height={60}
                    rx={8}
                    fill={accent}
                    opacity={0.65}
                    stroke="none"
                  />
                  <path
                    d="M12 -19 H80 M12 2 H70 M12 23 H57"
                    stroke={accent}
                    strokeLinecap="round"
                  />
                  <path d="M-25 60 L-34 83 H34 L25 60" fill={foreground} />
                  <path d="M-57 86 H57" strokeLinecap="round" />
                </g>
              ) : (
                <g stroke={foreground} strokeWidth={5}>
                  <rect
                    x={-95}
                    y={-87}
                    width={190}
                    height={176}
                    rx={19}
                    fill={background}
                  />
                  {[-64, -13, 38].map((y) => (
                    <g key={y}>
                      <rect
                        x={-77}
                        y={y}
                        width={154}
                        height={37}
                        rx={8}
                        fill={accent}
                        fillOpacity={0.13}
                      />
                      <circle
                        cx={-55}
                        cy={y + 18.5}
                        r={7}
                        fill={accent}
                        stroke="none"
                      />
                      <path
                        d={`M-28 ${y + 13} H50 M-28 ${y + 24} H30`}
                        stroke={accent}
                        strokeWidth={4}
                        strokeLinecap="round"
                      />
                    </g>
                  ))}
                </g>
              )}
              <text
                x={0}
                y={130}
                textAnchor="middle"
                fontSize={29}
                fontWeight={700}
                fill={foreground}
              >
                {props.nodes[index]!.label}
              </text>
            </g>
          );
        })}
        {active ? (
          <g
            data-transport-packet={active.label}
            data-packet-progress={state.progress}
          >
            <line
              x1={start.x}
              y1={start.y}
              x2={end.x}
              y2={end.y}
              stroke={foreground}
              strokeWidth={5}
              strokeOpacity={0.7}
            />
            <g
              transform={`translate(${end.x} ${end.y}) rotate(${(Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI})`}
            >
              <path
                d="M-19 -12 L0 0 L-19 12"
                fill="none"
                stroke={foreground}
                strokeWidth={5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
            <g transform={`translate(${x} ${y})`}>
              <rect
                x={-65}
                y={-35}
                width={130}
                height={70}
                rx={16}
                fill={background}
                stroke={foreground}
                strokeWidth={4}
              />
              <path
                d="M-45 -16 H45"
                stroke={accent}
                strokeWidth={5}
                strokeLinecap="round"
              />
              <text
                x={0}
                y={18}
                textAnchor="middle"
                fontWeight={700}
                fontSize={Math.min(
                  23,
                  Math.floor(115 / (active.label.length * 0.61)),
                )}
                fill={foreground}
              >
                {active.label}
              </text>
            </g>
          </g>
        ) : null}
        {messages.map((message, index) => {
          const cx =
            width / 2 + (index - (messages.length - 1) / 2) * indicatorGap;
          const received = index < state.completed;
          const current = index === state.index;
          return (
            <g
              key={index}
              data-transport-message={index + 1}
              data-message-state={
                received ? "received" : current ? "active" : "pending"
              }
            >
              <rect
                x={cx - indicatorGap / 2 + 5}
                y={indicatorY}
                width={indicatorGap - 10}
                height={64}
                rx={12}
                fill={accent}
                fillOpacity={received ? 0.18 : 0.04}
                stroke={current ? foreground : accent}
                strokeWidth={current ? 4 : 2}
              />
              <text
                x={cx}
                y={indicatorY + 22}
                fontSize={19}
                textAnchor="middle"
                fill={foreground}
              >
                {received ? "✓" : index + 1}
              </text>
              <text
                x={cx}
                y={indicatorY + 48}
                fontSize={Math.min(
                  23,
                  Math.floor(
                    (indicatorGap - 20) / (message.label.length * 0.61),
                  ),
                )}
                textAnchor="middle"
                fontWeight={700}
                fill={foreground}
              >
                {message.label}
              </text>
            </g>
          );
        })}
      </svg>
    </SceneCanvas>
  );
}
