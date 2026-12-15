# syntax=docker/dockerfile:1
# FP-053: reviewed base index; requalify every new application image.
ARG NODE_IMAGE=node:22.24.0-trixie-slim@sha256:8aab0e10f343ab58893adc2250a47ec2bd1d3bf0d255e2d971a3045abbaea4e1
FROM ${NODE_IMAGE} AS patched-base
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*

FROM patched-base AS workspace
WORKDIR /app
ENV PNPM_HOME=/opt/pnpm
ENV PATH=/opt/pnpm:$PATH
RUN npm install --global --ignore-scripts pnpm@12.25.1
COPY . .
RUN pnpm install --frozen-lockfile

FROM workspace AS studio-build
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @framepilot/studio build

FROM patched-base AS whisper-build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git cmake build-essential && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch v1.9.6 https://github.com/ggml-org/whisper.cpp.git /src/whisper && \
    cmake -S /src/whisper -B /src/whisper/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON && \
    cmake --build /src/whisper/build --target whisper-cli --parallel 2

FROM workspace AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates python3 python3-venv espeak-ng libgomp1 && rm -rf /var/lib/apt/lists/*
COPY --from=whisper-build /src/whisper/build/bin/whisper-cli /usr/local/bin/whisper-cli
RUN python3 -m venv /opt/kokoro && \
    /opt/kokoro/bin/python -m pip install --no-cache-dir --only-binary=:all: pip==26.2 setuptools==84.1.0 && \
    /opt/kokoro/bin/python -m pip install --no-cache-dir -r /app/packages/media/python/requirements.txt && \
    /opt/kokoro/bin/python -m pip check && \
    /opt/kokoro/bin/python -c "import kokoro_onnx"
# Installers are build-time tools; retain pnpm for the application render CLI.
RUN /opt/kokoro/bin/python -m pip uninstall -y pip && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx && \
    ! command -v npm && ! command -v npx && \
    pnpm --version && \
    /opt/kokoro/bin/python -c "import importlib.util; import kokoro_onnx; assert importlib.util.find_spec('pip') is None"
ENV KOKORO_PYTHON_PATH=/opt/kokoro/bin/python
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN mkdir -p /app/data /app/models && chown -R node:node /app /opt/pnpm
USER node

FROM runtime AS studio
COPY --from=studio-build --chown=node:node /app/apps/studio/.next /app/apps/studio/.next
EXPOSE 3000
CMD ["pnpm","--filter","@framepilot/studio","exec","next","start","--hostname","0.0.0.0"]

FROM runtime AS worker
USER root
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
ENV REMOTION_BROWSER_EXECUTABLE=/usr/bin/chromium
USER node
CMD ["node","--import","tsx","src/index.ts"]
WORKDIR /app/apps/worker
