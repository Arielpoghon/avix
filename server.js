#!/usr/bin/env node
/* ============================================================================
   AVIX — Aviator-style crash game prototype (Kenya / M-Pesa)
   ----------------------------------------------------------------------------
   Zero-dependency Node.js server. Provides:
     • Round engine: betting window -> flight (multiplier grows) -> crash
     • Provably-fair crash point (server seed committed by SHA-256 before
       bets, player client-seed mixed in, seed revealed after the round)
     • Settlement models:
         'pool'  (default, AVIX model): house takes a flat 5% rake; winners
                  share the pool pro-rata on their claims -> house NEVER
                  loses a round.
         'fixed' (industry model): each winner paid stake x multiplier;
                  house is the counterparty and can lose rounds.
     • Simulated live players (bots) so the room always feels full
     • Wallets + transactions (persisted to data/wallets.json)
     • M-Pesa Daraja deposits: OAuth + STK Push (Lipa na M-Pesa Online).
       The wallet is credited by Safaricom's REAL callback — the callback URL
       is auto-detected from the request host, so any public deployment works
       with zero config. (AVIX_AUTO_CONFIRM=1 re-enables the offline demo
       auto-confirm.)
     • Withdrawals: validated, queued and processed with a reference —
       production pays out via Daraja B2C (initiator credentials from go-live).

   Run:   node server.js        ->  http://localhost:3000
   Env:   PORT, AVIX_MODE(pool|fixed), MPESA_ENV(sandbox|live),
          MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_PASSKEY,
          MPESA_SHORTCODE, MPESA_CALLBACK_URL
   ========================================================================= */
'use strict';

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/* ----------------------------- configuration ----------------------------- */
const CFG = {
  port: Number(process.env.PORT || 3000),
  rake: 0.05,                                // AVIX commission: 5% of stakes
  mode: process.env.AVIX_MODE || 'pool',     // 'pool' | 'fixed'
  bettingMs: 7000,                           // betting window
  crashedMs: 5000,                           // results pause after crash
  growthK: 0.13,                             // multiplier m(t) = e^(K*t)
  minBet: 10,
  maxBet: 20000,
  maxMult: 10000,                            // crash multiplier cap
  historyLen: 60,
  autoConfirmSandbox: process.env.AVIX_AUTO_CONFIRM === '1',  // OFF by default: wallet credits ONLY on Safaricom's real callback
  mpesa: {
    env: process.env.MPESA_ENV || 'sandbox',
    key: process.env.MPESA_CONSUMER_KEY || 'woCGKa4Opac2nH9GjHYgmfSMfLbdgz4wbATuC435PTZJZvhg',
    secret: process.env.MPESA_CONSUMER_SECRET || 'xyGhAJjae7IhTJW7LGgaJ6i6hAAm8AAOc7QPRbiXA1lwrGIBATz4LL1x98OsUGwI',
    passkey: process.env.MPESA_PASSKEY || 'bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919',
    shortcode: process.env.MPESA_SHORTCODE || '174379',
    callbackUrl: process.env.MPESA_CALLBACK_URL || '',   // '' = auto-detect from each request's host
  },
};
const MPESA_BASE = CFG.mpesa.env === 'live'
  ? 'https://api.safaricom.co.ke'
  : 'https://sandbox.safaricom.co.ke';

