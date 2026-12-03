BEGIN;
SET LOCAL search_path TO "tapora";

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('UNKNOWN', 'CASH', 'CARD', 'TRANSFER', 'WALLET', 'OTHER');

-- CreateEnum
CREATE TYPE "ShareState" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED');

-- CreateEnum
CREATE TYPE "DeliveryState" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'UNKNOWN', 'CANCELLED');

-- DropForeignKey
ALTER TABLE "ReceiptItem" DROP CONSTRAINT "ReceiptItem_receiptId_fkey";

-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN     "cashierId" UUID,
ADD COLUMN     "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'UNKNOWN';

-- AlterTable
ALTER TABLE "ReceiptItem" ADD COLUMN     "comparableId" UUID,
ADD COLUMN     "merchantId" UUID,
ADD COLUMN     "productId" UUID;

-- Preserve existing anonymized lines and bind each one to the original tenant.
UPDATE "ReceiptItem" AS i SET "merchantId" = r."merchantId"
FROM "Receipt" AS r WHERE r.id = i."receiptId";
ALTER TABLE "ReceiptItem" ALTER COLUMN "merchantId" SET NOT NULL;

-- AlterTable
ALTER TABLE "StaffMembership" ADD COLUMN     "storeId" UUID;

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "AdvancedMutation" (
    "actorId" UUID NOT NULL,
    "scope" VARCHAR(220) NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "resourceId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdvancedMutation_pkey" PRIMARY KEY ("actorId","scope","key")
);

-- CreateTable
CREATE TABLE "AdvancedEvent" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "merchantId" UUID,
    "action" VARCHAR(64) NOT NULL,
    "resourceId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdvancedEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "sku" VARCHAR(100) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "listPriceTiyin" BIGINT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sharePrices" BOOLEAN NOT NULL DEFAULT false,
    "comparableId" UUID,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComparableProduct" (
    "id" UUID NOT NULL,
    "gtin" VARCHAR(14) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "packageLabel" VARCHAR(100) NOT NULL,
    "verifiedById" UUID NOT NULL,
    "verifiedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComparableProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryStock" (
    "merchantId" UUID NOT NULL,
    "storeId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "InventoryStock_pkey" PRIMARY KEY ("merchantId","storeId","productId")
);

-- CreateTable
CREATE TABLE "InventoryMovement" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "storeId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" VARCHAR(40) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "externalRef" VARCHAR(100) NOT NULL,
    "amountTiyin" BIGINT NOT NULL,
    "reason" VARCHAR(40) NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyProgram" (
    "merchantId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "spendUnitTiyin" BIGINT NOT NULL,
    "pointsPerUnit" INTEGER NOT NULL,
    "cashbackBps" INTEGER NOT NULL,

    CONSTRAINT "LoyaltyProgram_pkey" PRIMARY KEY ("merchantId")
);

