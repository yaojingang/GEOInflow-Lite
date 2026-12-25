FROM node:24-alpine
ENV NODE_ENV=production GI_DATA=/data GI_HOST=0.0.0.0 GI_PORT=8931 NODE_OPTIONS="--max-old-space-size=256 --max-semi-space-size=4"
WORKDIR /app
COPY --chown=root:root geoinflow.mjs package.json LICENSE THIRD_PARTY.md ./
COPY --chown=root:root src ./src
COPY --chown=root:root public ./public
COPY --chown=root:root assets ./assets
COPY --chown=root:root integrations ./integrations
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8931
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=4s --start-period=10s CMD wget -qO- http://127.0.0.1:8931/healthz || exit 1
CMD ["node", "geoinflow.mjs", "start"]