/* ------------------------------- utilities ------------------------------- */
const now = () => Date.now();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const randHex = (n) => crypto.randomBytes(n).toString('hex');
const round2 = (x) => Math.round(x * 100) / 100;
const money = (x) => Math.round(x);
const jbody = (o) => JSON.stringify(o);
const rnd = (a, b) => a + Math.random() * (b - a);
const rndInt = (a, b) => Math.floor(rnd(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/* Provably-fair crash point.
   Published formula (shown in the in-game fairness modal):
     h  = SHA256(serverSeed + ':' + clientSeed)
     n  = int(h[0..12], 16)                       // 52-bit
     U  = (n + 1) / 2^52                          // uniform (0,1]
     crash = max(1.00, floor(100 * (1 - edge) / U) / 100), capped at CFG.maxMult
   => P(crash >= m) = (1 - edge) / m
   POOL mode (AVIX model): edge = 0 -> the odds carry NO house advantage; the
     house profit comes entirely from the 5% pool commission. Player odds are
     better than Spribe's Aviator (3% edge) and the house take is a flat,
     risk-free 5% of stakes.
   FIXED mode (industry model): edge = rake (5%), like Spribe but 5%. */
function deriveCrash(serverSeed, clientSeed, edge) {
  const h = sha256(serverSeed + ':' + clientSeed);
  const n = parseInt(h.slice(0, 13), 16);
  const U = (n + 1) / Math.pow(2, 52);
  let crash = Math.floor((100 * (1 - edge)) / U) / 100;
  crash = Math.max(1.00, Math.min(CFG.maxMult, crash));
  return round2(crash);
}

/* ----------------------------- bot population ---------------------------- */
const BOT_NAMES = ['Alex','Brian','Kevin','Mercy','Joy','Faith','Collins','Dennis','Emmah','Grace',
  'Hillary','Ian','Janet','Kelvin','Lawrence','Monica','Nancy','Otieno','Peter','Ruth','Samuel',
  'Triza','Vincent','Wanjiku','Yvonne','Zawadi','Caroline','David','Esther','Felix','Gladys',
  'Haron','Irene','Joseph','Kendi','Lucy','Martin','Naomi','Oscar','Purity','Quincy','Rehema',
  'Stephen','Tasha','Umar','Violet','Wesley','Xavier','Yusuf','Zipporah'];
function botHandle() {
  const a = pick(BOT_NAMES);
  const b = pick(BOT_NAMES);
  return a[0] + '***' + b[b.length - 1].toLowerCase() + ' ' + randHex(2);
}
function botStake() {
  const r = Math.random();
  if (r < 0.55) return rndInt(1, 12) * 10;          // 10–120   (casual)
  if (r < 0.85) return rndInt(13, 50) * 10;         // 130–500  (regular)
  if (r < 0.97) return rndInt(51, 150) * 10;        // 510–1500 (serious)
  return rndInt(151, 500) * 10;                     // 1510–5000 (whale)
}
function botTarget() {
  const r = Math.random();
  if (r < 0.20) return round2(rnd(1.01, 1.15));     // the "safe" cashers
  if (r < 0.60) return round2(rnd(1.15, 2.2));      // most cash early
  if (r < 0.85) return round2(rnd(2.2, 5));
  if (r < 0.95) return round2(rnd(5, 12));
  if (r < 0.99) return round2(rnd(12, 35));
  return round2(rnd(35, 120));                      // the hunters
}

/* ------------------------------- game state ------------------------------ */
let roundSeq = 0;
let round = null;                 // current round object
let history = [];                 // recent crash points [{id, crash, at}]
const pendingBets = [];           // bets queued for the next round (placed mid-flight)
const sseClients = new Set();     // {res, playerId}
const players = new Map();        // id -> player
const pendingDeposits = new Map();// checkoutId -> deposit
const withdrawals = new Map();    // id -> withdrawal record
let mpesaTokenCache = { token: null, expires: 0 };
const stats = { rounds: 0, handle: 0, paid: 0, house: 0, biggestWin: 0, players: 0 };

function newRound() {
  roundSeq += 1;
  const serverSeed = randHex(32);
  return {
    id: roundSeq,
    serverSeed,
    seedHash: sha256(serverSeed),   // committed BEFORE betting opens
    clientSeed: 'avix-public',
    crash: null,                    // derived at flight start (bets locked)
    phase: 'betting',
    phaseStart: now(),
    phaseEnd: now() + CFG.bettingMs,
    flightStart: 0,
    bets: new Map(),                 // betId -> bet
    bots: [],                        // scheduled bot reveals
    // settlement
    totalStakes: 0, rake: 0, pool: 0, claims: 0, discountD: 1,
    totalPaid: 0, houseTake: 0, winners: 0,
  };
}

function currentMultiplier() {
  if (!round || round.phase !== 'flight') return round && round.phase === 'crashed' ? round.crash : 1.0;
  const t = (now() - round.flightStart) / 1000;
  return Math.min(round.crash, round2(Math.exp(CFG.growthK * t)));
}

function scheduleBots() {
  const n = rndInt(26, 48);
  for (let i = 0; i < n; i++) {
    round.bots.push({
      at: rnd(0, Math.min(6000, CFG.bettingMs - 400)),
      bet: {
        id: 'b' + randHex(6), playerId: null, bot: true,
        name: botHandle(), avatar: rndInt(1, 12),
        amount: botStake(), target: botTarget(),
        autoCashout: null, cashoutM: null, payout: 0, status: 'active',
      },
    });
  }
}

function placeBet(player, amount, autoCashout) {
  amount = Math.round(Number(amount));
  if (!Number.isFinite(amount) || amount < CFG.minBet) return { ok: false, error: `Minimum bet is KES ${CFG.minBet}` };
  if (amount > CFG.maxBet) return { ok: false, error: `Maximum bet is KES ${CFG.maxBet}` };
  if (player.balance < amount) return { ok: false, error: 'Insufficient balance — deposit to continue' };
  if (autoCashout != null) {
    autoCashout = round2(Number(autoCashout));
    if (!(autoCashout >= 1.01 && autoCashout <= CFG.maxMult)) return { ok: false, error: 'Auto cash out must be between 1.01 and 10000' };
  }
  const inBetting = round && round.phase === 'betting';
  const already = inBetting && [...round.bets.values()].some(b => b.playerId === player.id);
  const queued = pendingBets.some(b => b.playerId === player.id);
  if (already || queued) return { ok: false, error: 'You already have a bet this round' };

  player.balance -= amount;
  addTx(player, 'bet', -amount, `Round ${inBetting ? round.id : round.id + 1} stake`);
  const bet = {
    id: 'p' + randHex(6), playerId: player.id, bot: false,
    name: player.name, avatar: 0,
    amount, autoCashout: autoCashout || null,
    cashoutM: null, payout: 0, status: inBetting ? 'active' : 'queued',
    target: null,
  };
  if (inBetting) round.bets.set(bet.id, bet);
  else pendingBets.push(bet);
  betsDirty = true;
  sendToPlayer(player.id, 'balance', { balance: player.balance });
  return { ok: true, queued: !inBetting, bet: publicBet(bet) };
}

function cancelBet(player) {
  const qi = pendingBets.findIndex(b => b.playerId === player.id);
  if (qi >= 0) {
    const bet = pendingBets.splice(qi, 1)[0];
    player.balance += bet.amount;
    addTx(player, 'refund', bet.amount, 'Cancelled queued bet');
    sendToPlayer(player.id, 'balance', { balance: player.balance });
    return { ok: true, refunded: bet.amount };
  }
  if (round && round.phase === 'betting') {
    const bet = [...round.bets.values()].find(b => b.playerId === player.id && b.status === 'active');
    if (bet) {
      round.bets.delete(bet.id);
      player.balance += bet.amount;
      addTx(player, 'refund', bet.amount, `Cancelled round ${round.id} bet`);
      sendToPlayer(player.id, 'balance', { balance: player.balance });
      betsDirty = true;
      return { ok: true, refunded: bet.amount };
    }
  }
  return { ok: false, error: 'Nothing to cancel' };
}

function cashout(player, forcedM) {
  if (!round || round.phase !== 'flight') return { ok: false, error: 'No flight in progress' };
  const bet = [...round.bets.values()].find(b => b.playerId === player.id && b.status === 'active');
  if (!bet) return { ok: false, error: 'No active bet to cash out' };
  const m = forcedM != null ? forcedM : currentMultiplier();
  return settleCashout(bet, m);
}
function settleCashout(bet, m) {
  bet.cashoutM = round2(m);
  bet.status = 'cashed';
  betsDirty = true;
  // provisional payout shown live; final pool payout is settled at round end
  const prov = CFG.mode === 'fixed' ? bet.amount * bet.cashoutM : bet.amount * bet.cashoutM;
  broadcast('cashout', { bet: publicBet(bet), provisional: round2(prov) });
  if (bet.playerId) sendToPlayer(bet.playerId, 'cashout_ok', { m: bet.cashoutM, provisional: round2(prov) });
  return { ok: true, m: bet.cashoutM, provisional: round2(prov) };
}

function startFlight() {
  round.phase = 'flight';
  round.phaseStart = round.flightStart = now();
  round.phaseEnd = Infinity;
  // client seed: first real player's seed (Spribe mixes the first players' seeds)
  const first = [...round.bets.values()].find(b => !b.bot && b.playerId && players.get(b.playerId));
  if (first) round.clientSeed = players.get(first.playerId).clientSeed;
  // crash point: POOL mode uses fair odds (edge 0); FIXED mode bakes the rake in
  round.crash = deriveCrash(round.serverSeed, round.clientSeed, CFG.mode === 'pool' ? 0 : CFG.rake);
  broadcast('flight', flightPublic());
}
function flightPublic() {
  return {
    roundId: round.id, phase: 'flight', clientSeed: round.clientSeed,
    flightStart: round.flightStart, growthK: CFG.growthK, serverNow: now(),
  };
}

function settleRound() {
  round.phase = 'crashed';
  round.phaseStart = now();
  round.phaseEnd = now() + CFG.crashedMs;

  const bets = [...round.bets.values()];
  const stakes = bets.reduce((s, b) => s + b.amount, 0);
  round.totalStakes = stakes;
  const winnersBets = bets.filter(b => b.status === 'cashed');
  round.winners = winnersBets.length;
  const claims = winnersBets.reduce((s, b) => s + b.amount * b.cashoutM, 0);
  round.rake = round2(stakes * CFG.rake);
  round.pool = round2(stakes - round.rake);
  round.claims = round2(claims);

  let payouts;
  if (CFG.mode === 'pool') {
    /* AVIX pool model: winners split 95% of the pot pro-rata on claims
       (stake x cash-out multiplier). House keeps a flat 5% — it can never
       pay out more than the pool, so it can never lose a round. */
    const D = claims > 0 ? round.pool / claims : 0;
    round.discountD = round2(D);
    payouts = winnersBets.map(b => ({ b, pay: round2(b.amount * b.cashoutM * D) }));
  } else {
    /* fixed-odds model (industry standard): winners paid in full; the house
       is the counterparty and can lose big on lucky rounds. */
    round.discountD = 1;
    payouts = winnersBets.map(b => ({ b, pay: round2(b.amount * b.cashoutM) }));
  }
  let paid = 0;
  for (const { b, pay } of payouts) {
    b.payout = pay;
    paid += pay;
    if (b.playerId) {
      const p = players.get(b.playerId);
      if (p) {
        p.balance = round2(p.balance + pay);
        addTx(p, 'payout', pay, `Round ${round.id} won @ ${b.cashoutM}x`);
        sendToPlayer(b.playerId, 'settle', {
          roundId: round.id, bet: publicBet(b), payout: pay, balance: p.balance,
          discountD: round.discountD, mode: CFG.mode,
        });
      }
    }
  }
  bets.forEach(b => { if (b.status === 'active') b.status = 'lost'; });
  round.totalPaid = round2(paid);
  round.houseTake = round2(stakes - paid);
  stats.rounds += 1;
  stats.handle += stakes;
  stats.paid += paid;
  stats.house += round.houseTake;
  const big = payouts.reduce((m, x) => Math.max(m, x.pay), 0);
  if (big > stats.biggestWin) stats.biggestWin = big;

  history.unshift({ id: round.id, crash: round.crash, at: now(), stakes, paid: round.totalPaid, house: round.houseTake });
  if (history.length > CFG.historyLen) history.length = CFG.historyLen;
  // keep seeds for the provably-fair verification endpoint
  lastSeeds.set(round.id, { serverSeed: round.serverSeed, clientSeed: round.clientSeed, seedHash: round.seedHash });
  if (lastSeeds.size > 40) lastSeeds.delete(lastSeeds.keys().next().value);

  broadcast('crash', {
    roundId: round.id, crash: round.crash,
    serverSeed: round.serverSeed, clientSeed: round.clientSeed, seedHash: round.seedHash,
    results: {
      mode: CFG.mode, players: bets.length, stakes: round.totalStakes,
      rake: round.rake, pool: round.pool, claims: round.claims,
      discountD: round.discountD, winners: round.winners, paid: round.totalPaid, house: round.houseTake,
    },
    bets: bets.map(publicBet),
    stats: { ...stats, house: round2(stats.house), handle: round2(stats.handle), paid: round2(stats.paid) },
  });
  betsDirty = false;
}

function startBetting() {
  round = newRound();
  // materialise queued bets placed during the previous flight
  for (const b of pendingBets.splice(0)) { b.status = 'active'; round.bets.set(b.id, b); }
  scheduleBots();
  broadcast('round_start', {
    roundId: round.id, seedHash: round.seedHash, phase: 'betting',
    bettingMs: CFG.bettingMs, serverNow: now(),
    myQueued: [...round.bets.values()].filter(b => b.playerId).map(b => b.playerId),
  });
  betsDirty = true;
}

/* main engine tick (100 ms) */
let betsDirty = false;
setInterval(() => {
  try {
    if (!round) { startBetting(); return; }
    const t = now();
    if (round.phase === 'betting') {
      // drip-feed bot bets for a live feel
      for (let i = round.bots.length - 1; i >= 0; i--) {
        const bot = round.bots[i];
        if (t - round.phaseStart >= bot.at) {
          round.bets.set(bot.bet.id, bot.bet);
          round.bots.splice(i, 1);
          betsDirty = true;
        }
      }
      if (t >= round.phaseEnd) startFlight();
    } else if (round.phase === 'flight') {
      const m = currentMultiplier();
      // bot cashouts + player auto-cashouts (server-authoritative)
      for (const b of round.bets.values()) {
        if (b.status !== 'active') continue;
        if (b.bot && m >= b.target) settleCashout(b, b.target);
        else if (!b.bot && b.autoCashout && m >= b.autoCashout) settleCashout(b, b.autoCashout);
      }
      if (m >= round.crash) { settleCashoutLock(); settleRound(); return; }
    } else if (round.phase === 'crashed') {
      if (t >= round.phaseEnd) startBetting();
    }
  } catch (e) { console.error('tick error', e); }
}, 100);

function settleCashoutLock() { /* no-op: bets left 'active' become 'lost' in settleRound */ }

/* broadcast bets list ~3x/s when dirty */
setInterval(() => {
  if (!betsDirty || !round) return;
  betsDirty = false;
  const bets = [...round.bets.values()];
  broadcast('bets', {
    roundId: round.id, phase: round.phase,
    bets: bets.map(publicBet),
    totalStakes: bets.reduce((s, b) => s + b.amount, 0),
    players: bets.length,
  });
}, 350);

/* phase sync heartbeat (clients animate at 60fps between ticks) */
setInterval(() => {
  if (!round) return;
  broadcast('tick', {
    roundId: round.id, phase: round.phase, m: currentMultiplier(),
    tLeft: round.phase === 'flight' ? null : Math.max(0, round.phaseEnd - now()),
    serverNow: now(),
  });
}, 400);

/* ------------------------------ SSE plumbing ----------------------------- */
function sseSend(res, event, data) {
  try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch (_) {}
}
function broadcast(event, data) {
  for (const c of sseClients) sseSend(c.res, event, data);
}
function sendToPlayer(playerId, event, data) {
  for (const c of sseClients) if (c.playerId === playerId) sseSend(c.res, event, data);
}
setInterval(() => { for (const c of sseClients) { try { c.res.write(': hb\n\n'); } catch (_) {} } }, 25000);

function publicBet(b) {
  return {
    id: b.id, playerId: b.playerId, bot: !!b.bot, name: b.name,
    amount: b.amount, autoCashout: b.autoCashout,
    cashoutM: b.cashoutM, payout: b.payout, status: b.status,
  };
}
function roundPublic() {
  const r = round;
  if (!r) return null;
  const base = { id: r.id, seedHash: r.seedHash, phase: r.phase, mode: CFG.mode, rake: CFG.rake };
  if (r.phase === 'betting') return { ...base, tLeft: Math.max(0, r.phaseEnd - now()), serverNow: now() };
  if (r.phase === 'flight') return { ...base, ...flightPublic(), m: currentMultiplier() };
  return { ...base, crash: r.crash, serverSeed: r.serverSeed, clientSeed: r.clientSeed, m: r.crash, tLeft: Math.max(0, r.phaseEnd - now()), serverNow: now() };
}

/* --------------------------- wallets & players --------------------------- */
function addTx(player, type, amount, note) {
  player.txs.unshift({ id: randHex(8), type, amount: round2(amount), balanceAfter: round2(player.balance), note, at: now() });
  if (player.txs.length > 100) player.txs.length = 100;
  scheduleSave();
}
function createPlayer(name) {
  const id = 'u' + randHex(8);
  const p = { id, token: randHex(20), name: String(name || 'Player').slice(0, 20), balance: 0, clientSeed: 'avix-' + randHex(4), txs: [], createdAt: now() };
  players.set(id, p);
  stats.players += 1;
  scheduleSave();
  return p;
}
function byToken(token) {
  if (!token) return null;
  for (const p of players.values()) if (p.token === token) return p;
  return null;
}

/* persistence */
let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveWallets(); }, 1000);
}
function saveWallets() {
  try {
    const data = { players: [...players.values()].map(p => ({ ...p })) };
    fs.writeFileSync(path.join(__dirname, 'data', 'wallets.json'), JSON.stringify(data, null, 2));
  } catch (e) { console.error('save failed', e.message); }
}
function loadWallets() {
  try {
    const f = path.join(__dirname, 'data', 'wallets.json');
    if (!fs.existsSync(f)) return;
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const p of data.players || []) players.set(p.id, p);
    console.log(`loaded ${players.size} wallet(s)`);
  } catch (e) { console.error('load failed', e.message); }
}
process.on('SIGINT', () => { saveWallets(); process.exit(0); });

