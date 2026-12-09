-- CreateTable
CREATE TABLE "token_monitoring" (
    "token_id" UUID NOT NULL,
    "tier" INTEGER NOT NULL,
    "reasons" TEXT[],
    "capacity_limited" BOOLEAN NOT NULL DEFAULT false,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "token_monitoring_pkey" PRIMARY KEY ("token_id")
);

-- CreateIndex
CREATE INDEX "token_monitoring_tier_idx" ON "token_monitoring"("tier");

-- AddForeignKey
ALTER TABLE "token_monitoring" ADD CONSTRAINT "token_monitoring_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
