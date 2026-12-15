FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund
COPY tsconfig*.json ./
COPY src ./src
COPY server ./server
USER node
CMD ["node","--import","tsx","server/index.ts"]
