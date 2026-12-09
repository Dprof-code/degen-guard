-- CreateEnum
CREATE TYPE "notification_kind" AS ENUM ('ALERT', 'RESOLVED', 'DIGEST');

-- CreateEnum
CREATE TYPE "notification_status" AS ENUM ('SENT', 'RETRY', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "notification_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "alert_event_id" UUID,
    "channel" TEXT NOT NULL,
    "kind" "notification_kind" NOT NULL,
    "attempt" INTEGER NOT NULL,
    "status" "notification_status" NOT NULL,
    "http_status" INTEGER,
    "error" TEXT,
    "latency_ms" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notification_logs_alert_event_id_kind_status_idx" ON "notification_logs"("alert_event_id", "kind", "status");

-- CreateIndex
CREATE INDEX "notification_logs_user_id_created_at_idx" ON "notification_logs"("user_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_alert_event_id_fkey" FOREIGN KEY ("alert_event_id") REFERENCES "alert_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
