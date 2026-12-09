-- CreateEnum
CREATE TYPE "risk_event_state" AS ENUM ('clear', 'candidate', 'active', 'resolved');

-- CreateEnum
CREATE TYPE "alert_event_state" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'SUPERSEDED', 'EXPIRED');

-- CreateTable
CREATE TABLE "risk_rule_states" (
    "token_id" UUID NOT NULL,
    "rule_code" TEXT NOT NULL,
    "state" "risk_event_state" NOT NULL DEFAULT 'clear',
    "severity" "severity",
    "clear_streak" INTEGER NOT NULL DEFAULT 0,
    "memo" JSONB,
    "risk_event_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_rule_states_pkey" PRIMARY KEY ("token_id","rule_code")
);

-- CreateTable
CREATE TABLE "risk_events" (
    "id" UUID NOT NULL,
    "token_id" UUID NOT NULL,
    "rule_code" TEXT NOT NULL,
    "severity" "severity" NOT NULL,
    "state" "risk_event_state" NOT NULL DEFAULT 'active',
    "evidence_json" JSONB NOT NULL,
    "snapshot_refs_json" JSONB NOT NULL,
    "first_detected_at" TIMESTAMPTZ(3) NOT NULL,
    "last_updated_at" TIMESTAMPTZ(3) NOT NULL,
    "resolved_at" TIMESTAMPTZ(3),
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "risk_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "alert_id" UUID,
    "risk_event_id" UUID,
    "token_id" UUID NOT NULL,
    "severity" "severity" NOT NULL,
    "state" "alert_event_state" NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "plain_summary" TEXT NOT NULL,
    "evidence_json" JSONB NOT NULL,
    "suggested_action" TEXT NOT NULL,
    "dedup_key" TEXT NOT NULL,
    "source_observed_at" TIMESTAMPTZ(3),
    "detected_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "alert_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "risk_events_token_id_rule_code_state_idx" ON "risk_events"("token_id", "rule_code", "state");

-- CreateIndex
CREATE INDEX "risk_events_state_first_detected_at_idx" ON "risk_events"("state", "first_detected_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "alert_events_dedup_key_key" ON "alert_events"("dedup_key");

-- CreateIndex
CREATE INDEX "alert_events_user_id_state_created_at_idx" ON "alert_events"("user_id", "state", "created_at" DESC);

-- CreateIndex
CREATE INDEX "alert_events_risk_event_id_idx" ON "alert_events"("risk_event_id");

-- AddForeignKey
ALTER TABLE "risk_rule_states" ADD CONSTRAINT "risk_rule_states_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_events" ADD CONSTRAINT "risk_events_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "alerts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_risk_event_id_fkey" FOREIGN KEY ("risk_event_id") REFERENCES "risk_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
