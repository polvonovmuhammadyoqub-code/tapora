FROM nginx:1.28-alpine
COPY --chmod=644 local-auth-nginx.conf /etc/nginx/conf.d/default.conf
