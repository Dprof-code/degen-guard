-- CreateEnum
CREATE TYPE "thesis_state" AS ENUM ('ACTIVE', 'CONFIRMED', 'WEAKENING', 'INVALIDATED', 'EXPIRED', 'BLOCKED', 'NO_SETUP');

-- CreateTable
CREATE TABLE "trading_theses" (
    "id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "state" "thesis_state" NOT NULL,
    "reasons" TEXT[],
    "entry_zone_json" JSONB,
    "confirmations_json" JSONB NOT NULL,
    "invalidations_json" JSONB NOT NULL,
    "reference_levels_json" JSONB NOT NULL,
    "rationale_json" JSONB NOT NULL,
    "baseline_json" JSONB NOT NULL,
    "low_entry_streak" INTEGER NOT NULL DEFAULT 0,
    "scoring_version" TEXT NOT NULL,
    "inputs_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "trading_theses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trading_theses_token_id_created_at_idx" ON "trading_theses"("token_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "trading_theses" ADD CONSTRAINT "trading_theses_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
