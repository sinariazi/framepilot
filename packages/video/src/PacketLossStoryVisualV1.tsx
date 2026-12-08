import type {
  IllustratedChoreographyV1,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { IllustratedAssetV1 } from "./IllustratedAssetV1.tsx";
import { compilePacketLossStoryV1 } from "./packet-loss-story-v1.ts";
import { themeTokens } from "./layout.ts";

export function PacketLossStoryVisualV1({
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
  const state = compilePacketLossStoryV1(choreography).at(frame);
  const { foreground, background, accent, fontFamily } = themeTokens(theme);
  const portrait = format.height > format.width;
  const width = portrait ? 675 : 1200;
  const height = portrait ? 1200 : 675;
  const x1 = portrait ? 125 : 200;
  const x2 = portrait ? 550 : 1000;
  const y = portrait ? 330 : 228;
  const scale = portrait ? 0.86 : 1.28;
  const from = x1 + 112 * scale + 40;
  const to = x2 - 112 * scale - 40;
  const middle = (from + to) / 2;
  const clockX = portrait ? 337.5 : 250;
  const clockY = portrait ? 670 : 442;
  const barX = portrait ? 75 : 410;
  const barY = portrait ? 794 : 447;
  const barWidth = portrait ? 525 : 660;
  const heading = {
    send: "SYN in transit",
    timeout: "Lost SYN — waiting for timeout",
    retry: "Retransmitting SYN",
    arrived: "Retry reaches server (example)",
    consequence: "One lost message adds delay",
  }[state.stage];
  const danger = "#d65b57";
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: "100%", height: "100%", fontFamily }}
      data-packet-loss-stage={state.stage}
      role="img"
      aria-label={heading}
    >
      <rect width={width} height={height} fill={background} />
      <text
        x={width / 2}
        y={portrait ? 90 : 68}
        textAnchor="middle"
        fontSize={portrait ? 48 : 46}
        fontWeight={700}
        fill={foreground}
      >
        Packet loss
      </text>
      <text
        x={width / 2}
        y={portrait ? 146 : 108}
        textAnchor="middle"
        fontSize={portrait ? 35 : 28}
        fill={foreground}
      >
        adds waiting time
      </text>
      <g transform={`translate(${x1} ${y}) scale(${scale})`}>
        <IllustratedAssetV1
          kind="browser"
          background={background}
          foreground={foreground}
          accent={accent}
        />
      </g>
      <g transform={`translate(${x2} ${y}) scale(${scale})`}>
        <IllustratedAssetV1
          kind="server"
          background={background}
          foreground={foreground}
          accent={accent}
        />
      </g>
      {[
        { x: x1, label: "Client" },
        { x: x2, label: "Server" },
      ].map(({ x, label }) => (
        <text
          key={label}
          x={x}
          y={y + 100 * scale + 31}
          textAnchor="middle"
          fontSize={28}
          fontWeight={700}
          fill={foreground}
        >
          {label}
        </text>
      ))}
      <path
        d={`M${from} ${y} H${to} m-12 -9 l12 9 -12 9`}
        fill="none"
        stroke={accent}
        strokeWidth={4}
        strokeLinejoin="round"
        strokeDasharray={state.stage === "timeout" ? "7 6" : undefined}
      />
      {state.lost && (
        <g data-lost-packet="true" transform={`translate(${middle} ${y - 64})`}>
          <circle r={17} fill={background} stroke={danger} strokeWidth={3} />
          <path
            d="M-7 -7 L7 7 M7 -7 L-7 7"
            stroke={danger}
            strokeWidth={4}
            strokeLinecap="round"
          />
          <text
            y={-27}
            textAnchor="middle"
            fontSize={22}
            fontWeight={700}
            fill={foreground}
          >
            Lost
          </text>
        </g>
      )}
      {state.packet !== null && (
        <g
          data-packet={state.retrySent ? "retry" : "initial"}
          transform={`translate(${from + (to - from) * state.packet} ${y})`}
        >
          <rect x={-34} y={-19} width={68} height={38} rx={8} fill={accent} />
          <rect
            x={-34}
            y={-19}
            width={68}
            height={38}
            rx={8}
            fill="none"
            stroke={foreground}
            strokeWidth={2}
          />
          <text
            y={7}
            textAnchor="middle"
            fontSize={20}
            fontWeight={700}
            fill={background}
          >
            SYN
          </text>
        </g>
      )}
      {state.retryArrived && (
        <g data-retry-arrived="true" transform={`translate(${to} ${y})`}>
          <circle r={16} fill={background} stroke={accent} strokeWidth={3} />
          <path
            d="M-8 0 L-2 6 L9 -8"
            fill="none"
            stroke={foreground}
            strokeWidth={3}
          />
        </g>
      )}
      <text
        x={width / 2}
        y={portrait ? 520 : 376}
        textAnchor="middle"
        fontSize={portrait ? 29 : 32}
        fontWeight={700}
        fill={foreground}
      >
        {heading}
      </text>
      <g
        transform={`translate(${clockX} ${clockY}) scale(${portrait ? 1 : 0.72})`}
      >
        <IllustratedAssetV1
          kind="clock"
          background={background}
          foreground={foreground}
          accent={accent}
          clockAngle={state.clockAngle}
        />
      </g>
      <text
        x={portrait ? width / 2 : barX}
        y={barY - 16}
        textAnchor={portrait ? "middle" : "start"}
        fontSize={24}
        fontWeight={700}
        fill={foreground}
      >
        Additional waiting
      </text>
      <rect
        x={barX}
        y={barY}
        width={barWidth}
        height={22}
        rx={11}
        fill={foreground}
        opacity={0.12}
      />
      <rect
        x={barX}
        y={barY}
        width={barWidth * state.waitProgress}
        height={22}
        rx={11}
        fill={accent}
      />
      <text
        x={portrait ? width / 2 : barX}
        y={barY + 53}
        textAnchor={portrait ? "middle" : "start"}
        fontSize={19}
        fill={foreground}
      >
        {state.waiting ? "Timeout in progress" : "Illustrative timing"}
      </text>
    </svg>
  );
}
