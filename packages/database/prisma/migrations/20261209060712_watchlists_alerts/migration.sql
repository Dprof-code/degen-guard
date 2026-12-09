-- CreateEnum
CREATE TYPE "alert_type" AS ENUM ('PRICE_ABOVE', 'PRICE_BELOW', 'PRICE_CHANGE', 'LIQUIDITY_BELOW', 'LIQUIDITY_CHANGE', 'VOLUME_ABOVE', 'ENTRY_ZONE', 'TARGET_HIT', 'STOP_HIT', 'SCORE_THRESHOLD', 'SAFETY_RISK', 'THESIS_STATE');

-- CreateEnum
CREATE TYPE "alert_status" AS ENUM ('ACTIVE', 'PAUSED', 'FIRED', 'DELETED');

-- CreateEnum
CREATE TYPE "alert_mode" AS ENUM ('once', 'repeat');

-- CreateTable
CREATE TABLE "watchlists" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watchlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "watchlist_tokens" (
    "watchlist_id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watchlist_tokens_pkey" PRIMARY KEY ("watchlist_id","token_id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "position_id" UUID,
    "type" "alert_type" NOT NULL,
    "params" JSONB NOT NULL,
    "mode" "alert_mode" NOT NULL DEFAULT 'repeat',
    "cooldown_minutes" INTEGER NOT NULL DEFAULT 30,
    "channels" TEXT[],
    "min_severity_for_telegram" "severity" NOT NULL DEFAULT 'high',
    "status" "alert_status" NOT NULL DEFAULT 'ACTIVE',
    "armed" BOOLEAN NOT NULL DEFAULT true,
    "epoch" INTEGER NOT NULL DEFAULT 0,
    "last_condition_value" TEXT,
    "last_evaluated_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "watchlists_user_id_idx" ON "watchlists"("user_id");

-- CreateIndex
CREATE INDEX "watchlist_tokens_token_id_idx" ON "watchlist_tokens"("token_id");

-- CreateIndex
CREATE INDEX "alerts_user_id_status_idx" ON "alerts"("user_id", "status");

-- CreateIndex
CREATE INDEX "alerts_token_id_status_idx" ON "alerts"("token_id", "status");

-- AddForeignKey
ALTER TABLE "watchlists" ADD CONSTRAINT "watchlists_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_tokens" ADD CONSTRAINT "watchlist_tokens_watchlist_id_fkey" FOREIGN KEY ("watchlist_id") REFERENCES "watchlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist_tokens" ADD CONSTRAINT "watchlist_tokens_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
