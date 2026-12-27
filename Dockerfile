FROM mirror.gcr.io/library/node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN node --test test/public-errors.test.cjs && npm audit --audit-level=high && npm run build
ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["npm", "start", "--", "--hostname", "0.0.0.0", "--port", "8080"]
