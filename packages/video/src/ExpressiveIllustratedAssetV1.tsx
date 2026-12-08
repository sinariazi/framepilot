import {
  IllustratedAssetAppearanceV1Schema,
  type IllustratedAssetAppearanceV1,
} from "@framepilot/schemas";
import {
  IllustratedAssetV1,
  type IllustratedAssetV1Props,
} from "./IllustratedAssetV1.tsx";

type Props = IllustratedAssetV1Props & {
  appearance?: IllustratedAssetAppearanceV1;
};

function PersonDetail({
  appearance,
  foreground,
  background,
}: {
  appearance: Extract<IllustratedAssetAppearanceV1, { kind: "person" }>;
  foreground: string;
  background: string;
}) {
  const mouth = {
    neutral: "M-12 0 H12",
    happy: "M-14 -2 Q0 16 14 -2",
    sad: "M-13 6 Q0 -9 13 6",
    confused: "M-12 3 Q-4 -5 5 1 L13 -2",
    determined: "M-14 3 L14 -3",
  }[appearance.expression];
  const eyebrows = {
    neutral: "M-26 -34 H-13 M13 -34 H26",
    happy: "M-26 -31 Q-20 -39 -13 -31 M13 -31 Q20 -39 26 -31",
    sad: "M-26 -30 L-13 -38 M13 -38 L26 -30",
    confused: "M-26 -38 H-13 M13 -30 L26 -34",
    determined: "M-26 -38 L-13 -31 M13 -31 L26 -38",
  }[appearance.expression];
  const hands = {
    neutral: "",
    thinking: "M-68 75 L-36 59 L15 12",
    pointing: "M-68 75 L-39 62 M35 63 L72 37 L98 37",
    explaining: "M-68 75 L-89 38 L-101 23 M68 75 L89 38 L101 23",
    concerned: "M-68 75 L-44 42 L-29 8 M68 75 L44 42 L29 8",
  }[appearance.pose];
  return (
    <g
      data-expression={appearance.expression}
      data-pose={appearance.pose}
      stroke={foreground}
      strokeWidth={4}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <rect
        x={-34}
        y={-28}
        width={68}
        height={42}
        fill={background}
        stroke="none"
      />
      <path d="M-21 -23 H-16 M16 -23 H21" />
      <path d={eyebrows} strokeWidth={3} />
      <path d={mouth} />
      {hands && <path d={hands} strokeWidth={9} />}
    </g>
  );
}

function StateDetail({
  appearance,
  foreground,
  background,
  accent,
}: Props & { appearance: IllustratedAssetAppearanceV1 }) {
  if (appearance.kind === "person")
    return (
      <PersonDetail
        appearance={appearance}
        foreground={foreground}
        background={background}
      />
    );

  const state = appearance.state;
  if (state === "idle" || state === "neutral") return null;

  // State marks live inside the original artwork footprint and are not
  // substitutes for frame-based animation. No free-form paths are accepted.
  const mark =
    state === "error"
      ? "M-13 -13 L13 13 M13 -13 L-13 13"
      : state === "loaded" || state === "completed"
        ? "M-16 0 L-5 12 L17 -13"
        : "M0 -16 A16 16 0 1 1 -16 0";
  const position =
    appearance.kind === "browser"
      ? { x: -44, y: 3 }
      : appearance.kind === "server"
        ? { x: 45, y: -45 }
        : { x: 0, y: 0 };

  if (appearance.kind === "clock")
    return (
      <g data-state={state} stroke={foreground} strokeWidth={5} fill="none">
        <path d="M-94 -21 V21 M94 -21 V21" strokeLinecap="round" />
        <path d="M-65 -77 L-48 -90 M65 -77 L48 -90" strokeLinecap="round" />
      </g>
    );

  if (appearance.kind === "brain")
    return (
      <g data-state={state} stroke={foreground} strokeWidth={4} fill={accent}>
        <circle cx={-40} cy={-20} r={8} />
        <circle cx={40} cy={-20} r={8} />
        <circle cx={0} cy={37} r={8} />
        {state === "overloaded" && (
          <path d="M-22 -8 L22 8 M22 -8 L-22 8" strokeWidth={7} />
        )}
      </g>
    );

  return (
    <g
      data-state={state}
      transform={`translate(${position.x} ${position.y})`}
      stroke={foreground}
      strokeWidth={5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle r={23} fill={background} />
      <path d={mark} fill="none" />
    </g>
  );
}

// Omitted appearance preserves the exact original artwork and markup.
export function ExpressiveIllustratedAssetV1({ appearance, ...asset }: Props) {
  const parsed =
    appearance === undefined
      ? undefined
      : IllustratedAssetAppearanceV1Schema.parse(appearance);
  if (parsed && parsed.kind !== asset.kind)
    throw new Error("Appearance must match asset kind.");
  return (
    <>
      <IllustratedAssetV1 {...asset} />
      {parsed && <StateDetail {...asset} appearance={parsed} />}
    </>
  );
}
