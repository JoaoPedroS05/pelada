FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DB_FILE=/dados/pelada.db
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
RUN mkdir -p /dados && chown -R node:node /dados /app
USER node
VOLUME /dados
EXPOSE 3000
CMD ["node", "src/server.js"]
