-- CreateEnum
CREATE TYPE "replay_run_status" AS ENUM ('STARTING', 'RUNNING', 'STOPPED', 'FAILED');

-- CreateTable
CREATE TABLE "replay_runs" (
    "id" UUID NOT NULL,
    "scenario" TEXT NOT NULL,
    "mint" TEXT,
    "sim_mint" TEXT,
    "speed" DOUBLE PRECISION NOT NULL,
    "simulated" BOOLEAN NOT NULL DEFAULT true,
    "target_user_id" UUID,
    "started_by_id" UUID,
    "status" "replay_run_status" NOT NULL DEFAULT 'STARTING',
    "error" TEXT,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stopped_at" TIMESTAMPTZ(3),
    "purged_at" TIMESTAMPTZ(3),

    CONSTRAINT "replay_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "replay_runs_started_at_idx" ON "replay_runs"("started_at" DESC);

-- AddForeignKey
ALTER TABLE "replay_runs" ADD CONSTRAINT "replay_runs_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
