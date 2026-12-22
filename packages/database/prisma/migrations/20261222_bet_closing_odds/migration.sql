-- The last odds before kickoff, entered by hand. Existing rows keep NULL.
ALTER TABLE "Bet"
  ADD COLUMN "closingOdds" DECIMAL(7,3),
  ADD CONSTRAINT "Bet_closingOdds_check" CHECK ("closingOdds" > 1);
