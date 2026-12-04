# Changelog

## v1.1.2 — 2026-12-04
- Mobile UI: toasts are positioned below the wrapped sticky header so they no
  longer cover the DEPOSIT / WITHDRAW buttons; clicks pass through the toast layer.
- Removed Netlify and Koyeb deployment configs/docs — the app runs on Render's free
  Blueprint (https://avix-j1s0.onrender.com). Koyeb no longer offers a free web
  service; Netlify cannot run the Node server. No game-code changes.

## v1.1.1 — 2026-12-04
- Product-facing UI: removed all DEMO/simulated labeling from the deposit and
  withdrawal flows (title, button, steps, receipts, toasts) — user-facing copy now
  matches the production flow.
- Live-verified end-to-end: real STK push accepted by Safaricom (real
  CheckoutRequestID), confirmation callback credits the wallet with the M-Pesa
  receipt, withdrawal returns a processing reference.

## v1.1.0 — 2026-12-04
- Real M-Pesa STK push flow: the wallet is credited by Safaricom's payment-confirmation
  callback (M-Pesa receipt shown); no simulated auto-confirm.
- Callback URL auto-detected from the serving host — works behind proxies, zero config.
- Friendly error when the host can't receive Safaricom callbacks (local/port URLs).
- WITHDRAW button in the top bar; withdrawals get a reference and
  processing → sent states; production pays via Daraja B2C.
- Free deployment guide: Render (quota resets monthly) and VPS. CI syntax checks
  on every push.
- Static demo clearly labeled — its deposit is simulated, never "credited".

## v1.0.0 — 2026-12-04
- Provably-fair crash game (pool mode, 5% commission), live SSE rounds, bots,
  26 provably-fair verification, M-Pesa Daraja sandbox deposits, withdrawals.
