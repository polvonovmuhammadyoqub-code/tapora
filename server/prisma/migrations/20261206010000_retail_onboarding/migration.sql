BEGIN;
SET LOCAL search_path TO "tapora";

ALTER TABLE "User" ADD COLUMN "suspendedAt" TIMESTAMPTZ(3);
ALTER TABLE "Merchant" ADD COLUMN "stir" CHAR(9), ADD COLUMN "suspendedAt" TIMESTAMPTZ(3);
CREATE UNIQUE INDEX "Merchant_stir_key" ON "Merchant"("stir");

CREATE TYPE "ApplicationState" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');

CREATE TABLE "BusinessApplication" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "merchantId" UUID,
  "fullName" VARCHAR(120) NOT NULL,
  "phone" VARCHAR(30) NOT NULL,
  "businessName" VARCHAR(120) NOT NULL,
  "stir" CHAR(9) NOT NULL,
  "details" VARCHAR(1200) NOT NULL,
  "branchName" VARCHAR(120) NOT NULL,
  "state" "ApplicationState" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMPTZ(3),
  CONSTRAINT "BusinessApplication_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BusinessApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BusinessApplication_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "pilot_application_state" CHECK (("merchantId" IS NOT NULL) = ("state" IN ('APPROVED', 'SUSPENDED')))
);
CREATE UNIQUE INDEX "BusinessApplication_userId_key" ON "BusinessApplication"("userId");
CREATE UNIQUE INDEX "BusinessApplication_merchantId_key" ON "BusinessApplication"("merchantId");
CREATE INDEX "BusinessApplication_state_createdAt_idx" ON "BusinessApplication"("state", "createdAt");

CREATE TABLE "StaffInvitation" (
  "id" UUID NOT NULL,
  "merchantId" UUID NOT NULL,
  "storeId" UUID NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "digest" CHAR(64) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "consumedAt" TIMESTAMPTZ(3),
  "acceptedById" UUID,
  "revokedAt" TIMESTAMPTZ(3),
  CONSTRAINT "StaffInvitation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StaffInvitation_merchantId_storeId_fkey" FOREIGN KEY ("merchantId", "storeId")
    REFERENCES "Store"("merchantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "pilot_invite_consumption" CHECK (("acceptedById" IS NULL) = ("consumedAt" IS NULL) AND
    ("consumedAt" IS NULL OR ("revokedAt" IS NULL AND "consumedAt" < "expiresAt")))
);
CREATE UNIQUE INDEX "StaffInvitation_digest_key" ON "StaffInvitation"("digest");
CREATE INDEX "StaffInvitation_merchantId_storeId_email_idx" ON "StaffInvitation"("merchantId", "storeId", "email");
REVOKE ALL ON "BusinessApplication", "StaffInvitation" FROM PUBLIC;

CREATE OR REPLACE VIEW "PilotReadiness" WITH (security_invoker = on) AS
  SELECT '20261206010000_retail_onboarding'::text AS version;
COMMIT;
