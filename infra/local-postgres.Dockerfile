FROM postgres:17.12-alpine
COPY --chmod=644 local-auth-schema.sql /docker-entrypoint-initdb.d/10-auth.sql