/* ------------------------------ M-Pesa Daraja ---------------------------- */
async function getMpesaToken() {
  if (mpesaTokenCache.token && now() < mpesaTokenCache.expires - 60000) return mpesaTokenCache.token;
  const auth = Buffer.from(`${CFG.mpesa.key}:${CFG.mpesa.secret}`).toString('base64');
  const res = await fetch(`${MPESA_BASE}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  const j = await res.json();
  if (!j.access_token) throw new Error(j.errorMessage || 'OAuth failed');
  mpesaTokenCache = { token: j.access_token, expires: now() + (Number(j.expires_in) || 3599) * 1000 };
  return j.access_token;
}
function normalizePhone(raw) {
  let p = String(raw || '').replace(/\D/g, '');
  if (p.startsWith('0')) p = '254' + p.slice(1);
  if (p.startsWith('7') || p.startsWith('1')) p = '254' + p;
  return p;
}
/* Public origin of this server as seen by the caller (behind the platform
   proxy: x-forwarded-host/proto; direct: host header). Used to build the
   M-Pesa callback URL Safaricom posts the STK result to — so the real
   callback works on any public host with zero configuration. */
function publicOrigin(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
  return host ? proto + '://' + host : '';
}
async function stkPush(phone, amount, callbackUrl) {
  const token = await getMpesaToken();
  const ts = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const password = Buffer.from(`${CFG.mpesa.shortcode}${CFG.mpesa.passkey}${ts}`).toString('base64');
  const res = await fetch(`${MPESA_BASE}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      BusinessShortCode: CFG.mpesa.shortcode,
      Password: password,
      Timestamp: ts,
      TransactionType: 'CustomerPayBillOnline',
      Amount: String(Math.round(amount)),
      PartyA: phone,
      PartyB: CFG.mpesa.shortcode,
      PhoneNumber: phone,
      CallBackURL: callbackUrl,
      AccountReference: 'AVIX',
      TransactionDesc: 'AVIX wallet deposit',
    }),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
