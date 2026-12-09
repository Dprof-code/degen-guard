-- CreateEnum
CREATE TYPE "position_source" AS ENUM ('manual', 'wallet');

-- CreateEnum
CREATE TYPE "position_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateTable
CREATE TABLE "positions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "source" "position_source" NOT NULL DEFAULT 'manual',
    "wallet_pubkey" TEXT,
    "quantity" DECIMAL(38,18) NOT NULL,
    "entry_price_usd" DECIMAL(38,18),
    "opened_at" TIMESTAMPTZ(3),
    "note" TEXT,
    "status" "position_status" NOT NULL DEFAULT 'OPEN',
    "exit_size_usd" DECIMAL(20,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "closed_at" TIMESTAMPTZ(3),

    CONSTRAINT "positions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "positions_user_id_status_idx" ON "positions"("user_id", "status");

-- CreateIndex
CREATE INDEX "positions_token_id_status_idx" ON "positions"("token_id", "status");

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "positions" ADD CONSTRAINT "positions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "positions" ADD CONSTRAINT "positions_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
