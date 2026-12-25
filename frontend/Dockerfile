FROM node:22-slim
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_STATS_ID
ENV VITE_STATS_ID=$VITE_STATS_ID
RUN npm run build
ENV API_URL=http://api:8000
USER node
EXPOSE 8080
CMD ["node", "node_modules/vite/bin/vite.js", "preview", "--host", "0.0.0.0", "--port", "8080"]
