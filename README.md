# AVIX ✈️ — Aviator-style crash game prototype (Kenya / M-Pesa)

A fully functional prototype of an Aviator-style "crash" betting game, built to demo:
provably-fair round outcomes, a 5% pool business model, live multiplayer feel, and
real **M-Pesa Daraja sandbox** deposits (STK push) into an in-game wallet.

> **▶ Live demo (public URL): https://arielpoghon.github.io/avix/** — the full game
> running 100% in your browser with play money and a clearly-labeled **simulated**
> M-Pesa deposit flow (nothing is sent to Safaricom on that static page).
> For real multiplayer rounds + real Safaricom Daraja STK pushes, run the server
> below (two commands, zero dependencies) or deploy it free in ~5 minutes —
> Koyeb or Hugging Face Spaces (no credit card) / Render (see DEPLOY.md).

> **Prototype status.** No real money moves: deposits run against Safaricom's Daraja
> **sandbox** (till 174379). The full production code path (real callback endpoint,
> B2C withdrawals) is already wired — see *Going live* below.

---

## Quick start

```bash
cd AVIX
node server.js          # zero npm dependencies — plain Node.js 18+
# open http://localhost:3000
```

- Round loop: **7s betting window → flight → crash → 5s results → repeat**.
- The room is always alive: 26–48 simulated players ("bots") bet and cash out
  every round, so the demo feels like a busy casino even with one visitor.
- Open the site in two browser tabs to see both real-player bets and the live
  bet list side by side.

### Demo script (2 minutes, for a customer walk-through)

1. **Join** — pick a pilot name.
2. **Deposit** — tap `+ DEPOSIT`, enter any Safaricom number + amount, tap
   `SEND STK PUSH`. This is a **real Daraja call**: Safaricom returns a real
   `CheckoutRequestID`, and the wallet is credited by Safaricom's own payment
   confirmation callback, receipt included. Nothing is simulated: if the
   callback cannot reach the server, the deposit simply shows "waiting".
   The callback URL is auto-detected from the host serving the app — run it
   on any public URL (one-click `render.yaml`) and it works with zero config.
   *Sandbox note: Daraja's testbed never prompts a real handset — it answers
   the push itself. The handset PIN prompt appears once you go live.*
3. **Withdraw** — 🧾 History → enter phone + amount → withdrawal is accepted
   with a reference (e.g. `WA4585F02`), processed and confirmed in-app;
   production pays out via Daraja B2C.
3. **Bet** — set a stake (min KES 10), optionally set **Auto cash out** (e.g. 2.00×),
   tap `PLACE BET` (Space bar works too).
4. **Cash out** — during the flight the green button shows your live payout;
   tap it before the plane flies away.
5. **Pool settlement** — after each round, winners split **95% of the pot**
   pro-rata on their claims; AVIX keeps a flat **5%**. Open **🔒 Provably fair**
   to see the committed seed hash, the revealed seed, and the in-page
   recomputation that reproduces the crash point.

## Configuration (environment variables)

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `AVIX_MODE` | `pool` | `pool` = 5% commission model (house can never lose a round) · `fixed` = industry fixed-odds (house is counterparty) |
| `MPESA_ENV` | `sandbox` | `sandbox` or `live` |
| `MPESA_CONSUMER_KEY` / `MPESA_CONSUMER_SECRET` | bundled sandbox keys | Daraja app credentials |
| `MPESA_PASSKEY` | bundled sandbox passkey | Lipa na M-Pesa Online passkey |
| `MPESA_SHORTCODE` | `174379` | Paybill / till number |
| `MPESA_CALLBACK_URL` | *(auto)* | Auto-detected from the host serving the app; set only for a fixed URL (Daraja rejects local/port URLs) |
| `AVIX_AUTO_CONFIRM` | `0` | `1` = offline-demo auto-confirm after 6 s. Default: only Safaricom's real callback credits the wallet |

## Settlement math (the AVIX pool model)

