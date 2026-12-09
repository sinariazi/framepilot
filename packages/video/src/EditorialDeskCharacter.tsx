import type {
  EditorialDeskAction,
  IllustratedAssetAppearanceV1,
} from "@framepilot/schemas";
import { ExpressiveIllustratedAssetV1 } from "./ExpressiveIllustratedAssetV1.tsx";

// Original bounded artwork, reuses the established person-v1 identity.
// The complete vignette is contained within the existing 132-unit envelope.
export function EditorialDeskCharacter({
  background,
  foreground,
  accent,
  appearance,
  action,
  progress,
}: {
  background: string;
  foreground: string;
  accent: string;
  appearance: Extract<IllustratedAssetAppearanceV1, { kind: "person" }>;
  action: EditorialDeskAction;
  progress: number;
}) {
  if (!Number.isFinite(progress) || progress < 0 || progress > 1)
    throw new Error("Invalid desk progress.");
  const t = Math.min(1, progress * 3);
  const reach = t * t * (3 - 2 * t);
  const work = action === "work",
    phone = action === "phone";
  const handX = phone ? 42 + 44 * reach : work ? 42 - 73 * reach : 42;
  const tap = work ? Math.sin(progress * Math.PI * 12) * 2 * reach : 0;
  const handY = phone ? 29 + 29 * reach : work ? 29 + 31 * reach + tap : 29;
  return (
    <g
      data-editorial-desk-action={action}
      data-editorial-authored-pose={appearance.pose}
      data-editorial-hand-x={handX}
      data-editorial-hand-y={handY}
      stroke={foreground}
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect
        x={-121}
        y={-111}
        width={242}
        height={224}
        rx={18}
        fill={accent}
        fillOpacity={0.08}
        stroke={accent}
        strokeOpacity={0.35}
      />
      <rect
        x={-111}
        y={-97}
        width={54}
        height={48}
        rx={4}
        fill={background}
        stroke={accent}
      />
      <path d="M-84 -97 V-49 M-111 -73 H-57" stroke={accent} strokeWidth={2} />
      <path d="M69 -76 H106 M69 -65 H97" stroke={accent} strokeWidth={3} />
      <g transform="translate(0 -20) scale(0.76)">
        <ExpressiveIllustratedAssetV1
          kind="person"
          background={background}
          foreground={foreground}
          accent={accent}
          appearance={{ ...appearance, pose: "neutral" }}
        />
      </g>
      <path d="M-110 69 H110 V97 H-110 Z" fill={accent} fillOpacity={0.22} />
      <path d="M-105 97 V109 M105 97 V109" strokeWidth={5} />
      <g data-editorial-desk-prop="laptop">
        <path d="M-100 31 H-47 L-36 64 H-89 Z" fill={background} />
        <path d="M-89 64 H-26 L-37 70 H-96 Z" fill={accent} />
        {work && (
          <path
            d="M-89 42 H-58 M-85 50 H-53 M-82 57 H-65"
            stroke={accent}
            strokeWidth={3}
          />
        )}
      </g>
      <g data-editorial-desk-prop="phone">
        <rect x={72} y={41} width={24} height={39} rx={5} fill={background} />
        {phone && (
          <rect
            x={76}
            y={46}
            width={16}
            height={25}
            rx={2}
            fill={accent}
            stroke="none"
          />
        )}
        <path d="M81 75 H87" strokeWidth={2} />
      </g>
      <path
        d={`M42 12 Q61 34 ${handX} ${handY}`}
        stroke={accent}
        strokeWidth={10}
        fill="none"
      />
      <circle cx={handX} cy={handY} r={6} fill={background} />
      {work && (
        <path
          d={`M-38 12 Q-20 34 ${-44 + tap} 58`}
          stroke={accent}
          strokeWidth={9}
          fill="none"
        />
      )}
    </g>
  );
}
