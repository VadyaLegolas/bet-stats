CREATE TYPE "AiReviewStatus" AS ENUM ('PENDING', 'DONE', 'FAILED');

CREATE TABLE "AiReview" (
    "id" UUID NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "model" VARCHAR(200) NOT NULL,
    "status" "AiReviewStatus" NOT NULL DEFAULT 'PENDING',
    "errorCode" VARCHAR(64),
    "candidates" JSONB NOT NULL,
    "answer" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiReview_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiReview_createdAt_idx" ON "AiReview"("createdAt");
