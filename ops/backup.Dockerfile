FROM node:22-alpine

RUN apk add --no-cache postgresql17-client \
  && mkdir -p /app/scripts /data/assets/files /backups \
  && chown -R node:node /app /data/assets /backups

WORKDIR /app
COPY --chown=node:node scripts/backup-format.mjs scripts/backup.mjs scripts/restore.mjs ./scripts/

USER node
CMD ["node", "--version"]
