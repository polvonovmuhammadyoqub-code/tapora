FROM node:24.22.3-bookworm-slim AS build
WORKDIR /app
COPY . .
RUN npm ci && npm run db:generate && npm run build

FROM supabase/gotrue:v2.199.0@sha256:85c8323c05854ba911a8b2968c513e7e1b4cf7ebf75a30124ae923e7127cf01f AS auth

FROM postgres:17.12@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=auth /usr/local/bin/auth /usr/local/bin/tapora-gotrue
COPY --from=auth /usr/local/etc/auth/migrations /opt/gotrue/migrations
WORKDIR /app
COPY --chown=postgres:postgres --from=build /app /app
USER postgres
ENV PORT=10000
EXPOSE 10000
ENTRYPOINT ["node", "infra/rehearsal/start.mjs"]
