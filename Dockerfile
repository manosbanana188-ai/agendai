FROM node:22-alpine
WORKDIR /app
COPY . .
ENV NODE_ENV=production TZ=America/Sao_Paulo DATABASE_FILE=/data/agendai.db
RUN apk add --no-cache tzdata && mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3000/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
