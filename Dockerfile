FROM node:24-slim
ENV NODE_ENV=production DB_PATH=/data/app.db PORT=8080
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /data && chown node:node /data
COPY src ./src
COPY public ./public
COPY config ./config
COPY docker-start.sh ./
# Compile once now, as the user that will run it, so a small server starts in about half the time.
ENV NODE_COMPILE_CACHE=/app/.cache
RUN mkdir .cache && chown node:node .cache
USER node
RUN DB_PATH=/tmp/build.db node -e "import('./src/http/app.ts').then(() => process.exit())"
USER root
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=4s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["sh", "docker-start.sh"]
