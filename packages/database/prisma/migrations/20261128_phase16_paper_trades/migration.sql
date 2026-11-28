-- Phase 16: operator paper-trading journal (D-07, D-09, D-20, D-21, D-22). The journal is a simulation.
-- Append-only: a correction or a cancel is a new row that supersedes the previous one. No operator identity is stored.
-- Published migrations are never edited; a change of these rules is a new migration.

CREATE TABLE "PaperTrade" (
  id TEXT PRIMARY KEY,
  "fixtureId" TEXT NOT NULL REFERENCES "Fixture"(id) ON DELETE RESTRICT,
  "valueReceiptId" TEXT NOT NULL REFERENCES "ValueReceipt"(id) ON DELETE RESTRICT,
  market TEXT NOT NULL,
  selection TEXT NOT NULL,
  "stakeMode" TEXT NOT NULL,
  action TEXT NOT NULL,
  "slotRevision" INTEGER NOT NULL,
  "supersedesPaperTradeId" TEXT UNIQUE REFERENCES "PaperTrade"(id) ON DELETE RESTRICT,
  "correctionReason" TEXT,
  "policyVersion" TEXT NOT NULL,
  "kellyVersion" TEXT,
  "kellyFraction" TEXT,
  "kellyOptimalFraction" TEXT,
  "bankrollBasisUnits" TEXT,
  "stakeUnits" TEXT,
  receipt JSONB NOT NULL,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaperTrade_stake_mode_check" CHECK ("stakeMode" IN ('FLAT','KELLY')),
  CONSTRAINT "PaperTrade_action_check" CHECK (action IN ('RECORD','CANCEL')),
  CONSTRAINT "PaperTrade_slot_revision_check" CHECK ("slotRevision" >= 1),
  CONSTRAINT "PaperTrade_policy_version_check" CHECK ("policyVersion" = 'journal-policy-v1'),
  CONSTRAINT "PaperTrade_correction_pair_check" CHECK (("supersedesPaperTradeId" IS NULL) = ("correctionReason" IS NULL)),
  CONSTRAINT "PaperTrade_correction_reason_check" CHECK ("correctionReason" IS NULL OR "correctionReason" IN ('INPUT_ERROR','WRONG_RECEIPT','CHANGED_MIND')),
  CONSTRAINT "PaperTrade_cancel_shape_check" CHECK (
    action <> 'CANCEL' OR (
      "supersedesPaperTradeId" IS NOT NULL AND "stakeUnits" IS NULL AND "kellyVersion" IS NULL AND "kellyFraction" IS NULL
      AND "kellyOptimalFraction" IS NULL AND "bankrollBasisUnits" IS NULL
    )
  ),
  -- A CHECK that evaluates to NULL passes, so every required column is tested with IS NOT NULL explicitly.
  CONSTRAINT "PaperTrade_flat_shape_check" CHECK (
    action <> 'RECORD' OR "stakeMode" <> 'FLAT' OR (
      "stakeUnits" IS NOT NULL AND "stakeUnits" = '1' AND "kellyVersion" IS NULL AND "kellyFraction" IS NULL
      AND "kellyOptimalFraction" IS NULL AND "bankrollBasisUnits" IS NULL
    )
  ),
  -- Positive plain decimal strings (no sign, no exponent); the optimal fraction is at most 1.
  CONSTRAINT "PaperTrade_kelly_shape_check" CHECK (
    action <> 'RECORD' OR "stakeMode" <> 'KELLY' OR (
      "kellyVersion" IS NOT NULL AND "kellyVersion" = 'kelly-v1'
      AND "kellyFraction" IS NOT NULL AND "kellyFraction" IN ('QUARTER','EIGHTH')
      AND "kellyOptimalFraction" IS NOT NULL AND "kellyOptimalFraction" ~ '^(0(\.[0-9]+)?|1(\.0+)?)$' AND "kellyOptimalFraction" ~ '[1-9]'
      AND "bankrollBasisUnits" IS NOT NULL AND "bankrollBasisUnits" ~ '^(0|[1-9][0-9]*)(\.[0-9]+)?$' AND "bankrollBasisUnits" ~ '[1-9]'
      AND "stakeUnits" IS NOT NULL AND "stakeUnits" ~ '^(0|[1-9][0-9]*)(\.[0-9]+)?$' AND "stakeUnits" ~ '[1-9]'
    )
  )
);
-- One row per slot revision: two writers of the same slot cannot both succeed. A partial "active row" index is not
-- possible in an append-only table, because a superseded row can never be marked.
CREATE UNIQUE INDEX "PaperTrade_slot_revision_key" ON "PaperTrade"("fixtureId",market,selection,"stakeMode","slotRevision");
CREATE INDEX "PaperTrade_valueReceiptId_idx" ON "PaperTrade"("valueReceiptId");

