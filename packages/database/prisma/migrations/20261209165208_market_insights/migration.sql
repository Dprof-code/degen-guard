-- CreateEnum
CREATE TYPE "insight_subject_type" AS ENUM ('token', 'alert_event', 'market');

-- CreateTable
CREATE TABLE "market_insights" (
    "id" UUID NOT NULL,
    "subject_type" "insight_subject_type" NOT NULL,
    "subject_id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "evidence_hash" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "body_json" JSONB NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "market_insights_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "market_insights_subject_type_subject_id_evidence_hash_promp_idx" ON "market_insights"("subject_type", "subject_id", "evidence_hash", "prompt_version");

-- CreateIndex
CREATE INDEX "market_insights_created_at_idx" ON "market_insights"("created_at");
