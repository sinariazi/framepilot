import type { Interaction } from "./editorial-interaction.ts";
export function EditorialInteractionObject({ kind }: { kind: Interaction }) {
  return (
    <g
      stroke="#292d32"
      strokeWidth={2}
      strokeLinejoin="round"
      data-interaction-object={kind}
    >
      {kind === "drinking" ? (
        <>
          <rect x={-15} y={-38} width={30} height={38} rx={5} fill="#e9ddc7" />
          <path d="M15 -30Q39 -30 15 -8" fill="none" />
        </>
      ) : kind === "typing" ? (
        <>
          <path d="M-48 -8H48L35 -60H-35Z" fill="#82959b" />
          <path d="M-48 -8H48L60 5H-60Z" fill="#c6d0c7" />
          <path d="M-35 -2H35" />
        </>
      ) : kind === "phone" ? (
        <>
          <rect x={-15} y={-55} width={30} height={55} rx={5} fill="#38434b" />
          <rect x={-11} y={-49} width={22} height={42} fill="#e4ece4" />
        </>
      ) : kind === "writing" ? (
        <>
          <rect x={-45} y={-25} width={90} height={45} fill="#fff6e3" />
          <path d="M-32 -12H30M-32 0H20" />
        </>
      ) : (
        <>
          <path
            d="M-45 -48Q-20 -55 0 -43Q20 -55 45 -48V0Q20 -8 0 0Q-20 -8 -45 0Z"
            fill="#f4e7d0"
          />
          <path d="M0 -43V0M-35 -35L-8 -30M8 -30L35 -35" fill="none" />
        </>
      )}
    </g>
  );
}
