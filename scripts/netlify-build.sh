#!/usr/bin/env bash
# Netlify build step — generates public/_redirects from the AVIX_SERVER_URL
# environment variable (Netlify UI: Site configuration → Environment variables).
#
# Set AVIX_SERVER_URL to your game-server URL (e.g. https://avix-abc123.koyeb.app)
# and Netlify proxies every /api/* call and the /events live stream to it, so your
# Netlify domain serves the full real app. The server itself must be deployed on a
# host that runs Node 24/7 — Koyeb is free and takes ~5 minutes (DEPLOY.md, Option 3).
#
# Without AVIX_SERVER_URL this build serves the UI only, with no server behind it —
# deposits and live rounds will not work in that mode.
set -e
cd "$(dirname "$0")/.."

if [ -z "$AVIX_SERVER_URL" ]; then
  cat > public/_redirects <<'EOF'
# AVIX_SERVER_URL is not set — no game server behind this Netlify site.
# Set it to your Koyeb URL in Site configuration → Environment variables, then redeploy.
/*  /index.html  200
EOF
  echo "netlify-build: AVIX_SERVER_URL not set — static-only build (no deposits, no live rounds)"
  exit 0
fi

URL="$AVIX_SERVER_URL"
case "$URL" in
  http://*|https://*) ;;
  *) URL="https://$URL" ;;
esac
URL="${URL%/}"

cat > public/_redirects <<EOF
/api/*  $URL/api/:splat  200!
/events  $URL/events  200!
EOF
echo "netlify-build: proxying /api and /events → $URL"
