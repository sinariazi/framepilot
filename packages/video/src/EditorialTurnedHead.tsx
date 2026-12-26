import type { Facing } from "./editorial-pose.ts";
import { editorialPose } from "./editorial-pose.ts";
export function EditorialTurnedHead({
  facing,
  skin,
  hair,
  glasses,
  blink,
  worried,
  alternate,
  gaze,
  expression,
}: {
  facing: Facing;
  skin: string;
  hair: string;
  glasses: boolean;
  blink: boolean;
  worried: boolean;
  alternate: boolean;
  gaze?: { x: number; y: number } | undefined;
  expression?: string | undefined;
}) {
  const { profile, sign } = editorialPose(facing, "standing");
  return (
    <g transform={`scale(${sign} 1)`} data-facing={facing}>
      <ellipse cx={-34} cy={-302} rx={10} ry={14} fill={skin} />
      <path
        d={
          profile
            ? "M-42 -330Q-48 -378 0 -378Q43 -376 43 -330L44 -320 59 -302 43 -296Q45 -270 12 -255Q-28 -255 -40 -285Z"
            : "M-49 -330Q-48 -378 0 -378Q48 -378 51 -330Q54 -307 46 -295Q42 -266 9 -254Q-34 -256 -45 -286Z"
        }
        fill={skin}
      />
      <path
        d={
          alternate
            ? "M-44 -320Q-70 -365 -43 -385Q-20 -400 -5 -386Q20 -407 39 -380Q65 -365 43 -322L28 -349Q-5 -365 -44 -320Z"
            : "M-44 -320Q-65 -385 0 -390Q58 -385 43 -322L28 -349Q-5 -340 -44 -320Z"
        }
        fill={hair}
      />
      {(profile ? [26] : [-15, 32]).map((x) => (
        <g key={x}>
          <path
            d={`M${x - 10} -330 Q${x} ${worried ? -324 : -337} ${x + 10} -330`}
            fill="none"
            strokeWidth={3}
          />
          <ellipse
            cx={x}
            cy={-316}
            rx={profile ? 6 : 8}
            ry={blink ? 1 : 5}
            fill="#fff7e8"
          />
          {!blink && (
            <circle
              cx={x + (gaze?.x ?? 2)}
              cy={-316 + (gaze?.y ?? 0)}
              r={3}
              fill="#393632"
            />
          )}
          {glasses && (
            <rect
              x={x - 12}
              y={-328}
              width={24}
              height={23}
              rx={7}
              fill="none"
              stroke="#51463d"
              strokeWidth={3}
            />
          )}
        </g>
      ))}
      {!profile && <path d="M22 -313L29 -298 20 -297" fill="none" />}
      <path
        d={
          worried
            ? "M20 -278Q29 -286 38 -278"
            : expression === "happy"
              ? "M20 -283Q29 -268 38 -283"
              : "M20 -280Q29 -276 38 -280"
        }
        fill="none"
        strokeWidth={3}
      />
    </g>
  );
}
