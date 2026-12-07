DO $verify$
BEGIN
  IF (SELECT version FROM tapora."PilotReadiness") IS DISTINCT FROM '20261204000000_telegram_auth_notifications'
     OR to_regclass('tapora."HandoffSession"') IS NOT NULL
     OR to_regclass('tapora."HandoffConnection"') IS NOT NULL
     OR to_regclass('tapora."BusinessApplication"') IS NOT NULL
     OR to_regclass('tapora."StaffInvitation"') IS NOT NULL
     OR NOT has_table_privilege('tapora_runtime','tapora."PilotReadiness"','SELECT')
     OR NOT has_table_privilege('tapora_runtime','tapora."Receipt"','SELECT')
     OR has_schema_privilege('tapora_runtime','tapora','CREATE')
     OR has_schema_privilege('anon','tapora','USAGE')
     OR has_schema_privilege('authenticated','tapora','USAGE')
     OR has_schema_privilege('service_role','tapora','USAGE')
     OR has_table_privilege('tapora_runtime','tapora."_prisma_migrations"','INSERT,UPDATE,DELETE,TRUNCATE')
     OR has_table_privilege('tapora_runtime','tapora."CashbackSettlement"','INSERT,UPDATE,DELETE,TRUNCATE')
     OR has_column_privilege('tapora_runtime','tapora."User"','isAdmin','UPDATE')
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user
                AND (rolsuper OR rolcreaterole OR rolbypassrls))
     OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'tapora' AND c.relname IN ('Receipt','User','Merchant','Terminal','PilotReadiness')
                  AND pg_get_userbyid(c.relowner) <> current_user) THEN
    RAISE EXCEPTION 'Unexpected baseline schema ownership, readiness or privileges';
  END IF;
END
$verify$;
