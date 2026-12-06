FROM node:24-alpine AS build
WORKDIR /src
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY . .
RUN npm run build && npm pack --ignore-scripts --pack-destination /tmp

FROM node:24-alpine
WORKDIR /app
COPY --from=build /tmp/keyora-cli-*.tgz /tmp/keyora-cli.tgz
RUN npm install -g /tmp/keyora-cli.tgz && rm /tmp/keyora-cli.tgz
COPY --chown=node:node examples/node/package.json examples/node/server.js ./
USER node
EXPOSE 3000
ENTRYPOINT ["keyora", "run", "--non-interactive", "--"]
CMD ["node", "server.js"]
