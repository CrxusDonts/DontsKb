FROM caddy:2.10.2-alpine
RUN addgroup -S caddy && adduser -S -D -H -G caddy caddy \
  && chown -R caddy:caddy /config /data
COPY --chmod=644 ops/Caddyfile /etc/caddy/Caddyfile
USER caddy

COPY ops/caddy-entrypoint.sh /usr/local/bin/dontskb-caddy
USER root
RUN chmod 755 /usr/local/bin/dontskb-caddy
USER caddy
ENTRYPOINT ["/usr/local/bin/dontskb-caddy"]
