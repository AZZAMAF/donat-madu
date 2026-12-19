# Satu image berisi server Express dan website hasil build. Website dan API ada di satu alamat.
# Build:  docker build -t madu-donut .
# Lihat DEPLOY.md untuk cara menjalankannya bersama PostgreSQL.

# 1. Build website. VITE_API_URL kosong artinya website memanggil API di alamat yang sama.
FROM node:22-alpine AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
ENV VITE_API_URL=
RUN npm run build

# 2. Server, hanya dependency production.
FROM node:22-alpine
WORKDIR /app/server
ENV NODE_ENV=production
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY server/ ./
COPY --from=client /app/client/dist /app/client/dist
ENV CLIENT_DIST=../client/dist
ENV PORT=3001
EXPOSE 3001
# Server tidak berjalan sebagai root.
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://localhost:3001/api/health || exit 1
# Database disiapkan dulu (aman diulang setiap deploy), baru server dinyalakan.
CMD ["sh", "-c", "node migrate.js && node server.js"]
