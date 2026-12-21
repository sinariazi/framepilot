import {
  ACTOR_ARTWORK_ROLES,
  ACTOR_ARTWORK_CATALOG,
  DIAGRAM_OBJECT_KINDS,
} from "@framepilot/schemas";

// This retained receipt is deliberately separate from historical editorial HOLD.
// No synthetic fixture or descendant commit establishes live runtime identity.
export const historicalIntegratedQualification = {
  sourceRevision: "ccda7e088211da1491d3e0567a86ef7c48d6b1fe",
  scope:
    "Owner Mac integrated working tree, committed with docs at ccda7e08; synthetic eight-scene fixture in both orientations",
  testsPassed: 175,
  testsTotal: 175,
  testFiles: 10,
  bundledArtworkIdentities: 28,
  framesPerOrientation: 1800,
  durationSec: 60,
  evidenceDirectory: "tmp/composed-artwork-review-sAVeC4jt",
  landscapeSha256:
    "9d5545f20576cf298587d47023a052fba4a793f87c789df753c3fefb52fc354f",
  portraitSha256:
    "21d8915f4b73e6dc30f8c46a899e736fdccd08ce58d1b52ca791f920c743845f",
  scopeLimitations: [
    "Synthetic silent footage; not a real narrated export.",
    "Sampled review shows remaining whitespace and redundant standalone instructional notes.",
  ],
  productionMutation: false,
  inferenceRequests: 0,
  editorialApproval: false,
  runtimeActivationVerified: false,
  reviewDocument: "docs/integrated-presentation.md",
} as const;

// Latest owner-qualified cumulative fixture, not runtime activation or a film.
export const retainedPresentationQualification = {
  sourceRevision: "6702b6878bd6298744c2ae97a9e8c0386babc9b2",
  scope:
    "Owner Mac contextual artwork and editorial polish working tree, committed with docs at 6702b687; synthetic ten-scene fixture in both orientations",
  testsPassed: 228,
  testsTotal: 228,
  testFiles: 15,
  bundledArtworkIdentities: 28,
  contextualArtworkIdentities: 15,
  framesPerOrientation: 2250,
  durationSec: 75,
  evidenceDirectory: "tmp/composed-artwork-review-ByVfjABz",
  landscapeSha256:
    "ac2c0290469adbfcca37f3b8bf8a0efbfdea6b91e079d1b7c84d2daa5dacb5cd",
  portraitSha256:
    "4bd27381f504c8b837a033e055578c9fbbcac3dc815c4d916e2339fd8f9e07a7",
  scopeLimitations: [
    "Synthetic silent footage; not a real narrated export.",
    "Both uploaded clips matched hashes and decoded; sampled review shows remaining whitespace, small actor prominence and repetitive composition.",
    "No native Studio or Worker process provenance established by this fixture.",
  ],
  productionMutation: false,
  inferenceRequests: 0,
  editorialApproval: false,
  runtimeActivationVerified: false,
  reviewDocument: "docs/contextual-artwork.md",
} as const;

type VerifiedInventory = {
  status?: string;
  assets?: readonly { id: string; sha256: string }[];
};
type Inventory = {
  bundled?: VerifiedInventory;
  contextual?: VerifiedInventory;
};
export function buildAuthoringSelection(inventory: Inventory) {
  const available = new Map(
    [inventory.bundled, inventory.contextual].flatMap((pack) =>
      pack?.status === "verified-source"
        ? (pack.assets ?? []).map((asset) => [asset.id, asset.sha256] as const)
        : [],
    ),
  );
  const eligible = ACTOR_ARTWORK_CATALOG.flatMap((asset) => {
    const roles = ACTOR_ARTWORK_ROLES[asset.id];
    if (!roles?.length) return [];
    return [
      {
        assetId: asset.id,
        sha256: asset.sha256,
        concept: asset.concept,
        family: asset.style,
        roles,
        license: asset.license,
        sourceVerifiedInExport: available.get(asset.id) === asset.sha256,
        editorialApproval: "not established",
      },
    ];
  });
  const verified = eligible.filter((asset) => asset.sourceVerifiedInExport);
  return {
    summary: {
      contractEligibleCount: eligible.length,
      verifiedEligibleCount: verified.length,
      families: [...new Set(verified.map((asset) => asset.family))].sort(),
      missingRoleCandidates: DIAGRAM_OBJECT_KINDS.filter(
        (kind) => !verified.some((asset) => asset.roles.includes(kind)),
      ),
      selectionPolicy:
        "One illustration family per scene; only exact role-eligible, source-verified IDs and digests. Source verification is not deployment or rights approval.",
    },
    eligible,
    byRole: Object.fromEntries(
      DIAGRAM_OBJECT_KINDS.map((kind) => [
        kind,
        verified
          .filter((asset) => asset.roles.includes(kind))
          .map((asset) => ({
            assetId: asset.assetId,
            sha256: asset.sha256,
            family: asset.family,
            concept: asset.concept,
          })),
      ]),
    ),
    warning:
      "Full bundled/vendor/preview catalogs are discovery and provenance only. Do not select unbound or unverified assets or invent a missing concept.",
  };
}
