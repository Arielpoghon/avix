// Validates the Daraja credentials bundled in server.js against BOTH the
// sandbox and the production OAuth endpoints. Prints only pass/fail + HTTP
// status + token metadata — never the credentials themselves.
const fs = require('fs');
const src = fs.readFileSync('server.js', 'utf8');
const pick = (name) => {
  const m = src.match(new RegExp(name + `\\s*:\\s*process\\.env\\.[A-Z_]+\\s*\\|\\|\\s*'([^']+)'`));
  return m ? m[1] : null;
};
const key = pick('key'), secret = pick('secret'), passkey = pick('passkey'), shortcode = pick('shortcode');
const mask = (s) => s ? `${s.slice(0, 4)}…${s.slice(-2)} (len ${s.length})` : '(missing)';

async function tryOauth(label, base) {
  const auth = Buffer.from(`${key}:${secret}`).toString('base64');
  try {
    const res = await fetch(`${base}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(15000),
    });
    const j = await res.json().catch(() => ({}));
    if (j.access_token) {
      console.log(`${label}: VALID ✓  (HTTP ${res.status}, token issued, expires in ${j.expires_in}s)`);
      return true;
    }
    console.log(`${label}: REJECTED ✗  (HTTP ${res.status} — ${j.errorMessage || JSON.stringify(j).slice(0, 120)})`);
  } catch (e) {
    console.log(`${label}: UNREACHABLE ✗  (${e.message})`);
  }
  return false;
}

(async () => {
  console.log('Credentials read from server.js (masked):');
  console.log('  consumer key    :', mask(key));
  console.log('  consumer secret :', mask(secret));
  console.log('  passkey         :', mask(passkey), passkey === 'bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919' ? '← Safaricom PUBLIC sandbox passkey' : '');
  console.log('  shortcode       :', shortcode, shortcode === '174379' ? '← Safaricom public sandbox till' : '');
  console.log();
  const sb = await tryOauth('OAuth vs SANDBOX  (sandbox.safaricom.co.ke)', 'https://sandbox.safaricom.co.ke');
  const live = await tryOAuth_prod();
  console.log();
  console.log(sb && !live
    ? 'VERDICT: these are SANDBOX credentials — valid for sandbox testing. Sandbox never prompts a handset PIN; that only happens with production (go-live) credentials.'
    : sb && live
      ? 'VERDICT: credentials are valid on PRODUCTION too — real-money mode is possible (set MPESA_ENV=live + production passkey/shortcode; requires an approved go-live app).'
      : 'VERDICT: credentials failed — check the Daraja portal (developer.safaricom.co.ke).');
})();
async function tryOAuth_prod() { return tryOauth('OAuth vs PRODUCTION (api.safaricom.co.ke)', 'https://api.safaricom.co.ke'); }
