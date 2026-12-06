-- With Supavisor, PostgreSQL observes the upstream connection from the pooler.
-- Never treat an absent observation as evidence that either TLS leg passed.
SELECT current_user,
       pg_catalog.current_setting('server_version_num')::int / 10000,
       coalesce((
         SELECT CASE WHEN connection.ssl IS TRUE THEN connection.version
                     WHEN connection.ssl IS FALSE THEN 'unencrypted'
                END
         FROM pg_catalog.pg_stat_ssl AS connection
         WHERE connection.pid = pg_catalog.pg_backend_pid()
       ), 'unavailable');
