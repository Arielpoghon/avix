# Security notes (M-Pesa / Daraja)

- The credentials bundled in `server.js` are Safaricom's **public sandbox test
  credentials** (till 174379 and the public sandbox passkey) — safe to commit.
- Before going live, move production credentials to environment variables
  (`MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_PASSKEY`,
  `MPESA_SHORTCODE`, `MPESA_ENV=live`). **Never commit production keys.**
- The M-Pesa callback endpoint is idempotent and only settles a pending
  deposit that Daraja itself initiated — a repeated or replayed callback
  cannot double-credit a wallet.
- Deposit amounts from the callback are taken from Safaricom's callback
  metadata, not from the client, so a tampered amount cannot inflate a wallet.
- Wallets are stored in `data/wallets.json` (gitignored) — on shared hosting,
  mount it on a persistent disk.
