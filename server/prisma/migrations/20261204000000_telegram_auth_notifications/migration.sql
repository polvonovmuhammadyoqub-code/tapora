BEGIN;
SET LOCAL search_path TO tapora;
-- CreateEnum
CREATE TYPE "TelegramLocale" AS ENUM ('uz', 'ru', 'en');

-- CreateEnum
CREATE TYPE "TelegramNoticeKind" AS ENUM ('RECEIPT', 'REFUND', 'CASHBACK', 'WARRANTY', 'SECURITY', 'UPDATE', 'PROMOTION', 'TEST');

-- CreateEnum
CREATE TYPE "TelegramNoticeState" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'UNKNOWN', 'CANCELLED');

-- CreateTable
CREATE TABLE "TelegramCustomer" (
    "id" UUID NOT NULL,
    "telegramId" VARCHAR(16),
    "userId" UUID,
    "linkUserId" UUID,
    "linkUntil" TIMESTAMPTZ(3),
    "revokedUserId" UUID,
    "revokedAt" TIMESTAMPTZ(3),
    "connectedAt" TIMESTAMPTZ(3),
    "locale" "TelegramLocale" NOT NULL DEFAULT 'uz',
    "receiptNotices" BOOLEAN NOT NULL DEFAULT true,
    "refundNotices" BOOLEAN NOT NULL DEFAULT true,
    "warrantyNotices" BOOLEAN NOT NULL DEFAULT true,
    "cashbackNotices" BOOLEAN NOT NULL DEFAULT true,
    "updateNotices" BOOLEAN NOT NULL DEFAULT false,
    "promotionNotices" BOOLEAN NOT NULL DEFAULT false,
    "testNotices" BOOLEAN NOT NULL DEFAULT false,
    "lastOtpAt" TIMESTAMPTZ(3),
    "otpWindow" TIMESTAMPTZ(3),
    "otpCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramCustomer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramAuthChallenge" (
    "id" UUID NOT NULL,
    "browserHash" CHAR(64) NOT NULL,
    "startHash" CHAR(64) NOT NULL,
    "state" VARCHAR(512) NOT NULL,
    "pkce" CHAR(43) NOT NULL,
    "linkUserId" UUID,
    "customerId" UUID,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "otpHash" CHAR(64),
    "otpExpiresAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "approvedAt" TIMESTAMPTZ(3),
    "codeHash" CHAR(64),
    "codeExpiresAt" TIMESTAMPTZ(3),
    "codeUsedAt" TIMESTAMPTZ(3),
    "providerHash" CHAR(64),
    "providerExpiresAt" TIMESTAMPTZ(3),

    CONSTRAINT "TelegramAuthChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramUpdate" (
    "id" BIGINT NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramCampaign" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "kind" "TelegramNoticeKind" NOT NULL,
    "audience" "TelegramLocale",
    "targetId" UUID,
    "textUz" VARCHAR(1500) NOT NULL,
    "textRu" VARCHAR(1500),
    "textEn" VARCHAR(1500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramNotice" (
    "id" UUID NOT NULL,
    "eventKey" VARCHAR(140) NOT NULL,
    "customerId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "TelegramNoticeKind" NOT NULL,
    "resourceId" UUID,
    "campaignId" UUID,
    "state" "TelegramNoticeState" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attemptedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "providerMessageId" VARCHAR(20),
    "failure" VARCHAR(32),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashbackSettlement" (
    "id" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "paymentRef" VARCHAR(160) NOT NULL,
    "amountTiyin" BIGINT NOT NULL,
    "settledAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CashbackSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelegramCustomer_telegramId_key" ON "TelegramCustomer"("telegramId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramCustomer_userId_key" ON "TelegramCustomer"("userId");

-- CreateIndex
CREATE INDEX "TelegramCustomer_revokedUserId_revokedAt_idx" ON "TelegramCustomer"("revokedUserId", "revokedAt");

-- CreateIndex
CREATE INDEX "TelegramCustomer_userId_locale_idx" ON "TelegramCustomer"("userId", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramAuthChallenge_browserHash_key" ON "TelegramAuthChallenge"("browserHash");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramAuthChallenge_startHash_key" ON "TelegramAuthChallenge"("startHash");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramAuthChallenge_state_key" ON "TelegramAuthChallenge"("state");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramAuthChallenge_codeHash_key" ON "TelegramAuthChallenge"("codeHash");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramAuthChallenge_providerHash_key" ON "TelegramAuthChallenge"("providerHash");

-- CreateIndex
CREATE INDEX "TelegramAuthChallenge_expiresAt_idx" ON "TelegramAuthChallenge"("expiresAt");

-- CreateIndex
CREATE INDEX "TelegramAuthChallenge_customerId_idx" ON "TelegramAuthChallenge"("customerId");

-- CreateIndex
CREATE INDEX "TelegramUpdate_receivedAt_idx" ON "TelegramUpdate"("receivedAt");

-- CreateIndex
CREATE INDEX "TelegramCampaign_createdAt_id_idx" ON "TelegramCampaign"("createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramNotice_eventKey_key" ON "TelegramNotice"("eventKey");

-- CreateIndex
CREATE INDEX "TelegramNotice_state_nextAttemptAt_id_idx" ON "TelegramNotice"("state", "nextAttemptAt", "id");

-- CreateIndex
CREATE INDEX "TelegramNotice_state_attemptedAt_idx" ON "TelegramNotice"("state", "attemptedAt");

-- CreateIndex
CREATE INDEX "TelegramNotice_customerId_createdAt_idx" ON "TelegramNotice"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "TelegramNotice_campaignId_state_idx" ON "TelegramNotice"("campaignId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "CashbackSettlement_paymentRef_key" ON "CashbackSettlement"("paymentRef");

-- CreateIndex
CREATE INDEX "CashbackSettlement_ownerId_settledAt_id_idx" ON "CashbackSettlement"("ownerId", "settledAt", "id");

-- AddForeignKey
ALTER TABLE "TelegramCustomer" ADD CONSTRAINT "TelegramCustomer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramAuthChallenge" ADD CONSTRAINT "TelegramAuthChallenge_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "TelegramCustomer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramNotice" ADD CONSTRAINT "TelegramNotice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "TelegramCustomer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramNotice" ADD CONSTRAINT "TelegramNotice_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "TelegramCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashbackSettlement" ADD CONSTRAINT "CashbackSettlement_receiptId_ownerId_fkey" FOREIGN KEY ("receiptId", "ownerId") REFERENCES "Receipt"("id", "claimedById") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TelegramCustomer"
  ADD CONSTRAINT "telegram_customer_revocation" CHECK (
    ("revokedAt" IS NULL AND "telegramId" IS NOT NULL AND "revokedUserId" IS NULL)
    OR ("revokedAt" IS NOT NULL AND "telegramId" IS NULL AND "userId" IS NULL AND "revokedUserId" IS NOT NULL)
  ),
  ADD CONSTRAINT "telegram_customer_chat_format" CHECK ("telegramId" ~ '^[1-9][0-9]{0,15}$'),
  ADD CONSTRAINT "telegram_customer_otp_budget" CHECK ("otpCount" BETWEEN 0 AND 3),
  ADD CONSTRAINT "telegram_customer_link_pair" CHECK (("linkUserId" IS NULL) = ("linkUntil" IS NULL));

ALTER TABLE "TelegramAuthChallenge"
  ADD CONSTRAINT "telegram_challenge_otp_budget" CHECK (attempts BETWEEN 0 AND 5);

ALTER TABLE "TelegramCampaign"
  ADD CONSTRAINT "telegram_campaign_kind" CHECK (kind IN ('UPDATE', 'PROMOTION', 'TEST')),
  ADD CONSTRAINT "telegram_campaign_target" CHECK (
    (kind = 'TEST' AND "targetId" IS NOT NULL AND audience IS NULL)
    OR (kind IN ('UPDATE', 'PROMOTION') AND "targetId" IS NULL)
  );

ALTER TABLE "TelegramNotice"
  ADD CONSTRAINT "telegram_notice_attempts" CHECK (attempts BETWEEN 0 AND 5);

ALTER TABLE "CashbackSettlement"
  ADD CONSTRAINT "cashback_settlement_positive" CHECK ("amountTiyin" BETWEEN 1 AND 100000000000);

REVOKE ALL ON "TelegramCustomer", "TelegramAuthChallenge", "TelegramUpdate",
  "TelegramCampaign", "TelegramNotice", "CashbackSettlement" FROM PUBLIC;

CREATE OR REPLACE VIEW "PilotReadiness" WITH (security_invoker = on) AS
  SELECT '20261204000000_telegram_auth_notifications'::text AS version;
COMMIT;
