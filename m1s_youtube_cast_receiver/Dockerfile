FROM ghcr.io/home-assistant/base:3.23

ARG BUILD_VERSION
ARG BUILD_ARCH

LABEL \
  io.hass.version="${BUILD_VERSION}" \
  io.hass.type="app" \
  io.hass.arch="${BUILD_ARCH}"

RUN apk add --no-cache \
      nodejs \
      npm \
      python3 \
      py3-pip \
      ffmpeg \
    && python3 -m venv /opt/yt-dlp \
    && /opt/yt-dlp/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/yt-dlp/bin/pip install --no-cache-dir --pre "yt-dlp[default]"

WORKDIR /app
COPY package.json package-lock.json /app/
COPY patch-receiver.mjs next-navigation.mjs /app/
COPY patch-music.mjs music-start.mjs /app/
COPY patch-volume.mjs patch-discovery.mjs patch-dial-ipv4.mjs /app/
COPY patch-selection.mjs patch-controls.mjs patch-wake-state.mjs /app/
COPY patch-protocol-ack.mjs /app/
COPY patch-discovery-identity.mjs /app/
COPY patch-secret.mjs patch-startup.mjs patch-queue-sync.mjs /app/
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY receiver-startup.mjs availability.mjs hub-catalog.mjs membership.mjs association-notices.mjs settings.html /app/
COPY index.mjs /app/index.mjs
COPY queue-handler.mjs /app/queue-handler.mjs
COPY friendly-names.mjs /app/friendly-names.mjs
COPY friendly-name-store.mjs /app/friendly-name-store.mjs
COPY friendly-name-settings.mjs /app/friendly-name-settings.mjs
COPY migrate-friendly-name-options.mjs /app/migrate-friendly-name-options.mjs
COPY receiver-discovery.mjs /app/receiver-discovery.mjs
COPY discovery-network.mjs /app/discovery-network.mjs
COPY source-timing.mjs /app/source-timing.mjs
COPY prepared-source-cache.mjs /app/prepared-source-cache.mjs
COPY source-preparer.mjs /app/source-preparer.mjs
COPY run.sh /run.sh
RUN chmod a+x /run.sh

CMD ["/run.sh"]

