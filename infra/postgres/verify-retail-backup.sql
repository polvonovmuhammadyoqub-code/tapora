-- Compare this snapshot output with the isolated restored copy. Keep the manifest private.
SET search_path TO pg_catalog;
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

SELECT 'receipts_over_refunded', count(*) FROM tapora."Receipt" r
  WHERE r."totalTiyin" < (SELECT coalesce(sum(f."amountTiyin"), 0) FROM tapora."Refund" f WHERE f."receiptId" = r.id);

-- Keep definition and aggregate comparisons deterministic without exporting rows.
SELECT format('SELECT %L, count(*) FROM %I.%I', 'table|' || schemaname || '.' || tablename, schemaname, tablename)
  FROM pg_tables WHERE schemaname IN ('auth', 'tapora')
 ORDER BY schemaname, tablename
\gexec
SELECT 'index|' || schemaname || '.' || indexname, indexdef
  FROM pg_indexes WHERE schemaname IN ('auth', 'tapora')
 ORDER BY schemaname, indexname;
SELECT 'constraint|' || n.nspname || '.' || c.relname || '.' || k.conname,
       k.convalidated::text || '|' ||
       CASE
         -- PostgreSQL 17 redistributes this exact text-array cast when replaying the dump.
         WHEN n.nspname = 'tapora' AND c.relname = 'AuditLog' AND k.conname = 'audit_actor_type'
           AND pg_get_constraintdef(k.oid) IN (
             $ddl$CHECK ((("actorType")::text = ANY ((ARRAY['USER'::character varying, 'TERMINAL'::character varying])::text[])))$ddl$,
             $ddl$CHECK ((("actorType")::text = ANY (ARRAY[('USER'::character varying)::text, ('TERMINAL'::character varying)::text])))$ddl$
           )
           THEN $ddl$CHECK ("actorType"::text = ANY (ARRAY['USER'::text, 'TERMINAL'::text]))$ddl$
         -- Pretty rendering flattens equivalent AND/OR groups while preserving operator precedence.
         ELSE pg_get_constraintdef(k.oid, true)
       END
  FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE k.contype <> 'f' AND n.nspname IN ('tapora', 'auth')
 ORDER BY 1;
