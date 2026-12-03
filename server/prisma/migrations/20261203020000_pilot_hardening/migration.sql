BEGIN;
SET LOCAL search_path TO "tapora";
-- AddForeignKey
ALTER TABLE "Warranty" ADD CONSTRAINT "Warranty_receiptId_position_fkey" FOREIGN KEY ("receiptId", "position") REFERENCES "ReceiptItem"("receiptId", "position") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Close unused historical tokens and retain only the latest open handoff.
WITH ranked AS (
  SELECT id, "expiresAt", row_number() OVER (PARTITION BY "receiptId" ORDER BY "expiresAt" DESC, id DESC) AS rank
  FROM "ClaimToken" WHERE "consumedAt" IS NULL AND "revokedAt" IS NULL
)
UPDATE "ClaimToken" t SET "revokedAt" = clock_timestamp()
FROM ranked r WHERE t.id = r.id AND (r.rank > 1 OR r."expiresAt" <= clock_timestamp());

CREATE UNIQUE INDEX "claim_one_open_handoff" ON "ClaimToken" ("receiptId")
  WHERE "consumedAt" IS NULL AND "revokedAt" IS NULL;

-- Terminal identity is tied to one physical branch for historical reporting.
CREATE FUNCTION keep_terminal_branch() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF (NEW."storeId", NEW."merchantId") IS DISTINCT FROM (OLD."storeId", OLD."merchantId") THEN
    RAISE EXCEPTION 'Create a new terminal ID when moving between branches.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER terminal_fixed_branch BEFORE UPDATE OF "storeId", "merchantId" ON "Terminal"
  FOR EACH ROW EXECUTE FUNCTION keep_terminal_branch();

CREATE VIEW "PilotReadiness" WITH (security_invoker = on) AS
  SELECT '20261203020000_pilot_hardening'::text AS version;
REVOKE ALL ON "PilotReadiness" FROM PUBLIC;
COMMIT;
