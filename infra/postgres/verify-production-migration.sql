DO $verify$
DECLARE
  names text[] := ARRAY['TelegramCustomer','TelegramAuthChallenge','TelegramUpdate',
    'TelegramCampaign','TelegramNotice','CashbackSettlement'];
  object_name text;
BEGIN
  FOREACH object_name IN ARRAY names LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='tapora' AND c.relname=object_name AND c.relkind='r'
        AND pg_get_userbyid(c.relowner)='tapora_migration'
        AND has_table_privilege('tapora_runtime',c.oid,'SELECT')
    ) THEN RAISE EXCEPTION 'Required Telegram table, owner or read grant missing'; END IF;
  END LOOP;

  IF (SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='tapora' AND c.relname=ANY(names)
        AND i.indisready AND i.indisvalid) <> 26 OR
     (SELECT count(*) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='tapora' AND c.relname=ANY(names)
        AND k.convalidated) <> 20 THEN
    RAISE EXCEPTION 'Telegram index or constraint verification failed';
  END IF;

  IF (SELECT version FROM tapora."PilotReadiness") IS DISTINCT FROM
       '20261204000000_telegram_auth_notifications' OR
     NOT has_table_privilege('tapora_runtime','tapora."PilotReadiness"','SELECT') OR
     NOT has_table_privilege('tapora_runtime','tapora."Receipt"','SELECT') OR
     NOT has_table_privilege('tapora_runtime','tapora."TelegramNotice"','INSERT') OR
     NOT has_table_privilege('tapora_runtime','tapora."TelegramAuthChallenge"','UPDATE') THEN
    RAISE EXCEPTION 'Database readiness or runtime grants invalid';
  END IF;

  IF has_schema_privilege('tapora_runtime','tapora','CREATE') OR
     has_schema_privilege('anon','tapora','USAGE') OR
     has_schema_privilege('authenticated','tapora','USAGE') OR
     has_schema_privilege('service_role','tapora','USAGE') OR
     has_table_privilege('tapora_runtime','tapora."_prisma_migrations"','INSERT,UPDATE,DELETE') OR
     has_table_privilege('tapora_runtime','tapora."CashbackSettlement"','INSERT,UPDATE,DELETE,TRUNCATE') OR
     has_table_privilege('tapora_runtime','tapora."AuditLog"','UPDATE,DELETE,TRUNCATE') OR
     has_column_privilege('tapora_runtime','tapora."User"','isAdmin','UPDATE') OR
     EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
             WHERE n.nspname='tapora' AND pg_has_role('tapora_runtime',c.relowner,'USAGE')) THEN
    RAISE EXCEPTION 'Runtime isolation verification failed';
  END IF;
END
$verify$;
