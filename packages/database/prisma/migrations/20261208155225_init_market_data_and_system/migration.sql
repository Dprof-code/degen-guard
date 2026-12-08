-- CreateEnum
CREATE TYPE "data_source" AS ENUM ('coingecko', 'solana_rpc', 'jupiter', 'derived', 'replay');

-- CreateEnum
CREATE TYPE "provider" AS ENUM ('coingecko', 'solana_rpc', 'jupiter');

-- CreateEnum
CREATE TYPE "authority_status" AS ENUM ('active', 'revoked', 'unknown');

-- CreateEnum
CREATE TYPE "dex_type" AS ENUM ('cpmm', 'clmm', 'dlmm', 'bonding_curve', 'unknown');

-- CreateEnum
CREATE TYPE "token_program" AS ENUM ('spl', 'token2022');

-- CreateEnum
CREATE TYPE "exit_method" AS ENUM ('jupiter_quote', 'jupiter_quote_via_sol', 'amm_estimate', 'bonding_curve');

-- CreateTable
CREATE TABLE "tokens" (
    "id" UUID NOT NULL,
    "mint" TEXT NOT NULL,
    "symbol" TEXT,
    "name" TEXT,
    "decimals" INTEGER,
    "program" "token_program",
    "source" "data_source" NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pools" (
    "id" UUID NOT NULL,
    "address" TEXT NOT NULL,
    "token_id" UUID NOT NULL,
    "dex_id" TEXT,
    "dex_type" "dex_type" NOT NULL DEFAULT 'unknown',
    "quote_mint" TEXT,
    "created_at_onchain" TIMESTAMPTZ(3),
    "source" "data_source" NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "pools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pool_snapshots" (
    "id" UUID NOT NULL,
    "pool_id" UUID NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "ingested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "price_usd" DECIMAL(38,18),
    "reserve_usd" DECIMAL(20,2),
    "quote_liquidity_usd" DECIMAL(20,2),
    "volume_json" JSONB,
    "txns_json" JSONB,
    "price_change_json" JSONB,
    "locked_liquidity_pct" DECIMAL(7,4),
    "source" "data_source" NOT NULL,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "pool_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "token_snapshots" (
    "id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "ingested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "liquidity_usd_total" DECIMAL(20,2),
    "fdv_usd" DECIMAL(20,2),
    "market_cap_usd" DECIMAL(20,2),
    "holder_count" INTEGER,
    "distribution_json" JSONB,
    "gt_score" DECIMAL(7,4),
    "gt_details_json" JSONB,
    "launchpad_json" JSONB,
    "source" "data_source" NOT NULL,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "token_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "token_security_snapshots" (
    "id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "ingested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mint_authority" "authority_status" NOT NULL DEFAULT 'unknown',
    "freeze_authority" "authority_status" NOT NULL DEFAULT 'unknown',
    "is_honeypot" BOOLEAN,
    "extensions_json" JSONB,
    "source" "data_source" NOT NULL,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "token_security_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ohlcv_candles" (
    "pool_id" UUID NOT NULL,
    "timeframe" TEXT NOT NULL,
    "ts" TIMESTAMPTZ(3) NOT NULL,
    "o" DECIMAL(38,18) NOT NULL,
    "h" DECIMAL(38,18) NOT NULL,
    "l" DECIMAL(38,18) NOT NULL,
    "c" DECIMAL(38,18) NOT NULL,
    "v" DECIMAL(20,2),
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "ingested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" "data_source" NOT NULL,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ohlcv_candles_pkey" PRIMARY KEY ("pool_id","timeframe","ts")
);

-- CreateTable
CREATE TABLE "holder_snapshots" (
    "id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "ingested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "holders_json" JSONB,
    "holder_count_series_json" JSONB,
    "source" "data_source" NOT NULL,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "holder_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_quotes" (
    "id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "size_usd" DECIMAL(20,2) NOT NULL,
    "method" "exit_method" NOT NULL,
    "loss_pct" DECIMAL(7,4),
    "out_usd" DECIMAL(20,2),
    "raw_ref" TEXT,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "ingested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" "data_source" NOT NULL,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "exit_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_errors" (
    "id" UUID NOT NULL,
    "provider" "provider" NOT NULL,
    "endpoint" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "http_status" INTEGER,
    "message" TEXT,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provider_errors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_usage_daily" (
    "date" DATE NOT NULL,
    "provider" "provider" NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "credits" DECIMAL(12,1) NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "rate_limited" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "api_usage_daily_pkey" PRIMARY KEY ("date","provider")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL,
    "value_type" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "allowed_values" TEXT[],
    "min_value" DECIMAL,
    "max_value" DECIMAL,
    "description" TEXT NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "target_type" TEXT,
    "target_id" TEXT,
    "payload_hash" TEXT,
    "payload_json" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tokens_mint_key" ON "tokens"("mint");

-- CreateIndex
CREATE UNIQUE INDEX "pools_address_key" ON "pools"("address");

-- CreateIndex
CREATE INDEX "pools_token_id_idx" ON "pools"("token_id");

-- CreateIndex
CREATE INDEX "pool_snapshots_pool_id_observed_at_idx" ON "pool_snapshots"("pool_id", "observed_at" DESC);

-- CreateIndex
CREATE INDEX "pool_snapshots_observed_at_idx" ON "pool_snapshots" USING BRIN ("observed_at");

-- CreateIndex
CREATE INDEX "token_snapshots_token_id_observed_at_idx" ON "token_snapshots"("token_id", "observed_at" DESC);

-- CreateIndex
CREATE INDEX "token_snapshots_observed_at_idx" ON "token_snapshots" USING BRIN ("observed_at");

-- CreateIndex
CREATE INDEX "token_security_snapshots_token_id_observed_at_idx" ON "token_security_snapshots"("token_id", "observed_at" DESC);

-- CreateIndex
CREATE INDEX "token_security_snapshots_observed_at_idx" ON "token_security_snapshots" USING BRIN ("observed_at");

-- CreateIndex
CREATE INDEX "holder_snapshots_token_id_observed_at_idx" ON "holder_snapshots"("token_id", "observed_at" DESC);

-- CreateIndex
CREATE INDEX "holder_snapshots_observed_at_idx" ON "holder_snapshots" USING BRIN ("observed_at");

-- CreateIndex
CREATE INDEX "exit_quotes_token_id_observed_at_idx" ON "exit_quotes"("token_id", "observed_at" DESC);

-- CreateIndex
CREATE INDEX "exit_quotes_observed_at_idx" ON "exit_quotes" USING BRIN ("observed_at");

-- CreateIndex
CREATE INDEX "provider_errors_provider_occurred_at_idx" ON "provider_errors"("provider", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "audit_events_target_type_target_id_idx" ON "audit_events"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "audit_events_created_at_idx" ON "audit_events"("created_at" DESC);

-- AddForeignKey
ALTER TABLE "pools" ADD CONSTRAINT "pools_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pool_snapshots" ADD CONSTRAINT "pool_snapshots_pool_id_fkey" FOREIGN KEY ("pool_id") REFERENCES "pools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "token_snapshots" ADD CONSTRAINT "token_snapshots_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "token_security_snapshots" ADD CONSTRAINT "token_security_snapshots_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ohlcv_candles" ADD CONSTRAINT "ohlcv_candles_pool_id_fkey" FOREIGN KEY ("pool_id") REFERENCES "pools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holder_snapshots" ADD CONSTRAINT "holder_snapshots_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_quotes" ADD CONSTRAINT "exit_quotes_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- TDD §4.3: Prisma cannot express CHECK constraints.
ALTER TABLE "system_settings"
  ADD CONSTRAINT "system_settings_value_type_check"
  CHECK ("value_type" IN ('bool', 'int', 'decimal', 'string', 'enum', 'json'));
