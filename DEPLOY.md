# Putting AVIX on the public internet

This sandbox cannot hand out a public URL (no inbound internet access), but AVIX is a
zero-dependency Node.js server — it runs anywhere in about five minutes. Pick one:

| Host | Card? | Free? | Notes |
| --- | --- | --- | --- |
| **Koyeb** | no | free instance | GitHub deploy, no card — **easiest free option** |
| **Hugging Face Spaces** | no | free Docker Space | `Dockerfile.hf` included (port 7860) |
| **Render** | no | 750 h/month | quota **resets on the 1st of each month** — if you hit the cap, it returns next month |
| **VPS** | yes | ~USD 3–5/mo | full control, never sleeps |

Whichever you pick, the app **auto-detects its public URL and sends it to Safaricom as
the M-Pesa callback** — deposits confirm for real with the M-Pesa receipt, zero config.

## Option 1 — any VPS (recommended; ~USD 3–5/month)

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
4. Optional but recommended — a real domain with automatic HTTPS via Caddy:
   ```bash
   apt install -y caddy
   echo "avix.yourdomain.co.ke { reverse_proxy localhost:3000 }" > /etc/caddy/Caddyfile
   systemctl reload caddy                     # TLS certificate is issued automatically
   ```

## Option 2 — Render free tier (no credit card, public URL in ~5 minutes)

Everything needed (`render.yaml`, `package.json`, `Dockerfile`) is already in this folder.

1. **Put the code on GitHub** (no terminal needed — drag and drop):
   - Log in at [github.com](https://github.com) → click **New repository** → name it `avix` → **Create**.
   - On the empty-repo page click **"uploading an existing file"**.
   - Drag the **contents of the AVIX folder** (server.js, package.json, render.yaml, Dockerfile,
    public/, etc.) into the browser — not the folder itself — then **Commit changes**.
2. **Deploy on Render** (free plan, no card):
   - Go to [render.com](https://render.com) → **Sign in with GitHub**.
   - Dashboard → **New +** → **Blueprint** → select the `avix` repo → **Apply**.
   - Render reads `render.yaml`, builds, and gives you a public URL like
     `https://avix.onrender.com` — live in about 3 minutes.
3. In the Render dashboard (**Environment**) paste your Daraja keys. The M-Pesa
   callback URL is **auto-detected** from your deployment host, so
   `https://avix.onrender.com/api/mpesa/callback` is sent to Safaricom
   automatically — set `MPESA_CALLBACK_URL` only if you want to override it.

Free-tier notes: the app sleeps after ~15 min idle (first load then takes ~30–60 s), and
wallets reset on each redeploy (no persistent disk) — both fine for sandbox testing.
Railway / Fly.io / any Docker host also work out of the box (a `Dockerfile` is included).
Render's free tier is **750 instance-hours per month and resets on the 1st** — if you
exhausted this month's quota, it comes back at the start of next month (or use Koyeb / HF
Spaces below in the meantime).

## Option 3 — Koyeb (free, no credit card, ~5 minutes)

1. Go to [koyeb.com](https://www.koyeb.com) → **Sign up with GitHub**.
2. **Create App** → **GitHub** → pick the `avix` repo.
3. Build is auto-detected (Node); Koyeb injects `PORT` and exposes it with a public
   HTTPS route — the app reads `PORT` already, so nothing to configure.
4. **Deploy.** You get `https://<your-app>.koyeb.app` — deposits confirm there for real
   (the callback URL is auto-detected from that host).
5. Optional — in **Environment**, set your own Daraja keys instead of the bundled ones.

## Option 4 — Hugging Face Spaces (free Docker, no credit card)

1. Go to [huggingface.co](https://huggingface.co) → sign up → **New Space** → name it
   `avix`, **SDK: Docker**, visibility: Public.
2. Upload the repo files (**Files** → **Add file** → *Upload files*): `server.js`,
   `package.json`, `public/`, and `Dockerfile.hf` **renamed to `Dockerfile`**
   (it sets the port HF expects, 7860).
3. The Space builds itself and serves `https://<your-username>-avix.hf.space`.
4. Note: free Spaces sleep after ~48 h without traffic — the next visit wakes it
   (the first load then takes ~30–60 s). Fine for testing.

## Option 5 — Netlify (you already have it — as your domain in front of Koyeb)

Netlify hosts static sites and serverless functions only — it **cannot run the game
server itself** (rounds run 24/7 over a long-lived SSE connection). Two ways to use it:

- **Your Netlify domain + Koyeb behind it (recommended):**
  1. Deploy the server on Koyeb first (Option 3) — takes ~5 minutes.
  2. On Netlify: **Site configuration → Environment variables** → add
     `AVIX_SERVER_URL` = your Koyeb URL (e.g. `https://avix-abc123.koyeb.app`).
     No file editing needed — the build script (`scripts/netlify-build.sh`) writes
     the proxy redirects from that variable.
  3. Deploy this repo to Netlify (build command and publish directory come from
     `netlify.toml`: `bash scripts/netlify-build.sh`, publish `public`).
  4. Your users open your Netlify domain; the UI and every `/api/*` call and the live
     events stream are proxied to the server. The M-Pesa callback URL is auto-detected
     from your public host, so deposits confirm with the M-Pesa receipt.
- **Netlify alone (no `AVIX_SERVER_URL` set):** serves the UI with no server behind
  it — `server.js` cannot run on Netlify (static hosting + short serverless functions
  only). A whole-repo deploy on Netlify never runs the server; deposits and live
  rounds will not work in that mode.
- **Netlify alone (static only):** publish the `docs/` folder — the in-browser build
  runs the game client-side with no server. No M-Pesa API calls are made from the page
  (they can only be initiated by a server, never by a static page).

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
| `MPESA_CALLBACK_URL` | *(auto-detected)* | built automatically from the host serving the app — override only if you need a fixed URL (Daraja rejects local/port URLs) |
| `AVIX_AUTO_CONFIRM` | `0` | `1` = offline-demo auto-confirm after 6 s. Default: only Safaricom's real callback credits the wallet |

## M-Pesa: what works at each stage

- **Sandbox keys (now):** Safaricom's sandbox accepts the STK push for real
  (`ResponseCode: 0`, real `CheckoutRequestID`), and the wallet is credited by
  Safaricom's **real payment-confirmation callback**, M-Pesa receipt included.
  No handset PIN prompt appears — that is a Daraja sandbox limitation, not an app bug:
  the testbed answers the push itself. Ideal for customer demos.
- **Production:** submit the Daraja go-live form, swap in live credentials, set
  `MPESA_ENV=live` and point `MPESA_CALLBACK_URL` at your public server. Deposits then
  confirm on handset PIN entry through the real callback endpoint (already implemented,
  idempotent, reads the M-Pesa receipt from the callback metadata).
- **Withdrawals:** request the B2C (Business to Customer) API and wire it to the
  withdrawal queue — the wallet ledger is already in place.

## Testing on your own laptop / phone (no server needed)

```bash
unzip AVIX.zip && cd AVIX && node server.js
```
- Laptop: open `http://localhost:3000`
- Phone on the same WiFi: open `http://<laptop-LAN-IP>:3000`
  (find the IP with `ip addr | grep inet`)
