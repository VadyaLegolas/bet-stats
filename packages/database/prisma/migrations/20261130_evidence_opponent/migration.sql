-- Head-to-head evidence depends on the opponent, so a build records which opponent it was built against.
-- NULL means "no opponent": every build published before this migration, and its head-to-head component is empty.
ALTER TABLE "EvidenceBuild" ADD COLUMN "opponentTeamId" TEXT;

-- The opponent is part of the build identity and stays frozen through the one allowed transition.
CREATE OR REPLACE FUNCTION "guard_evidence_build_transition"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'EvidenceBuild is immutable'; END IF;
  IF OLD."state" <> 'BUILDING' OR NEW."state" NOT IN ('PUBLISHED','FAILED') THEN
    RAISE EXCEPTION 'invalid EvidenceBuild transition % -> %', OLD."state", NEW."state";
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."teamId" IS DISTINCT FROM OLD."teamId"
     OR NEW."opponentTeamId" IS DISTINCT FROM OLD."opponentTeamId"
     OR NEW."cutoff" IS DISTINCT FROM OLD."cutoff" OR NEW."configVersion" IS DISTINCT FROM OLD."configVersion"
     OR NEW."configHash" IS DISTINCT FROM OLD."configHash" OR NEW."syncRunId" IS DISTINCT FROM OLD."syncRunId"
     OR NEW."replayPlanId" IS DISTINCT FROM OLD."replayPlanId" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'EvidenceBuild identity and inputs are immutable';
  END IF;
  IF NEW."state" = 'PUBLISHED' AND NEW."publishedAt" IS NULL THEN
    RAISE EXCEPTION 'published EvidenceBuild requires publishedAt';
  END IF;
  IF NEW."state" = 'FAILED' AND NEW."publishedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'failed EvidenceBuild cannot have publishedAt';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
