FROM caddy:2.10.2-alpine
RUN addgroup -S caddy && adduser -S -D -H -G caddy caddy \
  && chown -R caddy:caddy /config /data
COPY ops/Caddyfile /etc/caddy/Caddyfile
USER caddy