-- CreateTable
CREATE TABLE "LoyaltyAward" (
    "id" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "spendUnitTiyin" BIGINT NOT NULL,
    "pointsPerUnit" INTEGER NOT NULL,
    "cashbackBps" INTEGER NOT NULL,

    CONSTRAINT "LoyaltyAward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyEntry" (
    "id" UUID NOT NULL,
    "awardId" UUID NOT NULL,
    "source" VARCHAR(40) NOT NULL,
    "pointsDelta" BIGINT NOT NULL,
    "cashbackDeltaTiyin" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpendingCategory" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,

    CONSTRAINT "SpendingCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptCategory" (
    "receiptId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,

    CONSTRAINT "ReceiptCategory_pkey" PRIMARY KEY ("receiptId")
);

-- CreateTable
CREATE TABLE "Warranty" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "expiresOn" DATE NOT NULL,
    "details" VARCHAR(300),

    CONSTRAINT "Warranty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingList" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShoppingList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingListItem" (
    "id" UUID NOT NULL,
    "listId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "checked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ShoppingListItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyShare" (
    "id" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "state" "ShareState" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FamilyShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerOffer" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(400) NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PartnerOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantConsent" (
    "ownerId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AssistantConsent_pkey" PRIMARY KEY ("ownerId")
);

-- CreateTable
CREATE TABLE "TelegramSetting" (
    "merchantId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL,

    CONSTRAINT "TelegramSetting_pkey" PRIMARY KEY ("merchantId")
);

-- CreateTable
CREATE TABLE "TelegramDelivery" (
    "id" UUID NOT NULL,
    "merchantId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "period" VARCHAR(10) NOT NULL,
    "periodStart" DATE NOT NULL,
    "summary" VARCHAR(2400) NOT NULL,
    "state" "DeliveryState" NOT NULL DEFAULT 'PENDING',
    "attemptedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdvancedEvent_merchantId_createdAt_id_idx" ON "AdvancedEvent"("merchantId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "AdvancedEvent_actorId_createdAt_id_idx" ON "AdvancedEvent"("actorId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Product_comparableId_idx" ON "Product"("comparableId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_merchantId_id_key" ON "Product"("merchantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Product_merchantId_sku_key" ON "Product"("merchantId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "ComparableProduct_gtin_key" ON "ComparableProduct"("gtin");

-- CreateIndex
CREATE INDEX "InventoryStock_merchantId_productId_idx" ON "InventoryStock"("merchantId", "productId");

-- CreateIndex
CREATE INDEX "InventoryMovement_merchantId_storeId_productId_createdAt_idx" ON "InventoryMovement"("merchantId", "storeId", "productId", "createdAt");

-- CreateIndex
CREATE INDEX "Refund_merchantId_occurredAt_idx" ON "Refund"("merchantId", "occurredAt");

-- CreateIndex
CREATE INDEX "Refund_receiptId_idx" ON "Refund"("receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_merchantId_externalRef_key" ON "Refund"("merchantId", "externalRef");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyAward_receiptId_key" ON "LoyaltyAward"("receiptId");

-- CreateIndex
CREATE INDEX "LoyaltyAward_ownerId_idx" ON "LoyaltyAward"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyAward_receiptId_ownerId_key" ON "LoyaltyAward"("receiptId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyEntry_awardId_source_key" ON "LoyaltyEntry"("awardId", "source");

-- CreateIndex
CREATE UNIQUE INDEX "SpendingCategory_ownerId_name_key" ON "SpendingCategory"("ownerId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "SpendingCategory_id_ownerId_key" ON "SpendingCategory"("id", "ownerId");

-- CreateIndex
CREATE INDEX "ReceiptCategory_categoryId_ownerId_idx" ON "ReceiptCategory"("categoryId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptCategory_receiptId_ownerId_key" ON "ReceiptCategory"("receiptId", "ownerId");

-- CreateIndex
CREATE INDEX "Warranty_ownerId_expiresOn_id_idx" ON "Warranty"("ownerId", "expiresOn", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Warranty_receiptId_position_key" ON "Warranty"("receiptId", "position");

-- CreateIndex
CREATE INDEX "ShoppingList_ownerId_createdAt_id_idx" ON "ShoppingList"("ownerId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ShoppingListItem_listId_id_idx" ON "ShoppingListItem"("listId", "id");

-- CreateIndex
CREATE INDEX "FamilyShare_ownerId_createdAt_id_idx" ON "FamilyShare"("ownerId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "FamilyShare_recipientId_createdAt_id_idx" ON "FamilyShare"("recipientId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "FamilyShare_receiptId_recipientId_state_idx" ON "FamilyShare"("receiptId", "recipientId", "state");

-- CreateIndex
CREATE INDEX "PartnerOffer_merchantId_startsAt_id_idx" ON "PartnerOffer"("merchantId", "startsAt", "id");

-- CreateIndex
CREATE INDEX "PartnerOffer_active_endsAt_idx" ON "PartnerOffer"("active", "endsAt");

-- CreateIndex
CREATE INDEX "TelegramDelivery_state_createdAt_idx" ON "TelegramDelivery"("state", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramDelivery_merchantId_period_periodStart_key" ON "TelegramDelivery"("merchantId", "period", "periodStart");

-- CreateIndex
CREATE INDEX "Receipt_merchantId_occurredAt_idx" ON "Receipt"("merchantId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_id_merchantId_key" ON "Receipt"("id", "merchantId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_id_claimedById_key" ON "Receipt"("id", "claimedById");

-- CreateIndex
CREATE INDEX "ReceiptItem_comparableId_receiptId_idx" ON "ReceiptItem"("comparableId", "receiptId");

-- CreateIndex
CREATE INDEX "ReceiptItem_merchantId_productId_idx" ON "ReceiptItem"("merchantId", "productId");

-- AddForeignKey
ALTER TABLE "StaffMembership" ADD CONSTRAINT "StaffMembership_merchantId_storeId_fkey" FOREIGN KEY ("merchantId", "storeId") REFERENCES "Store"("merchantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptItem" ADD CONSTRAINT "ReceiptItem_receiptId_merchantId_fkey" FOREIGN KEY ("receiptId", "merchantId") REFERENCES "Receipt"("id", "merchantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptItem" ADD CONSTRAINT "ReceiptItem_merchantId_productId_fkey" FOREIGN KEY ("merchantId", "productId") REFERENCES "Product"("merchantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptItem" ADD CONSTRAINT "ReceiptItem_comparableId_fkey" FOREIGN KEY ("comparableId") REFERENCES "ComparableProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_comparableId_fkey" FOREIGN KEY ("comparableId") REFERENCES "ComparableProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStock" ADD CONSTRAINT "InventoryStock_merchantId_storeId_fkey" FOREIGN KEY ("merchantId", "storeId") REFERENCES "Store"("merchantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStock" ADD CONSTRAINT "InventoryStock_merchantId_productId_fkey" FOREIGN KEY ("merchantId", "productId") REFERENCES "Product"("merchantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_merchantId_storeId_productId_fkey" FOREIGN KEY ("merchantId", "storeId", "productId") REFERENCES "InventoryStock"("merchantId", "storeId", "productId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_receiptId_merchantId_fkey" FOREIGN KEY ("receiptId", "merchantId") REFERENCES "Receipt"("id", "merchantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyProgram" ADD CONSTRAINT "LoyaltyProgram_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAward" ADD CONSTRAINT "LoyaltyAward_receiptId_ownerId_fkey" FOREIGN KEY ("receiptId", "ownerId") REFERENCES "Receipt"("id", "claimedById") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_awardId_fkey" FOREIGN KEY ("awardId") REFERENCES "LoyaltyAward"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptCategory" ADD CONSTRAINT "ReceiptCategory_receiptId_ownerId_fkey" FOREIGN KEY ("receiptId", "ownerId") REFERENCES "Receipt"("id", "claimedById") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptCategory" ADD CONSTRAINT "ReceiptCategory_categoryId_ownerId_fkey" FOREIGN KEY ("categoryId", "ownerId") REFERENCES "SpendingCategory"("id", "ownerId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Warranty" ADD CONSTRAINT "Warranty_receiptId_ownerId_fkey" FOREIGN KEY ("receiptId", "ownerId") REFERENCES "Receipt"("id", "claimedById") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingListItem" ADD CONSTRAINT "ShoppingListItem_listId_fkey" FOREIGN KEY ("listId") REFERENCES "ShoppingList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyShare" ADD CONSTRAINT "FamilyShare_receiptId_ownerId_fkey" FOREIGN KEY ("receiptId", "ownerId") REFERENCES "Receipt"("id", "claimedById") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyShare" ADD CONSTRAINT "FamilyShare_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerOffer" ADD CONSTRAINT "PartnerOffer_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramSetting" ADD CONSTRAINT "TelegramSetting_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramDelivery" ADD CONSTRAINT "TelegramDelivery_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "StaffMembership" ADD CONSTRAINT "cashier_branch_only"
  CHECK ("storeId" IS NULL OR role = 'CASHIER');
ALTER TABLE "Product" ADD CONSTRAINT "product_price_range"
  CHECK ("listPriceTiyin" BETWEEN 0 AND 100000000000);
ALTER TABLE "InventoryStock" ADD CONSTRAINT "stock_nonnegative" CHECK (quantity >= 0);
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "movement_nonzero" CHECK (delta <> 0);
ALTER TABLE "Refund" ADD CONSTRAINT "refund_amount_range" CHECK ("amountTiyin" BETWEEN 1 AND 100000000000);
ALTER TABLE "ReceiptItem" ADD CONSTRAINT "comparable_has_product"
  CHECK ("comparableId" IS NULL OR "productId" IS NOT NULL);
ALTER TABLE "LoyaltyProgram" ADD CONSTRAINT "loyalty_terms"
  CHECK ("spendUnitTiyin" BETWEEN 100 AND 100000000000 AND "pointsPerUnit" BETWEEN 0 AND 10000 AND "cashbackBps" BETWEEN 0 AND 10000);
ALTER TABLE "LoyaltyAward" ADD CONSTRAINT "award_terms"
  CHECK ("spendUnitTiyin" BETWEEN 100 AND 100000000000 AND "pointsPerUnit" BETWEEN 0 AND 10000 AND "cashbackBps" BETWEEN 0 AND 10000);
ALTER TABLE "ShoppingListItem" ADD CONSTRAINT "shopping_quantity" CHECK (quantity BETWEEN 1 AND 10000);
ALTER TABLE "FamilyShare" ADD CONSTRAINT "family_distinct_accounts" CHECK ("ownerId" <> "recipientId");
CREATE UNIQUE INDEX "family_share_open_invitation"
  ON "FamilyShare" ("receiptId", "recipientId") WHERE state IN ('PENDING', 'ACCEPTED');
ALTER TABLE "PartnerOffer" ADD CONSTRAINT "offer_chronology" CHECK ("startsAt" < "endsAt");

COMMIT;
