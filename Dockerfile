# Run anywhere Docker runs: Fly.io, Railway, a VPS, Kubernetes...
#   docker build -t avix . && docker run -p 80:3000 avix
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY server.js ./
COPY public ./public
RUN npm install --omit=dev
# AVIX has zero npm dependencies — the install above is a no-op safety net.
EXPOSE 3000
CMD ["node", "server.js"]