CREATE OR REPLACE FUNCTION guard_paper_trade() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v "ValueReceipt"%ROWTYPE; DECLARE fs "ForecastSnapshot"%ROWTYPE; DECLARE fx "Fixture"%ROWTYPE; DECLARE prior "PaperTrade"%ROWTYPE;
DECLARE expected_revision INTEGER;
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN RAISE EXCEPTION 'PaperTrade is immutable'; END IF;
  -- One lock per (fixture, market, selection) covers both stake modes, so a mode change cannot deadlock. The API takes
  -- the same key before it reads the slot.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW."fixtureId"||':'||NEW.market||':'||NEW.selection||':paper-trade',0));

  -- Lineage: the row repeats the identity of an eligible value receipt and of its own receipt document.
  SELECT * INTO v FROM "ValueReceipt" WHERE id=NEW."valueReceiptId";
  SELECT * INTO fs FROM "ForecastSnapshot" WHERE id=v."forecastSnapshotId";
  IF v.id IS NULL OR fs.id IS NULL
     OR NEW."fixtureId" IS DISTINCT FROM v."fixtureId" OR NEW.market IS DISTINCT FROM v.market OR NEW.selection IS DISTINCT FROM v.selection
     OR v.outcome<>'VALUE_CANDIDATE' OR fs.state<>'ISSUED' OR fs.origin<>'PRODUCTION' OR fs.kind NOT IN ('PRE_MATCH','LINEUP_CONFIRMED')
     OR NEW.receipt->>'valueReceiptId' IS DISTINCT FROM NEW."valueReceiptId"
     OR NEW.receipt->>'action' IS DISTINCT FROM NEW.action
     OR NEW.receipt->>'stakeMode' IS DISTINCT FROM NEW."stakeMode"
     OR NEW.receipt->>'stakeUnits' IS DISTINCT FROM NEW."stakeUnits"
  THEN RAISE EXCEPTION 'paper trade lineage mismatch'; END IF;

  -- Timing: nothing is written once the outcome may be known. This covers cancels as well.
  -- Fixture.kickoffUtc is a timestamp without time zone holding the UTC wall clock.
  SELECT * INTO fx FROM "Fixture" WHERE id=NEW."fixtureId";
  IF fx.id IS NULL OR clock_timestamp() >= (fx."kickoffUtc" AT TIME ZONE 'UTC') THEN RAISE EXCEPTION 'paper trade after kickoff'; END IF;
  IF EXISTS (SELECT 1 FROM "ResultVersion" WHERE "fixtureId"=NEW."fixtureId")
     OR EXISTS (SELECT 1 FROM "SettlementReceipt" WHERE "fixtureId"=NEW."fixtureId")
  THEN RAISE EXCEPTION 'paper trade after settlement'; END IF;

  -- Chain: a predecessor is a record of the same receipt; a cancel keeps its mode, a record changes the mode or fraction.
  IF NEW."supersedesPaperTradeId" IS NOT NULL THEN
    SELECT * INTO prior FROM "PaperTrade" WHERE id=NEW."supersedesPaperTradeId";
    IF prior.id IS NULL OR prior.action<>'RECORD'
       OR prior."fixtureId" IS DISTINCT FROM NEW."fixtureId" OR prior.market IS DISTINCT FROM NEW.market
       OR prior.selection IS DISTINCT FROM NEW.selection OR prior."valueReceiptId" IS DISTINCT FROM NEW."valueReceiptId"
       OR (NEW.action='CANCEL' AND prior."stakeMode" IS DISTINCT FROM NEW."stakeMode")
       OR (NEW.action='RECORD' AND prior."stakeMode" IS NOT DISTINCT FROM NEW."stakeMode" AND prior."kellyFraction" IS NOT DISTINCT FROM NEW."kellyFraction")
    THEN RAISE EXCEPTION 'paper trade predecessor mismatch'; END IF;
  END IF;

  SELECT COALESCE(max("slotRevision"),0)+1 INTO expected_revision FROM "PaperTrade"
   WHERE "fixtureId"=NEW."fixtureId" AND market=NEW.market AND selection=NEW.selection AND "stakeMode"=NEW."stakeMode";
  IF NEW."slotRevision" IS DISTINCT FROM expected_revision THEN RAISE EXCEPTION 'paper trade slot revision mismatch'; END IF;

  -- At most one unsuperseded record per slot (the predecessor of this row does not count).
  IF NEW.action='RECORD' AND EXISTS (
    SELECT 1 FROM "PaperTrade" t
     WHERE t."fixtureId"=NEW."fixtureId" AND t.market=NEW.market AND t.selection=NEW.selection AND t."stakeMode"=NEW."stakeMode"
       AND t.action='RECORD' AND t.id IS DISTINCT FROM NEW."supersedesPaperTradeId"
       AND NOT EXISTS (SELECT 1 FROM "PaperTrade" s WHERE s."supersedesPaperTradeId"=t.id)
  ) THEN RAISE EXCEPTION 'paper trade slot occupied'; END IF;

  -- The database clock owns the recording time; a client value is always overwritten.
  NEW."recordedAt" := date_trunc('milliseconds', clock_timestamp());
  RETURN NEW;
END; $$;

CREATE TRIGGER "PaperTrade_guarded_append_only" BEFORE INSERT OR UPDATE OR DELETE ON "PaperTrade"
  FOR EACH ROW EXECUTE FUNCTION guard_paper_trade();
