import type { IllustratedCompositionV1 } from "@framepilot/schemas";
import { LayeredEnvironment } from "./LayeredEditorialArtwork.tsx";
import type { EditorialActivity } from "./editorial-rig-v1.ts";
type Plan = NonNullable<
  NonNullable<
    NonNullable<IllustratedCompositionV1["storybook"]>["direction"]
  >["compositionPlan"]
>;
export function ComposedEnvironment({
  kind,
  activity,
  lighting,
  hideBed = false,
}: {
  kind: Plan["environment"];
  lighting?: "night" | "day";
  hideBed?: boolean;
  activity: EditorialActivity;
}) {
  if (kind === "kitchen" || kind === "garden" || kind === "study")
    return (
      <LayeredEnvironment
        activity={
          kind === "kitchen"
            ? "cooking"
            : kind === "garden"
              ? "walking"
              : "writing"
        }
      />
    );
  if (kind === "paper")
    return (
      <rect x={-1000} y={-1000} width={3000} height={2500} fill="#f3e9d7" />
    );
  if (kind === "courtroom")
    return (
      <g data-environment={kind}>
        <rect x={-1000} y={-1000} width={3000} height={2500} fill="#d9c7aa" />
        <path d="M-1000 350H2000V1500H-1000Z" fill="#9c785d" />
        {[80, 300, 700, 920].map((x) => (
          <g key={x}>
            <rect x={x - 22} y={0} width={44} height={350} fill="#e9ddc7" />
            <path d={`M${x - 32} 0h64M${x - 32} 350h64`} strokeWidth={12} />
          </g>
        ))}
        <path d="M640 205H940V345H640Z" fill="#76533f" />
        <path d="M660 225H920V320H660Z" fill="#a27c58" />
        <path
          d="M790 75V180M730 100H850M730 100l-35 65h70ZM850 100l-35 65h70Z"
          fill="#d9b36b"
        />
      </g>
    );
  if (kind === "bedroom")
    return (
      <g data-environment={kind}>
        <rect
          x={-1000}
          y={-1000}
          width={3000}
          height={2500}
          fill={lighting === "day" ? "#dfcdb5" : "#75818b"}
        />
        <path d="M-1000 350H2000V1500H-1000Z" fill="#9d887b" />
        <rect
          x={650}
          y={25}
          width={270}
          height={220}
          fill={lighting === "day" ? "#a9cbd2" : "#34465c"}
          stroke="#5d4b42"
          strokeWidth={8}
        />
        {lighting === "day" ? (
          <g stroke="#e9b65f" strokeWidth={4}>
            <circle cx={830} cy={85} r={25} fill="#f5cb77" />
            {Array.from({ length: 8 }, (_, i) => (
              <path
                key={i}
                d="M830 49V39"
                transform={`rotate(${i * 45} 830 85)`}
              />
            ))}
          </g>
        ) : (
          <g stroke="none">
            <circle cx={830} cy={85} r={32} fill="#f4dfae" />
            <circle cx={843} cy={74} r={28} fill="#34465c" />
          </g>
        )}
        <path d="M785 25V245M650 135H920" stroke="#5d4b42" strokeWidth={6} />
        {!hideBed && (
          <>
            <path d="M35 175H275V355H35Z" fill="#8d6958" />
            <path d="M45 230H315L360 345H35Z" fill="#c6d0c7" />
            <rect
              x={55}
              y={215}
              width={135}
              height={44}
              rx={15}
              fill="#f4e7d0"
            />
            <path d="M180 245H315L360 345H160Z" fill="#b17867" />
          </>
        )}
        <rect x={620} y={280} width={120} height={70} fill="#8d6958" />
        <path d="M680 280V215M650 215H710L695 175H665Z" fill="#e7c787" />
      </g>
    );
  return <LayeredEnvironment activity={activity} />;
}
export function ComposedObjects({
  objects,
  revealed,
  frame,
  fps,
  coordinated = false,
}: {
  coordinated?: boolean;
  objects: Plan["objects"];
  revealed: boolean;
  frame: number;
  fps: number;
}) {
  return (
    <g data-composed-objects="true">
      {objects.map((o) => {
        const content =
          coordinated && o.kind === "message" && o.drafts
            ? o.drafts[Math.min(2, Math.floor(Math.max(0, frame / fps) / 2.5))]!
            : revealed
              ? (o.after ?? o.text)
              : o.text;
        return (
          <g
            key={o.id}
            data-object-id={o.id}
            transform={`translate(${o.x} ${o.y})`}
          >
            <g stroke="#393632" strokeWidth={2}>
              {o.kind === "clock" ? (
                <>
                  <circle r={36} fill="#f8e9cb" />
                  <path
                    d={clockHands(revealed ? (o.after ?? o.text) : o.text)}
                    fill="none"
                  />
                </>
              ) : o.kind === "message" ? (
                <>
                  <rect
                    x={-105}
                    y={-55}
                    width={210}
                    height={110}
                    rx={14}
                    fill="#f9f1df"
                  />
                  <path d="M-70 55l-20 18 5-18" fill="#f9f1df" />
                </>
              ) : o.kind === "document" ? (
                <>
                  <rect
                    x={-100}
                    y={-48}
                    width={200}
                    height={96}
                    rx={4}
                    fill="#fff6e3"
                  />
                  <path d="M-80 -25H80M-80 -10H50" opacity={0.4} />
                </>
              ) : o.kind === "onions" ? (
                <>
                  {[-30, 0, 30].map((x, i) => (
                    <g key={i}>
                      <ellipse cx={x} cy={0} rx={18} ry={23} fill="#d9b486" />
                      <path d={`M${x} -23v-12`} stroke="#6e8c68" />
                    </g>
                  ))}
                  {revealed &&
                    [0, 1, 2].map((i) => (
                      <path
                        key={i}
                        d={`M${i * 25 - 25} -30q${12 * Math.sin((frame / fps) * 3 + i)} -15 0 -35`}
                        fill="none"
                        stroke="#eee3d2"
                        strokeWidth={4}
                      />
                    ))}
                </>
              ) : (
                <path d="M0 25V-25M-35 -25H35L20 -70H-20Z" fill="#e7c787" />
              )}
            </g>
            {(o.kind === "message" || o.kind === "document") && (
              <text
                y={o.kind === "document" ? 20 : 5}
                textAnchor="middle"
                fontFamily="sans-serif"
                fontSize={Math.min(19, 320 / Math.max(1, content.length))}
                fill="#393632"
                stroke="none"
              >
                {content}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

export function clockHands(text: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  const hour = match ? Number(match[1]) : 12;
  const minute = match ? Number(match[2]) : 0;
  const point = (angle: number, radius: number) =>
    `${radius * Math.sin(angle)} ${-radius * Math.cos(angle)}`;
  return `M0 0L${point((((hour % 12) + minute / 60) * Math.PI) / 6, 20)}M0 0L${point((minute * Math.PI) / 30, 29)}`;
}
