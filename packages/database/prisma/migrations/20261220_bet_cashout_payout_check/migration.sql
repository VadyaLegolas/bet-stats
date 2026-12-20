-- A cashed-out bet keeps the returned amount in "payout". Existing rows satisfy the new check unchanged.
ALTER TABLE "Bet"
  DROP CONSTRAINT "Bet_payout_check",
  ADD CONSTRAINT "Bet_payout_check" CHECK (
    ("status" IN ('WON', 'CASHOUT') AND "payout" IS NOT NULL AND "payout" >= 0)
    OR ("status" NOT IN ('WON', 'CASHOUT') AND "payout" IS NULL)
  );
