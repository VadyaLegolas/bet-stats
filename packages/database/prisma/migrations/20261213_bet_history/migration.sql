CREATE TYPE "BetStatus" AS ENUM ('PENDING', 'WON', 'LOST', 'VOID');

CREATE TABLE "Bet" (
    "id" UUID NOT NULL,
    "placedOn" DATE NOT NULL,
    "selection" VARCHAR(200) NOT NULL DEFAULT '',
    "odds" DECIMAL(7,3) NOT NULL,
    "stake" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'PLN',
    "status" "BetStatus" NOT NULL DEFAULT 'PENDING',
    "payout" DECIMAL(12,2),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Bet_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Bet_odds_check" CHECK ("odds" > 1),
    CONSTRAINT "Bet_stake_check" CHECK ("stake" > 0),
    CONSTRAINT "Bet_payout_check" CHECK (
      ("status" = 'WON' AND "payout" IS NOT NULL AND "payout" >= 0) OR ("status" <> 'WON' AND "payout" IS NULL)
    )
);

CREATE INDEX "Bet_placedOn_createdAt_idx" ON "Bet"("placedOn", "createdAt");
