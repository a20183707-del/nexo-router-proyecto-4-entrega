FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS build
WORKDIR /app
COPY . .
RUN node scripts/build.mjs && node --test tests/*.test.mjs

FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS runtime
# El runtime ejecuta Node directamente, sin gestores npm, Yarn ni Corepack.
RUN apk add --no-cache --upgrade busybox busybox-binsh ssl_client libcrypto3 libssl3 zlib \
 && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/corepack /var/log/apk.log
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/core ./core
USER node
EXPOSE 8080
CMD ["node", "server/node.mjs"]
