# Putting AVIX on the public internet

AVIX is a zero-dependency Node.js server. It is currently deployed on Render at
**https://avix-j1s0.onrender.com**. Everything needed (`render.yaml`, `package.json`,
`Dockerfile`) is already in this repo.

The app **auto-detects its public URL and sends it to Safaricom as the M-Pesa callback** —
deposits confirm through the real Daraja flow with the M-Pesa receipt, zero configuration.

| Host | Card? | Free? | Notes |
| --- | --- | --- | --- |
| **Render** (current) | no | 750 h/month | Free Blueprint in this repo; quota **resets on the 1st of each month**. Sleeps after ~15 min idle. |
| **VPS** | yes | ~USD 3–5/mo | Full control, never sleeps — use this if you need 24/7 uptime. |
| Hugging Face Spaces | no | paid plan now | Creating a Docker Space requires PRO/Team as of 2026. |

The old Koyeb and Netlify guides have been removed: Koyeb no longer offers a free web
service, and Netlify cannot run this server (it is static + short-lived functions only).

## Option 1 — Render (current deployment)

1. **Put the code on GitHub**: create a repo named `avix`, upload the *contents* of this
   folder (server.js, package.json, render.yaml, Dockerfile, public/, etc.), commit.
2. **Deploy on Render**: **New + → Blueprint** → select the `avix` repo → **Apply**.
   Render reads `render.yaml` and creates the `avix` web service with the free plan.
   `render.yaml` already declares:
   ```yaml
   services:
     - type: web
       name: avix
       runtime: node
       plan: free
       buildCommand: npm install
       startCommand: npm start
       healthCheckPath: /api/state
   ```
3. **Environment**: in Render's **Environment** tab, paste your Daraja keys if needed.
   The callback URL is auto-detected from the serving host, so
   `https://avix-j1s0.onrender.com/api/mpesa/callback` is sent to Safaricom automatically.
   Set `MPESA_CALLBACK_URL` only if you need a fixed URL (Daraja rejects local/port URLs).
4. **Code changes**: push to `main`; if the Blueprint is set to **Manual sync**, click
   **Manual sync → Apply** to apply any `render.yaml` changes.

Free-tier notes:

- The instance sleeps after ~15 min idle; the first load after sleep takes ~30–60 s.
- Wallets are written to `data/wallets.json` on the instance's local disk, so they
  **reset on each redeploy** (no persistent disk). Fine for sandbox testing; use a
  VPS with a persistent volume if you need balances to survive deploys.
- Quota is 750 instance-hours/month and **resets on the 1st**. If you hit the cap, the
  service returns at the start of the next month.

## Option 2 — any VPS (for 24/7 uptime; ~USD 3–5/month)

1. Get an Ubuntu VPS (Hetzner, DigitalOcean, Vultr, Contabo, or a local Kenyan host).
2. Upload and run:
   ```bash
   scp AVIX.zip root@YOUR_SERVER:/opt/
   ssh root@YOUR_SERVER
   apt update && apt install -y unzip nodejs
   cd /opt && unzip AVIX.zip && cd AVIX
   PORT=80 setsid nohup bash start.sh &     # start.sh restarts the server if it crashes
   ```
3. Open `http://YOUR_SERVER_IP` — that is already a working public instance.
4. Recommended — a real domain with automatic HTTPS via Caddy:
   ```bash
   apt install -y caddy
   echo "avix.yourdomain.co.ke { reverse_proxy localhost:3000 }" > /etc/caddy/Caddyfile
   systemctl reload caddy                     # TLS certificate is issued automatically
   ```
   Then set `MPESA_CALLBACK_URL=https://avix.yourdomain.co.ke/api/mpesa/callback`.

## Environment variables

| Variable | Example / default | Notes |
| --- | --- | --- |
| `PORT` | `3000` | the platform usually injects this |
| `AVIX_MODE` | `pool` | `pool` = 5% risk-free commission · `fixed` = industry model |
| `MPESA_ENV` | `sandbox` | switch to `live` with production keys |
| `MPESA_CONSUMER_KEY` | (bundled sandbox key) | set your own on a public server |
| `MPESA_CONSUMER_SECRET` | (bundled sandbox secret) | set via env, not code, in production |
| `MPESA_PASSKEY` | (bundled sandbox passkey) | Lipa na M-Pesa Online passkey |
| `MPESA_SHORTCODE` | `174379` | your paybill / till |
| `MPESA_CALLBACK_URL` | *(auto-detected)* | built automatically from the host serving the app — override only if you need a fixed URL |
| `AVIX_AUTO_CONFIRM` | `0` | `1` = sandbox demo auto-confirm after 6 s; default requires Safaricom's real callback. Live mode always uses the real callback. |

## M-Pesa: what works at each stage

- **Sandbox keys (now):** Safaricom accepts the STK push for real (`ResponseCode: 0`,
  real `CheckoutRequestID`), and the wallet is credited by Safaricom's
  **payment-confirmation callback**, M-Pesa receipt included. No handset PIN prompt
  appears — that is a Daraja sandbox limitation, not an app bug.
- **Production:** submit the Daraja go-live form, swap in live credentials, set
  `MPESA_ENV=live` and point `MPESA_CALLBACK_URL` at your public server. Deposits then
  confirm on handset PIN entry through the real callback endpoint (already implemented,
  idempotent, reads the M-Pesa receipt from the callback metadata).
- **Withdrawals:** request the B2C (Business to Customer) API and wire it to the
  withdrawal queue — the wallet ledger is already in place.

## Testing on your own laptop / phone

```bash
unzip AVIX.zip && cd AVIX && node server.js
```
- Laptop: open `http://localhost:3000`
- Phone on the same WiFi: open `http://<laptop-LAN-IP>:3000`
  (find the IP with `ip addr | grep inet`)
- Note: Safaricom rejects `localhost`/port callback URLs, so a STK push started from a
  local page is rejected. Use the public Render URL (or a tunnel) to test a real push.
