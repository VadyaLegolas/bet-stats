-- Alone in its migration: PostgreSQL refuses to use a new enum value in the transaction that added it.
ALTER TYPE "BetStatus" ADD VALUE 'CASHOUT';
