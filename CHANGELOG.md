# Changelog

## v1.1.0 — 2026-12-04
- Real M-Pesa STK push flow: the wallet is credited by Safaricom's payment-confirmation
  callback (M-Pesa receipt shown); no simulated auto-confirm.
- Callback URL auto-detected from the serving host — works behind proxies, zero config.
- Friendly error when the host can't receive Safaricom callbacks (local/port URLs).
- WITHDRAW button in the top bar; withdrawals get a reference and
  processing → sent states; production pays via Daraja B2C.
- Free deployment guides: Koyeb, Hugging Face Spaces (Dockerfile.hf), Render
  (quota resets monthly), VPS. CI syntax checks on every push.
- Static demo clearly labeled — its deposit is simulated, never "credited".

## v1.0.0 — 2026-12-04
- Provably-fair crash game (pool mode, 5% commission), live SSE rounds, bots,
  26 provably-fair verification, M-Pesa Daraja sandbox deposits, withdrawals.
