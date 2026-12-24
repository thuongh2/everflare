# EverShop (published npm package) + the vn-saas extension.
# Built by `docker compose up -d`, from the project root as build context.
FROM node:22-slim
WORKDIR /app
RUN chown node:node /app
USER node

ARG EVERSHOP_VERSION=2.4.0
# sai: shoe store. nep: clothing store (docker-compose.nep.yml). kip: software sold by plan (docker-compose.kip.yml).
ARG THEME=sai
COPY --chown=node:node docker/vn-saas/package.json ./package.json
RUN npm install "@evershop/evershop@${EVERSHOP_VERSION}" --save-exact --no-audit --no-fund \
  && npm cache clean --force

COPY --chown=node:node docker/vn-saas/config.json ./config/default.json
COPY --chown=node:node docker/vn-saas/entrypoint.mjs docker/vn-saas/setup.mjs docker/vn-saas/sample-shoe-store.mjs docker/vn-saas/sample-nep-store.mjs docker/vn-saas/sample-kip-store.mjs docker/vn-saas/sample-cloud.mjs docker/vn-saas/xinvoice-mock.mjs ./
COPY --chown=node:node docker/vn-saas/translations ./translations
COPY --chown=node:node extensions/vn-saas ./extensions/vn-saas
# The practice software of the kip theme. Only that theme switches it on.
COPY --chown=node:node extensions/kip-demo ./extensions/kip-demo
COPY --chown=node:node themes/${THEME} ./themes/${THEME}
# Shown as the home page when HOME_PAGE=everflare.
COPY --chown=node:node landing ./landing
RUN sed -i "s/\"theme\": \"sai\"/\"theme\": \"${THEME}\"/" config/default.json \
  && if [ "$THEME" = kip ]; then sed -i "/\"name\": \"kip-demo\"/,/}/ s/\"enabled\": false/\"enabled\": true/" config/default.json; fi
# media and data become volumes; creating them here gives the volumes the right owner.
RUN mkdir -p media data public \
  && node extensions/vn-saas/scripts/build.mjs \
  && node extensions/vn-saas/scripts/build.mjs extensions/kip-demo \
  && node extensions/vn-saas/scripts/build.mjs themes/${THEME} \
  && npm run build

EXPOSE 3000
CMD ["node", "entrypoint.mjs"]