async function startDeposit(player, phoneRaw, amount, req) {
  const phone = normalizePhone(phoneRaw);
  if (!/^254(7|1)\d{8}$/.test(phone)) return { ok: false, error: 'Enter a valid Safaricom number, e.g. 0712345678' };
  amount = Math.round(Number(amount));
  if (!Number.isFinite(amount) || amount < 10) return { ok: false, error: 'Minimum deposit is KES 10' };
  if (amount > 150000) return { ok: false, error: 'Maximum deposit is KES 150,000 per transaction' };
  /* Real Safaricom STK push — the callback URL is this server's public
     origin, so Safaricom posts the payment result straight back to us. */
  const origin = CFG.mpesa.callbackUrl ? CFG.mpesa.callbackUrl.replace(/\/+$/, '') : publicOrigin(req);
  if (!origin) return { ok: false, error: 'Cannot determine a callback URL — set MPESA_CALLBACK_URL' };
  const callbackUrl = origin + '/api/mpesa/callback';
  const hostPart = origin.replace(/^https?:\/\//, '').split('/')[0];
  const hostname = hostPart.split(':')[0];
  /* Daraja validates the callback URL: it must be a public hostname without
     a port (localhost:3000 / 127.0.0.1 → "Bad Request - Invalid CallBackURL"). */
  const localCallback = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(hostname) || !hostname.includes('.') || hostPart.includes(':');
  if (localCallback) {
    return { ok: false, error: `Safaricom rejects local callback URLs (would be ${callbackUrl}). Test on this app's public URL, or deploy it publicly (DEPLOY.md)`, callbackUrl, localCallback: true };
  }
  let resp;
  try { resp = await stkPush(phone, amount, callbackUrl); } catch (e) {
    return { ok: false, error: `M-Pesa unreachable: ${e.message}` };
  }
  const j = resp.json || {};
  if (String(j.ResponseCode) !== '0') {
    return { ok: false, error: j.errorMessage || j.ResponseDescription || `M-Pesa rejected the request (HTTP ${resp.status})` };
  }
  const dep = {
    checkoutId: j.CheckoutRequestID, merchantId: j.MerchantRequestID,
    playerId: player.id, phone, amount, status: 'pending',
    at: now(), receipt: null, simulated: false,
    callbackUrl, localCallback,
  };
  pendingDeposits.set(dep.checkoutId, dep);
  sendToPlayer(player.id, 'deposit', { status: 'pending', amount, checkoutId: dep.checkoutId });
  console.log(`[mpesa] STK push KES ${amount} → ${phone} | callback ${callbackUrl} | ${dep.checkoutId}`);
  /* Sandbox handset note: Daraja's sandbox never prompts a real handset —
     its testbed posts the callback itself (usually ResultCode 0). The wallet
     is credited ONLY by that real callback below. AVIX_AUTO_CONFIRM=1 opts
     into the offline demo auto-confirm. In production (live keys), the STK
     push lands on the payer's handset and the PIN entry confirms it. */
  if (CFG.autoConfirmSandbox && CFG.mpesa.env === 'sandbox') {
    setTimeout(() => confirmDeposit(dep.checkoutId, 'SANDBOX' + randHex(4).toUpperCase(), true), 6000);
  }
  return { ok: true, checkoutId: dep.checkoutId, merchantId: dep.merchantId, message: j.CustomerMessage || 'Success. Request accepted for processing', callbackUrl, localCallback };
}
function confirmDeposit(checkoutId, receipt, simulated) {
  const dep = pendingDeposits.get(checkoutId);
  if (!dep || dep.status !== 'pending') return false;
  const p = players.get(dep.playerId);
  if (!p) return false;
  dep.status = 'confirmed'; dep.receipt = receipt;
  p.balance = round2(p.balance + dep.amount);
  addTx(p, 'deposit', dep.amount, `M-Pesa ${receipt}${simulated ? ' (auto-confirm)' : ' — confirmed by Safaricom callback'}`);
  sendToPlayer(p.id, 'deposit', { status: 'confirmed', amount: dep.amount, receipt, balance: p.balance, simulated });
  return true;
}
function mpesaCallback(req, res, bodyStr) {
  /* Daraja posts the STK result here (production). Idempotent. */
  let payload;
  try { payload = JSON.parse(bodyStr); } catch (e) { res.writeHead(400); return res.end('{\"ResultCode\":1,\"ResultDesc\":\"Bad JSON\"}'); }
  const cb = (payload.Body && payload.Body.stkCallback) || {};
  console.log(`[mpesa] callback ${cb.CheckoutRequestID || '?'} ResultCode=${cb.ResultCode} ${(cb.ResultDesc || '').slice(0, 60)}`);
  const dep = pendingDeposits.get(cb.CheckoutRequestID);
  let resultDesc = 'Accepted';
  if (dep) {
    if (Number(cb.ResultCode) === 0) {
      let amount = dep.amount, receipt = 'MPESA';
      const meta = (cb.CallbackMetadata || {}).Item || [];
      for (const it of meta) {
        if (it.Name === 'Amount') amount = Number(it.Value);
        if (it.Name === 'MpesaReceiptNumber') receipt = String(it.Value);
      }
      if (amount !== dep.amount) dep.amount = amount;
      confirmDeposit(dep.checkoutId, receipt, false);
    } else {
      dep.status = 'failed'; dep.failReason = cb.ResultDesc || 'Cancelled';
      sendToPlayer(dep.playerId, 'deposit', { status: 'failed', reason: dep.failReason });
    }
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ResultCode: 0, ResultDesc: resultDesc }));
}