- Crash point, provably fair: `h = SHA256(serverSeed:clientSeed)`,
  `U = int(h[0..13],16)/2^52`, `crash = max(1.00, floor(100/U)/100)`
  → `P(crash ≥ m) = 1/m` — **zero house edge in the odds**.
- All stakes form a pot. House rake = **5%**. Winners split the other **95%**
  pro-rata on `stake × cash-out multiplier`.
- A player who cashes at 2.00× gets ~`2.00 × 0.95 = 1.90×` — a transparent 5%
  commission, like a betting exchange. Expected return for *any* strategy: 95%.
- The house can never pay out more than the pot → **no losing round, ever**.
  (Spribe's Aviator instead bakes a 3% edge into the odds and the operator
  carries the payout risk.)

Switch `AVIX_MODE=fixed` to run the industry model: odds edge 5%, winners paid
in full, house is the counterparty (higher variance, needs float).

## API summary

| Endpoint | Method | What it does |
| --- | --- | --- |
| `/api/join` | POST | create/restore player (name + token) |
| `/api/stream` | GET (SSE) | live game events (rounds, bets, cashouts, settlements, deposits) |
| `/api/bet` · `/api/cancel` · `/api/cashout` | POST | play |
| `/api/deposit/start` | POST | M-Pesa STK push (Daraja OAuth → Lipa na M-Pesa Online) |
| `/api/mpesa/callback` | POST | **real** Daraja result callback (idempotent) — used in production |
| `/api/withdraw` | POST | queues a withdrawal (B2C in production) |
| `/api/verify/:roundId` | GET | revealed seed + formula for independent verification |
| `/api/rounds` · `/api/state` · `/api/me` · `/api/transactions` | GET | introspection |

## Going live (production) checklist

1. **Daraja production app**: submit the go-live form on developer.safaricom.co.ke
   after testing; swap in the **live** consumer key/secret/passkey and your
   shortcode. Set `MPESA_ENV=live`.
2. **Public HTTPS callback**: deploy (any VPS / cloud; `node server.js` is enough —
   put it behind Nginx + TLS or a platform URL) and set `MPESA_CALLBACK_URL` to
   `https://yourdomain.co.ke/api/mpesa/callback`. Deposits then confirm on handset
   PIN entry — the sandbox auto-confirm is bypassed automatically (`MPESA_ENV=live`).
3. **Withdrawals**: apply for **B2C** (Business to Customer) API access and wire
   the withdraw queue to it.
4. **Licensing (Kenya)**: a BCLB (Betting Control and Licensing Board) bookmaker
   licence is required to accept real stakes — budget licence fees, county
   approvals, and current betting-tax obligations (get a gaming lawyer; taxes on
   stakes/winnings change frequently).
5. **Hardening**: persistent DB (Postgres) for wallets/txs, rate limits, session
   auth, KYC/AML checks, 18+ age gate & responsible-gaming limits, monitoring.
6. **Ops**: reconciliation job against Daraja transaction status API, daily
   payout reports, M-Pesashortcode statement matching.

## Repository layout

```
AVIX/
├── server.js            # game engine + wallet + Daraja integration (zero deps)
├── public/index.html    # the whole UI — single self-contained file (server build)
├── docs/index.html      # static GitHub Pages build — same game, runs in-browser
├── package.json         # `npm start` for hosts (Koyeb / Render / Railway / Docker)
├── render.yaml          # one-click Render blueprint (free tier — resets monthly)
├── Dockerfile           # run anywhere Docker runs
├── Dockerfile.hf        # Hugging Face Spaces variant (port 7860)
├── start.sh             # keep-alive launcher (restarts the server if it crashes)
├── DEPLOY.md            # public deployment guide (Koyeb / HF Spaces / Render / VPS)
├── data/wallets.json    # wallet persistence (auto-created at runtime, gitignored)
└── README.md
```

**Disclaimer**: for demo/presentation use. Real-money operation requires licensing
and compliance. 18+, play responsibly.
