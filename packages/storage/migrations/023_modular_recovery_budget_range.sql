-- Align the claim range with explicit hosted grants for approved models.
-- The source-job trigger still binds each claim to the exact original budget.
ALTER TABLE modular_recovery_claims
  DROP CONSTRAINT modular_recovery_claims_original_cap_nano_usd_check,
  ADD CONSTRAINT modular_recovery_claims_original_cap_nano_usd_check
    CHECK (original_cap_nano_usd > 0 AND original_cap_nano_usd <= 100000000000);
