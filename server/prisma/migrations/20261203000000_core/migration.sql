-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "tapora";
REVOKE ALL ON SCHEMA "tapora" FROM PUBLIC;
SET search_path TO "tapora";

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('OWNER', 'MANAGER', 'CASHIER');

-- CreateEnum
CREATE TYPE "ClaimChannel" AS ENUM ('QR', 'NFC');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('RECEIPT_INGESTED', 'CLAIM_ISSUED', 'RECEIPT_CLAIMED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Merchant" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "Merchant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Store" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "Store_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Terminal" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "storeId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "credentialHash" CHAR(64),

    CONSTRAINT "Terminal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffMembership" (
    "userId" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "role" "StaffRole" NOT NULL,

    CONSTRAINT "StaffMembership_pkey" PRIMARY KEY ("userId","merchantId")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "terminalId" UUID NOT NULL,
    "externalSaleId" VARCHAR(100) NOT NULL,
    "idempotencyKey" VARCHAR(100) NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'UZS',
    "isFiscal" BOOLEAN NOT NULL DEFAULT false,
    "totalTiyin" BIGINT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedById" UUID,
    "claimedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptItem" (
    "receiptId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceTiyin" BIGINT NOT NULL,
    "lineTotalTiyin" BIGINT NOT NULL,

    CONSTRAINT "ReceiptItem_pkey" PRIMARY KEY ("receiptId","position")
);

-- CreateTable
CREATE TABLE "ClaimToken" (
    "id" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "channel" "ClaimChannel" NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ClaimToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "actorType" VARCHAR(16) NOT NULL,
    "action" "AuditAction" NOT NULL,
    "resourceId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Store_merchantId_id_key" ON "Store"("merchantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Terminal_credentialHash_key" ON "Terminal"("credentialHash");

-- CreateIndex
CREATE INDEX "Terminal_merchantId_storeId_idx" ON "Terminal"("merchantId", "storeId");

-- CreateIndex
CREATE UNIQUE INDEX "Terminal_merchantId_id_key" ON "Terminal"("merchantId", "id");

-- CreateIndex
CREATE INDEX "StaffMembership_merchantId_idx" ON "StaffMembership"("merchantId");

-- CreateIndex
CREATE INDEX "Receipt_merchantId_createdAt_id_idx" ON "Receipt"("merchantId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Receipt_claimedById_occurredAt_id_idx" ON "Receipt"("claimedById", "occurredAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_terminalId_externalSaleId_key" ON "Receipt"("terminalId", "externalSaleId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_terminalId_idempotencyKey_key" ON "Receipt"("terminalId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ClaimToken_digest_key" ON "ClaimToken"("digest");

-- CreateIndex
CREATE INDEX "ClaimToken_receiptId_idx" ON "ClaimToken"("receiptId");

-- CreateIndex
CREATE INDEX "AuditLog_merchantId_createdAt_idx" ON "AuditLog"("merchantId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_id_idx" ON "AuditLog"("createdAt", "id");

-- AddForeignKey
ALTER TABLE "Store" ADD CONSTRAINT "Store_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Terminal" ADD CONSTRAINT "Terminal_merchantId_storeId_fkey" FOREIGN KEY ("merchantId", "storeId") REFERENCES "Store"("merchantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffMembership" ADD CONSTRAINT "StaffMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffMembership" ADD CONSTRAINT "StaffMembership_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_merchantId_terminalId_fkey" FOREIGN KEY ("merchantId", "terminalId") REFERENCES "Terminal"("merchantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_claimedById_fkey" FOREIGN KEY ("claimedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptItem" ADD CONSTRAINT "ReceiptItem_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimToken" ADD CONSTRAINT "ClaimToken_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Invariants for the simulated, non-fiscal pilot.
ALTER TABLE "Receipt" ADD CONSTRAINT "receipt_pilot_values"
    CHECK ("currency" = 'UZS' AND NOT "isFiscal" AND "totalTiyin" BETWEEN 0 AND 100000000000);
ALTER TABLE "Receipt" ADD CONSTRAINT "receipt_claim_pair"
    CHECK (("claimedById" IS NULL) = ("claimedAt" IS NULL));
ALTER TABLE "ReceiptItem" ADD CONSTRAINT "receipt_item_values"
    CHECK ("position" BETWEEN 0 AND 99 AND "quantity" BETWEEN 1 AND 10000
        AND "unitPriceTiyin" BETWEEN 0 AND 100000000000
        AND "lineTotalTiyin" BETWEEN 0 AND 100000000000
        AND "lineTotalTiyin"::numeric = "quantity" * "unitPriceTiyin"::numeric);
ALTER TABLE "ClaimToken" ADD CONSTRAINT "claim_terminal_state"
    CHECK ("consumedAt" IS NULL OR ("revokedAt" IS NULL AND "consumedAt" < "expiresAt"));
ALTER TABLE "AuditLog" ADD CONSTRAINT "audit_actor_type" CHECK ("actorType" IN ('USER', 'TERMINAL'));
