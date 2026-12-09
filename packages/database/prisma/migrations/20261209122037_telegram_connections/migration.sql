-- CreateEnum
CREATE TYPE "telegram_status" AS ENUM ('ACTIVE', 'PAUSED', 'BLOCKED');

-- CreateTable
CREATE TABLE "telegram_connections" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "chat_id" BIGINT NOT NULL,
    "username" TEXT,
    "status" "telegram_status" NOT NULL DEFAULT 'ACTIVE',
    "linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "telegram_connections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "telegram_connections_user_id_key" ON "telegram_connections"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_connections_chat_id_key" ON "telegram_connections"("chat_id");

-- AddForeignKey
ALTER TABLE "telegram_connections" ADD CONSTRAINT "telegram_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