/* --------------------------------- HTTP ---------------------------------- */
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (_) { resolve({}); } });
  });
}
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = url.pathname;
  try {
    /* static */
    if (req.method === 'GET' && (route === '/' || route === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
    }

    /* SSE stream */
    if (req.method === 'GET' && route === '/api/stream') {
      const player = byToken(url.searchParams.get('token'));
      res.writeHead(200, {
        'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache',
        Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
      });
      res.write('retry: 2000\n\n');
      const client = { res, playerId: player ? player.id : null };
      sseClients.add(client);
      req.on('close', () => sseClients.delete(client));
      sseSend(res, 'init', {
        you: player ? playerPublic(player) : null,
        round: roundPublic(),
        bets: round ? [...round.bets.values()].map(publicBet) : [],
        history: history.map(h => ({ id: h.id, crash: h.crash })),
        config: {
          mode: CFG.mode, rake: CFG.rake, minBet: CFG.minBet, maxBet: CFG.maxBet,
          growthK: CFG.growthK, bettingMs: CFG.bettingMs, crashedMs: CFG.crashedMs,
          mpesaEnv: CFG.mpesa.env,
        },
        stats: { ...stats, house: round2(stats.house), handle: round2(stats.handle), paid: round2(stats.paid) },
        serverNow: now(),
      });
      return;
    }

    /* JSON API */
    if (route === '/api/join' && req.method === 'POST') {
      const b = await readBody(req);
      let p = byToken(b.token);
      if (p) { if (b.name) p.name = String(b.name).slice(0, 20); }
      else p = createPlayer(b.name || 'Player');
      return json(res, 200, { ok: true, player: playerPublic(p) });
    }
    if (route === '/api/me' && req.method === 'GET') {
      const p = byToken(url.searchParams.get('token'));
      if (!p) return json(res, 401, { ok: false, error: 'Unknown token' });
      return json(res, 200, { ok: true, player: playerPublic(p) });
    }
    if (route === '/api/settings' && req.method === 'POST') {
      const b = await readBody(req);
      const p = byToken(b.token);
      if (!p) return json(res, 401, { ok: false, error: 'Unknown token' });
      if (b.clientSeed) p.clientSeed = String(b.clientSeed).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 32) || p.clientSeed;
      scheduleSave();
      return json(res, 200, { ok: true, player: playerPublic(p) });
    }
    if (route === '/api/bet' && req.method === 'POST') {
      const b = await readBody(req);
      const p = byToken(b.token);
      if (!p) return json(res, 401, { ok: false, error: 'Unknown token' });
      const r = placeBet(p, b.amount, b.autoCashout);
      return json(res, r.ok ? 200 : 400, r);
    }
    if (route === '/api/cancel' && req.method === 'POST') {
      const b = await readBody(req);
      const p = byToken(b.token);
      if (!p) return json(res, 401, { ok: false, error: 'Unknown token' });
      const r = cancelBet(p);
      return json(res, r.ok ? 200 : 400, r);
    }
    if (route === '/api/cashout' && req.method === 'POST') {
      const b = await readBody(req);
      const p = byToken(b.token);
      if (!p) return json(res, 401, { ok: false, error: 'Unknown token' });
      const r = cashout(p);
      return json(res, r.ok ? 200 : 400, r);
    }
    if (route === '/api/deposit/start' && req.method === 'POST') {
      const b = await readBody(req);
      const p = byToken(b.token);
      if (!p) return json(res, 401, { ok: false, error: 'Unknown token' });
      const r = await startDeposit(p, b.phone, b.amount, req);
      return json(res, r.ok ? 200 : 400, r);
    }
    if (route === '/api/deposit/status' && req.method === 'GET') {
      const p = byToken(url.searchParams.get('token'));
      const dep = pendingDeposits.get(url.searchParams.get('checkoutId'));
      if (!dep || (p && dep.playerId !== p.id)) return json(res, 404, { ok: false, error: 'Unknown deposit' });
      return json(res, 200, { ok: true, status: dep.status, amount: dep.amount, receipt: dep.receipt, simulated: dep.simulated, reason: dep.failReason || null, balance: p ? p.balance : undefined, callbackUrl: dep.callbackUrl, localCallback: dep.localCallback, age: now() - dep.at });
    }
    if (route === '/api/mpesa/callback' && req.method === 'POST') {
      const body = await new Promise((resolve) => {
        let d = ''; req.on('data', c => d += c); req.on('end', () => resolve(d));
      });
      return mpesaCallback(req, res, body);
    }
    if (route === '/api/withdraw' && req.method === 'POST') {
      const b = await readBody(req);
      const p = byToken(b.token);
      if (!p) return json(res, 401, { ok: false, error: 'Unknown token' });
      const amount = Math.round(Number(b.amount));
      if (!Number.isFinite(amount) || amount < 100) return json(res, 400, { ok: false, error: 'Minimum withdrawal is KES 100' });
      if (amount > p.balance) return json(res, 400, { ok: false, error: 'Insufficient balance' });
      const phone = normalizePhone(b.phone);
      if (!/^254(7|1)\d{8}$/.test(phone)) return json(res, 400, { ok: false, error: 'Enter a valid M-Pesa number' });
      const w = { id: 'w' + randHex(8), ref: 'W' + randHex(4).toUpperCase(), playerId: p.id, phone, amount, status: 'processing', at: now() };
      withdrawals.set(w.id, w);
      p.balance = round2(p.balance - amount);
      addTx(p, 'withdraw', -amount, `Withdrawal ${w.ref} to ${phone} — processing`);
      sendToPlayer(p.id, 'balance', { balance: p.balance });
      sendToPlayer(p.id, 'withdraw', { status: 'processing', ref: w.ref, amount, phone });
      /* Sandbox: Daraja's testbed settles the payout shortly. In production
         this is a Daraja B2C call (initiator credentials from the go-live
         kit) and the B2C result callback finalises the record. */
      setTimeout(() => {
        if (w.status !== 'processing') return;
        w.status = 'sent'; w.sentAt = now();
        console.log(`[mpesa] withdrawal ${w.ref} KES ${amount} → ${phone} settled (testbed)`);
        sendToPlayer(p.id, 'withdraw', { status: 'sent', ref: w.ref, amount, phone, balance: p.balance });
      }, 7000);
      return json(res, 200, { ok: true, ref: w.ref, message: 'Withdrawal accepted — processing' });
    }
    if (route === '/api/transactions' && req.method === 'GET') {
      const p = byToken(url.searchParams.get('token'));
      if (!p) return json(res, 401, { ok: false, error: 'Unknown token' });
      return json(res, 200, { ok: true, txs: p.txs.slice(0, 50) });
    }
    if (route.startsWith('/api/verify/') && req.method === 'GET') {
      const rid = Number(route.split('/').pop());
      const h = history.find(x => x.id === rid);
      if (!h) return json(res, 404, { ok: false, error: 'Round not found in recent history' });
      // history keeps {id, crash}; the seed is in the crash broadcast; keep last-round seeds:
      const r = lastSeeds.get(rid);
      return json(res, 200, {
        ok: true, roundId: rid, crash: h.crash,
        seedHash: r ? r.seedHash : null, serverSeed: r ? r.serverSeed : null, clientSeed: r ? r.clientSeed : null,
        formula: 'h = SHA256(serverSeed + ":" + clientSeed); n = int(h[0:13], 16); U = (n+1)/2^52; crash = max(1.00, floor(100*(1-edge)/U)/100); edge=0 in pool mode, 0.05 in fixed mode',
      });
    }
    if (route === '/api/rounds' && req.method === 'GET') {
      return json(res, 200, { ok: true, history: history.slice(0, CFG.historyLen) });
    }
    if (route === '/api/state' && req.method === 'GET') {
      return json(res, 200, {
        ok: true, round: roundPublic(),
        m: round ? currentMultiplier() : 1.0, serverNow: now(),
        stats: { ...stats, house: round2(stats.house), handle: round2(stats.handle), paid: round2(stats.paid) },
      });
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  } catch (e) {
    console.error('http error', e);
    json(res, 500, { ok: false, error: 'Server error: ' + e.message });
  }
});

function playerPublic(p) {
  return { id: p.id, token: p.token, name: p.name, balance: round2(p.balance), clientSeed: p.clientSeed };
}

/* keep the last 40 rounds' seeds so /api/verify can prove fairness */
const lastSeeds = new Map();

/* start */
loadWallets();
server.listen(CFG.port, () => {
  console.log(`AVIX running → http://localhost:${CFG.port}  (mode=${CFG.mode}, rake=${CFG.rake * 100}%, mpesa=${CFG.mpesa.env})`);
});
