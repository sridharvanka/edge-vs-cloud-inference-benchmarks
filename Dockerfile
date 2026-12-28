FROM mirror.gcr.io/library/node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN chown node:node /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
RUN node --test test/public-errors.test.cjs && npm audit --audit-level=high && npm run build && node test/runtime-smoke.cjs
ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
CMD ["npm", "start", "--", "--hostname", "0.0.0.0", "--port", "8080"]
