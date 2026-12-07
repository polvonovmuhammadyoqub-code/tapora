BEGIN;

ALTER TABLE "tapora"."Terminal" ADD COLUMN "publicId" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "Terminal_publicId_key" ON "tapora"."Terminal"("publicId");

CREATE TABLE "tapora"."HandoffSession" (
    "id" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "codeDigest" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "cancelledAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    CONSTRAINT "HandoffSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HandoffSession_receiptId_fkey" FOREIGN KEY ("receiptId")
        REFERENCES "tapora"."Receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "handoff_completion" CHECK ("completedAt" IS NULL OR
        ("cancelledAt" IS NULL AND "completedAt" < "expiresAt"))
);
CREATE UNIQUE INDEX "HandoffSession_codeDigest_key" ON "tapora"."HandoffSession"("codeDigest");
CREATE INDEX "HandoffSession_receiptId_idx" ON "tapora"."HandoffSession"("receiptId");
CREATE UNIQUE INDEX "handoff_one_completion" ON "tapora"."HandoffSession"("receiptId")
    WHERE "completedAt" IS NOT NULL;

CREATE TABLE "tapora"."HandoffConnection" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "proofDigest" CHAR(64) NOT NULL,
    "checkCode" CHAR(8) NOT NULL,
    "approvedAt" TIMESTAMPTZ(3),
    "guestUntil" TIMESTAMPTZ(3),
    "savedAt" TIMESTAMPTZ(3),
    CONSTRAINT "HandoffConnection_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HandoffConnection_sessionId_fkey" FOREIGN KEY ("sessionId")
        REFERENCES "tapora"."HandoffSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "handoff_connection_entitlement" CHECK (
        ("guestUntil" IS NULL OR "approvedAt" IS NOT NULL)
        AND ("savedAt" IS NULL OR "guestUntil" IS NOT NULL)
    )
);
CREATE UNIQUE INDEX "HandoffConnection_proofDigest_key" ON "tapora"."HandoffConnection"("proofDigest");
CREATE UNIQUE INDEX "HandoffConnection_sessionId_checkCode_key" ON "tapora"."HandoffConnection"("sessionId", "checkCode");
CREATE UNIQUE INDEX "handoff_one_approval" ON "tapora"."HandoffConnection"("sessionId")
    WHERE "approvedAt" IS NOT NULL;

REVOKE ALL ON "tapora"."HandoffSession", "tapora"."HandoffConnection" FROM PUBLIC;
CREATE OR REPLACE VIEW "tapora"."PilotReadiness" WITH (security_invoker = on) AS
    SELECT '20261206000000_retail_handoffs'::text AS version;
COMMIT;
