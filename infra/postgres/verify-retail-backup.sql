-- Compare this snapshot output with the isolated restored copy. Emit only aggregates and migration metadata.
SELECT 'readiness', version FROM tapora."PilotReadiness";
SELECT migration_name, checksum || '|' || (finished_at IS NOT NULL AND rolled_back_at IS NULL AND applied_steps_count = 1)::text
  FROM tapora."_prisma_migrations" ORDER BY migration_name;
SELECT 'tapora_users', count(*) FROM tapora."User"
UNION ALL SELECT 'receipts', count(*) FROM tapora."Receipt"
UNION ALL SELECT 'owned_receipts', count(*) FROM tapora."Receipt" WHERE "claimedById" IS NOT NULL
UNION ALL SELECT 'receipt_items', count(*) FROM tapora."ReceiptItem"
UNION ALL SELECT 'refunds', count(*) FROM tapora."Refund"
UNION ALL SELECT 'audit_events', count(*) FROM tapora."AuditLog"
UNION ALL SELECT 'telegram_customers', count(*) FROM tapora."TelegramCustomer"
UNION ALL SELECT 'auth_users', count(*) FROM auth.users
UNION ALL SELECT 'auth_identities', count(*) FROM auth.identities
UNION ALL SELECT 'auth_sessions', count(*) FROM auth.sessions
UNION ALL SELECT 'auth_mfa_factors', count(*) FROM auth.mfa_factors
UNION ALL SELECT 'auth_mfa_challenges', count(*) FROM auth.mfa_challenges
UNION ALL SELECT 'identities_without_auth_user', count(*) FROM auth.identities i
  WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = i.user_id)
UNION ALL SELECT 'owned_receipts_without_auth_user', count(*) FROM tapora."Receipt" r WHERE r."claimedById" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r."claimedById")
UNION ALL SELECT 'receipts_with_wrong_line_total', count(*) FROM tapora."Receipt" r
  WHERE r."totalTiyin" <> (SELECT coalesce(sum(i."lineTotalTiyin"), 0) FROM tapora."ReceiptItem" i WHERE i."receiptId" = r.id)
ORDER BY 1;

SELECT 'foreign_key|' || n.nspname || '.' || c.relname || '.' || k.conname,
       k.convalidated::text || '|' || pg_catalog.pg_get_constraintdef(k.oid)
  FROM pg_catalog.pg_constraint k
  JOIN pg_catalog.pg_class c ON c.oid = k.conrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
 WHERE k.contype = 'f' AND n.nspname IN ('tapora', 'auth')
 ORDER BY 1;
