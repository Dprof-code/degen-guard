-- CreateEnum
CREATE TYPE "candidate_state" AS ENUM ('DISCOVERED', 'REJECTED', 'QUALIFIED', 'ANALYZED', 'PUBLISHED', 'EXPIRED');

-- CreateTable
CREATE TABLE "discovery_candidates" (
    "id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "pool_id" UUID,
    "state" "candidate_state" NOT NULL DEFAULT 'DISCOVERED',
    "source" TEXT NOT NULL,
    "reasons_json" JSONB NOT NULL DEFAULT '[]',
    "liquidity_usd" DECIMAL(20,2),
    "volume_24h_usd" DECIMAL(20,2),
    "pool_created_at" TIMESTAMPTZ(3),
    "discovered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "state_changed_at" TIMESTAMPTZ(3) NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL,
    "failing_since" TIMESTAMPTZ(3),
    "analysis_started_at" TIMESTAMPTZ(3),
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "discovery_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "discovery_candidates_token_id_key" ON "discovery_candidates"("token_id");

-- CreateIndex
CREATE INDEX "discovery_candidates_state_state_changed_at_idx" ON "discovery_candidates"("state", "state_changed_at");

-- CreateIndex
CREATE INDEX "discovery_candidates_analysis_started_at_idx" ON "discovery_candidates"("analysis_started_at");

-- AddForeignKey
ALTER TABLE "discovery_candidates" ADD CONSTRAINT "discovery_candidates_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
