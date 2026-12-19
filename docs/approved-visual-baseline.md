# Approved visual baseline

Owner approval: 2026-12-19

Design policy: authored-native-artwork-v2

## Approved reference evidence

- Landscape SHA256:
  01dddd7746af098127f146ebaa26ea4672db92cbd116b6be13f8c0732610e5fd
- Portrait SHA256:
  ea5f0b58a875d72bca7f8a6455cc5f9b5abf7a26d94819445bd38a6c77449f25

Evidence directory:
tmp/composed-artwork-review-jlo7dxNh

## Permanent requirements

- Preserve the approved composed artwork design.
- Legacy designs remain available for existing videos.
- Do not select legacy sketch designs for new production.
- Preserve channel-specific approved visual identity.
- Preserve narration-synchronized object visibility.
- Preserve collision-aware movement and readable layouts.
- Qualify visual changes in both orientations.
- Extend shared capabilities instead of replacing them.
- Do not introduce channel-specific renderer forks.
- Thumbnail generation is not a required skill workflow.
- Preserve previously qualified production capabilities.
- Do not redesign approved components without a documented
  requirement and regression qualification.

## Qualification

- Five package typechecks passed.
- Five package lint checks passed.
- Eight focused regression tests passed.
- Both orientations rendered and decoded successfully.
- Owner approved both rendered reference clips.
- No new inference requests or production mutations.

## Remaining qualification

Reference approval does not constitute automatic production,
full-film editorial or deployment approval.

Automatic generation must be qualified against the approved
design before declaring the complete production workflow ready.
