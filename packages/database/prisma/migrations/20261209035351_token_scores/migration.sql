-- CreateEnum
CREATE TYPE "score_kind" AS ENUM ('entry', 'safety', 'exitability');

-- CreateEnum
CREATE TYPE "score_status" AS ENUM ('OK', 'INSUFFICIENT_DATA');

-- CreateTable
CREATE TABLE "token_scores" (
    "id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "kind" "score_kind" NOT NULL,
    "value" INTEGER,
    "status" "score_status" NOT NULL,
    "label" TEXT NOT NULL,
    "confidence" DECIMAL(5,4) NOT NULL,
    "coverage" DECIMAL(5,4) NOT NULL,
    "flags" TEXT[],
    "overrides_json" JSONB NOT NULL,
    "method" "exit_method",
    "position_size_usd" DECIMAL(20,2),
    "scoring_version" TEXT NOT NULL,
    "inputs_hash" TEXT NOT NULL,
    "snapshot_refs_json" JSONB NOT NULL,
    "as_of" TIMESTAMPTZ(3) NOT NULL,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "token_scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "score_components" (
    "id" UUID NOT NULL,
    "token_score_id" UUID NOT NULL,
    "factor_code" TEXT NOT NULL,
    "weight" DECIMAL(6,2) NOT NULL,
    "value" DECIMAL(5,2),
    "contribution" DECIMAL(5,2),
    "coverage" DECIMAL(5,4) NOT NULL,
    "inputs_json" JSONB NOT NULL,

    CONSTRAINT "score_components_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "token_scores_token_id_kind_as_of_idx" ON "token_scores"("token_id", "kind", "as_of" DESC);

-- CreateIndex
CREATE INDEX "score_components_token_score_id_idx" ON "score_components"("token_score_id");

-- AddForeignKey
ALTER TABLE "token_scores" ADD CONSTRAINT "token_scores_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "score_components" ADD CONSTRAINT "score_components_token_score_id_fkey" FOREIGN KEY ("token_score_id") REFERENCES "token_scores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
