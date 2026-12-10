BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
SELECT pg_catalog.set_config('tapora.bootstrap_target', :'target_uuid', true) AS bootstrap_target \gset

DO $bootstrap$
DECLARE
  target uuid := pg_catalog.current_setting('tapora.bootstrap_target')::uuid;
  changed integer;
BEGIN
  IF current_user <> 'tapora_migration'
    OR pg_catalog.current_setting('server_version_num')::integer / 10000 <> 17
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_stat_ssl
      WHERE pid = pg_catalog.pg_backend_pid() AND ssl AND version IN ('TLSv1.2', 'TLSv1.3')
    )
  THEN
    RAISE EXCEPTION 'Production role, version, or upstream TLS check failed';
  END IF;

  UPDATE tapora."User"
  SET "isAdmin" = true
  WHERE id = target AND "suspendedAt" IS NULL AND "isAdmin" = false;
  GET DIAGNOSTICS changed = ROW_COUNT;

  IF changed <> 1 OR NOT EXISTS (
    SELECT 1 FROM tapora."User" WHERE id = target AND "isAdmin" AND "suspendedAt" IS NULL
  ) THEN
    RAISE EXCEPTION 'Expected exactly one newly granted, unsuspended Tapora user';
  END IF;
END
$bootstrap$;

COMMIT;
SELECT 'super_admin_grant_verified';
