\set ON_ERROR_STOP on
DO $verify$
DECLARE
  object_name text;
BEGIN
  IF (SELECT version FROM tapora."PilotReadiness") IS DISTINCT FROM '20261206010000_retail_onboarding' THEN
    RAISE EXCEPTION 'Retail pilot migration marker missing';
  END IF;

  FOREACH object_name IN ARRAY ARRAY['HandoffSession','HandoffConnection','BusinessApplication','StaffInvitation'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'tapora' AND c.relname = object_name AND c.relkind = 'r'
        AND NOT pg_has_role('tapora_runtime', c.relowner, 'USAGE')
        AND has_table_privilege('tapora_runtime', c.oid, 'SELECT')
        AND has_table_privilege('tapora_runtime', c.oid, 'INSERT')
        AND NOT has_table_privilege('tapora_runtime', c.oid, 'UPDATE,DELETE,TRUNCATE')
        AND NOT has_table_privilege('anon', c.oid, 'SELECT')
        AND NOT has_table_privilege('authenticated', c.oid, 'SELECT')
    ) THEN RAISE EXCEPTION 'Invalid retail pilot table ownership or grants for %', object_name; END IF;
  END LOOP;

  IF NOT has_column_privilege('tapora_runtime','tapora."HandoffSession"','completedAt','UPDATE')
     OR NOT has_column_privilege('tapora_runtime','tapora."HandoffConnection"','guestUntil','UPDATE')
     OR NOT has_column_privilege('tapora_runtime','tapora."StaffInvitation"','consumedAt','UPDATE')
     OR NOT has_column_privilege('tapora_runtime','tapora."BusinessApplication"','state','UPDATE')
     OR NOT has_column_privilege('tapora_runtime','tapora."Terminal"','credentialHash','UPDATE')
     OR NOT has_column_privilege('tapora_runtime','tapora."User"','suspendedAt','UPDATE')
     OR has_column_privilege('tapora_runtime','tapora."User"','isAdmin','UPDATE')
     OR has_column_privilege('tapora_runtime','tapora."Terminal"','publicId','UPDATE')
     OR has_schema_privilege('tapora_runtime','tapora','CREATE')
     OR has_schema_privilege('anon','tapora','USAGE')
     OR has_schema_privilege('authenticated','tapora','USAGE')
     OR has_table_privilege('tapora_runtime','tapora."_prisma_migrations"','INSERT,UPDATE,DELETE')
     OR has_table_privilege('tapora_runtime','tapora."AuditLog"','UPDATE,DELETE,TRUNCATE')
     OR has_table_privilege('tapora_runtime','tapora."AdvancedEvent"','UPDATE,DELETE,TRUNCATE') THEN
    RAISE EXCEPTION 'Retail pilot privilege verification failed';
  END IF;

  IF (
    SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'tapora' AND c.relname IN
      ('handoff_one_completion','handoff_one_approval','Terminal_publicId_key')
      AND i.indisready AND i.indisvalid AND i.indisunique
  ) <> 3 THEN
    RAISE EXCEPTION 'Retail pilot uniqueness protection missing';
  END IF;
END
$verify$;
