// BlokVolt API — Cloudflare Pages "advanced mode" worker (copied to dist/_worker.js by build.py).
// Only /api/* reaches it (dist/_routes.json); everything else is served as static files.
// Binding: DB = D1 database "blokvolt" (schema: worker/schema.sql; the one-row table dk and the tables of the accounts
// and the newsletter are also created here on first use). Optional secret: ADMIN_KEY (set by the owner in Pages →
// Settings → Variables and Secrets; without it the /api/admin/* endpoints answer 404).
// Accounts ("Moj BlokVolt", /api/nalog/*) and the newsletter (Nedeljni pregled, /api/posta/*): see the section
// "accounts and the newsletter" below and docs/RUNBOOK.md 3.27. They need the secret RESEND_API_KEY to send mail;
// optional: the secret RESEND_WEBHOOK_SECRET (bounces and spam complaints from Resend), the variables MAIL_FROM,
// MAIL_REPLY_TO, SITE, PREGLED_DAILY_CAP (newsletter mails a day, see "sending the issues"), and MAIL_MODE=log for
// local tests only.

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };
const STATUSES = new Set(['ok', 'problem', 'broken', 'missing']);
// drivers' short answers on the map card (map.js: WHY, FACTS): field -> allowed values
const FACT_VALUES = { why: new Set(['busy', 'broken', 'app', 'cable', 'closed', 'short']), cab: new Set(['att', 'own']),
  park: new Set(['free', 'paid']), oh: new Set(['24', 'lim']) };
// 'api': a request for data beyond the open set (/za-programere/, RUNBOOK 3.40)
// 'b2b': a data request from blokvolt.com /data-for-business/ (G10); posted cross-origin as text/plain, CORS below
const KINDS = new Set(['firma', 'mreza', 'ispravka', 'stanica', 'pomoc', 'pretraga', 'api', 'b2b']);
// "Dodaj punjač": a charger a driver adds on the map (table novi, RUNBOOK 3.11d). Serbia only; every one waits for moderation.
const NOVI_K = new Set(['dc', 'ac', 'uticnica', 'nz']);                 // DC / AC (Type 2) / ordinary socket / do not know
const NOVI_PL = new Set(['type2', 'ccs2', 'chademo', 'tesla', 'schuko']);
const NOVI_ACC = new Set(['svi', 'gosti', 'nz']), NOVI_FEE = new Set(['besplatno', 'placa', 'nz']);
const SRB = { s: 41.85, n: 46.2, w: 18.8, e: 23.05 };   // pretraga: „Niste našli šta tražite?“ on /pretraga/
const MAX_IMG = 950 * 1024, MAX_TH = 90 * 1024;
// photos from everyone together: new ones a day and waiting ones at a time (each up to ~1 MB in D1, 500 MB a database)
const PH_ALL_DAY = 40, PH_PENDING_MAX = 150;
async function photoRoom(env) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM photos WHERE status = 'pending'`).first();
  return !(r && r.n >= PH_PENDING_MAX) && (await allow(env, 'ph:all', PH_ALL_DAY));
}
const LINKY = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|rs|net|org|info|me|io)\b)/i;
const CONTACTY = /([^\s@]+@[^\s@]+\.[^\s@]+|(\+?\d[\d\s\/.-]{7,}\d))/;   // no nested \S+ around @: linear time on long input
// dates and times are not phone numbers: "28.09.2026", "28. 9. 2026.", "28/09", "2026-09-28", "15.30", "15h30"
const DATEY = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\s?\d{1,2}[./]?(\s?\d{4}\.?|\s?\d{2}\b)?|\d{1,2}[:.h]\d{2}\b)/g;
const contacty = t => CONTACTY.test(String(t).replace(DATEY, ' '));
const RUDE = /\b(jebem|jebo|jebi|pi[čc]k|kurac|kurc|govno|sranje|peder|kreten|idiot|debil|stoka|fuck|shit)/i;

const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { ...JSON_HEADERS, 'cache-control': 'no-store', ...extra } });
const bad = (msg, status = 400) => json({ ok: false, error: msg }, status);
const now = () => Math.floor(Date.now() / 1000);
const today = () => new Date().toISOString().slice(0, 10);
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function rid() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
}

// A short daily fingerprint of the visitor's IP address, for rate limits and moderation. It is an HMAC with a random
// key that lives in D1 for one day (UTC) and is then overwritten by a new one: a plain hash of the address could be
// reversed by trying every IPv4 address, while an old fingerprint without its key cannot. Cached per isolate.
let DAYKEY = null;
async function dayKey(env) {
  const d = today();
  if (DAYKEY && DAYKEY.day === d) return DAYKEY.key;
  let row = null;
  try {
    row = await env.DB.prepare('SELECT day, k FROM dk WHERE id = 1').first();
  } catch (e) {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS dk (id INTEGER PRIMARY KEY CHECK (id = 1), day TEXT NOT NULL, k TEXT NOT NULL)').run();
  }
  if (!row || row.day < d) {
    const fresh = rid() + rid();
    if (!row) await env.DB.prepare('INSERT OR IGNORE INTO dk (id, day, k) VALUES (1, ?1, ?2)').bind(d, fresh).run();
    else await env.DB.prepare('UPDATE dk SET day = ?1, k = ?2 WHERE id = 1 AND day = ?3').bind(d, fresh, row.day).run();
    row = await env.DB.prepare('SELECT day, k FROM dk WHERE id = 1').first();   // another request may have won the race
  }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(row.k), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  DAYKEY = { day: row.day, key };
  return key;
}

// an IPv6 address counts as its /64 (what one subscriber or one server gets), so rotating addresses inside the block
// does not reset the daily limits; IPv4 stays the whole address
function ipBucket(ip) {
  ip = String(ip || '0').trim();
  if (!ip.includes(':')) return ip;
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1);          // ::ffff:1.2.3.4
  const [head, tail] = ip.split('::');
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const full = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return full.slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(':') + '::/64';
}

async function ipHash(request, env) {
  const ip = ipBucket(request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '0');
  const sig = await crypto.subtle.sign('HMAC', await dayKey(env), new TextEncoder().encode(ip));
  return [...new Uint8Array(sig)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}

// true while the key is under `max` uses today
async function allow(env, key, max) {
  const row = await env.DB.prepare(
    'INSERT INTO rl (k, day, n) VALUES (?1, ?2, 1) ON CONFLICT (k, day) DO UPDATE SET n = n + 1 RETURNING n'
  ).bind(key, today()).first();
  if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM rl WHERE day < ?1').bind(today()).run();
  return !row || row.n <= max;
}

function sameOrigin(request) {
  const o = request.headers.get('origin');
  if (!o) return true; // some browsers omit Origin on same-origin POST
  try {
    const h = new URL(o).hostname;
    return h === 'www.blokvolt.rs' || h === 'blokvolt.rs' || h === 'blokvolt.pages.dev' || h.endsWith('.blokvolt.pages.dev') || h === 'localhost' || h === '127.0.0.1';
  } catch (e) { return false; }
}

// station ids that exist on the map (the static map files: open data + the networks' own lists), cached per isolate for 10 minutes
let STATIONS = null, STATIONS_AT = 0;
// a charger added by drivers (vz-<n>) is a station once it is approved: looked up in D1, not in the static files
async function noviOk(env, st) {
  const m = /^vz-(\d{1,9})$/.exec(st);
  if (!m) return false;
  try {
    const r = await env.DB.prepare(`SELECT 1 AS x FROM novi WHERE id = ?1 AND status = 'ok'`).bind(Number(m[1])).first();
    return !!r;
  } catch (e) { return false; }
}
async function stationIds(env, request) {
  if (STATIONS && Date.now() - STATIONS_AT < 600000) return STATIONS;
  try {
    const [a, m] = await Promise.all(['/assets/map/punjaci.json', '/assets/map/mreze.json'].map(u =>
      env.ASSETS.fetch(new Request(new URL(u, request.url))).then(r => r.json()).catch(() => ({}))));
    STATIONS = new Set((a.stations || []).map(s => s.id).concat((m.add || []).map(s => s.id)));
    STATIONS_AT = Date.now();
  } catch (e) { STATIONS = STATIONS || new Set(); }
  return STATIONS;
}

// ---------------------------------------------------------------- summaries
async function summaryAll(env) {
  const rows = await env.DB.prepare(
    `SELECT st, ROUND(AVG(r), 1) AS avg, COUNT(r) AS nr, COUNT(*) AS n, MAX(at) AS last
       FROM checkins WHERE cs != 'hidden' GROUP BY st`
  ).all();
  const lastS = await env.DB.prepare(
    `SELECT st, s, at FROM (SELECT st, s, at, ROW_NUMBER() OVER (PARTITION BY st ORDER BY at DESC) AS rn
       FROM checkins WHERE cs != 'hidden') WHERE rn = 1`
  ).all();
  const photos = await env.DB.prepare(`SELECT st, COUNT(*) AS n FROM photos WHERE status = 'ok' GROUP BY st`).all();
  const out = {};
  for (const r of rows.results) out[r.st] = { a: r.avg, nr: r.nr, n: r.n };
  for (const r of lastS.results) if (out[r.st]) { out[r.st].s = r.s; out[r.st].t = r.at; }
  for (const p of photos.results) (out[p.st] = out[p.st] || { a: null, nr: 0, n: 0 }).f = p.n;
  return out;
}

// the drivers' short answers (cable, parking, hours, what went wrong): one table, created on first use
let FACTS_OK = false;
async function ensureFacts(env) {
  if (FACTS_OK) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS facts (id INTEGER PRIMARY KEY AUTOINCREMENT, st TEXT NOT NULL, f TEXT NOT NULL, v TEXT NOT NULL,
      at INTEGER NOT NULL, ip TEXT, uid TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS facts_st ON facts (st, at)'),
  ]);
  FACTS_OK = true;
}
async function addFact(env, st, f, v, ip, uid) {
  await ensureFacts(env);
  await env.DB.prepare('INSERT INTO facts (st, f, v, at, ip, uid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(st, f, v, now(), ip, uid || null).run();
}
// answers of the last 60 days: distinct drivers (day fingerprints) per field and value
async function factsOf(env, st) {
  try {
    await ensureFacts(env);
    const r = await env.DB.prepare(`SELECT f, v, COUNT(DISTINCT ip) AS n, MAX(at) AS last FROM facts WHERE st = ?1 AND at > ?2 GROUP BY f, v`)
      .bind(st, now() - 60 * 86400).all();
    return r.results;
  } catch (e) { return []; }
}

async function summaryOne(env, st) {
  const agg = await env.DB.prepare(
    `SELECT ROUND(AVG(r), 1) AS avg, COUNT(r) AS nr, COUNT(*) AS n FROM checkins WHERE st = ?1 AND cs != 'hidden'`
  ).bind(st).first();
  const items = await env.DB.prepare(
    `SELECT id, s, r, CASE WHEN cs = 'ok' THEN c END AS c, CASE WHEN cs = 'ok' THEN n END AS n, at
       FROM checkins WHERE st = ?1 AND cs != 'hidden' ORDER BY at DESC LIMIT 30`
  ).bind(st).all();
  const photos = await env.DB.prepare(
    `SELECT id, cap, w, h, at FROM photos WHERE st = ?1 AND status = 'ok' ORDER BY at DESC LIMIT 24`
  ).bind(st).all();
  return { ok: true, st, avg: agg.avg, nr: agg.nr, n: agg.n, items: items.results, photos: photos.results, facts: await factsOf(env, st) };
}

// ---------------------------------------------------------------- handlers
async function postCheckin(request, env, st) {
  let b;
  try { b = await request.json(); } catch (e) { return bad('json'); }
  if (b.hp) return json({ ok: true, pending: false });               // honeypot: silently accept
  if (typeof b.t === 'number' && b.t < 2500) return bad('too fast', 429);
  const s = String(b.s || '');
  if (!STATUSES.has(s)) return bad('status');
  let r = b.r == null || b.r === '' ? null : Math.round(Number(b.r));
  if (r !== null && !(r >= 1 && r <= 5)) return bad('rating');
  const c = clean(b.c, 500) || null, n = clean(b.n, 40) || null;
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'ci:' + ip, 30)) || !(await allow(env, 'cs:' + ip + ':' + st, 3))) return bad('limit', 429);
  let cs = 'none';
  if (c) cs = (LINKY.test(c) || contacty(c) || RUDE.test(c) || (n && (LINKY.test(n) || RUDE.test(n)))) ? 'pending' : 'ok';
  // a signed-in driver's report is also listed in "Moj BlokVolt" (never required)
  const uid = await reporter(request, env);
  await env.DB.prepare(
    'INSERT INTO checkins (st, s, r, c, n, cs, at, lang, ip' + (uid ? ', uid' : '') + ') VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9' + (uid ? ', ?10' : '') + ')'
  ).bind(st, s, r, c, n, cs, now(), clean(b.lang, 5) || null, ip, ...(uid ? [uid] : [])).run();
  // what went wrong ("Radi, uz problem" / "Ne radi"): optional, one of FACT_VALUES.why
  const why = String(b.why || '');
  if ((s === 'problem' || s === 'broken') && FACT_VALUES.why.has(why)) await addFact(env, st, 'why', why, ip, uid);
  return json({ ok: true, pending: cs === 'pending' });
}

// one short answer from the map card: cable on the charger or bring your own, parking free or paid, open 0–24 or limited.
// One answer per field, station and driver a day; at most 60 answers a day per driver.
async function postFact(request, env, st) {
  let b;
  try { b = await request.json(); } catch (e) { return bad('json'); }
  if (b.hp) return json({ ok: true });                                // honeypot: silently accept
  if (typeof b.t === 'number' && b.t < 1500) return bad('too fast', 429);
  const f = String(b.f || ''), v = String(b.v || '');
  if (f === 'why' || !FACT_VALUES[f] || !FACT_VALUES[f].has(v)) return bad('value');
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'fa:' + ip, 60)) || !(await allow(env, 'fs:' + ip + ':' + st + ':' + f, 1))) return bad('limit', 429);
  await addFact(env, st, f, v, ip, await reporter(request, env));
  return json({ ok: true });
}

async function postPhoto(request, env, st) {
  let fd;
  try { fd = await request.formData(); } catch (e) { return bad('form'); }
  if (fd.get('hp')) return json({ ok: true, pending: true });
  const t = Number(fd.get('t') || 0);
  if (t && t < 2500) return bad('too fast', 429);
  const img = fd.get('foto'), th = fd.get('thumb');
  if (!img || typeof img === 'string') return bad('foto');
  const buf = new Uint8Array(await img.arrayBuffer());
  if (buf.length < 2000 || buf.length > MAX_IMG) return bad('size');
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp = buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45;
  if (!isJpeg && !isWebp) return bad('type');
  let thBuf = null;
  if (th && typeof th !== 'string') {
    thBuf = new Uint8Array(await th.arrayBuffer());
    if (thBuf.length > MAX_TH || !(thBuf[0] === 0xff && thBuf[1] === 0xd8)) thBuf = null;
  }
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'ph:' + ip, 6))) return bad('limit', 429);
  const pend = await env.DB.prepare(`SELECT COUNT(*) AS n FROM photos WHERE st = ?1 AND status = 'pending'`).bind(st).first();
  if (pend && pend.n >= 20) return bad('queue full', 429);
  if (!(await photoRoom(env))) return bad('queue full', 429);
  const w = Math.min(4000, Math.max(0, Math.round(Number(fd.get('w') || 0)))), h = Math.min(4000, Math.max(0, Math.round(Number(fd.get('h') || 0))));
  const uid = await reporter(request, env);
  await env.DB.prepare(
    'INSERT INTO photos (id, st, status, at, cap, w, h, mime, img, th, ip' + (uid ? ', uid' : '') + ') VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11' + (uid ? ', ?12' : '') + ')'
  ).bind(rid(), st, 'pending', now(), clean(fd.get('opis'), 140) || null, w || null, h || null,
    isJpeg ? 'image/jpeg' : 'image/webp', buf, thBuf, ip, ...(uid ? [uid] : [])).run();
  return json({ ok: true, pending: true });
}

async function getPhoto(env, id, thumb) {
  if (!/^[0-9a-f]{32}$/.test(id)) return new Response('not found', { status: 404 });
  const row = await env.DB.prepare('SELECT mime, img, th, status FROM photos WHERE id = ?1').bind(id).first();
  if (!row || row.status === 'no') return new Response('not found', { status: 404 });
  const data = thumb && row.th ? row.th : row.img;
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data);
  return new Response(bytes, {
    headers: {
      'content-type': thumb && row.th ? 'image/jpeg' : row.mime,
      // approved photos never change; pending ones are only reachable by their random id (moderation)
      'cache-control': row.status === 'ok' ? 'public, max-age=31536000, immutable' : 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

async function postReport(request, env) {
  let b;
  try { b = await request.json(); } catch (e) { return bad('json'); }
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'rp:' + ip, 20))) return bad('limit', 429);
  // one report per item and visitor per day: "three visitors" in the rules means three different fingerprints
  if ((b.t === 'c' && Number.isInteger(b.id)) || (b.t === 'f' && /^[0-9a-f]{32}$/.test(String(b.id)))) {
    if (!(await allow(env, 'rx:' + b.t + ':' + b.id + ':' + ip, 1))) return json({ ok: true });
  }
  if (b.t === 'c' && Number.isInteger(b.id)) {
    await env.DB.prepare(`UPDATE checkins SET rep = rep + 1, cs = CASE WHEN rep + 1 >= 3 AND cs = 'ok' THEN 'pending' ELSE cs END WHERE id = ?1`).bind(b.id).run();
  } else if (b.t === 'f' && /^[0-9a-f]{32}$/.test(String(b.id))) {
    await env.DB.prepare(`UPDATE photos SET rep = rep + 1, status = CASE WHEN rep + 1 >= 2 AND status = 'ok' THEN 'pending' ELSE status END WHERE id = ?1`).bind(b.id).run();
  } else return bad('what');
  return json({ ok: true });
}

async function postRequest(request, env) {
  let b;
  try { b = await request.json(); } catch (e) { return bad('json'); }
  if (b.hp) return json({ ok: true });
  if (b.kind === 'pomoc') return postHelpful(request, env, b);   // a vote may come a second after the page opens
  if (typeof b.t === 'number' && b.t < 3000) return bad('too fast', 429);
  const kind = String(b.kind || '');
  if (!KINDS.has(kind)) return bad('kind');
  const data = {};
  for (const [k, v] of Object.entries(b.data || {})) {
    if (Object.keys(data).length >= 30) break;
    data[clean(k, 40)] = typeof v === 'boolean' ? v : clean(v, 3000);
  }
  const msg = (data.poruka || '') + (data.ime || '');
  if (!msg.trim()) return bad('empty');
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'rq:' + ip, 6))) return bad('limit', 429);
  const email = clean(b.email || data.email, 120) || null;
  await env.DB.prepare('INSERT INTO requests (kind, slug, data, email, at, ip) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(kind, clean(b.slug, 80) || null, JSON.stringify(data), email, now(), ip).run();
  return json({ ok: true });
}

// "Da li vam je ovo pomoglo?" on the help pages: one row per vote (v: da | ne) and per optional note (v: komentar).
// Votes are stored with status 'vote' so they stay out of the moderation queue; notes are 'new' and show up there.
// Totals: GET /api/admin/pomoc (owner's key).
async function postHelpful(request, env, b) {
  const page = String(b.slug || '');
  if (!/^\/(en\/|ru\/)?pomoc\/[a-z0-9-]{0,80}\/?$/.test(page)) return bad('page');
  const v = String((b.data || {}).v || '');
  if (!['da', 'ne', 'komentar'].includes(v)) return bad('vote');
  const note = v === 'komentar' ? clean((b.data || {}).poruka, 1000) : '';
  if (v === 'komentar' && !note) return bad('empty');
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'pm:' + ip, 40))) return bad('limit', 429);
  await env.DB.prepare('INSERT INTO requests (kind, slug, data, email, at, status, ip) VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6)')
    .bind('pomoc', page, JSON.stringify(note ? { v, poruka: note } : { v }), now(), note ? 'new' : 'vote', ip).run();
  return json({ ok: true });
}

async function adminHelpful(env) {
  const votes = await env.DB.prepare(`SELECT slug, json_extract(data, '$.v') AS v, COUNT(*) AS n FROM requests
    WHERE kind = 'pomoc' AND status = 'vote' GROUP BY slug, v ORDER BY slug`).all();
  const notes = await env.DB.prepare(`SELECT id, slug, json_extract(data, '$.poruka') AS poruka, at FROM requests
    WHERE kind = 'pomoc' AND json_extract(data, '$.v') = 'komentar' ORDER BY at DESC LIMIT 100`).all();
  return json({ ok: true, votes: votes.results, notes: notes.results });
}

// ---------------------------------------------------------------- "Dodaj punjač" (RUNBOOK 3.11d)
// A driver adds a charger the map lacks: the point (moved onto the charger by hand), what kind it is, plugs, power,
// who may charge and whether it is paid, how to find it, an optional photo. Nothing is published before the moderator
// approves it (/admin/); then it is on the map as "Nije potvrđeno · dodao vozač" until a network's list, a check on the
// spot or recent drivers' reports confirm it. The driver confirms having seen the charger or the owner's own page —
// points copied from other maps and apps are not accepted (/pravila-objavljivanja/#novi-punjac).
let NOVI_READY = false;
async function ensureNovi(env) {
  if (NOVI_READY) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS novi (id INTEGER PRIMARY KEY AUTOINCREMENT, lat REAL NOT NULL, lon REAL NOT NULL,
      n TEXT, k TEXT NOT NULL, kw REAL, pl TEXT, acc TEXT NOT NULL, fee TEXT NOT NULL, c TEXT, nick TEXT, foto TEXT,
      status TEXT NOT NULL DEFAULT 'pending', at INTEGER NOT NULL, ok_at INTEGER, lang TEXT, ip TEXT, uid TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS novi_status ON novi (status, at)'),
  ]);
  NOVI_READY = true;
}

async function postNovi(request, env) {
  let fd;
  try { fd = await request.formData(); } catch (e) { return bad('form'); }
  if (fd.get('hp')) return json({ ok: true, pending: true });                        // honeypot: silently accept
  const t = Number(fd.get('t') || 0);
  if (t && t < 4000) return bad('too fast', 429);
  if (fd.get('ja') !== '1') return bad('confirm');
  const lat = Number(fd.get('lat')), lon = Number(fd.get('lon'));
  if (!isFinite(lat) || !isFinite(lon)) return bad('point');
  if (lat < SRB.s || lat > SRB.n || lon < SRB.w || lon > SRB.e) return bad('outside');
  const k = String(fd.get('k') || 'nz'), acc = String(fd.get('acc') || 'nz'), fee = String(fd.get('fee') || 'nz');
  if (!NOVI_K.has(k) || !NOVI_ACC.has(acc) || !NOVI_FEE.has(fee)) return bad('value');
  const pl = String(fd.get('pl') || '').split(',').map(x => x.trim()).filter(x => NOVI_PL.has(x));
  let kw = fd.get('kw') == null || fd.get('kw') === '' ? null : Number(String(fd.get('kw')).replace(',', '.'));
  if (kw !== null && !(kw >= 1 && kw <= 400)) return bad('kw');
  const n = clean(fd.get('n'), 80) || null, c = clean(fd.get('c'), 300) || null, nick = clean(fd.get('nick'), 40) || null;
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'nv:' + ip, 5))) return bad('limit', 429);
  await ensureNovi(env);
  const pend = await env.DB.prepare(`SELECT COUNT(*) AS n FROM novi WHERE status = 'pending'`).first();
  if (pend && pend.n >= 300) return bad('queue full', 429);
  // the optional photo: the same checks as a station photo; it waits in the photo queue under the new charger's id
  const img = fd.get('foto'), th = fd.get('thumb');
  let photo = null;
  if (img && typeof img !== 'string') {
    const buf = new Uint8Array(await img.arrayBuffer());
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (buf.length >= 2000 && buf.length <= MAX_IMG && isJpeg) {
      let thBuf = null;
      if (th && typeof th !== 'string') {
        thBuf = new Uint8Array(await th.arrayBuffer());
        if (thBuf.length > MAX_TH || !(thBuf[0] === 0xff && thBuf[1] === 0xd8)) thBuf = null;
      }
      const w = Math.min(4000, Math.max(0, Math.round(Number(fd.get('w') || 0)))), h = Math.min(4000, Math.max(0, Math.round(Number(fd.get('h') || 0))));
      photo = { id: rid(), buf, thBuf, w, h };
    }
  }
  const uid = await reporter(request, env);
  const row = await env.DB.prepare(
    'INSERT INTO novi (lat, lon, n, k, kw, pl, acc, fee, c, nick, foto, at, lang, ip, uid) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15) RETURNING id'
  ).bind(Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6, n, k, kw, pl.join(',') || null, acc, fee, c, nick,
    photo ? photo.id : null, now(), clean(fd.get('lang'), 5) || null, ip, uid || null).first();
  if (photo && row && (await photoRoom(env))) {   // no room today: the charger still goes to the queue, without its photo
    await env.DB.prepare(
      'INSERT INTO photos (id, st, status, at, cap, w, h, mime, img, th, ip' + (uid ? ', uid' : '') + ') VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11' + (uid ? ', ?12' : '') + ')'
    ).bind(photo.id, 'vz-' + row.id, 'pending', now(), null, photo.w || null, photo.h || null, 'image/jpeg', photo.buf, photo.thBuf, ip, ...(uid ? [uid] : [])).run();
  }
  return json({ ok: true, pending: true });
}

// approved chargers from drivers, for the map (no fingerprint, no account, no nickname)
async function noviList(env) {
  try {
    await ensureNovi(env);
    const r = await env.DB.prepare(`SELECT id, lat, lon, n, k, kw, pl, acc, fee, c, at, ok_at FROM novi WHERE status = 'ok' ORDER BY id LIMIT 2000`).all();
    return r.results.map(x => ({ id: 'vz-' + x.id, lat: x.lat, lon: x.lon, n: x.n || '', k: x.k, kw: x.kw, pl: x.pl ? x.pl.split(',') : [],
      acc: x.acc, fee: x.fee, c: x.c || '', at: x.at, ok: x.ok_at || x.at }));
  } catch (e) { return []; }
}

// ---------------------------------------------------------------- admin (optional, owner's key)
function adminOk(request, env) {
  if (!env.ADMIN_KEY || String(env.ADMIN_KEY).length < 16) return false;
  const h = request.headers.get('authorization') || '';
  return same(h, 'Bearer ' + env.ADMIN_KEY);
}

async function adminQueue(env) {
  // photos rejected before 26.10.2026 still hold their bytes: free them when the owner opens the queue (no-op afterwards)
  await env.DB.prepare(`UPDATE photos SET img = X'', th = NULL WHERE status = 'no' AND length(img) > 0`).run();
  const photos = await env.DB.prepare(`SELECT id, st, cap, at, rep, status FROM photos WHERE status = 'pending' ORDER BY at LIMIT 100`).all();
  const comments = await env.DB.prepare(`SELECT id, st, s, r, c, n, at, rep FROM checkins WHERE cs = 'pending' ORDER BY at LIMIT 200`).all();
  const requests = await env.DB.prepare(`SELECT id, kind, slug, data, email, at FROM requests WHERE status = 'new' ORDER BY at LIMIT 200`).all();
  await ensureNovi(env);
  const novi = await env.DB.prepare(`SELECT id, lat, lon, n, k, kw, pl, acc, fee, c, nick, foto, at, lang FROM novi WHERE status = 'pending' ORDER BY at LIMIT 200`).all();
  return json({ ok: true, photos: photos.results, comments: comments.results, requests: requests.results, novi: novi.results });
}

async function adminDecide(request, env) {
  let b;
  try { b = await request.json(); } catch (e) { return bad('json'); }
  const ok = b.a === 'ok';
  if (b.t === 'f' && /^[0-9a-f]{32}$/.test(String(b.id))) {
    // an approved item starts counting reports from zero again, so the next single report does not hide it
    // a rejected photo keeps its row (the decision) but not its bytes
    await env.DB.prepare('UPDATE photos SET status = ?1, rep = CASE WHEN ?1 = \'ok\' THEN 0 ELSE rep END, ' +
      'img = CASE WHEN ?1 = \'no\' THEN X\'\' ELSE img END, th = CASE WHEN ?1 = \'no\' THEN NULL ELSE th END WHERE id = ?2').bind(ok ? 'ok' : 'no', b.id).run();
  } else if (b.t === 'c' && Number.isInteger(b.id)) {
    await env.DB.prepare('UPDATE checkins SET cs = ?1, rep = CASE WHEN ?1 = \'ok\' THEN 0 ELSE rep END WHERE id = ?2').bind(ok ? 'ok' : 'hidden', b.id).run();
  } else if (b.t === 'n' && Number.isInteger(b.id) && b.a === 'spoji') {
    // a driver's charger that is already on the map under another id (RUNBOOK 3.11d, 09.11.2026): its photo, reports and
    // facts move to that station and the photo is published there; the driver's copy is not shown (status 'spojen')
    const to = String(b.to || '');
    if (!/^[a-z0-9-]{3,80}$/.test(to) || to.startsWith('vz-') || !(await stationIds(env, request)).has(to)) return bad('to');
    await ensureNovi(env);
    const vz = 'vz-' + b.id;
    await env.DB.batch([
      env.DB.prepare(`UPDATE photos SET st = ?1, status = 'ok', rep = 0 WHERE st = ?2 AND status IN ('pending', 'ok')`).bind(to, vz),
      env.DB.prepare('UPDATE checkins SET st = ?1 WHERE st = ?2').bind(to, vz),
      env.DB.prepare(`UPDATE novi SET status = 'spojen', ok_at = ?1 WHERE id = ?2`).bind(now(), b.id),
    ]);
    try { await env.DB.prepare('UPDATE facts SET st = ?1 WHERE st = ?2').bind(to, vz).run(); } catch (e) { /* no facts table yet */ }
    try { await caches.default.delete(new Request(new URL(request.url).origin + '/api/novi-punjaci?c=' + Math.floor(Date.now() / 60000))); } catch (e) { /* cache off */ }
  } else if (b.t === 'n' && Number.isInteger(b.id)) {
    // a new charger from a driver: 'ok' puts it on the map, 'no' rejects it (also later, to take it off) with its waiting photo
    await ensureNovi(env);
    await env.DB.prepare('UPDATE novi SET status = ?1, ok_at = CASE WHEN ?1 = \'ok\' THEN ?2 ELSE ok_at END WHERE id = ?3').bind(ok ? 'ok' : 'no', now(), b.id).run();
    if (!ok) await env.DB.prepare(`UPDATE photos SET status = 'no', img = X'', th = NULL WHERE st = ?1 AND status = 'pending'`).bind('vz-' + b.id).run();
    // the public list is cached for the minute: drop this minute's copy so the decision shows at once
    try { await caches.default.delete(new Request(new URL(request.url).origin + '/api/novi-punjaci?c=' + Math.floor(Date.now() / 60000))); } catch (e) { /* cache off */ }
  } else if (b.t === 'z' && Number.isInteger(b.id)) {
    await env.DB.prepare('UPDATE requests SET status = ?1 WHERE id = ?2').bind(ok ? 'done' : 'rejected', b.id).run();
  } else return bad('what');
  return json({ ok: true });
}

// ================================================================ accounts and the newsletter (docs/RUNBOOK.md 3.27)
// "Moj BlokVolt" (/nalog/): sign-in without a password. POST /api/nalog/kod mails a six-digit code and a one-click link
// (both valid 15 minutes, stored only as SHA-256). The code belongs to the browser that asked for it (the HttpOnly
// cookie bv_n, or the nonce returned to the app), so strangers who ask for codes of the same address, or guess at them,
// never touch that browser's code; the link works anywhere. /potvrdi (code) or /link (the link's token, POSTed by the
// static page /nalog/?prijava=… only when the reader presses its button: mail scanners open links, and some of them run
// the page's scripts too) opens a session: 32 random bytes in the HttpOnly
// cookie bv_s (Path=/api) or, for the future native app ({app: true}), returned once and sent back as
// "Authorization: Bearer <token>". Only the SHA-256 of a token is stored. bv_in=1 (not HttpOnly) only tells the static
// pages that someone is signed in. Answers never reveal whether an address has an account or a subscription.
// The newsletter (Nedeljni pregled, /pregled/) is switched on only by the button on the page the confirmation mail
// links to (double opt-in) or, for a signed-in reader whose address the sign-in code has proved, in the account. Every
// consent and withdrawal is a row in `consents` (append-only; ZZPL art. 15: the controller must be able to prove
// consent); the history is deleted 3 years after the last withdrawal. A sign-up nobody confirms is deleted after 30
// days and its consent rows keep only the SHA-256 of the address.
// Bounces and spam complaints come from Resend's webhook (POST /api/posta/resend, signed by Svix): the newsletter of
// that address goes off and the SHA-256 of the address goes into `suppressions`, which every send checks first.
// Mail goes through Resend (secret RESEND_API_KEY; MAIL_FROM, MAIL_REPLY_TO optional). Without the key every endpoint
// that must send mail answers 503 mail_off. /nalog/kod and /posta/prijava answer before any mail work (ctx.waitUntil), so
// the time of the answer never tells anything about the address. MAIL_MODE=log (local tests only) writes the mail to the D1 table mail_log
// instead and leaves the Secure flag off the cookies, so they work on http://localhost.
// Tables are created here on first use (once per isolate), like dk: users, auth_codes, sessions, favs, subs, consents,
// suppressions, the sender's pg_previews, pg_issues, pg_queue, pg_clicks, pg_lock (and mail_log in log mode); checkins and
// photos get a uid column. Documentation: worker/schema.sql. Sending the issues: the section after the admin counts.
const DAY_S = 86400;
const SESSION_S = 90 * DAY_S;            // a session ends after 90 days without use
const CODE_S = 15 * 60;                  // sign-in code and link
const CODE_TRIES = 5;
const PENDING_S = 30 * DAY_S;            // unconfirmed newsletter sign-ups are deleted after 30 days
const CONSENT_KEEP_S = 3 * 365 * DAY_S;  // consent history, counted from the last withdrawal
const MAX_FAVS = 300;                    // the same limit as the map's localStorage list
// rate limits, per day unless said otherwise. codeIp / subIp: per daily IP fingerprint (generous: a mobile network puts
// many people behind one address); codeHour / codeDay: per address from one IP fingerprint, so nobody can use up the
// codes of someone else's address; codeMail: per address from everywhere; failIp: wrong or unknown codes from one IP
// fingerprint; subMail: newsletter sign-ups per address.
const LIMIT = { codeIp: 30, codeHour: 5, codeDay: 10, codeMail: 30, failIp: 30, subIp: 20, subMail: 3, mailAll: 40 };
// mailAll: code and confirmation mails a day from everyone together, so nobody can spend the whole Resend day
// (100 mails on the free plan, shared with the newsletter's PREGLED_DAILY_CAP) from a few addresses; MAIL_DAILY_CAP overrides it
const mailCap = env => { const v = Number(env.MAIL_DAILY_CAP); return Number.isFinite(v) && v > 0 ? v : LIMIT.mailAll; };
const WEBHOOK_SKEW_S = 5 * 60;           // Svix: a signed timestamp may be this far from our clock
const LANGS = new Set(['sr', 'en', 'ru']);
const TOPICS = ['vesti', 'cene', 'punjaci', 'moji'];
const DEFAULT_TOPICS = 'vesti,cene,punjaci';
const DCS = new Set(['ccs2', 'chademo', 'none']);
const VALUTE = new Set(['RSD', 'EUR', 'USD']);         // display currency of the account (RUNBOOK 3.29)
const CONSENT_V = 'pregled-v1';          // version of the consent sentence under the newsletter forms
const MAIL_FROM = 'BlokVolt <obavestenja@mail.blokvolt.com>', MAIL_REPLY_TO = 'hello@blokvolt.com';
// build.py rewrites the next line in dist/_worker.js: the city slugs of content/data/gradovi.json, the day of "pregled"
// in content/data/site.json and whether it is on (the sender works only then); the values here are the ones the tests use
const CFG = { cities: ['beograd', 'novi-sad', 'nis', 'subotica', 'cacak', 'kragujevac'], day: 'petak', pregled: true };
// "the first issue arrives on <day>" in the three languages
const DAYS = {
  ponedeljak: { sr: 'u ponedeljak', en: 'on Monday', ru: 'в понедельник' }, utorak: { sr: 'u utorak', en: 'on Tuesday', ru: 'во вторник' },
  sreda: { sr: 'u sredu', en: 'on Wednesday', ru: 'в среду' }, 'četvrtak': { sr: 'u četvrtak', en: 'on Thursday', ru: 'в четверг' },
  petak: { sr: 'u petak', en: 'on Friday', ru: 'в пятницу' }, subota: { sr: 'u subotu', en: 'on Saturday', ru: 'в субботу' },
  nedelja: { sr: 'u nedelju', en: 'on Sunday', ru: 'в воскресенье' },
};

const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
function randHex(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return hex(a);
}
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
// compares two hashes without stopping at the first difference
function same(a, b) {
  a = String(a || ''); b = String(b || '');
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
// six digits, every value equally likely (draws above the last full block of 1.000.000 are repeated)
function sixDigits() {
  const a = new Uint32Array(1), lim = Math.floor(0x100000000 / 1e6) * 1e6;
  do crypto.getRandomValues(a); while (a[0] >= lim);
  return String(a[0] % 1e6).padStart(6, '0');
}
const EMAILY = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;
// trimmed and lower-cased, at most 120 characters, no control characters; null when it is not an address
function normEmail(v) {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  if (!e || e.length > 120 || /[\u0000-\u001f\u007f\s]/.test(e) || !EMAILY.test(e) || /^\.|\.\.|\.@/.test(e)) return null;
  return e;
}
function maskEmail(e) {
  const [u, h] = String(e).split('@');
  return (u ? u[0] : '') + '***@' + (h || '');
}
const langOf = v => (LANGS.has(v) ? v : 'sr');
const lpre = lang => (lang === 'en' || lang === 'ru' ? '/' + lang : '');
const siteOf = env => String(env.SITE || 'https://www.blokvolt.rs').replace(/\/+$/, '');
const mailOn = env => env.MAIL_MODE === 'log' || !!env.RESEND_API_KEY;
const devMode = env => env.MAIL_MODE === 'log';
// The sign-in address of app-store reviewers (App Review, Google Play): REVIEW_EMAIL and REVIEW_CODE, both Secrets, both
// needed. This one address gets the fixed six-digit code instead of a random one and never gets mail (it has no
// mailbox). Everything else — nonce, expiry, attempts, limits — is the same as for any address. null = switched off.
function reviewLogin(env) {
  const email = normEmail(env.REVIEW_EMAIL), code = String(env.REVIEW_CODE || '');
  return email && /^\d{6}$/.test(code) ? { email, code } : null;
}
const isReviewAddr = (env, addr) => { const rv = reviewLogin(env); return !!rv && same(String(addr || '').trim().toLowerCase(), rv.email); };
const replyTo = env => env.MAIL_REPLY_TO || MAIL_REPLY_TO;
const TOK32 = /^[0-9a-f]{32}$/, TOK64 = /^[0-9a-f]{64}$/;
// a short key for the rate limits of one address (the address itself is not written to rl)
const mailKey = async email => (await sha256('rl:' + email)).slice(0, 24);

function cookieOf(request, name) {
  const m = (request.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
  return m ? m[1] : '';
}
// bv_s: the session (HttpOnly, only sent to /api); bv_in: a hint for the static pages. Empty token = sign out.
function sessionCookies(env, token) {
  const sec = devMode(env) ? '' : '; Secure', age = token ? SESSION_S : 0;
  return ['bv_s=' + (token || '') + '; Path=/api; HttpOnly' + sec + '; SameSite=Lax; Max-Age=' + age,
    'bv_in=' + (token ? '1' : '') + '; Path=/' + sec + '; SameSite=Lax; Max-Age=' + age];
}
// bv_n: the browser that asked for a sign-in code (HttpOnly, only sent to /api/nalog, as long as the code). Empty = clear.
function nonceCookie(env, nonce) {
  return 'bv_n=' + (nonce || '') + '; Path=/api/nalog; HttpOnly' + (devMode(env) ? '' : '; Secure') + '; SameSite=Lax; Max-Age=' + (nonce ? CODE_S : 0);
}
// the page a newsletter sign-up came from, as the consent's source; anything else is 'nepoznato', so the values the
// server writes itself (confirm-click, nalog, one-click, …) can never come from a request
const pagePath = v => (typeof v === 'string' && /^\/[a-z0-9/-]{0,79}$/.test(v) ? v : 'nepoznato');
// work after the answer (mail): logged when it fails, never thrown
function background(ctx, p) {
  const q = Promise.resolve(p).catch(e => console.log('background: ' + (e && e.message)));
  if (ctx && ctx.waitUntil) ctx.waitUntil(q);
  return q;
}
// today's count of a rate-limit key, without counting
async function used(env, key) {
  const r = await env.DB.prepare('SELECT n FROM rl WHERE k = ?1 AND day = ?2').bind(key, today()).first();
  return r ? r.n : 0;
}
function jsonC(obj, cookies) {
  const h = new Headers({ ...JSON_HEADERS, 'cache-control': 'no-store' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(JSON.stringify(obj), { status: 200, headers: h });
}
async function readBody(request) {
  try {
    const b = await request.json();
    return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
  } catch (e) { return null; }
}
// topics as a list or "a,b"; undefined when not given, null when nothing valid is in it
function topicsOf(v) {
  if (v === undefined) return undefined;
  const a = Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(',') : [];
  const t = TOPICS.filter(x => a.some(y => y.trim() === x));
  return t.length ? t.join(',') : null;
}

// ---------------------------------------------------------------- tables (created once per isolate)
// One run at a time per isolate: the background tick of the issues may start while a request checks the tables too.
let SCHEMA_OK = false, SCHEMA_RUN = null;
async function ensureSchema(env) {
  if (SCHEMA_OK) return;
  if (!SCHEMA_RUN) SCHEMA_RUN = createTables(env).finally(() => { SCHEMA_RUN = null; });
  return SCHEMA_RUN;
}
async function createTables(env) {
  // auth_codes is keyed by (address, nonce) since the codes are bound to a browser; a table of the older shape (one code
  // per address) is replaced: its rows live 15 minutes
  try { await env.DB.prepare('SELECT nonce FROM auth_codes LIMIT 1').first(); } catch (e) {
    if (/no such column/i.test(String(e && e.message))) await env.DB.prepare('DROP TABLE auth_codes').run();
  }
  const q = [
    `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, lang TEXT, created_at INTEGER,
      verified_at INTEGER, last_login_at INTEGER, car TEXT, dc TEXT, tesla INTEGER DEFAULT 0, city TEXT, valuta TEXT,
      car_id TEXT, car_cons REAL, car_cab INTEGER DEFAULT 0, car_opt INTEGER DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS auth_codes (email TEXT NOT NULL, nonce TEXT NOT NULL, code_hash TEXT, link_hash TEXT, salt TEXT,
      exp INTEGER, tries INTEGER DEFAULT 0, at INTEGER, lang TEXT, opt_in INTEGER DEFAULT 0, PRIMARY KEY (email, nonce))`,
    'CREATE INDEX IF NOT EXISTS auth_codes_link ON auth_codes (link_hash)',
    'CREATE TABLE IF NOT EXISTS sessions (h TEXT PRIMARY KEY, uid TEXT NOT NULL, at INTEGER, seen INTEGER, exp INTEGER, kind TEXT)',
    'CREATE INDEX IF NOT EXISTS sessions_uid ON sessions (uid)',
    'CREATE TABLE IF NOT EXISTS favs (uid TEXT NOT NULL, st TEXT NOT NULL, at INTEGER, PRIMARY KEY (uid, st))',
    `CREATE TABLE IF NOT EXISTS subs (email TEXT PRIMARY KEY, uid TEXT, lang TEXT, topics TEXT, freq TEXT, status TEXT,
      token TEXT UNIQUE, src TEXT, consent_v TEXT, created_at INTEGER, confirmed_at INTEGER, off_at INTEGER, off_reason TEXT)`,
    'CREATE INDEX IF NOT EXISTS subs_status ON subs (status, created_at)',
    `CREATE TABLE IF NOT EXISTS consents (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT, kind TEXT, granted INTEGER,
      text_v TEXT, src TEXT, at INTEGER, ip TEXT)`,
    'CREATE INDEX IF NOT EXISTS consents_email ON consents (email)',
    'CREATE TABLE IF NOT EXISTS rl (k TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (k, day))',
    'CREATE TABLE IF NOT EXISTS suppressions (email_hash TEXT PRIMARY KEY, reason TEXT, at INTEGER)',
    // Sign in with Apple: the refresh token of an account, kept only to revoke the sign-in when the account is deleted
    'CREATE TABLE IF NOT EXISTS apple_tokens (uid TEXT PRIMARY KEY, refresh TEXT NOT NULL, client_id TEXT, at INTEGER)',
    // sending the issues
    'CREATE TABLE IF NOT EXISTS pg_previews (slug TEXT NOT NULL, hash TEXT NOT NULL, at INTEGER, PRIMARY KEY (slug, hash))',
    'CREATE TABLE IF NOT EXISTS pg_issues (slug TEXT PRIMARY KEY, hash TEXT, enqueued_at INTEGER, queued INTEGER, stopped_at INTEGER)',
    `CREATE TABLE IF NOT EXISTS pg_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL, email TEXT, lang TEXT, topics TEXT,
      month TEXT, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, provider_id TEXT, at INTEGER, sent_at INTEGER, note TEXT,
      UNIQUE (slug, email))`,
    'CREATE INDEX IF NOT EXISTS pg_queue_status ON pg_queue (status, id)',
    'CREATE INDEX IF NOT EXISTS pg_queue_sent ON pg_queue (sent_at)',
    'CREATE INDEX IF NOT EXISTS pg_queue_email ON pg_queue (email, month)',
    'CREATE TABLE IF NOT EXISTS pg_clicks (slug TEXT NOT NULL, l INTEGER NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (slug, l, day))',
    'CREATE TABLE IF NOT EXISTS pg_lock (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL DEFAULT 0, until INTEGER NOT NULL DEFAULT 0)',
  ];
  if (devMode(env)) q.push(`CREATE TABLE IF NOT EXISTS mail_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, to_addr TEXT,
      subject TEXT, html TEXT, text TEXT, kind TEXT, hdr TEXT)`);
  await env.DB.batch(q.map(s => env.DB.prepare(s)));                  // a failure throws: not ready, tried again next time
  // reports and photos of a signed-in driver carry the account id (NULL for everyone else). Ready only when every step
  // worked; the one expected error is the column being there already.
  let ok = true;
  // the display currency of the account (RUNBOOK 3.29), added after the accounts were built
  // "Moj auto" from the map's list of cars (/assets/map/auta.json, 25.10.2026): the car's id there, the reader's own
  // consumption, own Type 2 cable and the optional on-board charger — the same car the map counts the cost per km with
  for (const c of ['valuta TEXT', 'car_id TEXT', 'car_cons REAL', 'car_cab INTEGER DEFAULT 0', 'car_opt INTEGER DEFAULT 0']) {
    try { await env.DB.prepare('ALTER TABLE users ADD COLUMN ' + c).run(); } catch (e) {
      if (!/duplicate column/i.test(String(e && e.message))) ok = false;
    }
  }
  for (const t of ['checkins', 'photos']) {
    try { await env.DB.prepare(`ALTER TABLE ${t} ADD COLUMN uid TEXT`).run(); } catch (e) {
      if (!/duplicate column/i.test(String(e && e.message))) ok = false;
    }
    try { await env.DB.prepare(`CREATE INDEX IF NOT EXISTS ${t}_uid ON ${t} (uid)`).run(); } catch (e) { ok = false; }
  }
  SCHEMA_OK = ok;
}

// on ~2 % of the requests: expired codes and sessions, consent histories 3 years after their last withdrawal, and
// unconfirmed sign-ups older than 30 days — deleted; their consent rows stay as proof, with a row saying the sign-up
// expired, but keep only the SHA-256 of the address (as after a deleted account). At most 50 sign-ups a run. The rows of
// sent issues lose the address 60 days after they were sent (or given up): only the counts stay.
async function housekeeping(env) {
  const t = now(), cut = t - PENDING_S;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM auth_codes WHERE exp < ?1').bind(t),
    env.DB.prepare('DELETE FROM sessions WHERE exp < ?1').bind(t),
    env.DB.prepare(`DELETE FROM consents WHERE email IN (SELECT c.email FROM consents c
      WHERE c.id = (SELECT MAX(x.id) FROM consents x WHERE x.email = c.email) AND c.granted = 0 AND c.at < ?1)`).bind(t - CONSENT_KEEP_S),
    env.DB.prepare(`UPDATE pg_queue SET email = NULL WHERE email IS NOT NULL AND status != 'queued' AND COALESCE(sent_at, at) < ?1`).bind(t - PG_KEEP_S),
  ]);
  const old = await env.DB.prepare(`SELECT email FROM subs WHERE status = 'pending' AND created_at < ?1 LIMIT 50`).bind(cut).all();
  const q = [];
  for (const { email } of old.results) {
    // one transaction per address, and each step only while the sign-up is still unconfirmed (a click may come meanwhile)
    const h = 'sha256:' + await sha256(email), still = `EXISTS (SELECT 1 FROM subs WHERE email = ?2 AND status = 'pending' AND created_at < ?3)`;
    q.push(env.DB.prepare(`INSERT INTO consents (email, kind, granted, text_v, src, at, ip)
        SELECT ?1, 'pregled', 0, consent_v, 'isteklo', ?4, NULL FROM subs WHERE email = ?2 AND status = 'pending' AND created_at < ?3`).bind(h, email, cut, t),
      env.DB.prepare(`UPDATE consents SET email = ?1 WHERE email = ?2 AND ${still}`).bind(h, email, cut),
      env.DB.prepare(`DELETE FROM subs WHERE email = ?1 AND status = 'pending' AND created_at < ?2`).bind(email, cut));
  }
  if (q.length) await env.DB.batch(q);
}

// ---------------------------------------------------------------- sessions
// the session of this request: cookie bv_s or "Authorization: Bearer <token>"; null when there is none
async function sessionOf(request, env) {
  const m = (request.headers.get('authorization') || '').match(/^Bearer ([0-9a-f]{64})$/);
  const token = m ? m[1] : cookieOf(request, 'bv_s');
  if (!TOK64.test(token)) return null;
  await ensureSchema(env);
  const s = await env.DB.prepare('SELECT h, uid, seen, exp, kind FROM sessions WHERE h = ?1').bind(await sha256(token)).first();
  if (!s || s.exp < now()) return null;
  return Object.assign(s, { token, bearer: !!m });
}
// the account id for a report from the map, when the driver is signed in; a broken session never stops a report
async function reporter(request, env) {
  if (!cookieOf(request, 'bv_s') && !/^Bearer /.test(request.headers.get('authorization') || '')) return null;
  try { const s = await sessionOf(request, env); return s ? s.uid : null; } catch (e) { return null; }
}
// "seen" is written at most once an hour; each time the session runs for another 90 days
async function touch(env, s) {
  if (now() - (s.seen || 0) < 3600) return false;
  await env.DB.prepare('UPDATE sessions SET seen = ?1, exp = ?2 WHERE h = ?3').bind(now(), now() + SESSION_S, s.h).run();
  return true;
}
const subOut = s => ({ status: s.status, topics: (s.topics || '').split(',').filter(Boolean), freq: s.freq, lang: s.lang });
// what /api/nalog/ja (and a successful sign-in) answers
async function account(env, uid) {
  const u = await env.DB.prepare('SELECT email, lang, created_at, car, dc, tesla, city, valuta, car_id, car_cons, car_cab, car_opt FROM users WHERE id = ?1').bind(uid).first();
  if (!u) return null;
  const f = await env.DB.prepare('SELECT st FROM favs WHERE uid = ?1 ORDER BY at, st').bind(uid).all();
  const sub = await env.DB.prepare('SELECT status, topics, freq, lang FROM subs WHERE email = ?1').bind(u.email).first();
  // owner: a short hash of the account id; the pages keep it next to the browser's favourites (bv:fav-owner), so a list
  // of another account is never joined with this one
  return { ok: true, user: { ...u, tesla: !!u.tesla, car_cab: !!u.car_cab, car_opt: !!u.car_opt, owner: (await sha256('fav-owner:' + uid)).slice(0, 16) },
    favs: f.results.map(r => r.st), sub: sub ? subOut(sub) : null };
}

// station ids a favourite may point to: Serbia's map (stationIds) and the neighbouring countries' layer of /mapa/.
// An empty set (map files not readable) means "do not check".
let MAPIDS = null, MAPIDS_AT = 0;
async function mapIds(env, request) {
  if (MAPIDS && Date.now() - MAPIDS_AT < 600000) return MAPIDS;
  const own = await stationIds(env, request);
  if (!own.size) return own;
  let rg = {};
  try { rg = await env.ASSETS.fetch(new Request(new URL('/assets/map/region.json', request.url))).then(r => r.json()); } catch (e) { rg = {}; }
  MAPIDS = new Set([...own, ...(rg.stations || []).map(s => s.id)]);
  MAPIDS_AT = Date.now();
  return MAPIDS;
}

// ---------------------------------------------------------------- mail (Resend)
// true when mail of this kind must not go to the address: it bounced for good or was marked as spam (Resend's webhook,
// postaResend). A sign-in code is the reader's own request and still goes out (Resend keeps its own hard-bounce list);
// a confirmation link too, because the click is a new, explicit consent. Everything else (welcome, newsletter) is held.
// Lifted by: a successful sign-in → 'bounce' (the code arrived, so the mailbox works); a confirmed newsletter sign-up and
// switching the newsletter on in the account (an explicit act with a proved address) → 'bounce' and 'complaint'.
async function suppressed(env, email, kind) {
  if (kind === 'code' || kind === 'confirm') return false;
  const r = await env.DB.prepare('SELECT 1 AS x FROM suppressions WHERE email_hash = ?1').bind(await sha256(email)).first();
  return !!r;
}
async function unsuppress(env, email, reasons) {
  const q = 'DELETE FROM suppressions WHERE email_hash = ?1 AND reason IN (' + reasons.map((_, i) => '?' + (i + 2)).join(', ') + ')';
  await env.DB.prepare(q).bind(await sha256(email), ...reasons).run();
}
// m: {to, subject, html, text, kind, idem, unsub, tags?}. unsub = the one-click URL of a newsletter mail: List-Unsubscribe
// (RFC 8058, with a mailto for clients without one-click). idem = Idempotency-Key, so a retry never sends twice.
// Every mail to a reader (code, confirmation, welcome, the issues) goes through a suppression check first: nothing is
// sent to a suppressed address, and the caller answers as if it had been, so the answer never tells that the address is
// on the list. sendMail does it for the mails of the accounts; the issues check a whole batch at once (pgSend).
async function sendMail(env, m) {
  if (await suppressed(env, m.to, m.kind)) return true;
  return (await deliver(env, m, false)).ok;
}
// one mail to Resend (or, in log mode, to mail_log): {ok, status, id}, status 0 = timeout or network error. A 5xx, a 429
// or a timeout is tried once more with the same Idempotency-Key, unless `once` (the issues: their loop waits for the next
// tick instead).
async function deliver(env, m, once) {
  if (isReviewAddr(env, m.to)) return { ok: true, status: 200, id: 'review' };          // no mailbox behind it: nothing is sent
  const hdr = m.unsub ? { 'List-Unsubscribe': '<' + m.unsub + '>, <mailto:' + replyTo(env) + '?subject=odjava>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : null;
  if (devMode(env)) {
    const r = await env.DB.prepare('INSERT INTO mail_log (at, to_addr, subject, html, text, kind, hdr) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(now(), m.to, m.subject, m.html, m.text, m.kind, JSON.stringify({ ...(hdr || {}), 'Idempotency-Key': m.idem || '' })).run();
    return { ok: true, status: 200, id: 'log-' + ((r.meta && r.meta.last_row_id) || '') };
  }
  if (!env.RESEND_API_KEY) return { ok: false, status: 0, id: null };
  const payload = { from: env.MAIL_FROM || MAIL_FROM, to: [m.to], reply_to: replyTo(env), subject: m.subject, html: m.html, text: m.text,
    tags: m.tags || [{ name: 'kind', value: m.kind }] };
  if (hdr) payload.headers = hdr;
  let out = { ok: false, status: 0, id: null };
  for (let i = 0; i < (once ? 1 : 2); i++) {
    if (i) await new Promise(ok => setTimeout(ok, 700));
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', body: JSON.stringify(payload), signal: AbortSignal.timeout(8000),
        headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json', ...(m.idem ? { 'idempotency-key': m.idem } : {}) },
      });
      out = { ok: r.ok, status: r.status, id: null };
      if (r.ok) {
        try { out.id = String((await r.json()).id || '') || null; } catch (e) { /* sent; only the id is unknown */ }
        return out;
      }
      if (r.status < 500 && r.status !== 429) return out;          // refused: a retry would not help
    } catch (e) { out = { ok: false, status: 0, id: null }; }     // timeout or network error: once more, same Idempotency-Key
  }
  return out;
}

const MAIL_T = {
  sr: {
    code_subj: '{code} — vaš kod za BlokVolt', code_pre: 'Važi 15 minuta.', code_h: 'Vaš kod za prijavu',
    code_p: 'Upišite ga na stranici za prijavu. Kod važi 15 minuta i može se iskoristiti samo jednom.', code_btn: 'Prijavite se jednim klikom',
    code_small: 'Ako niste tražili kod, zanemarite ovaj mejl — bez koda niko ne može da uđe u vaš nalog.',
    code_why: 'Mejl je poslat jer je na www.blokvolt.rs zatražen kod za prijavu na ovu adresu.',
    conf_subj: 'Potvrdite prijavu na Nedeljni pregled', conf_pre: 'Jedan klik — i prvi broj stiže {day}.', conf_h: 'Još samo jedan korak',
    conf_p: 'Adresa {email} je prijavljena na Nedeljni pregled BlokVolt: vesti, cene javnog punjenja i novi punjači, jednom nedeljno.',
    conf_btn: 'Potvrđujem prijavu', conf_small: 'Ako niste vi, ignorišite ovaj mejl — bez potvrde vam ništa nećemo slati.',
    conf_why: 'Mejl je poslat jer je ova adresa upisana u prijavu za Nedeljni pregled na www.blokvolt.rs.',
    wel_subj: 'Prijava je potvrđena — Nedeljni pregled', wel_pre: 'Prvi broj stiže {day} ujutru.', wel_h: 'Prijava je potvrđena',
    wel_p: 'Hvala! Prvi broj stiže {day} ujutru.', wel_in: 'U svakom broju:',
    wel_list: ['3–5 vesti nedelje, svaka sa izvorom', 'Promene cena po mrežama, kad ih ima', 'Novi i popravljeni punjači na mapi'],
    wel_link: 'Izaberite teme i učestalost', wel_spam: 'Da mejlovi ne završe u spamu, dodajte {from} u kontakte.',
    wel_why: 'Mejl je poslat jer ste potvrdili prijavu na Nedeljni pregled na www.blokvolt.rs.', unsub: 'Odjavite se jednim klikom',
  },
  en: {
    code_subj: '{code} — your BlokVolt code', code_pre: 'Valid for 15 minutes.', code_h: 'Your sign-in code',
    code_p: 'Enter it on the sign-in page. The code is valid for 15 minutes and can be used only once.', code_btn: 'Sign in with one click',
    code_small: 'If you did not ask for a code, ignore this e-mail — nobody can get into your account without the code.',
    code_why: 'This e-mail was sent because a sign-in code for this address was requested on www.blokvolt.rs.',
    conf_subj: 'Confirm your subscription to the Weekly Digest', conf_pre: 'One click — and the first issue arrives {day}.', conf_h: 'Just one more step',
    conf_p: 'The address {email} has been signed up for the BlokVolt Weekly Digest: news, public charging prices and new chargers, once a week.',
    conf_btn: 'Confirm my subscription', conf_small: 'If this was not you, ignore this e-mail — without confirmation nothing will be sent to you.',
    conf_why: 'This e-mail was sent because this address was entered in the Weekly Digest sign-up form on www.blokvolt.rs.',
    wel_subj: 'Subscription confirmed — Weekly Digest', wel_pre: 'The first issue arrives {day} morning.', wel_h: 'Subscription confirmed',
    wel_p: 'Thank you! The first issue arrives {day} morning.', wel_in: 'In every issue:',
    wel_list: ['3–5 news stories of the week, each with its source', 'Price changes by network, when there are any', 'New and repaired chargers on the map'],
    wel_link: 'Choose topics and frequency', wel_spam: 'To keep these e-mails out of spam, add {from} to your contacts.',
    wel_why: 'This e-mail was sent because you confirmed your subscription to the Weekly Digest on www.blokvolt.rs.', unsub: 'Unsubscribe with one click',
  },
  ru: {
    code_subj: '{code} — ваш код для BlokVolt', code_pre: 'Действует 15 минут.', code_h: 'Ваш код для входа',
    code_p: 'Введите его на странице входа. Код действует 15 минут, и использовать его можно только один раз.', code_btn: 'Войти в один клик',
    code_small: 'Если вы не запрашивали код, не обращайте внимания на это письмо — без кода никто не войдёт в ваш аккаунт.',
    code_why: 'Письмо отправлено, потому что на www.blokvolt.rs запросили код для входа на этот адрес.',
    conf_subj: 'Подтвердите подписку на Еженедельный обзор', conf_pre: 'Один клик — и первый выпуск придёт {day}.', conf_h: 'Остался один шаг',
    conf_p: 'Адрес {email} подписан на Еженедельный обзор BlokVolt: новости, цены публичной зарядки и новые зарядные станции, раз в неделю.',
    conf_btn: 'Подтверждаю подписку', conf_small: 'Если это были не вы, не обращайте внимания на письмо — без подтверждения мы ничего не будем присылать.',
    conf_why: 'Письмо отправлено, потому что этот адрес указали в форме подписки на Еженедельный обзор на www.blokvolt.rs.',
    wel_subj: 'Подписка подтверждена — Еженедельный обзор', wel_pre: 'Первый выпуск придёт {day} утром.', wel_h: 'Подписка подтверждена',
    wel_p: 'Спасибо! Первый выпуск придёт {day} утром.', wel_in: 'В каждом выпуске:',
    wel_list: ['3–5 новостей недели, у каждой — источник', 'Изменения цен по сетям, если они есть', 'Новые и отремонтированные зарядные станции на карте'],
    wel_link: 'Выбрать темы и периодичность', wel_spam: 'Чтобы письма не попадали в спам, добавьте {from} в контакты.',
    wel_why: 'Письмо отправлено, потому что вы подтвердили подписку на Еженедельный обзор на www.blokvolt.rs.', unsub: 'Отписаться в один клик',
  },
};
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FONT = "Onest,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
// Colours: page #F4F3EE, card #FFFFFF, ink #0D111A, text #2A2F3A, secondary #5C6270; lime #D9F45B only as the thin
// bar on top of the card (a background-image too, which Gmail's dark mode leaves alone) and as the button in dark
// mode — never lime text on white, no mid-tones that turn to mud when Gmail inverts the mail.
// Dark mode: Apple Mail / iOS Mail / Outlook.com follow the <style> block (prefers-color-scheme, [data-ogsc]);
// Gmail ignores it and inverts the light colours itself, which this palette survives.
const MAIL_CSS = ':root{color-scheme:light dark;supported-color-schemes:light dark}' +
  'a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}' +
  '@media (max-width:480px){.bv-in{padding:26px 22px 24px!important}.bv-code{font-size:40px!important;letter-spacing:8px!important;padding-left:8px!important}}' +
  '@media (prefers-color-scheme:dark){' +
  '.bv-page,body{background:#0B0E14!important}.bv-card{background:#151922!important;border-color:#262B36!important}' +
  '.bv-mark{color:#F5F6F8!important}.bv-h{color:#F5F6F8!important}.bv-p,.bv-li{color:#C9CDD5!important}.bv-s,.bv-foot,.bv-foot a{color:#9AA1AD!important}' +
  '.bv-card b,.bv-card a{color:#F5F6F8!important}.bv-dot{color:#D9F45B!important}.bv-rule{border-color:#262B36!important}' +
  '.bv-box{background:#1D222C!important;border-color:#2E3441!important}.bv-code{color:#FFFFFF!important}' +
  '.bv-btn-td{background:#D9F45B!important}.bv-card a.bv-btn{color:#0D111A!important}}' +
  '[data-ogsc] .bv-mark,[data-ogsc] .bv-h,[data-ogsc] .bv-card b,[data-ogsc] .bv-card a{color:#F5F6F8!important}' +
  '[data-ogsc] .bv-p,[data-ogsc] .bv-li{color:#C9CDD5!important}[data-ogsc] .bv-s,[data-ogsc] .bv-foot{color:#9AA1AD!important}' +
  '[data-ogsc] .bv-code{color:#FFFFFF!important}[data-ogsb] .bv-box{background:#1D222C!important}' +
  '[data-ogsc] .bv-card a.bv-btn{color:#0D111A!important}[data-ogsb] .bv-btn-td{background:#D9F45B!important}';
// e-mail-safe HTML: tables, inline styles, one 520 px column, system fonts, no remote images.
// o: {lang, pre, h, p: [html], code, codeNote, btn: [label, url], list: [text], after: [html], small, why, unsub: [label, url]}
function mailHtml(env, o) {
  const host = siteOf(env).replace(/^https?:\/\//, '');
  const T = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
  const P = 'margin:0 0 16px;font:16px/1.6 ' + FONT + ';color:#2A2F3A';
  let b = '<h1 class="bv-h" style="margin:0 0 12px;font:700 26px/1.25 ' + FONT + ';color:#0D111A;letter-spacing:-.4px">' + esc(o.h) + '</h1>';
  for (const p of o.p || []) b += '<p class="bv-p" style="' + P + '">' + p + '</p>';
  // the digits in one text run (copy gives "590924"); the spacing is letter-spacing only
  if (o.code) b += '<table ' + T + ' width="100%" style="margin:8px 0 24px"><tr><td class="bv-box" align="center" bgcolor="#F3F3EF" ' +
    'style="padding:24px 12px 18px;background:#F3F3EF;border:1px solid #E6E5DE;border-radius:14px">' +
    '<div class="bv-code" style="font:700 44px/1.1 ' + FONT + ';font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\';letter-spacing:10px;padding-left:10px;color:#0D111A">' + esc(o.code) + '</div>' +
    (o.codeNote ? '<div class="bv-s" style="margin-top:10px;font:14px/1.4 ' + FONT + ';color:#5C6270">' + esc(o.codeNote) + '</div>' : '') + '</td></tr></table>';
  if (o.list) b += '<table ' + T + ' style="margin:-4px 0 18px">' + o.list.map(x =>
    '<tr><td class="bv-dot" valign="top" style="padding:2px 12px 2px 2px;font:700 16px/1.6 ' + FONT + ';color:#0D111A">&#8226;</td>' +
    '<td class="bv-li" style="padding:2px 0;font:16px/1.6 ' + FONT + ';color:#2A2F3A">' + esc(x) + '</td></tr>').join('') + '</table>';
  if (o.btn) b += '<table ' + T + ' style="margin:4px 0 24px"><tr><td class="bv-btn-td" align="center" bgcolor="#0D111A" style="border-radius:12px;background:#0D111A">' +
    '<a class="bv-btn" href="' + esc(o.btn[1]) + '" style="display:inline-block;padding:15px 26px;border-radius:12px;font:600 16px/1.2 ' + FONT + ';color:#FFFFFF;text-decoration:none">' + esc(o.btn[0]) + '</a></td></tr></table>';
  for (const p of o.after || []) b += '<p class="bv-p" style="' + P + '">' + p + '</p>';
  if (!o.small && b.endsWith('</p>')) b = b.slice(0, b.lastIndexOf('margin:0 0 16px')) + 'margin:0' + b.slice(b.lastIndexOf('margin:0 0 16px') + 15);
  if (o.small) b += '<table ' + T + ' width="100%"><tr><td class="bv-rule" style="border-top:1px solid #ECEBE4;padding-top:18px">' +
    '<p class="bv-s" style="margin:0;font:14px/1.55 ' + FONT + ';color:#5C6270">' + esc(o.small) + '</p></td></tr></table>';
  const foot = esc(o.why) + (o.unsub ? '<br><a href="' + esc(o.unsub[1]) + '" style="color:#5C6270;text-decoration:underline">' + esc(o.unsub[0]) + '</a>' : '');
  return '<!DOCTYPE html><html lang="' + o.lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">' +
    '<meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><title>' + esc(o.title) + '</title>' +
    '<style>' + MAIL_CSS + '</style></head>' +
    '<body class="bv-page" style="margin:0;padding:0;background:#F4F3EE;-webkit-text-size-adjust:100%">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">' + esc(o.pre) + '&#8199;&#65279;&#847;'.repeat(20) + '</div>' +
    '<table ' + T + ' width="100%" class="bv-page" bgcolor="#F4F3EE" style="background:#F4F3EE"><tr><td align="center" style="padding:32px 12px 36px">' +
    '<table ' + T + ' width="520" style="width:100%;max-width:520px">' +
    '<tr><td><table ' + T + ' width="100%" class="bv-card" bgcolor="#FFFFFF" style="background:#FFFFFF;border:1px solid #E7E6DF;border-radius:18px;border-collapse:separate;overflow:hidden">' +
    '<tr><td height="5" bgcolor="#D9F45B" style="height:5px;background:#D9F45B;background-image:linear-gradient(#D9F45B,#D9F45B);font-size:0;line-height:0">&nbsp;</td></tr>' +
    '<tr><td class="bv-in" style="padding:30px 34px 30px">' +
    '<div class="bv-mark" style="margin:0 0 28px;font:20px/1 ' + FONT + ';letter-spacing:-.5px;color:#0D111A">blok<b style="font-weight:800">volt</b></div>' +
    b + '</td></tr></table></td></tr>' +
    '<tr><td class="bv-foot" style="padding:20px 12px 0;font:13px/1.6 ' + FONT + ';color:#5C6270">BlokVolt · ' + esc(host) + ' · ' + esc(replyTo(env)) + '<br>' + foot + '</td></tr>' +
    '</table></td></tr></table></body></html>';
}
function mailText(env, o) {
  const host = siteOf(env).replace(/^https?:\/\//, '');
  const t = [o.h, ''];
  for (const p of o.pText || []) t.push(p, '');
  if (o.code) t.push(o.code, '');
  if (o.list) t.push(...o.list.map(x => '• ' + x), '');
  if (o.btn) t.push(o.btn[0] + ': ' + o.btn[1], '');
  for (const p of o.afterText || []) t.push(p, '');
  if (o.small) t.push(o.small, '');
  t.push('—', 'BlokVolt · ' + host + ' · ' + replyTo(env), o.why);
  if (o.unsub) t.push(o.unsub[0] + ': ' + o.unsub[1]);
  return t.join('\n') + '\n';
}
function renderMail(env, kind, o, extra) {
  return Object.assign({ subject: o.title, html: mailHtml(env, o), text: mailText(env, o), kind }, extra);
}
const dayIn = lang => (DAYS[CFG.day] || DAYS.petak)[lang];
const fromAddr = env => ((env.MAIL_FROM || MAIL_FROM).match(/<([^>]+)>/) || [])[1] || env.MAIL_FROM || MAIL_FROM;

function mailCode(env, lang, email, code, link, idem) {
  const T = MAIL_T[lang], url = siteOf(env) + lpre(lang) + '/nalog/?prijava=' + link;
  return renderMail(env, 'code', { lang, title: T.code_subj.replace('{code}', code), pre: T.code_h + '. ' + T.code_pre, h: T.code_h, p: [esc(T.code_p)], pText: [T.code_p],
    code, codeNote: T.code_pre, btn: [T.code_btn, url], small: T.code_small, why: T.code_why }, { to: email, idem });
}
function mailConfirm(env, lang, email, token, at) {
  const T = MAIL_T[lang], url = siteOf(env) + lpre(lang) + '/pregled/potvrda/?t=' + token;
  const p = T.conf_p.split('{email}');
  return renderMail(env, 'confirm', { lang, title: T.conf_subj, pre: T.conf_pre.replace('{day}', dayIn(lang)), h: T.conf_h,
    p: [esc(p[0]) + '<b style="color:#0D111A">' + esc(email) + '</b>' + esc(p[1])], pText: [T.conf_p.replace('{email}', email)],
    btn: [T.conf_btn, url], small: T.conf_small, why: T.conf_why }, { to: email, idem: 'confirm-' + token + '-' + at });
}
function mailWelcome(env, lang, email, token) {
  const T = MAIL_T[lang], S = siteOf(env) + lpre(lang), from = fromAddr(env);
  const prefs = S + '/pregled/odjava/?t=' + token + '&teme=1', out = S + '/pregled/odjava/?t=' + token;
  const spam = T.wel_spam.split('{from}');
  return renderMail(env, 'welcome', { lang, title: T.wel_subj, pre: T.wel_pre.replace('{day}', dayIn(lang)), h: T.wel_h,
    p: [esc(T.wel_p.replace('{day}', dayIn(lang))), esc(T.wel_in)], pText: [T.wel_p.replace('{day}', dayIn(lang)), T.wel_in], list: T.wel_list,
    after: ['<a href="' + esc(prefs) + '" style="color:#0D111A;font-weight:600">' + esc(T.wel_link) + '</a>',
      esc(spam[0]) + '<b style="color:#0D111A">' + esc(from) + '</b>' + esc(spam[1])],
    afterText: [T.wel_link + ': ' + prefs, T.wel_spam.replace('{from}', from)],
    why: T.wel_why, unsub: [T.unsub, out] }, { to: email, idem: 'welcome-' + token, unsub: siteOf(env) + '/api/posta/odjava?t=' + token });
}

// ---------------------------------------------------------------- sign-in
// {email, lang, opt_in?, hp, t, app?, nonce?}. The code is stored for (address, nonce): the nonce comes from this
// browser's cookie bv_n (or, for the app, from the body) and is new when there is none. Asking again from the same
// browser replaces its code; other browsers keep theirs. The mail is sent after the answer.
async function nalogKod(request, env, b, ctx) {
  if (b.hp) return json({ ok: true });                                   // honeypot: looks sent, nothing happens
  if (typeof b.t === 'number' && b.t < 1500) return bad('too fast', 429);
  const email = normEmail(b.email);
  if (!email) return bad('email');
  const rv = reviewLogin(env), review = !!rv && same(email, rv.email);   // the reviewers' address: fixed code, no mail
  if (!review && !mailOn(env)) return bad('mail_off', 503);
  await ensureSchema(env);
  const ip = await ipHash(request, env), mk = await mailKey(email), hour = new Date().toISOString().slice(0, 13);
  if (!(await allow(env, 'nk:' + ip, LIMIT.codeIp)) || !(await allow(env, 'nh:' + mk + ':' + ip + ':' + hour, LIMIT.codeHour)) ||
    !(await allow(env, 'nd:' + mk + ':' + ip, LIMIT.codeDay)) || !(await allow(env, 'na:' + mk, LIMIT.codeMail)) ||
    !(await allow(env, 'mx:all', mailCap(env)))) return bad('limit', 429);
  const app = b.app === true, given = app ? String(b.nonce || '') : cookieOf(request, 'bv_n');
  const nonce = TOK32.test(given) ? given : randHex(16);
  // only hashes are stored
  const lang = langOf(b.lang), code = review ? rv.code : sixDigits(), link = randHex(32), salt = randHex(16), t = now();
  await env.DB.prepare(`INSERT INTO auth_codes (email, nonce, code_hash, link_hash, salt, exp, tries, at, lang, opt_in)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?9)
    ON CONFLICT (email, nonce) DO UPDATE SET code_hash = ?3, link_hash = ?4, salt = ?5, exp = ?6, tries = 0, at = ?7, lang = ?8, opt_in = ?9`)
    .bind(email, nonce, await sha256(salt + code), await sha256(link), salt, t + CODE_S, t, lang, b.opt_in === true && !review ? 1 : 0).run();
  if (!review) {
    // after the answer: the page cannot learn about a failed send (logged; the reader has "Pošaljite ponovo")
    const m = mailCode(env, lang, email, code, link, 'code-' + (await sha256(salt + link)).slice(0, 40));
    background(ctx, sendMail(env, m).then(sent => { if (!sent) console.log('mail not sent: code'); }));
  }
  return app ? json({ ok: true, nonce }) : jsonC({ ok: true }, [nonceCookie(env, nonce)]);
}

// {email, code, app?, nonce?}: only the code of this browser's nonce (cookie bv_n, or the app's nonce) is checked.
// Every attempt counts, the right one too; the fifth wrong one ends that code (and only that one). From one IP
// fingerprint at most 30 failures a day, then 429 for the rest of the day.
async function nalogPotvrdi(request, env, b) {
  await ensureSchema(env);
  const ip = await ipHash(request, env);
  if ((await used(env, 'nf:' + ip)) >= LIMIT.failIp) return bad('limit', 429);
  const fail = async (err, status) => { await allow(env, 'nf:' + ip, LIMIT.failIp); return bad(err, status); };
  const email = normEmail(b.email), code = String(b.code == null ? '' : b.code).replace(/\D/g, '');
  const app = b.app === true, nonce = app ? String(b.nonce || '') : cookieOf(request, 'bv_n');
  if (!email) return fail('email');
  if (code.length !== 6 || !TOK32.test(nonce)) return fail('code');
  const row = await env.DB.prepare(`UPDATE auth_codes SET tries = tries + 1 WHERE email = ?1 AND nonce = ?2 AND exp >= ?3
    RETURNING nonce, code_hash, salt, tries, lang, opt_in`).bind(email, nonce, now()).first();
  if (!row) return fail('code');
  const wrong = !same(await sha256(row.salt + code), row.code_hash);
  if (row.tries > CODE_TRIES || (wrong && row.tries >= CODE_TRIES)) {
    await env.DB.prepare('DELETE FROM auth_codes WHERE email = ?1 AND nonce = ?2').bind(email, nonce).run();
    return fail('tries', 429);
  }
  if (wrong) return fail('code');
  return signIn(request, env, email, row, app);
}

// {token}: signs in. {token, peek: true}: only which address the link is for (masked), for the page before the click;
// nothing is spent.
async function nalogLink(request, env, b) {
  const token = String(b.token || '');
  if (!TOK64.test(token)) return bad('code');
  await ensureSchema(env);
  const row = await env.DB.prepare('SELECT email, nonce, code_hash, lang, opt_in FROM auth_codes WHERE link_hash = ?1 AND exp >= ?2')
    .bind(await sha256(token), now()).first();
  if (!row) return bad('code');
  if (b.peek === true) return json({ ok: true, email_masked: maskEmail(row.email) });
  return signIn(request, env, row.email, row, b.app === true);
}

// the code (or link) is spent, other browsers' codes stay; the account is created on the first sign-in; a new session
async function signIn(request, env, email, row, app) {
  const del = await env.DB.prepare('DELETE FROM auth_codes WHERE email = ?1 AND nonce = ?2 AND code_hash = ?3').bind(email, row.nonce, row.code_hash).run();
  if (!del.meta || !del.meta.changes) return bad('code');                // spent a moment ago by another request
  return openSession(request, env, email, langOf(row.lang), !!row.opt_in, app);
}

// one account per address, whichever way it signs in (code, link, Apple, Google): the same row of users, a new session
async function openSession(request, env, email, lang, optIn, app) {
  const t = now(), token = randHex(32);
  const u = await env.DB.prepare(`INSERT INTO users (id, email, lang, created_at, verified_at, last_login_at) VALUES (?1, ?2, ?3, ?4, ?4, ?4)
    ON CONFLICT (email) DO UPDATE SET lang = ?3, verified_at = COALESCE(users.verified_at, ?4), last_login_at = ?4 RETURNING id`)
    .bind(randHex(16), email, lang, t).first();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (h, uid, at, seen, exp, kind) VALUES (?1, ?2, ?3, ?3, ?4, ?5)').bind(await sha256(token), u.id, t, t + SESSION_S, app ? 'app' : 'web'),
    env.DB.prepare('UPDATE subs SET uid = ?1 WHERE email = ?2 AND uid IS NULL').bind(u.id, email),
  ]);
  await unsuppress(env, email, ['bounce']);                             // the code arrived: the mailbox works again
  // "Pošaljite mi i Nedeljni pregled" at sign-in: pending until the click in the confirmation mail, like every sign-up
  if (optIn) await subscribe(request, env, email, { lang, uid: u.id, src: 'nalog-prijava' });
  const out = await account(env, u.id);
  return app ? json({ ...out, token }) : jsonC(out, sessionCookies(env, token).concat(nonceCookie(env, '')));
}

// ---------------------------------------------------------------- Sign in with Apple and with Google (app 2.0, 26.10.2026)
// {id_token, nonce, app?, lang?, opt_in?}: the identity token the app got from Apple (AuthenticationServices) or from Google
// (ASWebAuthenticationSession + PKCE, the app exchanges the code itself; no client secret anywhere). The worker checks the
// RS256 signature against the provider's published keys (JWKS, cached an hour), the issuer, the audience (our bundle id or
// client ids: APPLE_AUDIENCES / GOOGLE_CLIENT_IDS, comma-separated, else the defaults below), the expiry, that the address
// is verified, and the nonce: the app makes 32 random bytes, sends their hex here and gives the provider sha256(hex) (Apple)
// or the hex itself (Google) — a token stolen from another sign-in has another nonce. Then the same account as the e-mail
// code: users is keyed by the address, so signing in with Apple, Google or a code to the same address is one account. The
// provider's subject id is not stored. Apple's "Hide My Email" address is an address like any other.
const IDP = {
  apple: { jwks: 'https://appleid.apple.com/auth/keys', iss: ['https://appleid.apple.com'], aud: env => env.APPLE_AUDIENCES || 'rs.blokvolt.app', nonceHashed: true },
  google: { jwks: 'https://www.googleapis.com/oauth2/v3/certs', iss: ['https://accounts.google.com', 'accounts.google.com'],
    aud: env => env.GOOGLE_CLIENT_IDS || GOOGLE_CLIENT_IDS, nonceHashed: false },
};
// BlokVolt web (Google Cloud project "blokvolt") and the iOS client of rs.blokvolt.app; a client id is not a secret
const GOOGLE_CLIENT_IDS = '1037847270361-3kla03ofe86t0a10ptqqqsi1jo6tkru3.apps.googleusercontent.com,1037847270361-4pavong5d8ksm0dheup21fubc5hsqgje.apps.googleusercontent.com';
const JWKS = {};
const b64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));
async function jwksOf(url, kid, fresh) {
  const c = JWKS[url];
  if (!fresh && c && c.until > Date.now() && c.keys.some(k => k.kid === kid)) return c.keys;
  const r = await fetch(url, { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!r.ok) throw new Error('jwks ' + r.status);
  const keys = (await r.json()).keys || [];
  JWKS[url] = { keys, until: Date.now() + 3600e3 };
  return keys;
}
// the verified claims of an identity token, or null
async function idTokenClaims(env, idp, tok) {
  const parts = String(tok || '').split('.');
  if (parts.length !== 3 || tok.length > 6000) return null;
  let head, claims;
  try { head = JSON.parse(new TextDecoder().decode(b64u(parts[0]))); claims = JSON.parse(new TextDecoder().decode(b64u(parts[1]))); } catch (e) { return null; }
  if (head.alg !== 'RS256' || !head.kid) return null;
  let keys = await jwksOf(idp.jwks, head.kid, false), jwk = keys.find(k => k.kid === head.kid);
  if (!jwk) { keys = await jwksOf(idp.jwks, head.kid, true); jwk = keys.find(k => k.kid === head.kid); }   // keys rotated
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), enc.encode(parts[0] + '.' + parts[1]));
  if (!ok) return null;
  const auds = idp.aud(env).split(',').map(x => x.trim()).filter(Boolean);
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const t = now();
  if (!idp.iss.includes(claims.iss) || !aud.some(a => auds.includes(a)) || !(claims.exp > t - 60) || (claims.iat && claims.iat > t + 300)) return null;
  return claims;
}
// Sign in with Apple, the server's side (RUNBOOK 3.27). The app sends Apple's one-time authorization code next to the
// identity token (field `code`); the worker exchanges it for a refresh token and keeps that only to revoke the sign-in
// at Apple when the account is deleted (App Store Review Guideline 5.1.1(v)). Needs the secrets APPLE_KEY_ID and
// APPLE_PRIVATE_KEY (the .p8 file, PKCS#8 PEM); APPLE_TEAM_ID is optional and not a secret. Without the secrets or
// without a code nothing here runs and sign-in works as before. A failure at Apple never fails a sign-in or a deletion.
const APPLE_TEAM = '6GRVKGPT2V';
const appleOn = env => !!(env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY);
const b64uOf = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// the client secret Apple asks for: a JWT (ES256) signed with the key, valid for five minutes
async function appleClientSecret(env, clientId) {
  const pem = String(env.APPLE_PRIVATE_KEY).replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const key = await crypto.subtle.importKey('pkcs8', b64bytes(pem), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const t = now();
  const head = b64uOf(enc.encode(JSON.stringify({ alg: 'ES256', kid: String(env.APPLE_KEY_ID).trim() })));
  const body = b64uOf(enc.encode(JSON.stringify({ iss: String(env.APPLE_TEAM_ID || APPLE_TEAM).trim(), iat: t, exp: t + 300,
    aud: 'https://appleid.apple.com', sub: clientId })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body));
  return head + '.' + body + '.' + b64uOf(sig);
}
async function appleCall(env, path, clientId, fields) {
  const form = new URLSearchParams({ client_id: clientId, client_secret: await appleClientSecret(env, clientId), ...fields });
  return fetch('https://appleid.apple.com' + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(), signal: AbortSignal.timeout(8000) });
}
// after a sign-in with Apple: code -> refresh token, one per account (the next sign-in replaces it)
async function appleKeep(env, email, clientId, code) {
  const r = await appleCall(env, '/auth/token', clientId, { code, grant_type: 'authorization_code' });
  const j = r.ok ? await r.json().catch(() => null) : null;
  if (!j || typeof j.refresh_token !== 'string' || !j.refresh_token || j.refresh_token.length > 2000) {
    console.log('apple: the code was not exchanged (' + r.status + ')');
    return false;
  }
  const u = await env.DB.prepare('SELECT id FROM users WHERE email = ?1').bind(email).first();
  if (!u) return false;
  await env.DB.prepare(`INSERT INTO apple_tokens (uid, refresh, client_id, at) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT (uid) DO UPDATE SET refresh = ?2, client_id = ?3, at = ?4`).bind(u.id, j.refresh_token, clientId, now()).run();
  return true;
}
// at account deletion: the sign-in is revoked at Apple; a failure is logged and the account is deleted all the same
async function appleRevoke(env, row) {
  const r = await appleCall(env, '/auth/revoke', row.client_id || 'rs.blokvolt.app', { token: row.refresh, token_type_hint: 'refresh_token' });
  if (!r.ok) console.log('apple: revoke failed (' + r.status + ')');
  return r.ok;
}
function nalogIdToken(kind) {
  return async (request, env, b, ctx) => {
    await ensureSchema(env);
    const ip = await ipHash(request, env);
    if ((await used(env, 'nf:' + ip)) >= LIMIT.failIp) return bad('limit', 429);
    const fail = async err => { await allow(env, 'nf:' + ip, LIMIT.failIp); return bad(err); };
    const nonce = String(b.nonce || '');
    if (!TOK64.test(nonce)) return fail('nonce');
    let c;
    try { c = await idTokenClaims(env, IDP[kind], b.id_token); } catch (e) { return bad('provider', 503); }
    if (!c) return fail('token');
    const want = IDP[kind].nonceHashed ? await sha256(nonce) : nonce;
    if (!same(String(c.nonce || ''), want)) return fail('nonce');
    if (!(c.email_verified === true || c.email_verified === 'true')) return fail('email');
    const email = normEmail(c.email);
    if (!email) return fail('email');
    const res = await openSession(request, env, email, langOf(b.lang), b.opt_in === true, b.app === true);
    // Apple's authorization code (one use, five minutes): exchanged after the answer, never stored or logged itself
    if (kind === 'apple' && appleOn(env) && typeof b.code === 'string' && b.code && b.code.length <= 1024) {
      const ours = IDP.apple.aud(env).split(',').map(x => x.trim()).filter(Boolean);
      const clientId = (Array.isArray(c.aud) ? c.aud : [c.aud]).find(x => ours.includes(x));
      if (clientId) background(ctx, appleKeep(env, email, clientId, b.code));
    }
    return res;
  };
}

// ---------------------------------------------------------------- the account
async function nalogJa(request, env) {
  const s = await sessionOf(request, env);
  const out = s && await account(env, s.uid);
  if (!out) return bad('auth', 401);
  // once an hour: the session and the browser's cookies run for another 90 days
  return (await touch(env, s)) && !s.bearer ? jsonC(out, sessionCookies(env, s.token)) : json(out);
}

async function nalogOdjava(request, env, b) {
  const s = await sessionOf(request, env);
  if (s) await (b.all ? env.DB.prepare('DELETE FROM sessions WHERE uid = ?1').bind(s.uid) : env.DB.prepare('DELETE FROM sessions WHERE h = ?1').bind(s.h)).run();
  return jsonC({ ok: true }, sessionCookies(env, ''));
}

async function nalogPodesavanja(request, env, b) {
  const s = await sessionOf(request, env);
  if (!s) return bad('auth', 401);
  const set = {};
  if ('lang' in b) { if (!LANGS.has(b.lang)) return bad('lang'); set.lang = b.lang; }
  if ('car' in b) {
    const c = clean(b.car, 1000);
    if (c.length > 80) return bad('car');
    set.car = c || null;
  }
  if ('car_id' in b) {
    if (b.car_id && (typeof b.car_id !== 'string' || !/^[a-z0-9-]{3,90}$/.test(b.car_id))) return bad('car_id');
    set.car_id = b.car_id || null;
  }
  if ('car_cons' in b) {
    const v = b.car_cons == null || b.car_cons === '' ? null : Number(b.car_cons);
    if (v != null && !(v >= 8 && v <= 40)) return bad('car_cons');
    set.car_cons = v == null ? null : Math.round(v * 10) / 10;
  }
  for (const k of ['car_cab', 'car_opt']) if (k in b) { if (typeof b[k] !== 'boolean') return bad(k); set[k] = b[k] ? 1 : 0; }
  if ('dc' in b) { if (b.dc && !DCS.has(b.dc)) return bad('dc'); set.dc = b.dc || null; }
  if ('tesla' in b) { if (typeof b.tesla !== 'boolean') return bad('tesla'); set.tesla = b.tesla ? 1 : 0; }
  // the car decides "Tesla" (Tesla-only chargers count as usable): a Tesla from the map's list, or a typed model that
  // names Tesla. There is no separate switch since 25.10.2026; an old page that still sends `tesla` alone is obeyed.
  if ('car' in b || 'car_id' in b) {
    const cur = await env.DB.prepare('SELECT car, car_id FROM users WHERE id = ?1').bind(s.uid).first() || {};
    const id = 'car_id' in set ? set.car_id : cur.car_id, name = 'car' in set ? set.car : cur.car;
    set.tesla = (id ? /^tesla-/.test(id) : /\btesla\b/i.test(name || '')) ? 1 : 0;
  }
  if ('city' in b) { if (b.city && b.city !== 'drugo' && !CFG.cities.includes(b.city)) return bad('city'); set.city = b.city || null; }
  if ('valuta' in b) { if (b.valuta && !VALUTE.has(b.valuta)) return bad('valuta'); set.valuta = b.valuta || null; }
  const keys = Object.keys(set);                                         // only the names above
  if (keys.length) {
    await env.DB.prepare('UPDATE users SET ' + keys.map((k, i) => k + ' = ?' + (i + 2)).join(', ') + ' WHERE id = ?1')
      .bind(s.uid, ...keys.map(k => set[k])).run();
  }
  return json(await account(env, s.uid));
}

// {add: [ids], remove: [ids], replace: [ids]} — in that order: replace, remove, add. Ids that are not on the map are
// dropped (listed in `dropped`); above 300 favourites nothing more is added (`full`).
async function nalogOmiljeni(request, env, b) {
  const s = await sessionOf(request, env);
  if (!s) return bad('auth', 401);
  const ids = await mapIds(env, request), dropped = [];
  const valid = list => (Array.isArray(list) ? list : []).slice(0, 2 * MAX_FAVS).map(x => String(x)).filter(x => {
    const ok = /^[a-z0-9-]{3,60}$/.test(x) && (!ids.size || ids.has(x));
    if (!ok) dropped.push(x.slice(0, 60));
    return ok;
  });
  const rep = Array.isArray(b.replace) ? valid(b.replace) : null, rem = valid(b.remove), add = valid(b.add);
  const have = new Set(rep ? [] : (await env.DB.prepare('SELECT st FROM favs WHERE uid = ?1').bind(s.uid).all()).results.map(r => r.st));
  const q = [], t = now(), ins = x => q.push(env.DB.prepare('INSERT OR IGNORE INTO favs (uid, st, at) VALUES (?1, ?2, ?3)').bind(s.uid, x, t));
  let full = false;
  if (rep) {
    q.push(env.DB.prepare('DELETE FROM favs WHERE uid = ?1').bind(s.uid));
    for (const x of rep) {
      if (have.has(x)) continue;
      if (have.size >= MAX_FAVS) { full = true; continue; }
      have.add(x); ins(x);
    }
  }
  for (const x of rem) if (have.delete(x)) q.push(env.DB.prepare('DELETE FROM favs WHERE uid = ?1 AND st = ?2').bind(s.uid, x));
  for (const x of add) {
    if (have.has(x)) continue;
    if (have.size >= MAX_FAVS) { full = true; continue; }
    have.add(x); ins(x);
  }
  if (q.length) await env.DB.batch(q);
  const f = await env.DB.prepare('SELECT st FROM favs WHERE uid = ?1 ORDER BY at, st').bind(s.uid).all();
  return json({ ok: true, favs: f.results.map(r => r.st), dropped, full });
}

// "Moje prijave sa mape": the driver's reports and photos sent while signed in
async function nalogDoprinosi(request, env) {
  const s = await sessionOf(request, env);
  if (!s) return bad('auth', 401);
  const all = sql => env.DB.prepare(sql).bind(s.uid).all().then(r => r.results, () => []);
  // a photo that is not approved is reachable by its id alone (moderation), so its id is never shown
  const photos = (await all('SELECT id, st, status, at FROM photos WHERE uid = ?1 ORDER BY at DESC LIMIT 100'))
    .map(x => (x.status === 'ok' ? x : { st: x.st, status: x.status, at: x.at }));
  return json({ ok: true, checkins: await all('SELECT st, s, r, cs, at FROM checkins WHERE uid = ?1 ORDER BY at DESC LIMIT 200'), photos });
}

// everything stored about the account, as a JSON download (photos without the image bytes)
async function nalogIzvoz(request, env) {
  const s = await sessionOf(request, env);
  const u = s && await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(s.uid).first();
  if (!u) return bad('auth', 401);
  const all = (sql, v) => env.DB.prepare(sql).bind(v).all().then(r => r.results, () => []);
  const out = {
    about: 'BlokVolt (www.blokvolt.rs) — podaci sačuvani uz vaš nalog / data stored with your account. Vreme: Unix sekunde (UTC).',
    exported_at: new Date().toISOString(),
    user: { ...u, tesla: !!u.tesla, car_cab: !!u.car_cab, car_opt: !!u.car_opt },
    favourites: await all('SELECT st, at FROM favs WHERE uid = ?1 ORDER BY at, st', s.uid),
    sessions: (await all('SELECT h, at, seen, exp, kind FROM sessions WHERE uid = ?1 ORDER BY at', s.uid))
      .map(x => ({ at: x.at, seen: x.seen, exp: x.exp, kind: x.kind, this_device: x.h === s.h })),
    newsletter: await env.DB.prepare(`SELECT email, lang, topics, freq, status, src, consent_v, created_at, confirmed_at, off_at, off_reason
      FROM subs WHERE email = ?1`).bind(u.email).first(),
    newsletter_issues: await all('SELECT slug, lang, status, at, sent_at FROM pg_queue WHERE email = ?1 ORDER BY id', u.email),
    consents: await all('SELECT kind, granted, text_v, src, at, ip FROM consents WHERE email = ?1 ORDER BY id', u.email),
    checkins: await all('SELECT id, st, s, r, c, n, cs, at, lang, ip FROM checkins WHERE uid = ?1 ORDER BY at', s.uid),
    photos: (await all('SELECT id, st, status, at, cap, w, h, mime, ip FROM photos WHERE uid = ?1 ORDER BY at', s.uid))
      .map(x => { if (x.status !== 'ok') delete x.id; return x; }),         // ids only of approved photos (as doprinosi)
  };
  return new Response(JSON.stringify(out, null, 1), { headers: { ...JSON_HEADERS, 'cache-control': 'no-store',
    'content-disposition': 'attachment; filename="blokvolt-nalog-' + today() + '.json"' } });
}

// deletes the account, its sessions, favourites, codes and newsletter sign-up. The consent history keeps only the
// SHA-256 of the address (proof of past consent without the address); reports and photos stay on the map without the link.
// The rows of the issues keep no address either, and an issue still waiting for this address is not sent.
async function nalogObrisi(request, env, b, ctx) {
  const s = await sessionOf(request, env);
  if (!s) return bad('auth', 401);
  if (b.confirm !== 'OBRISI') return bad('confirm');
  await ensureSchema(env);
  const apple = await env.DB.prepare('SELECT refresh, client_id FROM apple_tokens WHERE uid = ?1').bind(s.uid).first();
  const u = await env.DB.prepare('SELECT email FROM users WHERE id = ?1').bind(s.uid).first();
  const q = [];
  if (u) {
    const sub = await env.DB.prepare('SELECT status, consent_v FROM subs WHERE email = ?1').bind(u.email).first();
    if (sub && sub.status !== 'off') {
      q.push(env.DB.prepare(`INSERT INTO consents (email, kind, granted, text_v, src, at, ip) VALUES (?1, 'pregled', 0, ?2, 'brisanje-naloga', ?3, ?4)`)
        .bind(u.email, sub.consent_v || CONSENT_V, now(), await ipHash(request, env)));
    }
    q.push(env.DB.prepare('UPDATE consents SET email = ?1 WHERE email = ?2').bind('sha256:' + await sha256(u.email), u.email),
      env.DB.prepare('DELETE FROM subs WHERE email = ?1').bind(u.email),
      env.DB.prepare('DELETE FROM auth_codes WHERE email = ?1').bind(u.email),
      env.DB.prepare(`UPDATE pg_queue SET email = NULL, status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END,
        note = CASE WHEN status = 'queued' THEN 'obrisan' ELSE note END WHERE email = ?1`).bind(u.email));
  }
  q.push(env.DB.prepare('DELETE FROM favs WHERE uid = ?1').bind(s.uid),
    env.DB.prepare('DELETE FROM sessions WHERE uid = ?1').bind(s.uid),
    env.DB.prepare('DELETE FROM apple_tokens WHERE uid = ?1').bind(s.uid),
    env.DB.prepare('DELETE FROM users WHERE id = ?1').bind(s.uid));
  await env.DB.batch(q);
  if (apple && appleOn(env)) background(ctx, appleRevoke(env, apple));       // the sign-in with Apple ends at Apple too
  for (const t of ['checkins', 'photos']) {
    try { await env.DB.prepare(`UPDATE ${t} SET uid = NULL WHERE uid = ?1`).bind(s.uid).run(); } catch (e) { /* no such table */ }
  }
  return jsonC({ ok: true }, sessionCookies(env, ''));
}

// the newsletter section of the account: the address is proved by the sign-in, so "on" needs no confirmation mail
async function nalogPregled(request, env, b) {
  const s = await sessionOf(request, env);
  const u = s && await env.DB.prepare('SELECT id, email, lang FROM users WHERE id = ?1').bind(s.uid).first();
  if (!u) return bad('auth', 401);
  if (typeof b.on !== 'boolean') return bad('on');
  const topics = topicsOf(b.topics);
  if (topics === null) return bad('topics');
  if (b.freq !== undefined && b.freq !== 'w' && b.freq !== 'm') return bad('freq');
  if (b.lang !== undefined && !LANGS.has(b.lang)) return bad('lang');
  const cur = await env.DB.prepare('SELECT status, token FROM subs WHERE email = ?1').bind(u.email).first();
  const t = now(), ip = await ipHash(request, env), q = [], was = cur ? cur.status : 'off';
  const consent = on => env.DB.prepare(`INSERT INTO consents (email, kind, granted, text_v, src, at, ip) VALUES (?1, 'pregled', ?2, ?3, 'nalog', ?4, ?5)`)
    .bind(u.email, on ? 1 : 0, CONSENT_V, t, ip);
  const token = (cur && cur.token) || randHex(16);
  if (b.on) {
    q.push(env.DB.prepare(`INSERT INTO subs (email, uid, lang, topics, freq, status, token, src, consent_v, created_at, confirmed_at)
      VALUES (?1, ?2, COALESCE(?3, ?4), COALESCE(?5, ?6), COALESCE(?7, 'w'), 'on', ?8, 'nalog', ?9, ?10, ?10)
      ON CONFLICT (email) DO UPDATE SET uid = ?2, lang = COALESCE(?3, subs.lang), topics = COALESCE(?5, subs.topics), freq = COALESCE(?7, subs.freq),
        status = 'on', confirmed_at = CASE WHEN subs.status = 'on' THEN subs.confirmed_at ELSE ?10 END,
        src = CASE WHEN subs.status = 'on' THEN subs.src ELSE 'nalog' END,
        consent_v = CASE WHEN subs.status = 'on' THEN subs.consent_v ELSE ?9 END, off_at = NULL, off_reason = NULL`)
      .bind(u.email, u.id, b.lang || null, u.lang || 'sr', topics || null, DEFAULT_TOPICS, b.freq || null, token, CONSENT_V, t));
    if (was !== 'on') q.push(consent(true));
  } else if (cur) {
    q.push(env.DB.prepare(`UPDATE subs SET lang = COALESCE(?2, lang), topics = COALESCE(?3, topics), freq = COALESCE(?4, freq),
      status = 'off', off_at = CASE WHEN status = 'off' THEN off_at ELSE ?5 END, off_reason = CASE WHEN status = 'off' THEN off_reason ELSE 'nalog' END
      WHERE email = ?1`).bind(u.email, b.lang || null, topics || null, b.freq || null, t));
    if (was !== 'off') q.push(consent(false));
  }
  if (q.length) await env.DB.batch(q);
  if (b.on) await unsuppress(env, u.email, ['bounce', 'complaint']);   // an explicit act with a proved address
  const sub = await env.DB.prepare('SELECT status, topics, freq, lang FROM subs WHERE email = ?1').bind(u.email).first();
  if (b.on && was !== 'on' && mailOn(env)) await sendMail(env, mailWelcome(env, sub.lang, u.email, token));   // a failed welcome changes nothing
  return json({ ok: true, sub: sub ? subOut(sub) : null });
}

// ---------------------------------------------------------------- the newsletter without an account
// a sign-up waits for the click in the confirmation mail; one that is already on stays as it is (and nothing is sent)
async function subscribe(request, env, email, o) {
  const cur = await env.DB.prepare('SELECT status, token FROM subs WHERE email = ?1').bind(email).first();
  if (cur && cur.status === 'on') return true;
  const t = now(), token = (cur && cur.token) || randHex(16);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO subs (email, uid, lang, topics, freq, status, token, src, consent_v, created_at)
      VALUES (?1, ?2, ?3, COALESCE(?4, ?5), 'w', 'pending', ?6, ?7, ?8, ?9)
      ON CONFLICT (email) DO UPDATE SET uid = COALESCE(subs.uid, ?2), lang = ?3, topics = COALESCE(?4, subs.topics), status = 'pending',
        src = ?7, consent_v = ?8, created_at = ?9, confirmed_at = NULL, off_at = NULL, off_reason = NULL`)
      .bind(email, o.uid || null, o.lang, o.topics || null, DEFAULT_TOPICS, token, o.src, CONSENT_V, t),
    env.DB.prepare(`INSERT INTO consents (email, kind, granted, text_v, src, at, ip) VALUES (?1, 'pregled', 1, ?2, ?3, ?4, ?5)`)
      .bind(email, CONSENT_V, o.src, t, await ipHash(request, env)),
  ]);
  return sendMail(env, mailConfirm(env, o.lang, email, token, t));
}

// {email, lang, topics?, src, hp, t} — or {token, src} from the unsubscribe page ("Prijavite se ponovo"). The answer is
// the same, and comes as fast, for a new address, one that is on already or one that is suppressed: the sign-up and its
// mail are done after it. src is kept only when it is a page path.
async function postaPrijava(request, env, b, ctx) {
  if (b.hp) return json({ ok: true });
  if (typeof b.t === 'number' && b.t < 1500) return bad('too fast', 429);
  let email = normEmail(b.email), lang = langOf(b.lang);
  if (!email && TOK32.test(String(b.token || ''))) {
    await ensureSchema(env);
    const row = await env.DB.prepare('SELECT email, lang FROM subs WHERE token = ?1').bind(b.token).first();
    if (row) { email = row.email; lang = LANGS.has(b.lang) ? b.lang : langOf(row.lang); }
  }
  if (!email) return bad('email');
  const topics = topicsOf(b.topics);
  if (!mailOn(env)) return bad('mail_off', 503);
  await ensureSchema(env);
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'pp:' + ip, LIMIT.subIp)) || !(await allow(env, 'pe:' + await mailKey(email), LIMIT.subMail)) ||
    !(await allow(env, 'mx:all', mailCap(env)))) return bad('limit', 429);
  background(ctx, subscribe(request, env, email, { lang, uid: null, src: pagePath(b.src), topics: topics || null })
    .then(sent => { if (!sent) console.log('mail not sent: confirm'); }));
  return json({ ok: true });
}

// the button "Potvrđujem prijavu" on /pregled/potvrda/ (the page itself only shows the state, so a scanner that opens
// the link confirms nothing)
async function postaPotvrdi(request, env, b) {
  const token = String(b.token || '');
  if (!TOK32.test(token)) return bad('token');
  await ensureSchema(env);
  const row = await env.DB.prepare('SELECT email, status, lang, consent_v FROM subs WHERE token = ?1').bind(token).first();
  if (!row || row.status === 'off') return bad('token');                // unknown, expired, or unsubscribed since
  if (row.status === 'pending') {
    const t = now();
    const up = await env.DB.prepare(`UPDATE subs SET status = 'on', confirmed_at = ?1 WHERE token = ?2 AND status = 'pending'`).bind(t, token).run();
    if (up.meta && up.meta.changes) {
      await env.DB.prepare(`INSERT INTO consents (email, kind, granted, text_v, src, at, ip) VALUES (?1, 'pregled', 1, ?2, 'confirm-click', ?3, ?4)`)
        .bind(row.email, row.consent_v || CONSENT_V, t, await ipHash(request, env)).run();
      await unsuppress(env, row.email, ['bounce', 'complaint']);       // a new, explicit consent from a working mailbox
      if (mailOn(env)) await sendMail(env, mailWelcome(env, langOf(row.lang), row.email, token));
    }
  }
  return json({ ok: true, status: 'on', email_masked: maskEmail(row.email), lang: row.lang });
}

async function postaStanje(request, env, url) {
  const token = url.searchParams.get('t') || '';
  if (!TOK32.test(token)) return bad('token', 404);
  await ensureSchema(env);
  const row = await env.DB.prepare('SELECT email, status, topics, freq, lang FROM subs WHERE token = ?1').bind(token).first();
  if (!row) return bad('token', 404);
  return json({ ok: true, ...subOut(row), email_masked: maskEmail(row.email) });
}

// topics, frequency and language, by the token from the mail or by the session
async function postaPodesavanja(request, env, b) {
  await ensureSchema(env);
  let row = null;
  if (b.token !== undefined) {
    if (!TOK32.test(String(b.token))) return bad('token', 404);
    row = await env.DB.prepare('SELECT email FROM subs WHERE token = ?1').bind(b.token).first();
  } else {
    const s = await sessionOf(request, env);
    const u = s && await env.DB.prepare('SELECT email FROM users WHERE id = ?1').bind(s.uid).first();
    if (!u) return bad('auth', 401);
    row = await env.DB.prepare('SELECT email FROM subs WHERE email = ?1').bind(u.email).first();
  }
  if (!row) return bad('token', 404);
  const topics = topicsOf(b.topics);
  if (topics === null) return bad('topics');
  if (b.freq !== undefined && b.freq !== 'w' && b.freq !== 'm') return bad('freq');
  if (b.lang !== undefined && !LANGS.has(b.lang)) return bad('lang');
  await env.DB.prepare('UPDATE subs SET topics = COALESCE(?2, topics), freq = COALESCE(?3, freq), lang = COALESCE(?4, lang) WHERE email = ?1')
    .bind(row.email, topics || null, b.freq || null, b.lang || null).run();
  const out = await env.DB.prepare('SELECT email, status, topics, freq, lang FROM subs WHERE email = ?1').bind(row.email).first();
  return json({ ok: true, ...subOut(out), email_masked: maskEmail(out.email) });
}

// RFC 8058 one-click (POST ?t=…, empty body or List-Unsubscribe=One-Click; no origin check: mail providers call it) and
// the button on /pregled/odjava/ (JSON {token}). Idempotent: 200 for every valid token.
async function postaOdjava(request, env, url) {
  let token = url.searchParams.get('t') || '', src = 'one-click';
  if (/^application\/json\b/i.test(request.headers.get('content-type') || '')) {
    const b = await readBody(request);
    if (b && b.token) { token = String(b.token); src = 'odjava'; }
  }
  if (!TOK32.test(token)) return bad('token', 404);
  await ensureSchema(env);
  const row = await env.DB.prepare('SELECT email, status, lang, consent_v FROM subs WHERE token = ?1').bind(token).first();
  if (!row) return bad('token', 404);
  const t = now();
  const up = await env.DB.prepare(`UPDATE subs SET status = 'off', off_at = ?1, off_reason = 'link' WHERE token = ?2 AND status != 'off'`).bind(t, token).run();
  if (up.meta && up.meta.changes) {
    await env.DB.prepare(`INSERT INTO consents (email, kind, granted, text_v, src, at, ip) VALUES (?1, 'pregled', 0, ?2, ?3, ?4, ?5)`)
      .bind(row.email, row.consent_v || CONSENT_V, src, t, await ipHash(request, env)).run();
  }
  return json({ ok: true, status: 'off', email_masked: maskEmail(row.email), lang: row.lang });
}

// ---------------------------------------------------------------- Resend's webhook: bounces and spam complaints
// Resend → Webhooks → endpoint https://www.blokvolt.rs/api/posta/resend, events email.bounced and email.complained; its
// signing secret ("whsec_…") is the Pages secret RESEND_WEBHOOK_SECRET. Svix signs "<svix-id>.<svix-timestamp>.<body>"
// with HMAC-SHA256 (key: the base64 after "whsec_"); svix-signature holds one or more "v1,<base64>". A timestamp more
// than 5 minutes from our clock is refused (replays). A hard bounce (bounce.type "Permanent", or no type) and a
// complaint switch the newsletter of the address off and put the address on the suppression list; everything else is
// acknowledged and ignored. Handling an event twice changes nothing. One Resend team sends for BlokVolt and Evolako, and
// every endpoint of the team receives the events of both: only mail sent from our own domain (MAIL_FROM) counts here,
// so the other brand's recipients are neither suppressed nor stored.
const b64bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
// "BlokVolt <obavestenja@mail.blokvolt.com>" or a bare address → "mail.blokvolt.com"; anything else → ""
const senderDomain = s => {
  const v = String(s || '').trim(), a = (v.match(/<\s*([^<>\s]+)\s*>$/) || [])[1] || v;
  return /^[^@\s]+@[A-Za-z0-9.-]+$/.test(a) ? a.split('@')[1].toLowerCase() : '';
};
const bytesB64 = a => btoa(String.fromCharCode(...new Uint8Array(a)));
async function svixOk(request, body, secret) {
  const id = request.headers.get('svix-id') || '', ts = request.headers.get('svix-timestamp') || '';
  const sigs = (request.headers.get('svix-signature') || '').split(' ').filter(Boolean);
  if (!id || id.length > 200 || !/^\d{1,12}$/.test(ts) || !sigs.length) return false;
  if (Math.abs(now() - Number(ts)) > WEBHOOK_SKEW_S) return false;
  const key = await crypto.subtle.importKey('raw', b64bytes(secret.slice(6)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = bytesB64(await crypto.subtle.sign('HMAC', key, enc.encode(id + '.' + ts + '.' + body)));
  let ok = false;
  for (const x of sigs.slice(0, 10)) {                                  // every entry is compared, in constant time
    const i = x.indexOf(',');
    if (i > 0 && x.slice(0, i) === 'v1' && same(x.slice(i + 1), want)) ok = true;
  }
  return ok;
}
// the newsletter of this address goes off (with a closing consent row) and the address is not mailed again
async function suppress(env, email, reason) {
  const t = now();
  const sub = await env.DB.prepare('SELECT status, consent_v FROM subs WHERE email = ?1').bind(email).first();
  const q = [env.DB.prepare(`INSERT INTO suppressions (email_hash, reason, at) VALUES (?1, ?2, ?3)
    ON CONFLICT (email_hash) DO UPDATE SET reason = ?2, at = ?3`).bind(await sha256(email), reason, t)];
  if (sub && sub.status !== 'off') {
    q.push(env.DB.prepare(`UPDATE subs SET status = 'off', off_at = ?2, off_reason = ?3 WHERE email = ?1 AND status != 'off'`).bind(email, t, reason),
      env.DB.prepare(`INSERT INTO consents (email, kind, granted, text_v, src, at, ip) VALUES (?1, 'pregled', 0, ?2, ?3, ?4, NULL)`)
        .bind(email, sub.consent_v || CONSENT_V, reason, t));
  }
  await env.DB.batch(q);
}
async function postaResend(request, env) {
  const secret = String(env.RESEND_WEBHOOK_SECRET || '');
  if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret)) return bad('webhook_off', 503);
  if (Number(request.headers.get('content-length') || 0) > 262144) return bad('size', 413);
  const body = await request.text();
  if (body.length > 262144) return bad('size', 413);
  let valid = false;
  try { valid = await svixOk(request, body, secret); } catch (e) { valid = false; }
  if (!valid) return bad('signature', 401);
  let ev;
  try { ev = JSON.parse(body); } catch (e) { return bad('json'); }
  const d = (ev && ev.data) || {}, bt = d.bounce && d.bounce.type;
  const ours = senderDomain(env.MAIL_FROM || MAIL_FROM);
  if (!ours || senderDomain(d.from) !== ours) return json({ ok: true, ignored: true, other_sender: true });
  const reason = ev && ev.type === 'email.complained' ? 'complaint'
    : ev && ev.type === 'email.bounced' && (!bt || /^permanent$/i.test(String(bt))) ? 'bounce' : null;
  if (!reason) return json({ ok: true, ignored: true });                  // soft bounces and all other events
  await ensureSchema(env);
  const to = [...new Set((Array.isArray(d.to) ? d.to : [d.to]).map(normEmail).filter(Boolean))].slice(0, 50);
  for (const email of to) await suppress(env, email, reason);
  return json({ ok: true, suppressed: to.length });
}

// counts for the owner; the cleanup runs first, so expired sign-ups are not counted. pregled: the issues — rows by status,
// clicks per link, previews, today's sends against the cap.
async function adminPosta(request, env) {
  await ensureSchema(env);
  await housekeeping(env);
  const n = async sql => ((await env.DB.prepare(sql).first()) || {}).n || 0;
  const by = await env.DB.prepare(`SELECT lang, COUNT(*) AS n FROM subs WHERE status = 'on' GROUP BY lang`).all();
  return json({ ok: true, users: await n('SELECT COUNT(*) AS n FROM users'), subs_on: await n(`SELECT COUNT(*) AS n FROM subs WHERE status = 'on'`),
    subs_pending: await n(`SELECT COUNT(*) AS n FROM subs WHERE status = 'pending'`), subs_off: await n(`SELECT COUNT(*) AS n FROM subs WHERE status = 'off'`),
    suppressed: await n('SELECT COUNT(*) AS n FROM suppressions'),
    by_lang: Object.fromEntries(by.results.map(r => [r.lang || '?', r.n])), pregled: await pgStats(request, env) });
}

// ================================================================ sending the issues (docs/RUNBOOK.md 3.27, "Sending the issues")
// build.py writes every issue of content/pregled/ as /pregled-mail/<slug>.json — the e-mail in sr, en and ru: a head, the
// sections by topic (uvod goes to everyone), a foot with {{PREFS}} and {{UNSUB}} for the reader's own links; every other
// link goes through the click counter GET /api/posta/klik — and lists them in /pregled-mail/index.json. The worker reads
// both through env.ASSETS. POST /api/posta/tick (a GitHub Actions schedule, .github/workflows/pregled-tick.yml; normal
// /api requests also start one in the background, at most every 10 minutes) does the work, one tick at a time (the
// one-row table pg_lock: a tick starts only when none runs and the last one started a minute ago), for every issue:
//   preview  — once per content hash: the issue in sr, en and ru to the team address (MAIL_REPLY_TO) and nowhere else,
//              subject "[PREVIEW <first 8 of the hash>] …", without List-Unsubscribe; recorded in pg_previews;
//   approved — when approved_hash is a previewed hash and still the file's hash, and send_at has passed: one row per reader
//              in pg_queue (newsletter on; a topic of the issue among the reader's topics; a monthly reader only while no
//              other issue of that calendar month is queued or sent to them), once per issue (pg_issues). A hash that does
//              not match sends nothing and the team one notice a day per issue and reason;
//   stopped  — its rows still queued are cancelled.
// Then the queued rows, oldest first, within the budget: PREGLED_DAILY_CAP newsletter mails per UTC day (default 30; 0
// pauses the sending), 25 a tick (10 in the background), paced for Resend's 2 requests a second, and within 45 D1 calls and
// fetches (the free plan allows 50 per request; 30 in the background, next to the request's own). Every mail is made at
// the moment it is sent, for the reader's current language and topics; a reader who unsubscribed meanwhile, whose topics
// no longer match or whose address was suppressed is skipped (cancelled). List-Unsubscribe as in the welcome mail, and an
// Idempotency-Key per issue and address, so a tick that died after sending never sends twice (Resend keeps keys a day).
// A 429, a 5xx or a timeout ends the tick and the row waits (failed after 5 attempts); 401 or 403 (the key or the domain)
// ends it without counting an attempt and tells the team. The answer has counts only, never an address.
const PG_GAP_S = 60, PG_AUTO_GAP_S = 600;          // POST /api/posta/tick: one a minute; the background tick: one every 10 minutes
const PG_MAX = 25, PG_AUTO_MAX = 10;                // newsletter mails a tick
const PG_SUB = 45, PG_AUTO_SUB = 30;                // D1 calls and fetches a tick may use
const PG_CAP = 30;                                  // newsletter mails a UTC day, unless PREGLED_DAILY_CAP says otherwise
const PG_TRIES = 5;                                 // attempts before a row is 'failed'
const PG_PACE_MS = 550;                             // Resend: 2 requests a second for the whole team (Evolako sends too)
const PG_HOLD_S = 600;                              // a tick that died holds the lock at most this long
const PG_KEEP_S = 60 * DAY_S;                       // the address of a finished row is removed after 60 days (housekeeping)
const PG_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
const PG_LINK = /^https:\/\/(www\.blokvolt\.rs|blokvolt\.com)\/[^\s"<>\\]*$/;   // the same rule as scripts/pregled.py
const PG_TOPICS = ['vesti', 'cene', 'punjaci'];     // the topics an issue has sections for; 'moji' comes later
const PG_HASH = /^[0-9a-f]{64}$/;
const pgCap = env => {
  const v = String(env.PREGLED_DAILY_CAP == null ? '' : env.PREGLED_DAILY_CAP).trim();
  return /^\d{1,6}$/.test(v) ? Number(v) : PG_CAP;
};
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

// a JSON file of the site, read through env.ASSETS; null when it is missing or broken
async function assetJson(env, base, path) {
  try {
    const r = await env.ASSETS.fetch(new Request(new URL(path, base)));
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

// the background tick: normal /api requests start one after their answer, at most every 10 minutes. The time of this
// isolate's last start is checked first, so a normal request costs nothing more; the D1 lock keeps it to one every 10
// minutes across isolates.
let PG_AUTO_AT = 0;
function pgAuto(request, env, ctx, path) {
  if (!CFG.pregled || !env.DB || !mailOn(env) || !ctx || !ctx.waitUntil || path.startsWith('/api/posta/tick')) return;
  const t = Date.now();
  if (t - PG_AUTO_AT < PG_AUTO_GAP_S * 1000) return;
  PG_AUTO_AT = t;
  ctx.waitUntil(pgTick(env, request.url, { gap: PG_AUTO_GAP_S, max: PG_AUTO_MAX, sub: PG_AUTO_SUB, ms: 20000 })
    .then(r => { if (!r.skipped) console.log('pregled tick (background): ' + JSON.stringify(r)); })
    .catch(e => console.log('pregled tick (background): ' + (e && e.message))));
}

// POST /api/posta/tick — public, no origin check (GitHub Actions calls it), idempotent: a second call within a minute
// answers {skipped: "busy"}.
async function postaTick(request, env) {
  if (!CFG.pregled) return json({ ok: true, skipped: 'off' });
  if (!mailOn(env)) return bad('mail_off', 503);
  const r = await pgTick(env, request.url, { gap: PG_GAP_S, max: PG_MAX, sub: PG_SUB, ms: 60000 });
  if (!r.skipped) console.log('pregled tick: ' + JSON.stringify(r));
  return json(r, r.ok ? 200 : 503);
}

async function pgTick(env, base, o) {
  const fresh = !SCHEMA_OK;
  await ensureSchema(env);
  const t = now();
  const lock = await env.DB.prepare(`INSERT INTO pg_lock (id, at, until) VALUES (1, ?1, ?2)
    ON CONFLICT (id) DO UPDATE SET at = ?1, until = ?2 WHERE pg_lock.at <= ?3 AND pg_lock.until <= ?1 RETURNING at`)
    .bind(t, t + PG_HOLD_S, t - o.gap).first();
  if (!lock) return { ok: true, skipped: 'busy' };
  const w = { env, base, o, t, sub: (fresh ? 7 : 0) + 2, files: new Map(), calls: 0, end: Date.now() + o.ms };
  try {
    return await pgWork(w);
  } finally {
    // released; the next tick may start `gap` seconds after this one started
    await env.DB.prepare('UPDATE pg_lock SET until = 0 WHERE id = 1 AND at = ?1').bind(t).run().catch(() => {});
  }
}

async function pgWork(w) {
  const { env, t } = w;
  const idx = await assetJson(env, w.base, '/pregled-mail/index.json');
  w.sub++;
  if (!idx || !Array.isArray(idx.issues)) return { ok: false, error: 'no_index' };
  const [pv, st, qd, sd] = (await env.DB.batch([
    env.DB.prepare('SELECT slug, hash FROM pg_previews'),
    env.DB.prepare('SELECT slug, enqueued_at, stopped_at FROM pg_issues'),
    env.DB.prepare(`SELECT slug, COUNT(*) AS n FROM pg_queue WHERE status = 'queued' GROUP BY slug`),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM pg_queue WHERE status = 'sent' AND sent_at >= ?1`).bind(Math.floor(t / DAY_S) * DAY_S),
  ])).map(r => r.results);
  w.sub++;
  const previewed = new Set(pv.map(r => r.slug + ' ' + r.hash)), state = new Map(st.map(r => [r.slug, r]));
  const queued = new Map(qd.map(r => [r.slug, r.n]));
  const out = { ok: true, issues: [], sent: 0, sent_today: (sd[0] || {}).n || 0, cap: pgCap(env) }, ready = [];
  for (const it of idx.issues) {
    if (!it || typeof it !== 'object' || !PG_SLUG.test(String(it.slug)) || !PG_HASH.test(String(it.hash))) continue;
    const s = state.get(it.slug) || {}, r = { slug: it.slug, action: 'none', queued: queued.get(it.slug) || 0 };
    out.issues.push(r);
    if (it.status === 'preview') {
      r.action = previewed.has(it.slug + ' ' + it.hash) ? 'previewed' : await pgPreview(w, it);
    } else if (it.status === 'stopped') {
      r.action = 'stopped';
      if (r.queued) {
        r.cancelled = (await env.DB.prepare(`UPDATE pg_queue SET status = 'cancelled', note = 'stopped' WHERE slug = ?1 AND status = 'queued'`).bind(it.slug).run()).meta.changes;
        w.sub++;
        r.queued = 0;
      }
    } else if (it.status === 'approved') {
      if (s.stopped_at) { r.action = 'stopped'; continue; }                 // POST /api/admin/posta {stop}
      if (s.enqueued_at && !r.queued) { r.action = 'done'; continue; }
      const ah = String(it.approved_hash || '');
      const why = !previewed.has(it.slug + ' ' + ah) ? 'not_previewed' : ah !== it.hash ? 'hash_changed' : '';
      if (why) {
        r.action = 'blocked';
        r.reason = why;
        const pvs = pv.filter(x => x.slug === it.slug).map(x => x.hash.slice(0, 8));
        await pgNotice(w, it.slug, why, why === 'hash_changed'
          ? `Выпуск ${it.slug} не отправлен: текст изменился после одобрения (approved_hash ${ah.slice(0, 8) || '—'}, сейчас ${it.hash.slice(0, 8)}). ` +
            'Нужны новое превью и одобрение: status: preview и деплой, потом approved_hash нового превью и status: approved.'
          : `Выпуск ${it.slug} не отправлен: хэш одобрения не совпадает с превью (approved_hash ${ah.slice(0, 8)}; превью этого выпуска: ` +
            (pvs.length ? pvs.join(', ') : 'не было') + '). Одобрить можно только хэш из темы превью: [PREVIEW …].');
        continue;
      }
      if (!s.enqueued_at) {
        if (!(Date.parse(it.send_at) <= t * 1000)) { r.action = 'waiting'; r.send_at = it.send_at; continue; }
        r.queued = await pgEnqueue(w, it);
        r.action = 'enqueued';
      } else r.action = 'sending';
      if (r.queued) ready.push(it);
    }
  }
  if (ready.length) await pgSend(w, ready, out);
  return out;
}

// the issue's file, checked against the index (same hash, three languages); read once a tick
async function pgIssue(w, it) {
  if (!w.files.has(it.slug)) {
    const f = await assetJson(w.env, w.base, '/pregled-mail/' + it.slug + '.json');
    w.sub++;
    const ok = f && f.hash === it.hash && f.langs && [...LANGS].every(l => f.langs[l] && Array.isArray(f.langs[l].sections));
    w.files.set(it.slug, ok ? f : null);
  }
  return w.files.get(it.slug);
}

// one issue in one language for one reader: the head, the intro, the sections of the reader's topics (every section for a
// preview: topics null) and the foot, with the reader's own links in place of {{PREFS}} and {{UNSUB}} (the same pages
// the welcome mail links to; a preview gets /pregled/). n: how many sections of the reader's topics are in it.
function pgMail(env, issue, lang, topics, token) {
  const L = issue.langs[lang] || issue.langs.sr, S = siteOf(env) + lpre(lang);
  const prefs = token ? S + '/pregled/odjava/?t=' + token + '&teme=1' : S + '/pregled/';
  const out = token ? S + '/pregled/odjava/?t=' + token : S + '/pregled/';
  const secs = L.sections.filter(s => s.topic === 'uvod' || !topics || topics.includes(s.topic));
  const put = (s, e) => s.split('{{PREFS}}').join(e(prefs)).split('{{UNSUB}}').join(e(out));
  return { subject: L.subject, html: put(L.head_html + secs.map(s => s.html).join('') + L.foot_html, esc),
    text: put(L.head_text + secs.map(s => s.text).join('') + L.foot_text, x => x), n: secs.filter(s => s.topic !== 'uvod').length };
}

// the three previews of a new hash; recorded only when all three went out (the next tick tries again, and the
// Idempotency-Key keeps the ones already sent from going twice)
async function pgPreview(w, it) {
  const to = normEmail(replyTo(w.env));
  if (!to) return 'no_team_address';
  if (w.sub + 8 > w.o.sub) return 'later';                              // the budget of this tick: the next one sends it
  const issue = await pgIssue(w, it);
  if (!issue) return 'no_file';
  for (const lang of LANGS) {
    if (w.calls++ && !devMode(w.env)) await sleep(PG_PACE_MS);
    const m = pgMail(w.env, issue, lang, null, null);
    const r = await deliver(w.env, { to, subject: '[PREVIEW ' + it.hash.slice(0, 8) + '] ' + m.subject, html: m.html, text: m.text, kind: 'preview',
      idem: 'pregled-preview-' + it.slug + '-' + it.hash.slice(0, 16) + '-' + lang, tags: [{ name: 'kind', value: 'preview' }, { name: 'issue', value: it.slug }] }, true);
    w.sub++;
    if (!r.ok) return 'preview_failed';
  }
  await w.env.DB.prepare('INSERT OR IGNORE INTO pg_previews (slug, hash, at) VALUES (?1, ?2, ?3)').bind(it.slug, it.hash, now()).run();
  w.sub++;
  return 'preview_sent';
}

// one row per reader, once per issue; the number of rows
async function pgEnqueue(w, it) {
  const { env } = w, t = now();
  const topics = (Array.isArray(it.topics) ? it.topics : []).filter(x => PG_TOPICS.includes(x));
  const month = /^\d{4}-\d{2}$/.test(String(it.month)) ? it.month : String(it.date || '').slice(0, 7);
  const q = [];
  if (topics.length) {
    // the reader's topics ("vesti,cene") contain one of the issue's; a monthly reader has no other issue of this month
    const like = topics.map((_, i) => `(',' || COALESCE(s.topics, ?4) || ',') LIKE ?${i + 5}`).join(' OR ');
    q.push(env.DB.prepare(`INSERT OR IGNORE INTO pg_queue (slug, email, lang, topics, month, status, attempts, at)
      SELECT ?1, s.email, s.lang, s.topics, ?2, 'queued', 0, ?3 FROM subs s
      WHERE s.status = 'on' AND (${like}) AND (COALESCE(s.freq, 'w') != 'm' OR NOT EXISTS (SELECT 1 FROM pg_queue x
        WHERE x.email = s.email AND x.month = ?2 AND x.slug != ?1 AND x.status IN ('queued', 'sent')))`)
      .bind(it.slug, month, t, DEFAULT_TOPICS, ...topics.map(x => '%,' + x + ',%')));
  }
  q.push(env.DB.prepare(`INSERT INTO pg_issues (slug, hash, enqueued_at, queued) VALUES (?1, ?2, ?3, (SELECT COUNT(*) FROM pg_queue WHERE slug = ?1))
    ON CONFLICT (slug) DO UPDATE SET hash = ?2, enqueued_at = ?3, queued = excluded.queued`).bind(it.slug, it.hash, t));
  const r = await env.DB.batch(q);
  w.sub++;
  return topics.length ? r[0].meta.changes : 0;
}

// the queued rows of the issues that may be sent, oldest first, within the budget
async function pgSend(w, ready, out) {
  const { env } = w, by = new Map(out.issues.map(r => [r.slug, r]));
  const left = Math.min(w.o.max, out.cap - out.sent_today);
  if (left <= 0) { out.stop = 'cap'; return; }
  const slugs = ready.map(i => i.slug);
  const rows = (await env.DB.prepare(`SELECT q.id, q.slug, q.email, q.lang AS qlang, q.attempts, s.status AS sst, s.token, s.lang AS slang, s.topics AS stopics
    FROM pg_queue q LEFT JOIN subs s ON s.email = q.email WHERE q.status = 'queued' AND q.slug IN (${slugs.map((_, i) => '?' + (i + 2)).join(', ')})
    ORDER BY q.id LIMIT ?1`).bind(Math.min(50, left + 20), ...slugs).all()).results;
  w.sub++;
  // the suppression list for the whole batch at once (SHA-256 of the address, as suppressed() looks it up)
  const hs = await Promise.all(rows.map(r => (r.email ? sha256(r.email) : '')));
  const sup = new Set(hs.length ? (await env.DB.prepare(`SELECT email_hash FROM suppressions WHERE email_hash IN (${hs.map((_, i) => '?' + (i + 1)).join(', ')})`)
    .bind(...hs).all()).results.map(r => r.email_hash) : []);
  w.sub++;
  const upd = [], set = (sql, ...v) => upd.push(env.DB.prepare(sql).bind(...v));
  const count = (row, k) => { const r = by.get(row.slug); r[k] = (r[k] || 0) + 1; r.queued--; };   // a row that leaves the queue
  const cancel = (row, why) => { set(`UPDATE pg_queue SET status = 'cancelled', note = ?2 WHERE id = ?1`, row.id, why); count(row, 'cancelled'); };
  try {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (out.sent >= left) break;
      if (w.sub + 3 > w.o.sub) { out.stop = 'budget'; break; }
      if (Date.now() > w.end) { out.stop = 'time'; break; }
      if (!row.email || row.sst !== 'on' || !row.token) { cancel(row, 'off'); continue; }   // unsubscribed (or deleted) since the enqueue
      if (sup.has(hs[i])) { cancel(row, 'suppressed'); continue; }
      const issue = await pgIssue(w, ready.find(x => x.slug === row.slug));
      if (!issue) { out.stop = 'no_file'; break; }
      const lang = langOf(row.slang || row.qlang);
      const m = pgMail(env, issue, lang, (row.stopics || DEFAULT_TOPICS).split(','), row.token);
      if (!m.n) { cancel(row, 'topics'); continue; }                         // the reader's topics changed since the enqueue
      if (w.calls++ && !devMode(env)) await sleep(PG_PACE_MS);
      const r = await deliver(env, { to: row.email, subject: m.subject, html: m.html, text: m.text, kind: 'pregled',
        unsub: siteOf(env) + '/api/posta/odjava?t=' + row.token, idem: 'pregled-' + row.slug + '-' + hs[i].slice(0, 16),
        tags: [{ name: 'kind', value: 'pregled' }, { name: 'issue', value: row.slug }] }, true);
      w.sub++;
      if (r.ok || r.status === 409) {                                         // 409: this Idempotency-Key was sent already
        set(`UPDATE pg_queue SET status = 'sent', attempts = attempts + 1, sent_at = ?2, provider_id = ?3, lang = ?4, note = ?5 WHERE id = ?1`,
          row.id, now(), r.id || null, lang, r.ok ? null : 'resend 409');
        out.sent++;
        count(row, 'sent');
      } else if (r.status === 401 || r.status === 403) {                      // the key or the domain: not this reader's fault
        out.stop = 'resend_' + r.status;
        await pgNotice(w, row.slug, 'resend_' + r.status, `Рассылка выпуска ${row.slug} остановлена: Resend отвечает ${r.status}. ` +
          'Проверьте ключ RESEND_API_KEY в Cloudflare Pages и домен mail.blokvolt.com в Resend. Письма ждут в очереди.');
        break;
      } else if (!r.status || r.status === 429 || r.status >= 500) {           // Resend is busy or down: this row waits
        set(`UPDATE pg_queue SET attempts = attempts + 1, status = CASE WHEN attempts + 1 >= ?2 THEN 'failed' ELSE 'queued' END, note = ?3 WHERE id = ?1`,
          row.id, PG_TRIES, 'resend ' + (r.status || 'timeout'));
        if (row.attempts + 1 >= PG_TRIES) count(row, 'failed');
        out.stop = 'resend_' + (r.status || 'timeout');
        break;
      } else {                                                                // refused (e.g. 422 for this address)
        set(`UPDATE pg_queue SET status = 'failed', attempts = attempts + 1, note = ?2 WHERE id = ?1`, row.id, 'resend ' + r.status);
        count(row, 'failed');
      }
    }
  } finally {
    if (upd.length) { await env.DB.batch(upd); w.sub++; }
  }
  out.sent_today += out.sent;
}

// one notice a day per issue and reason to the team address (in Russian: the team reads it)
async function pgNotice(w, slug, reason, text) {
  const to = normEmail(replyTo(w.env));
  w.sub++;
  if (!to || !(await allow(w.env, 'pgn:' + slug + ':' + reason, 1))) return false;
  if (w.calls++ && !devMode(w.env)) await sleep(PG_PACE_MS);
  const r = await deliver(w.env, { to, subject: 'BlokVolt: Nedeljni pregled ' + slug + ' — не отправлен', html: '<p>' + esc(text) + '</p>',
    text: text + '\n', kind: 'notice', idem: 'pregled-notice-' + slug + '-' + reason + '-' + today() }, true);
  w.sub++;
  return r.ok;
}

// GET /api/posta/klik?i=<slug>&l=<n> — the links in the issues: 302 to link n of the issue's table when it is one of our
// sites, else to /pregled/. Counts clicks per issue, link and day, nothing about the reader (no IP, no cookie).
const PG_LINKS = new Map();                          // slug → {links, at}: cached per isolate for 5 minutes
async function postaKlik(request, env, ctx, url) {
  const slug = url.searchParams.get('i') || '', l = url.searchParams.get('l') || '';
  let to = '';
  if (PG_SLUG.test(slug) && /^[1-9]\d{0,3}$/.test(l)) {
    let c = PG_LINKS.get(slug);
    if (!c || Date.now() - c.at > 300000) {
      const f = await assetJson(env, request.url, '/pregled-mail/' + slug + '.json');
      if (PG_LINKS.size > 50) PG_LINKS.clear();
      PG_LINKS.set(slug, c = { links: f && f.links && typeof f.links === 'object' ? f.links : {}, at: Date.now() });
    }
    const u = c.links[l];
    if (typeof u === 'string' && PG_LINK.test(u)) to = u;
  }
  if (to && request.method === 'GET') {
    ctx.waitUntil(ensureSchema(env).then(() => env.DB.prepare(`INSERT INTO pg_clicks (slug, l, day, n) VALUES (?1, ?2, ?3, 1)
      ON CONFLICT (slug, l, day) DO UPDATE SET n = n + 1`).bind(slug, Number(l), today()).run()).catch(e => console.log('klik: ' + (e && e.message))));
  }
  return new Response(null, { status: 302, headers: { location: to || siteOf(env) + '/pregled/', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

// for GET /api/admin/posta: the issues of the index (newest 20) with their rows by status, previews, clicks per link
async function pgStats(request, env) {
  const idx = await assetJson(env, request.url, '/pregled-mail/index.json');
  const [rows, clicks, pv, st, sd] = (await env.DB.batch([
    env.DB.prepare('SELECT slug, status, COUNT(*) AS n FROM pg_queue GROUP BY slug, status'),
    env.DB.prepare('SELECT slug, l, SUM(n) AS n FROM pg_clicks GROUP BY slug, l ORDER BY slug, l'),
    env.DB.prepare('SELECT slug, hash, at FROM pg_previews ORDER BY at'),
    env.DB.prepare('SELECT slug, hash, enqueued_at, queued, stopped_at FROM pg_issues'),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM pg_queue WHERE status = 'sent' AND sent_at >= ?1`).bind(Math.floor(now() / DAY_S) * DAY_S),
  ])).map(r => r.results);
  const list = ((idx && Array.isArray(idx.issues)) ? idx.issues : []).filter(it => it && PG_SLUG.test(String(it.slug))).slice(-20).reverse();
  const issues = [];
  for (const it of list) {
    const s = st.find(x => x.slug === it.slug) || {}, cl = clicks.filter(x => x.slug === it.slug);
    let links = {};
    if (cl.length) {
      const f = await assetJson(env, request.url, '/pregled-mail/' + it.slug + '.json');
      links = (f && f.links) || {};
    }
    const n = Object.fromEntries(['queued', 'sent', 'failed', 'cancelled'].map(k => [k, (rows.find(x => x.slug === it.slug && x.status === k) || {}).n || 0]));
    issues.push({ slug: it.slug, title: it.title, date: it.date, status: it.status, send_at: it.send_at, hash: String(it.hash || '').slice(0, 8),
      approved_hash: String(it.approved_hash || '').slice(0, 8), previews: pv.filter(x => x.slug === it.slug).map(x => ({ hash: x.hash.slice(0, 8), at: x.at })),
      enqueued_at: s.enqueued_at || null, stopped_at: s.stopped_at || null, rows: n,
      clicks: cl.map(x => ({ l: x.l, n: x.n, url: links[String(x.l)] || null })) });
  }
  return { on: CFG.pregled, cap: pgCap(env), sent_today: (sd[0] || {}).n || 0, issues };
}

// POST /api/admin/posta {"stop": "<slug>"} (owner's key): the issue's rows still queued are cancelled at once, and the tick
// never queues or sends that issue again. The lasting way is status: stopped in its Markdown and a deploy.
async function adminPostaStop(request, env) {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return bad('type', 415);
  const b = await readBody(request);
  const slug = b && String(b.stop || '');
  if (!slug || !PG_SLUG.test(slug)) return bad('stop');
  await ensureSchema(env);
  const t = now();
  const r = await env.DB.batch([
    env.DB.prepare(`UPDATE pg_queue SET status = 'cancelled', note = 'admin' WHERE slug = ?1 AND status = 'queued'`).bind(slug),
    env.DB.prepare(`INSERT INTO pg_issues (slug, stopped_at) VALUES (?1, ?2) ON CONFLICT (slug) DO UPDATE SET stopped_at = ?2`).bind(slug, t),
  ]);
  return json({ ok: true, slug, cancelled: r[0].meta.changes, stopped_at: t });
}

// path → [method, handler]; a known path with another method answers 405. POST handlers get the parsed JSON body.
const ACCOUNT_ROUTES = {
  '/api/nalog/status': ['GET', (rq, env) => json({ ok: true, mail: mailOn(env), apple: true, google: true }, 200, { 'cache-control': 'public, max-age=60' })],
  '/api/nalog/kod': ['POST', nalogKod],
  '/api/nalog/potvrdi': ['POST', nalogPotvrdi],
  '/api/nalog/link': ['POST', nalogLink],
  '/api/nalog/apple': ['POST', nalogIdToken('apple')],
  '/api/nalog/google': ['POST', nalogIdToken('google')],
  '/api/nalog/ja': ['GET', nalogJa],
  '/api/nalog/odjava': ['POST', nalogOdjava],
  '/api/nalog/podesavanja': ['POST', nalogPodesavanja],
  '/api/nalog/omiljeni': ['POST', nalogOmiljeni],
  '/api/nalog/doprinosi': ['GET', nalogDoprinosi],
  '/api/nalog/izvoz': ['GET', nalogIzvoz],
  '/api/nalog/obrisi': ['POST', nalogObrisi],
  '/api/nalog/pregled': ['POST', nalogPregled],
  '/api/posta/prijava': ['POST', postaPrijava],
  '/api/posta/potvrdi': ['POST', postaPotvrdi],
  '/api/posta/stanje': ['GET', postaStanje],
  '/api/posta/podesavanja': ['POST', postaPodesavanja],
  '/api/posta/odjava': ['POST', postaOdjava],
  '/api/posta/resend': ['POST', null],
  '/api/posta/tick': ['POST', null],
  '/api/posta/klik': ['GET', null],
  '/api/admin/posta': ['GET', null],
};

async function accountApi(request, env, ctx, url, p, m) {
  const r = ACCOUNT_ROUTES[p];
  if (!r) return bad('not found', 404);
  // somebody opened the one-click address in a browser: the page with the button (a GET never unsubscribes)
  if (p === '/api/posta/odjava' && m === 'GET') {
    return new Response(null, { status: 303, headers: { location: '/pregled/odjava/?t=' + encodeURIComponent((url.searchParams.get('t') || '').slice(0, 64)), 'cache-control': 'no-store' } });
  }
  if (p === '/api/posta/klik' && m === 'HEAD') return postaKlik(request, env, ctx, url);      // link checkers: redirect, no count
  if (p === '/api/admin/posta' && m === 'POST') {                                          // {"stop": "<slug>"}
    if (!adminOk(request, env)) return bad('not found', 404);
    return sameOrigin(request) ? adminPostaStop(request, env) : bad('origin', 403);
  }
  if (m !== r[0]) return json({ ok: false, error: 'method' }, 405, { allow: r[0] });
  if (Math.random() < 0.02) ctx.waitUntil(ensureSchema(env).then(() => housekeeping(env)).catch(() => {}));
  if (p === '/api/admin/posta') return adminOk(request, env) ? adminPosta(request, env) : bad('not found', 404);
  if (p === '/api/posta/klik') return postaKlik(request, env, ctx, url);
  if (p === '/api/posta/tick') return postaTick(request, env);               // GitHub Actions: no origin, no body
  if (p === '/api/posta/odjava') return postaOdjava(request, env, url);
  if (p === '/api/posta/resend') return postaResend(request, env);           // server to server: signed, no origin
  if (m === 'POST') {
    if (!sameOrigin(request)) return bad('origin', 403);
    if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return bad('type', 415);
    const b = await readBody(request);
    return b ? r[1](request, env, b, ctx) : bad('json');
  }
  return r[1](request, env, url, ctx);
}

// ---------------------------------------------------------------- display currency: the NBS middle rate (RUNBOOK 3.29)
// GET /api/kurs → {"base":"RSD","source":"NBS srednji kurs","date":"2026-10-05","rates":{"EUR":117.4948,"USD":105.0468},
// "fetchedAt":"2026-10-06T06:10:00Z","stale":false} — RSD for one euro / dollar, the middle rate of the National Bank of
// Serbia's exchange list of `date` (the last published list: on a weekend Friday's). Read by blokvolt.rs, the BlokVolt app
// (manifest.json → api.kurs) and evolako.rs, so CORS is open. Upstream: kurs.resenje.org, an open JSON mirror of the NBS
// list (rate = exchange_middle ÷ parity). A good answer is kept ~6 h in the Cloudflare cache and as the last good value in
// D1 (one-row table kurs, created on first use); when the upstream fails or answers nonsense (EUR outside 100–140, USD
// outside 80–140) the last good value goes out with stale:true, and with nothing stored the constants below (stale:true,
// fetchedAt null). The constants are the spec's fallback (VALUTA_SPEC_2026-10-06 §2) — same as in assets/fx.js.
const KURS_FALLBACK = { date: '2026-10-05', rates: { EUR: 117.4948, USD: 105.0468 } };
const KURS_BOUNDS = { EUR: [100, 140], USD: [80, 140] };
const KURS_UP = 'https://kurs.resenje.org/api/v1/currencies/';
const KURS_CACHE_S = 6 * 3600, KURS_RETRY_S = 600;      // in the Cloudflare cache: a good answer 6 h, a stale one 10 min
const KURS_HEADERS = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=3600' };
const KURS_KEY = 'https://kurs.cache.blokvolt.rs/api/kurs/v1';   // the cache key (not a real address)

const kursOk = r => !!r && /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') &&
  Object.keys(KURS_BOUNDS).every(c => Number(r.rates && r.rates[c]) >= KURS_BOUNDS[c][0] && Number(r.rates && r.rates[c]) <= KURS_BOUNDS[c][1]);
const kursOut = (r, stale, at) => ({ base: 'RSD', source: 'NBS srednji kurs', date: r.date,
  rates: { EUR: Number(r.rates.EUR), USD: Number(r.rates.USD) }, fetchedAt: at || null, stale });

async function kursUpstream() {
  const one = async c => {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 5000);
    try {
      const r = await fetch(KURS_UP + c.toLowerCase() + '/rates/today', { headers: { accept: 'application/json' }, signal: ac.signal });
      if (!r.ok) return null;
      const j = await r.json();
      const parity = Number(j.parity) || 1, mid = Number(j.exchange_middle);
      if (!(mid > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(j.date || '')) return null;
      return { date: j.date, rate: Math.round(mid / parity * 10000) / 10000 };
    } catch (e) { return null; } finally { clearTimeout(timer); }
  };
  const [eur, usd] = await Promise.all([one('EUR'), one('USD')]);
  if (!eur || !usd) return null;
  const r = { date: eur.date > usd.date ? usd.date : eur.date, rates: { EUR: eur.rate, USD: usd.rate } };   // the older list if they differ
  return kursOk(r) ? r : null;
}
async function kursStored(env) {
  if (!env.DB) return null;
  try {
    const row = await env.DB.prepare('SELECT date, eur, usd, fetched_at FROM kurs WHERE id = 1').first();
    return row ? { date: row.date, rates: { EUR: row.eur, USD: row.usd }, at: row.fetched_at } : null;
  } catch (e) { return null; }                                       // no table yet: nothing stored
}
async function kursStore(env, r, at) {
  if (!env.DB) return;
  const put = () => env.DB.prepare(`INSERT INTO kurs (id, date, eur, usd, fetched_at) VALUES (1, ?1, ?2, ?3, ?4)
    ON CONFLICT (id) DO UPDATE SET date = ?1, eur = ?2, usd = ?3, fetched_at = ?4`).bind(r.date, r.rates.EUR, r.rates.USD, at).run();
  try { await put(); } catch (e) {
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kurs (id INTEGER PRIMARY KEY CHECK (id = 1), date TEXT NOT NULL,
      eur REAL NOT NULL, usd REAL NOT NULL, fetched_at TEXT NOT NULL)`).run();
    await put();
  }
}
async function kurs(request, env, ctx) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS',
      'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ ok: false, error: 'method' }, 405, { allow: 'GET, HEAD, OPTIONS' });
  const send = obj => new Response(JSON.stringify(obj), { headers: { ...JSON_HEADERS, ...KURS_HEADERS } });
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(KURS_KEY);
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return send(await hit.json());
  }
  let out, ttl = KURS_CACHE_S;
  const fresh = await kursUpstream();
  if (fresh) {
    out = kursOut(fresh, false, new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'));
    ctx.waitUntil(kursStore(env, fresh, out.fetchedAt).catch(e => console.log('kurs: not stored: ' + (e && e.message))));
  } else {
    const last = await kursStored(env);
    out = kursOk(last) ? kursOut(last, true, last.at) : kursOut(KURS_FALLBACK, true, null);
    ttl = KURS_RETRY_S;
  }
  if (cache) {
    ctx.waitUntil(cache.put(key, new Response(JSON.stringify(out), { headers: { ...JSON_HEADERS, 'cache-control': 'public, max-age=' + ttl } }))
      .catch(() => {}));
  }
  return send(out);
}

// ---------------------------------------------------------------- site search log (docs/RUNBOOK.md 3.8)
// What people look for on /pretraga/ and in the home suggestions: the query, the page language, how many pages it found,
// and a count of opened results. Nothing that points to a person is stored with it: no IP, fingerprint, account or cookie
// (the daily fingerprint only counts calls in rl, as for every form), and e-mail addresses and runs of digits (phone
// numbers) are cut out before anything is written. Rows are folded per day, language and query and deleted after 90 days.
// Read with GET /api/admin/pretraga?d=30 (owner's key) — the "Pretraga" section of /admin/.
const SEARCH_KEEP_DAYS = 90;
function searchClean(q) {
  return clean(q, 120).toLowerCase()
    .replace(/\S+@\S+/g, '[e-mail]')
    .replace(/\+?\d[\d\s\/.()-]{5,}\d/g, '#')
    .replace(/\d{5,}/g, '#')
    .replace(/\s+/g, ' ').trim().slice(0, 80);
}
async function postSearch(request, env, ctx) {
  let b;
  try { b = JSON.parse(await request.text()); } catch (e) { return bad('json'); }
  const q = searchClean(b && b.q);
  if (q.length < 2) return json({ ok: true });
  const l = LANGS.has(b.l) ? b.l : 'sr';
  const n = Math.max(0, Math.min(9999, parseInt(b.n, 10) || 0));
  const clk = Number.isInteger(b.c) && b.c > 0 && b.c < 200 ? 1 : 0;
  const home = !clk && b.w === 'home' ? 1 : 0;
  const fix = b.f ? searchClean(b.f) || null : null;
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'ps:' + ip, 400))) return json({ ok: true });     // a log line is never worth an error
  const put = () => env.DB.prepare(`INSERT INTO pretraga (day, l, q, n, cnt, clk, home, fix) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
    ON CONFLICT (day, l, q) DO UPDATE SET n = ?4, cnt = cnt + ?5, clk = clk + ?6, home = home + ?7, fix = COALESCE(?8, fix)`)
    .bind(today(), l, q, n, clk ? 0 : 1, clk, home, fix).run();
  try { await put(); } catch (e) {
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS pretraga (day TEXT NOT NULL, l TEXT NOT NULL, q TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0,
      cnt INTEGER NOT NULL DEFAULT 0, clk INTEGER NOT NULL DEFAULT 0, home INTEGER NOT NULL DEFAULT 0, fix TEXT, PRIMARY KEY (day, l, q))`).run();
    await put();
  }
  if (Math.random() < 0.02) {
    const cut = new Date(Date.now() - SEARCH_KEEP_DAYS * DAY_S * 1000).toISOString().slice(0, 10);
    ctx.waitUntil(env.DB.prepare('DELETE FROM pretraga WHERE day < ?1').bind(cut).run().catch(() => {}));
  }
  return json({ ok: true });
}
async function adminSearch(env, url) {
  const days = Math.max(1, Math.min(SEARCH_KEEP_DAYS, parseInt(url.searchParams.get('d'), 10) || 30));
  const from = new Date(Date.now() - (days - 1) * DAY_S * 1000).toISOString().slice(0, 10);
  try {
    const rows = await env.DB.prepare(`SELECT l, q, SUM(cnt) AS cnt, SUM(clk) AS clk, SUM(home) AS home, MAX(n) AS n, MAX(fix) AS fix, MAX(day) AS last
      FROM pretraga WHERE day >= ?1 GROUP BY l, q ORDER BY cnt DESC, last DESC LIMIT 400`).bind(from).all();
    const byDay = await env.DB.prepare(`SELECT day, SUM(cnt) AS cnt, SUM(CASE WHEN n = 0 THEN cnt ELSE 0 END) AS zero, SUM(clk) AS clk
      FROM pretraga WHERE day >= ?1 GROUP BY day ORDER BY day`).bind(from).all();
    return json({ ok: true, from, days, rows: rows.results, by_day: byDay.results });
  } catch (e) {
    return json({ ok: true, from, days, rows: [], by_day: [] });      // no table yet: nobody has searched since the deploy
  }
}

// ---------------------------------------------------------------- search by meaning (docs/RUNBOOK.md 3.8b)
// Off until the owner adds one binding to the Pages project (Settings → Bindings): AI = Workers AI. Until then
// /api/smisao answers {ok: false, error: "off"} and the search page stops asking. With it: GET /api/smisao?q=…&l=sr embeds
// the query with @cf/baai/bge-m3 (one model for Serbian, English and Russian) and compares it with the stored pieces of
// the Serbian pages; the answer is page addresses and scores, nothing else, and the query is not stored.
// The vectors live in D1 (sm_vec, one row a piece: 1024 numbers as signed bytes in base64, ~1,4 KB, and their length)
// and, for the search, in the memory of the isolate (≈650 pieces → 0,7 MB; loading ~2–6 ms once per isolate, one pass
// over them ~1 ms). No Vectorize: the dashboard cannot create an index, and for a site this size a plain pass is enough;
// past ~3 000 pieces (the 10 ms CPU of the free plan) move to Vectorize.
// Free tier: Workers AI 10 000 neurons a day (shared with the owner's bot; a query costs ~0,03, embedding the whole site
// once ~400), D1 reads ≈650 rows when an isolate loads the vectors.
// The pieces come from build.py (dist/assets/smisao/meta.json and its parts; a piece id is a hash of its page and text),
// and are embedded here, SM_BATCH at a time: after a deploy only new or changed pieces are embedded and the gone ones
// deleted. A step runs in the background of any /api request at most once a minute per isolate when the store is behind
// (GET /api/smisao/stanje also starts one and shows the state), one at a time under a lock in D1.
// SM_MIN and SM_SPREAD: calibrated 13.10.2026 on 17 live queries (RUNBOOK 3.8b): on-topic questions score 0,56–0,76 at
// the top, off-topic ones („kupovina stana u Beogradu“, a hairdresser, the weather) 0,45–0,52
const SM_MODEL = '@cf/baai/bge-m3', SM_DIM = 1024, SM_BATCH = 20, SM_MIN = 0.55, SM_SPREAD = 0.08;
const SM_LIMIT = { ip: 80, all: 900 };       // searches a day: per daily fingerprint, and all visitors together
let SM_LAST = 0, SM_CACHE = null;            // SM_CACHE = {gen, u: [page per piece], M: Int8Array (piece k at k·1024), n: 1/length}
const smOn = env => !!(env.AI && env.DB);
function embOf(res) {
  // bge-m3 answers {shape, data: [[…], …]}; accept {response: […]} and bare arrays too
  const a = res && (res.data || res.response || res);
  return Array.isArray(a) ? a.map(v => (Array.isArray(v) ? v : (v && (v.embedding || v.values)) || null)) : [];
}
// a vector as signed bytes (scaled so the largest part is ±127) in base64 with its length; the scale does not matter for cosine
function smPack(v) {
  let m = 0, n = 0, s = '';
  for (const x of v) m = Math.max(m, Math.abs(x));
  const k = m ? 127 / m : 0;
  for (const x of v) { const c = Math.round(x * k); n += c * c; s += String.fromCharCode(c & 255); }
  return { q: btoa(s), n: Math.sqrt(n) };
}
function smUnpack(b, M, o) {                 // into M at o; native base64 where the runtime has it
  if (Uint8Array.fromBase64) { M.set(new Int8Array(Uint8Array.fromBase64(b).buffer), o); return; }
  const s = atob(b);
  for (let i = 0; i < s.length; i++) M[o + i] = (s.charCodeAt(i) << 24) >> 24;
}
function smDot(M, o, f) {
  let a = 0, b = 0, c = 0, d = 0;
  for (let i = 0; i < SM_DIM; i += 4) { a += M[o + i] * f[i]; b += M[o + i + 1] * f[i + 1]; c += M[o + i + 2] * f[i + 2]; d += M[o + i + 3] * f[i + 3]; }
  return a + b + c + d;
}
async function smTables(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS sm_vec (id TEXT PRIMARY KEY, v TEXT NOT NULL, u TEXT NOT NULL, q TEXT NOT NULL, n REAL NOT NULL)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS sm_meta (id INTEGER PRIMARY KEY CHECK (id = 1), v TEXT, done INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0, gen INTEGER NOT NULL DEFAULT 0, lock_until INTEGER NOT NULL DEFAULT 0, at INTEGER, err TEXT)`),
    env.DB.prepare('INSERT OR IGNORE INTO sm_meta (id) VALUES (1)'),
  ]);
}
async function smManifest(env, request) {
  try {
    const r = await env.ASSETS.fetch(new Request(new URL('/assets/smisao/meta.json', request.url)));
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}
async function smState(env) {
  try { return await env.DB.prepare('SELECT v, done, total, gen, lock_until, at, err FROM sm_meta WHERE id = 1').first(); } catch (e) { return null; }
}
async function smStep(env, request, man) {
  man = man || await smManifest(env, request);
  if (!man) return 'no manifest';
  await smTables(env);
  const t = now();
  const got = await env.DB.prepare('UPDATE sm_meta SET lock_until = ?1 WHERE id = 1 AND lock_until < ?2 RETURNING id').bind(t + 90, t).first();
  if (!got) return 'busy';
  try {
    const have = new Set(((await env.DB.prepare('SELECT id FROM sm_vec').all()).results || []).map(r => r.id));
    const want = new Set();
    for (const p of man.parts) for (const id of p.ids) want.add(id);
    const part = man.parts.find(p => p.ids.some(id => !have.has(id)));
    let note = 'up to date', changed = 0;
    if (part) {
      const r = await env.ASSETS.fetch(new Request(new URL('/assets/smisao/' + part.f, request.url)));
      const pieces = (await r.json()).filter(x => !have.has(x.id)).slice(0, SM_BATCH);
      const vec = embOf(await env.AI.run(SM_MODEL, { text: pieces.map(x => x.x) }));
      const ok = pieces.map((x, i) => ({ x, v: vec[i] })).filter(o => Array.isArray(o.v) && o.v.length === SM_DIM);
      if (ok.length) {
        await env.DB.batch(ok.map(o => { const p = smPack(o.v);
          return env.DB.prepare('INSERT OR REPLACE INTO sm_vec (id, v, u, q, n) VALUES (?1, ?2, ?3, ?4, ?5)').bind(o.x.id, man.v, o.x.u, p.q, p.n); }));
        ok.forEach(o => have.add(o.x.id));
        changed = ok.length;
      }
      if (ok.length < pieces.length) throw new Error('embedding answer: ' + (vec[0] ? vec[0].length + ' dimensions, ' + SM_DIM + ' expected' : 'empty'));
      note = 'added ' + ok.length;
    } else {
      const gone = [...have].filter(id => !want.has(id)).slice(0, 270);
      if (gone.length) {
        const q = [];
        for (let i = 0; i < gone.length; i += 90) {
          const g = gone.slice(i, i + 90);
          q.push(env.DB.prepare(`DELETE FROM sm_vec WHERE id IN (${g.map((_, k) => '?' + (k + 1)).join(',')})`).bind(...g));
        }
        await env.DB.batch(q);
        gone.forEach(id => have.delete(id));
        note = 'deleted ' + gone.length;
        changed = gone.length;
      }
    }
    const done = [...want].filter(id => have.has(id)).length;
    // done = -1 while pieces of changed or removed pages still wait to be deleted, so the next request steps again;
    // gen grows with every change, so isolates know to reload the vectors
    await env.DB.prepare('UPDATE sm_meta SET v = ?1, done = ?2, total = ?3, gen = gen + ?4, at = ?5, err = NULL, lock_until = 0 WHERE id = 1')
      .bind(man.v, have.size > want.size ? -1 : done, want.size, changed ? 1 : 0, t).run();
    return note;
  } catch (e) {
    const msg = String((e && e.message) || e).slice(0, 300);
    await env.DB.prepare('UPDATE sm_meta SET err = ?1, at = ?2, lock_until = ?3 WHERE id = 1').bind(msg, t, t + 300).run().catch(() => {});
    return 'error: ' + msg;
  }
}
// in the background of /api requests: is the store behind the deployed pieces? then one step
async function smAuto(request, env, ctx) {
  if (!smOn(env) || !ctx || !ctx.waitUntil || Date.now() - SM_LAST < 60000) return;
  SM_LAST = Date.now();
  ctx.waitUntil((async () => {
    const man = await smManifest(env, request);
    if (!man) return;
    const st = await smState(env);
    if (st && st.v === man.v && st.done === st.total && st.total === man.n && !st.err) return;
    if (st && st.lock_until > now()) return;
    await smStep(env, request, man);
  })().catch(e => console.log('smisao: ' + (e && e.message))));
}
async function smStatus(request, env, ctx) {
  if (!smOn(env)) return json({ ok: true, on: false, need: ['AI'].filter(k => !env[k]) });
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'smst:' + ip, 60))) return bad('limit', 429);
  const man = await smManifest(env, request);
  const st0 = await smState(env);
  // up to date: answer from the state, without the lock and the read of every vector id
  const fresh = man && st0 && st0.v === man.v && st0.done === st0.total && st0.total === man.n && !st0.err;
  const note = fresh ? 'up to date' : await smStep(env, request, man);
  const st = fresh ? st0 : await smState(env);
  return json({ ok: true, on: true, step: note, pieces: man ? man.n : null, build: man ? man.v : null, state: st });
}
// the vectors of the isolate, reloaded from D1 when the store changed (gen)
async function smVectors(env) {
  const st = await smState(env);
  if (!st || !st.gen) return null;
  if (SM_CACHE && SM_CACHE.gen === st.gen) return SM_CACHE;
  const res = ((await env.DB.prepare('SELECT u, q, n FROM sm_vec').all()).results || []);
  const c = { gen: st.gen, u: new Array(res.length), M: new Int8Array(res.length * SM_DIM), n: new Float32Array(res.length) };
  for (let k = 0; k < res.length; k++) { smUnpack(res[k].q, c.M, k * SM_DIM); c.u[k] = res[k].u; c.n[k] = res[k].n ? 1 / res[k].n : 0; }
  SM_CACHE = c;
  return c;
}
async function smSearch(request, env, url) {
  if (!smOn(env)) return json({ ok: false, error: 'off' });
  const q = clean(url.searchParams.get('q'), 160);
  if (q.length < 2) return bad('q');
  const ip = await ipHash(request, env);
  if (!(await allow(env, 'sm:' + ip, SM_LIMIT.ip)) || !(await allow(env, 'sm:all', SM_LIMIT.all))) return json({ ok: false, error: 'limit' }, 429);
  let c;
  try { c = await smVectors(env); } catch (e) { return json({ ok: false, error: 'index' }, 502); }
  if (!c || !c.u.length) return json({ ok: true, hits: [] });          // the store is still empty: nothing to compare with
  let vec;
  try { vec = embOf(await env.AI.run(SM_MODEL, { text: [q] }))[0]; } catch (e) { return json({ ok: false, error: 'ai' }, 502); }
  if (!Array.isArray(vec) || vec.length !== SM_DIM) return json({ ok: false, error: 'ai' }, 502);
  const f = Float32Array.from(vec);
  let fn = 0;
  for (let i = 0; i < SM_DIM; i++) fn += f[i] * f[i];
  fn = fn ? 1 / Math.sqrt(fn) : 0;
  const best = {};
  for (let k = 0; k < c.u.length; k++) {
    const s = smDot(c.M, k * SM_DIM, f) * c.n[k] * fn, u = c.u[k];
    if (best[u] === undefined || s > best[u]) best[u] = s;
  }
  let hits = Object.keys(best).map(u => ({ u, s: Math.round(best[u] * 1000) / 1000 })).sort((a, b) => b.s - a.s);
  const top = hits.length ? hits[0].s : 0;
  hits = hits.filter(h => h.s >= SM_MIN && h.s >= top - SM_SPREAD).slice(0, 6);
  return json({ ok: true, hits });
}

// ---------------------------------------------------------------- outbox (RUNBOOK 3.39)
// The publishing queue of the scheduled tasks. A task cannot push to GitHub from its session, so it writes the finished
// files into the D1 tables outbox / outbox_files (Cloudflare connector), status 'queued' and publish_after. The workflow
// .github/workflows/outbox.yml of hemptoon/blokvolt-rs and hemptoon/evolako-web asks here every hour for its due items,
// commits them after the site's own checks and reports back. The workflow proves who it is with its GitHub Actions OIDC
// token (no shared secret): signed by GitHub, audience outbox.blokvolt.rs, the repository on the list below and the
// workflow file outbox.yml on the default branch. Nothing else can read or change the queue through this API.
const OUTBOX_AUD = 'outbox.blokvolt.rs';
const OUTBOX_REPOS = { 'hemptoon/blokvolt-rs': 'main', 'hemptoon/evolako-web': 'main' };   // repo → its default branch
const GH_ISS = 'https://token.actions.githubusercontent.com';
let GH_KEYS = null, GH_KEYS_AT = 0;
const b64uBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
async function ghKeys(force) {
  if (!force && GH_KEYS && Date.now() - GH_KEYS_AT < 3600e3) return GH_KEYS;
  const r = await fetch(GH_ISS + '/.well-known/jwks', { cf: { cacheTtl: 600 } });
  if (!r.ok) throw new Error('jwks');
  GH_KEYS = (await r.json()).keys || [];
  GH_KEYS_AT = Date.now();
  return GH_KEYS;
}
// returns the token's claims or null; exported for the unit test through globalThis when OUTBOX_TEST is set
async function outboxAuth(request, keysFn = ghKeys, nowS = now()) {
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  let head, claims;
  try {
    head = JSON.parse(new TextDecoder().decode(b64uBytes(m[1])));
    claims = JSON.parse(new TextDecoder().decode(b64uBytes(m[2])));
  } catch (e) { return null; }
  if (!head || head.alg !== 'RS256' || !head.kid) return null;
  let jwk = (await keysFn(false)).find(k => k.kid === head.kid);
  if (!jwk) jwk = (await keysFn(true)).find(k => k.kid === head.kid);       // GitHub rotated its keys
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64uBytes(m[3]), new TextEncoder().encode(m[1] + '.' + m[2]));
  if (!ok) return null;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== GH_ISS || !aud.includes(OUTBOX_AUD)) return null;
  if (!(claims.exp > nowS) || (claims.nbf && claims.nbf > nowS + 60)) return null;
  const def = OUTBOX_REPOS[claims.repository];
  if (!def) return null;
  if (claims.job_workflow_ref !== `${claims.repository}/.github/workflows/outbox.yml@refs/heads/${def}`) return null;
  if (claims.ref !== `refs/heads/${def}`) return null;
  return claims;
}
const OUTBOX_DDL = [
  `CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, repo TEXT NOT NULL, branch TEXT NOT NULL,
     kind TEXT NOT NULL, slug TEXT NOT NULL, title TEXT, publish_after TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
     commit_msg TEXT NOT NULL, author TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
     created_by TEXT, taken_at TEXT, done_at TEXT, commit_sha TEXT, result TEXT, note TEXT)`,
  'CREATE INDEX IF NOT EXISTS outbox_due ON outbox (repo, status, publish_after)',
  `CREATE TABLE IF NOT EXISTS outbox_files (item_id INTEGER NOT NULL, path TEXT NOT NULL, op TEXT NOT NULL DEFAULT 'write',
     enc TEXT NOT NULL DEFAULT 'text', body TEXT NOT NULL, sha256 TEXT)`,   // several rows per path allowed (izmene lines)
  'CREATE INDEX IF NOT EXISTS outbox_files_item ON outbox_files (item_id)',
];
async function outboxApi(request, env, p, m) {
  let claims;
  try { claims = await outboxAuth(request); } catch (e) { return bad('auth unavailable', 503); }
  if (!claims) return bad('not found', 404);
  const repo = claims.repository;
  await env.DB.batch(OUTBOX_DDL.map(q => env.DB.prepare(q)));
  const iso = "strftime('%Y-%m-%dT%H:%M:%SZ','now')";
  if (p === '/api/outbox/next' && m === 'POST') {
    // a 'taken' item whose run died without an answer comes back after two hours
    const row = await env.DB.prepare(`SELECT id, branch, kind, slug, title, publish_after, commit_msg, author FROM outbox
      WHERE repo = ?1 AND publish_after <= ${iso}
        AND (status = 'queued' OR (status = 'taken' AND taken_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-2 hours')))
      ORDER BY publish_after, id LIMIT 1`).bind(repo).first();
    if (!row) return json({ ok: true, item: null });
    await env.DB.prepare(`UPDATE outbox SET status = 'taken', taken_at = ${iso} WHERE id = ?1`).bind(row.id).run();
    const files = await env.DB.prepare('SELECT path, op, enc, body, sha256 FROM outbox_files WHERE item_id = ?1 ORDER BY rowid')
      .bind(row.id).all();
    return json({ ok: true, item: { ...row, files: files.results || [] } });
  }
  if (p === '/api/outbox/done' && m === 'POST') {
    let b;
    try { b = await request.json(); } catch (e) { return bad('json'); }
    const id = Number(b && b.id);
    if (!Number.isInteger(id)) return bad('id');
    const status = b.ok ? 'published' : (b.retry ? 'queued' : 'failed');
    const r = await env.DB.prepare(`UPDATE outbox SET status = ?1, done_at = ${iso}, commit_sha = ?2, result = ?3
      WHERE id = ?4 AND repo = ?5 AND status = 'taken'`)
      .bind(status, b.sha ? String(b.sha).slice(0, 40) : null, String(b.log || '').slice(-4000), id, repo).run();
    return json({ ok: true, changed: (r.meta && r.meta.changes) || 0 });
  }
  return bad('not found', 404);
}
if (globalThis.OUTBOX_TEST) globalThis.OUTBOX_TEST.auth = outboxAuth;

// ---------------------------------------------------------------- router
async function api(request, env, ctx) {
  const url = new URL(request.url);
  const p = url.pathname.replace(/\/+$/, '');
  const m = request.method;
  if (p === '/api/kurs') return kurs(request, env, ctx);              // works without the database too
  if (p === '/api/mcp/server-card') return mcpCard(request);           // who the MCP server is and where, for catalogs (SEP-2127)
  if (p === '/api/mcp') return mcp(request, env);                     // read-only MCP server (RUNBOOK 3.54); works without the database too
  if (!env.DB) return bad('no database', 503);
  if (p.startsWith('/api/nalog/') || p.startsWith('/api/posta/') || p === '/api/admin/posta') return accountApi(request, env, ctx, url, p, m);
  if (p.startsWith('/api/outbox/')) return outboxApi(request, env, p, m);   // GitHub Actions with an OIDC token (RUNBOOK 3.39)
  if (p === '/api/svet/prijava' || p === '/api/admin/svet') return svetApi(request, env, p, m, url);   // world map reports (K6)
  if (p === '/api/svet/stanje' || p === '/api/admin/svet/stanje') return stanjeApi(request, env, p, m, url);   // world map check-ins (G6)
  if (p === '/api/svet/vidzet' || p === '/api/svet/zahtev' || p === '/api/admin/vidzet') return svWidgetApi(request, env, p, m);   // G5: world widget views, data requests from blokvolt.com

  if (m === 'GET' && p === '/api/stanice') {
    const cache = caches.default;
    const key = new Request(url.origin + '/api/stanice?c=' + Math.floor(Date.now() / 60000));
    let res = await cache.match(key);
    if (!res) {
      res = json({ ok: true, at: now(), st: await summaryAll(env) }, 200, { 'cache-control': 'public, max-age=60' });
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    return res;
  }
  let mm = p.match(/^\/api\/stanica\/([a-z0-9-]{3,60})$/);
  if (m === 'GET' && mm) {
    return json(await summaryOne(env, mm[1]), 200, { 'cache-control': 'public, max-age=15' });
  }
  mm = p.match(/^\/api\/foto\/([0-9a-f]{32})(\.jpg)?$/);
  if (m === 'GET' && mm) return getPhoto(env, mm[1], url.searchParams.get('v') === 't');

  // G10: the blokvolt.com form (/data-for-business/) posts a b2b request cross-origin (text/plain, no preflight);
  // only from blokvolt.com (svOrigin) and only kind b2b, with the same checks and limits as every request (postRequest)
  if (m === 'POST' && p === '/api/zahtev' && !sameOrigin(request)) {
    const o = svOrigin(request);
    if (!o.ok || !o.allow) return bad('origin', 403);
    let b;
    try { b = JSON.parse(await request.text()); } catch (e) { return bad('json'); }
    if (!b || b.kind !== 'b2b') return bad('kind');
    const r = await postRequest(new Request(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(b) }), env);
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(svCors(o.allow))) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  }

  if (m === 'POST') {
    if (!sameOrigin(request)) return bad('origin', 403);
    mm = p.match(/^\/api\/stanica\/([a-z0-9-]{3,60})\/(prijava|foto|podatak)$/);
    if (mm) {
      const ids = await stationIds(env, request);
      if (ids.size && !ids.has(mm[1]) && !(await noviOk(env, mm[1]))) return bad('station', 404);
      return mm[2] === 'prijava' ? postCheckin(request, env, mm[1]) : mm[2] === 'podatak' ? postFact(request, env, mm[1]) : postPhoto(request, env, mm[1]);
    }
    if (p === '/api/novi-punjac') return postNovi(request, env);
    if (p === '/api/prijavi') return postReport(request, env);
    if (p === '/api/zahtev') return postRequest(request, env);
    if (p === '/api/pretraga') return postSearch(request, env, ctx);
    if (p === '/api/admin/odluka') return adminOk(request, env) ? adminDecide(request, env) : bad('not found', 404);
  }
  if (m === 'GET' && p === '/api/novi-punjaci') {
    const cache = caches.default;
    const key = new Request(url.origin + '/api/novi-punjaci?c=' + Math.floor(Date.now() / 60000));
    let res = await cache.match(key);
    if (!res) {
      res = json({ ok: true, at: now(), st: await noviList(env) }, 200, { 'cache-control': 'public, max-age=60' });
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    return res;
  }
  if (m === 'GET' && p === '/api/admin/red') return adminOk(request, env) ? adminQueue(env) : bad('not found', 404);
  if (m === 'GET' && p === '/api/admin/pomoc') return adminOk(request, env) ? adminHelpful(env) : bad('not found', 404);
  if (m === 'GET' && p === '/api/admin/pretraga') return adminOk(request, env) ? adminSearch(env, url) : bad('not found', 404);
  if (m === 'GET' && p === '/api/smisao') return smSearch(request, env, url);
  if (m === 'GET' && p === '/api/smisao/stanje') return smStatus(request, env, ctx);
  // the hidden link on /mapa/ (robots.txt forbids /api/, so only bots that ignore it follow it): counted per day and
  // fingerprint, nothing else — nobody is blocked (docs/RUNBOOK.md 3.28)
  if (m === 'GET' && p === '/api/zamka') {
    const d = today();
    if (TRAP.day !== d) { TRAP.day = d; TRAP.n = 0; }
    if (++TRAP.n <= 300) ctx.waitUntil(ipHash(request, env).then(ip => env.DB.batch([   // at most 300 writes an isolate a day
      env.DB.prepare('CREATE TABLE IF NOT EXISTS trap (day TEXT NOT NULL, fp TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, ua TEXT, PRIMARY KEY (day, fp))'),
      env.DB.prepare('INSERT INTO trap (day, fp, n, ua) VALUES (?1, ?2, 1, ?3) ON CONFLICT (day, fp) DO UPDATE SET n = n + 1')
        .bind(today(), ip, clean(request.headers.get('user-agent'), 120)),
    ])).catch(() => {}));
    return new Response('', { status: 204, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });
  }
  if (m === 'GET' && p === '/api/zdravlje') {
    if (Date.now() - HEALTH.at > 60000) HEALTH = { at: Date.now(), n: (await env.DB.prepare('SELECT COUNT(*) AS n FROM checkins').first()).n };
    return json({ ok: true, checkins: HEALTH.n });
  }
  return bad('not found', 404);
}

// per isolate: the trap's writes today and the health check's count (one D1 read a minute at most)
const TRAP = { day: '', n: 0 };
let HEALTH = { at: 0, n: 0 };

// POST /api/s/p — our visit counter (static/assets/bv.js, RUNBOOK 3.16). The request goes on, as it came (method, body,
// Origin, CF-Connecting-IP, User-Agent), to the founders' bot (Worker evolako-bot, path /s/p) through the service binding
// BOT (Pages → blokvolt → Settings → Bindings → Service binding "BOT" → Worker "evolako-bot", production). So no worker
// address is in the site's code, and the bot's own checks (Origin against the host in the body, limits, salted hashes)
// work exactly as before. Without the binding, or if the bot fails, the hit is dropped quietly: the page never waits.
async function visitHit(request, env) {
  const drop = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  if (!env.BOT || typeof env.BOT.fetch !== 'function') return drop();
  try {
    const res = await env.BOT.fetch(new Request('https://evolako-bot.internal/s/p', request));
    return res.status >= 500 ? drop() : res;       // a failing bot is not the site's error
  } catch (e) {
    return drop();
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // the API on the production alias on pages.dev would bypass the zone's firewall and rate-limit rules: send it to
    // the real address (RUNBOOK 3.33). Only /api/* reaches the worker (_routes.json); previews stay as they are.
    if (url.hostname === 'blokvolt.pages.dev') {
      return Response.redirect('https://www.blokvolt.rs' + url.pathname + url.search, 301);
    }
    if (url.pathname === '/api/s/p') return visitHit(request, env);   // one per page view: straight to the bot, no extras
    if (url.pathname.startsWith('/api/')) {
      let res;
      try {
        res = await api(request, env, ctx);
      } catch (e) {
        res = json({ ok: false, error: 'server' }, 500);
      }
      pgAuto(request, env, ctx, url.pathname);        // after the answer is ready: the newsletter's background tick
      smAuto(request, env, ctx);                      // and the search-by-meaning index, when a deploy changed the pages
      return res;
    }
    return env.ASSETS.fetch(request);
  },
};

// ================================================================ world map: „Prijavi grešku“ (K6, P1 §2.4–2.5)
// Reports about chargers on the world map of blokvolt.com (/map/, /sr/mapa/, /ru/karta/). A place is named by its public
// id `pid` (stable between the weekly builds of the world layer). Nothing changes on the map here: the weekly script
// scripts/world_reports.py reads the reports (GET /api/admin/svet?view=export), applies the automatic rules, writes its
// decisions back (POST {auto}) and builds overrides.csv for the next build; the owner decides the rest on /admin/svet/.
// No CAPTCHA, no blocking (RUNBOOK 3.28): a hidden field, 5 reports a day per fingerprint, one per place and fingerprint a
// day. The e-mail address is optional and erased 90 days after the report, 30 days after the decision or when the
// owner marks the place „Odgovoreno“. Balkan places (pid ≥ 900 000 000) stay with the /mapa/ process.
const SV_TYPES = new Set(['ne_postoji', 'ne_radi', 'lokacija', 'snaga', 'nije_javni', 'drugo']);
const SV_ACTIONS = new Set(['hide', 'unhide', 'move', 'access', 'none']);
const SV_AUTO = new Set(['auto_hidden', 'auto_moved', 'accepted', 'rejected']);
const SV_DAY = 5, SV_OPEN_MAX = 5000, SV_TEXT = 300;
const SV_MAIL_KEEP_S = 90 * 86400, SV_MAIL_DECIDED_S = 30 * 86400, SV_AUTO_SHOW_S = 14 * 86400;
const SV_DEFAULT_ACTION = { ne_postoji: 'hide', ne_radi: 'hide', lokacija: 'move', nije_javni: 'access', snaga: 'none', drugo: 'none' };
const SV_ACCESS = 'restricted_reported';
const SV_TABLE = [
  `CREATE TABLE IF NOT EXISTS world_reports (id INTEGER PRIMARY KEY AUTOINCREMENT, pid INTEGER NOT NULL, type TEXT NOT NULL,
    text TEXT, lat REAL, lon REAL, email TEXT, lang TEXT NOT NULL, ip_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'new', decided_at INTEGER, decided_by TEXT, rule TEXT, action TEXT, access TEXT,
    alat REAL, alon REAL, cc TEXT, g TEXT)`,
  'CREATE INDEX IF NOT EXISTS world_reports_status ON world_reports (status, created_at)',
  'CREATE INDEX IF NOT EXISTS world_reports_pid ON world_reports (pid)',
];
let SV_READY = false;
async function svEnsure(env) {
  if (SV_READY) return;
  await env.DB.batch(SV_TABLE.map(s => env.DB.prepare(s)));
  SV_READY = true;
}

// blokvolt.com (the world map), our own hosts and localhost (tests); other origins get no CORS headers and a 403
function svOrigin(request) {
  const o = request.headers.get('origin');
  if (!o) return { ok: true, allow: null };
  let u;
  try { u = new URL(o); } catch (e) { return { ok: false, allow: null }; }
  const h = u.hostname;
  const ok = ((h === 'blokvolt.com' || h === 'www.blokvolt.com') && u.protocol === 'https:') ||
    ((h === 'localhost' || h === '127.0.0.1') && /^https?:$/.test(u.protocol)) || (sameOrigin(request) && u.protocol === 'https:');
  return { ok, allow: ok ? o : null };
}
const svCors = allow => (allow ? { 'access-control-allow-origin': allow, vary: 'origin' } : { vary: 'origin' });

// The world forms of blokvolt.com (reports, check-ins, widget views) send the language of the page, and the world layer
// has more languages than the Serbian site: this is the registry of content/world/config.json → langs (RUNBOOK 3.48).
// A registry language is stored as it is; anything else is stored as 'en' — a driver's report is never refused because
// of a language code. (Until 01.12.2026 these forms took only sr/en/ru — LANGS of the Serbian site — and answered 400
// "lang" to the pages of the other languages, live since 13.11.2026.) The language is shown in /admin/svet/ and counted
// in its statistics; nothing is sent or chosen by it. scripts/qa/svet_lang_test.mjs (Site checks) fails when the
// registry of config.json has a language that is missing here.
const WORLD_LANGS = new Set(['en', 'sr', 'ru', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'nb', 'da', 'fi', 'cs', 'sk', 'hu', 'ro',
  'bg', 'el', 'tr', 'uk', 'sl', 'hr', 'bs', 'mk', 'sq', 'et', 'lt', 'lv']);
const worldLang = v => (typeof v === 'string' && WORLD_LANGS.has(v) ? v : 'en');

// the checks of a report, without the database (exported for the tests through globalThis.SVET_TEST)
function svParse(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'json' };
  if (b.hp) return { trap: true };
  const pid = typeof b.pid === 'string' && /^\d{1,10}$/.test(b.pid) ? Number(b.pid) : b.pid;
  if (!Number.isInteger(pid) || pid < 1 || pid > 2000000000) return { error: 'pid' };
  const type = String(b.type || '');
  if (!SV_TYPES.has(type)) return { error: 'type' };
  let lat = null, lon = null;
  if (type === 'lokacija') {
    lat = Number(b.lat); lon = Number(b.lon);
    if (b.lat == null || b.lon == null || b.lat === '' || b.lon === '' || !isFinite(lat) || !isFinite(lon) ||
      lat < -90 || lat > 90 || lon < -180 || lon > 180) return { error: 'point' };
    lat = Math.round(lat * 1e6) / 1e6; lon = Math.round(lon * 1e6) / 1e6;
  }
  if (b.text != null && typeof b.text !== 'string') return { error: 'text' };
  const text = clean(b.text, 1000);
  if (text.length > SV_TEXT) return { error: 'text' };
  let email = null;
  if (b.email != null && String(b.email).trim() !== '') {
    email = normEmail(String(b.email));
    if (!email) return { error: 'email' };
  }
  const lang = worldLang(b.lang);
  const cc = typeof b.cc === 'string' && /^[A-Z]{2}$/.test(b.cc) ? b.cc : null;
  const g = typeof b.g === 'string' && /^[0-9b-hjkmnp-z]{1,9}$/.test(b.g) ? b.g : null;
  const spam = !!text && (LINKY.test(text) || RUDE.test(text));
  return { pid, type, lat, lon, text: text || null, email, lang, cc, g, spam };
}

async function svPost(request, env, allow) {
  const H = svCors(allow);
  const err = (msg, st = 400) => json({ ok: false, error: msg }, st, H);
  let b;
  try { b = await request.json(); } catch (e) { return err('json'); }
  const r = svParse(b);
  if (r.trap) return json({ ok: true }, 200, H);
  if (r.error) return err(r.error);
  const ip = await ipHash(request, env);
  if (!(await allow_(env, 'sv:' + ip, SV_DAY))) return err('limit', 429);
  if (!(await allow_(env, 'svp:' + r.pid + ':' + ip, 1))) return json({ ok: true }, 200, H);   // the same place again today
  await svEnsure(env);
  const open = await env.DB.prepare(`SELECT COUNT(*) AS n FROM world_reports WHERE status = 'new'`).first();
  if (open && open.n >= SV_OPEN_MAX) return err('limit', 429);
  const t = now();
  await env.DB.prepare(`INSERT INTO world_reports (pid, type, text, lat, lon, email, lang, ip_hash, created_at, status,
      decided_at, decided_by, rule, action, cc, g) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`)
    .bind(r.pid, r.type, r.text, r.lat, r.lon, r.spam ? null : r.email, r.lang, ip, t, r.spam ? 'rejected' : 'new',
      r.spam ? t : null, r.spam ? 'auto' : null, r.spam ? 'spam_insert' : null, r.spam ? 'none' : null, r.cc, r.g).run();
  return json({ ok: true }, 200, H);
}
// `allow` of the other forms, under another name so this block does not depend on its signature staying the same
const allow_ = (env, key, max) => allow(env, key, max);

// e-mail addresses are kept only while they can still be needed for an answer
async function svMailCleanup(env) {
  const t = now();
  await env.DB.prepare(`UPDATE world_reports SET email = NULL WHERE email IS NOT NULL AND
    (created_at < ?1 OR (decided_at IS NOT NULL AND decided_at < ?2))`).bind(t - SV_MAIL_KEEP_S, t - SV_MAIL_DECIDED_S).run();
}

function svGroup(rows) {
  const by = new Map();
  for (const r of rows) {
    let g = by.get(r.pid);
    if (!g) { g = { pid: r.pid, cc: null, g: null, n: 0, types: {}, first: r.created_at, last: r.created_at, reports: [] }; by.set(r.pid, g); }
    g.n++;
    g.types[r.type] = (g.types[r.type] || 0) + 1;
    g.cc = g.cc || r.cc || null; g.g = g.g || r.g || null;
    g.first = Math.min(g.first, r.created_at); g.last = Math.max(g.last, r.created_at);
    g.reports.push({ id: r.id, type: r.type, text: r.text, lat: r.lat, lon: r.lon, email: r.email || null, lang: r.lang,
      created_at: r.created_at, status: r.status, rule: r.rule || null, action: r.action || null, decided_at: r.decided_at || null });
  }
  return [...by.values()];
}

async function svAdminGet(env, url) {
  await svEnsure(env);
  const view = url.searchParams.get('view') || 'queue';
  if (view === 'export') {
    const since = Math.max(0, Math.floor(Number(url.searchParams.get('since')) || 0));
    const r = await env.DB.prepare(`SELECT id, pid, type, text, lat, lon, lang, ip_hash, created_at, status, decided_at,
        decided_by, rule, action, access, alat, alon, cc, g FROM world_reports WHERE created_at >= ?1 OR decided_at >= ?1
        ORDER BY id LIMIT 20000`).bind(since).all();
    return json({ ok: true, now: now(), reports: r.results });
  }
  if (view === 'stats') {
    const days = Math.min(366, Math.max(1, Math.floor(Number(url.searchParams.get('days')) || 7)));
    const to = now(), from = to - days * 86400;
    const q = (sql, ...a) => env.DB.prepare(sql).bind(from, ...a).all().then(x => x.results);
    const [ty, st, co, la, by, hid] = await Promise.all([
      q('SELECT type AS k, COUNT(*) AS n FROM world_reports WHERE created_at >= ?1 GROUP BY type'),
      q('SELECT status AS k, COUNT(*) AS n FROM world_reports WHERE created_at >= ?1 GROUP BY status'),
      q(`SELECT COALESCE(cc, '??') AS cc, COUNT(*) AS n FROM world_reports WHERE created_at >= ?1 GROUP BY cc ORDER BY n DESC LIMIT 50`),
      q('SELECT lang AS k, COUNT(*) AS n FROM world_reports WHERE created_at >= ?1 GROUP BY lang'),
      q('SELECT decided_by AS k, COUNT(*) AS n FROM world_reports WHERE decided_at >= ?1 AND decided_by IS NOT NULL GROUP BY decided_by'),
      q(`SELECT pid, MAX(cc) AS cc, MAX(decided_at) AS decided_at, COUNT(*) AS n FROM world_reports
         WHERE status = 'auto_hidden' AND decided_at >= ?1 GROUP BY pid ORDER BY decided_at DESC LIMIT 500`),
    ]);
    const obj = rows => Object.fromEntries(rows.map(x => [x.k, x.n]));
    return json({ ok: true, from, to, days, total: ty.reduce((s, x) => s + x.n, 0), by_type: obj(ty), by_status: obj(st),
      by_country: co, by_lang: obj(la), decided_by: obj(by), auto_hidden: hid });
  }
  if (view !== 'queue') return bad('view');
  await svMailCleanup(env);
  const open = await env.DB.prepare(`SELECT id, pid, type, text, lat, lon, email, lang, created_at, status, cc, g FROM world_reports
      WHERE status IN ('new', 'postponed') ORDER BY created_at LIMIT 3000`).all();
  const auto = await env.DB.prepare(`SELECT id, pid, type, text, lat, lon, email, lang, created_at, status, rule, action, decided_at,
      cc, g FROM world_reports WHERE decided_by = 'auto' AND status IN ('auto_hidden', 'auto_moved', 'accepted') AND decided_at >= ?1
      ORDER BY decided_at DESC LIMIT 1000`).bind(now() - SV_AUTO_SHOW_S).all();
  const groups = svGroup(open.results).sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 300);
  return json({ ok: true, open: open.results.length, groups, auto: svGroup(auto.results).slice(0, 200) });
}

// the action a human acceptance has when the owner does not choose one: the most frequent report type of the place
function svMajority(rows) {
  const c = {};
  for (const r of rows) c[r.type] = (c[r.type] || 0) + 1;
  const top = Object.entries(c).sort((a, b) => b[1] - a[1] || (SV_DEFAULT_ACTION[a[0]] === 'none') - (SV_DEFAULT_ACTION[b[0]] === 'none'))[0];
  return top ? SV_DEFAULT_ACTION[top[0]] : 'none';
}
const svMedian = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

async function svAdminPost(request, env) {
  let b;
  try { b = await request.json(); } catch (e) { return bad('json'); }
  await svEnsure(env);
  const t = now();
  if (Array.isArray(b.auto)) {
    // the weekly script's decisions: only reports that are still new change, a human decision is never overwritten
    if (b.auto.length > 2000) return bad('too many');
    const st = [];
    for (const d of b.auto) {
      if (!d || !Number.isInteger(d.id) || !SV_AUTO.has(d.status)) return bad('auto');
      const action = SV_ACTIONS.has(d.action) ? d.action : 'none';
      const rule = clean(d.rule, 40) || 'auto';
      const access = action === 'access' ? (/^(public|restricted|private)[a-z_]{0,30}$/.test(String(d.access || '')) ? d.access : SV_ACCESS) : null;
      const alat = action === 'move' && isFinite(d.alat) && Math.abs(d.alat) <= 90 ? Math.round(d.alat * 1e6) / 1e6 : null;
      const alon = action === 'move' && isFinite(d.alon) && Math.abs(d.alon) <= 180 ? Math.round(d.alon * 1e6) / 1e6 : null;
      if (action === 'move' && (alat === null || alon === null)) return bad('point');
      st.push(env.DB.prepare(`UPDATE world_reports SET status = ?1, decided_at = ?2, decided_by = 'auto', rule = ?3, action = ?4,
          access = ?5, alat = ?6, alon = ?7 WHERE id = ?8 AND status = 'new'`).bind(d.status, t, rule, action, access, alat, alon, d.id));
    }
    let n = 0;
    for (let i = 0; i < st.length; i += 100) for (const r of await env.DB.batch(st.slice(i, i + 100))) n += (r.meta && r.meta.changes) || 0;
    return json({ ok: true, n });
  }
  const pid = Number(b.pid);
  if (!Number.isInteger(pid) || pid < 1) return bad('pid');
  const a = String(b.a || '');
  let res;
  if (a === 'answered') {
    res = await env.DB.prepare('UPDATE world_reports SET email = NULL WHERE pid = ?1 AND email IS NOT NULL').bind(pid).run();
  } else if (a === 'postpone') {
    res = await env.DB.prepare(`UPDATE world_reports SET status = 'postponed' WHERE pid = ?1 AND status = 'new'`).bind(pid).run();
  } else if (a === 'reject') {
    res = await env.DB.prepare(`UPDATE world_reports SET status = 'rejected', decided_at = ?1, decided_by = 'admin', rule = 'admin',
        action = 'none' WHERE pid = ?2 AND status IN ('new', 'postponed')`).bind(t, pid).run();
  } else if (a === 'undo') {
    // the automatic decision was wrong: a hidden place comes back (unhide), a move or an access change is dropped
    res = await env.DB.prepare(`UPDATE world_reports SET status = 'rejected', decided_at = ?1, decided_by = 'admin', rule = 'undo',
        action = CASE WHEN action = 'hide' THEN 'unhide' ELSE 'none' END
        WHERE pid = ?2 AND decided_by = 'auto' AND status IN ('auto_hidden', 'auto_moved', 'accepted')`).bind(t, pid).run();
  } else if (a === 'accept') {
    const rows = (await env.DB.prepare(`SELECT id, type, lat, lon FROM world_reports WHERE pid = ?1 AND status IN ('new', 'postponed')`)
      .bind(pid).all()).results;
    if (!rows.length) return json({ ok: true, n: 0 });
    const action = b.action == null || b.action === '' ? svMajority(rows) : String(b.action);
    if (!SV_ACTIONS.has(action)) return bad('action');
    let alat = null, alon = null, access = null;
    if (action === 'move') {
      if (b.lat != null && b.lon != null && isFinite(b.lat) && isFinite(b.lon) && Math.abs(b.lat) <= 90 && Math.abs(b.lon) <= 180) {
        alat = Number(b.lat); alon = Number(b.lon);
      } else {
        const pts = rows.filter(r => r.type === 'lokacija' && r.lat != null && r.lon != null);
        if (!pts.length) return bad('point');
        alat = svMedian(pts.map(r => r.lat)); alon = svMedian(pts.map(r => r.lon));
      }
      alat = Math.round(alat * 1e6) / 1e6; alon = Math.round(alon * 1e6) / 1e6;
    }
    if (action === 'access') access = /^(public|restricted|private)[a-z_]{0,30}$/.test(String(b.access || '')) ? b.access : SV_ACCESS;
    res = await env.DB.prepare(`UPDATE world_reports SET status = 'accepted', decided_at = ?1, decided_by = 'admin', rule = 'admin',
        action = ?2, access = ?3, alat = ?4, alon = ?5 WHERE pid = ?6 AND status IN ('new', 'postponed')`)
      .bind(t, action, access, alat, alon, pid).run();
  } else return bad('what');
  return json({ ok: true, n: (res && res.meta && res.meta.changes) || 0 });
}

// the router's one entry for this block (a line in api(), next to the outbox)
async function svetApi(request, env, p, m, url) {
  if (p === '/api/svet/prijava') {
    const o = svOrigin(request);
    if (m === 'OPTIONS') {
      if (!o.ok) return new Response(null, { status: 403, headers: { vary: 'origin' } });
      return new Response(null, { status: 204, headers: { ...svCors(o.allow), 'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', 'cache-control': 'no-store' } });
    }
    if (!o.ok) return bad('origin', 403);
    if (m !== 'POST') return json({ ok: false, error: 'method' }, 405, { ...svCors(o.allow), allow: 'POST, OPTIONS' });
    return svPost(request, env, o.allow);
  }
  if (p === '/api/admin/svet') {
    if (!adminOk(request, env)) return bad('not found', 404);
    if (m === 'GET') return svAdminGet(env, url);
    if (m === 'POST') return svAdminPost(request, env);
    return json({ ok: false, error: 'method' }, 405, { allow: 'GET, POST' });
  }
  return bad('not found', 404);
}
if (globalThis.SVET_TEST) Object.assign(globalThis.SVET_TEST, { parse: svParse, majority: svMajority, worldLangs: [...WORLD_LANGS] });

// ================================================================ world map: drivers' check-ins (G6)
// „Radi / Ne radi / Zauzeto“ and „Koliko si platio“ in the card of the world map of blokvolt.com. A place is its public
// id `pid`, as in world_reports (K6). No account, no CAPTCHA, no blocking (RUNBOOK 3.28): a hidden field, 20 check-ins a
// day per fingerprint (HMAC of the IP bucket with the day key) and one per place and fingerprint a day; a second one the
// same day is answered „ok“ and not stored. The fingerprint changes every day, so it cannot follow a driver.
// The price a driver paid is stored as given (amount, unit, currency, month). The weekly script scripts/world_checkins.py
// compares it with the published tariff of the network (G3, content/world/tariffs.json), hides the impossible ones and
// turns two independent matching prices into a candidate for the index; nothing here changes a price on the site.
// GET /api/svet/stanje?pid= gives the card „confirmed N days ago“. Balkan places (pid ≥ 900 000 000) stay with /mapa/.
const SC_STATES = new Set(['radi', 'ne_radi', 'zauzeto']);
const SC_UNITS = new Set(['kwh', 'min', 'session']);
const SC_CLS = new Set(['ac', 'dc', 'hpc']);
const SC_PRICE = new Set(['new', 'match', 'off', 'no_ref', 'auto_hidden', 'accepted', 'rejected']);
const SC_DAY = 20, SC_SHOW_S = 90 * 86400, SC_D30 = 30 * 86400, SC_AMT_MAX = 100000;
const SC_TABLE = [
  `CREATE TABLE IF NOT EXISTS world_checkins (id INTEGER PRIMARY KEY AUTOINCREMENT, pid INTEGER NOT NULL, s TEXT,
    cls TEXT, amt REAL, unit TEXT, cur TEXT, ym TEXT, net TEXT, cc TEXT, g TEXT, lang TEXT NOT NULL, ip_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'ok', price_status TEXT, decided_at INTEGER, decided_by TEXT,
    rule TEXT)`,
  'CREATE INDEX IF NOT EXISTS world_checkins_pid ON world_checkins (pid, created_at)',
  'CREATE INDEX IF NOT EXISTS world_checkins_price ON world_checkins (price_status, created_at)',
];
let SC_READY = false;
async function scEnsure(env) {
  if (SC_READY) return;
  await env.DB.batch(SC_TABLE.map(s => env.DB.prepare(s)));
  SC_READY = true;
}
// the month a price was paid: YYYY-MM, not in the future, at most 12 months back (by the server's clock)
function scMonthOk(ym, t) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym || '');
  if (!m) return false;
  const d = new Date(t * 1000), cur = d.getUTCFullYear() * 12 + d.getUTCMonth(), v = Number(m[1]) * 12 + Number(m[2]) - 1;
  return v <= cur && v >= cur - 12;
}
// the checks of a check-in, without the database (exported for the tests through globalThis.SVET_TEST)
function scParse(b, t) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'json' };
  if (b.hp) return { trap: true };
  const pid = typeof b.pid === 'string' && /^\d{1,10}$/.test(b.pid) ? Number(b.pid) : b.pid;
  if (!Number.isInteger(pid) || pid < 1 || pid > 2000000000) return { error: 'pid' };
  if (pid >= 900000000) return { error: 'balkan' };
  const s = b.s == null || b.s === '' ? null : String(b.s);
  if (s !== null && !SC_STATES.has(s)) return { error: 'state' };
  let amt = null, unit = null, cur = null, ym = null;
  if (b.amt != null && b.amt !== '') {
    amt = Number(b.amt);
    if (!isFinite(amt) || amt <= 0 || amt > SC_AMT_MAX) return { error: 'amount' };
    amt = Math.round(amt * 1000) / 1000;
    unit = String(b.unit || '');
    if (!SC_UNITS.has(unit)) return { error: 'unit' };
    cur = String(b.cur || '').toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) return { error: 'currency' };
    ym = String(b.ym || '');
    if (!scMonthOk(ym, t || now())) return { error: 'month' };
  }
  if (s === null && amt === null) return { error: 'empty' };
  const cls = b.cls != null && SC_CLS.has(String(b.cls)) ? String(b.cls) : null;
  const lang = worldLang(b.lang);
  const cc = typeof b.cc === 'string' && /^[A-Z]{2}$/.test(b.cc) ? b.cc : null;
  const g = typeof b.g === 'string' && /^[0-9b-hjkmnp-z]{1,9}$/.test(b.g) ? b.g : null;
  let net = typeof b.net === 'string' ? clean(b.net, 80) : '';
  if (net && (LINKY.test(net) || RUDE.test(net))) net = '';
  return { pid, s, amt, unit, cur, ym, cls, lang, cc, g, net: net || null };
}

async function scPost(request, env, allowO) {
  const H = svCors(allowO);
  const err = (msg, st = 400) => json({ ok: false, error: msg }, st, H);
  let b;
  try { b = await request.json(); } catch (e) { return err('json'); }
  const t = now();
  const r = scParse(b, t);
  if (r.trap) return json({ ok: true }, 200, H);
  if (r.error) return err(r.error);
  const ip = await ipHash(request, env);
  if (!(await allow_(env, 'sc:' + ip, SC_DAY))) return err('limit', 429);
  if (!(await allow_(env, 'scp:' + r.pid + ':' + ip, 1))) return json({ ok: true }, 200, H);   // the same place again today
  await scEnsure(env);
  await env.DB.prepare(`INSERT INTO world_checkins (pid, s, cls, amt, unit, cur, ym, net, cc, g, lang, ip_hash, created_at, status,
      price_status) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'ok', ?14)`)
    .bind(r.pid, r.s, r.cls, r.amt, r.unit, r.cur, r.ym, r.net, r.cc, r.g, r.lang, ip, t, r.amt === null ? null : 'new').run();
  return json({ ok: true }, 200, H);
}

// what the card shows: the last „radi“ and the last state in 90 days, distinct drivers (day fingerprints) of 30 days
async function scGet(env, url, allowO) {
  const H = { ...svCors(allowO), 'cache-control': 'public, max-age=60' };
  const pid = Number(url.searchParams.get('pid'));
  if (!Number.isInteger(pid) || pid < 1 || pid > 2000000000) return json({ ok: false, error: 'pid' }, 400, H);
  await scEnsure(env);
  const t = now();
  const rows = (await env.DB.prepare(`SELECT s, created_at, ip_hash FROM world_checkins WHERE pid = ?1 AND status = 'ok' AND s IS NOT NULL
      AND created_at >= ?2 ORDER BY created_at DESC LIMIT 500`).bind(pid, t - SC_SHOW_S).all()).results;
  return json({ ok: true, ...scSummary(rows, t) }, 200, H);
}
function scSummary(rows, t) {
  let last_ok = null, last = null;
  const d30 = { radi: new Set(), ne_radi: new Set(), zauzeto: new Set() };
  for (const r of rows) {
    if (!last || r.created_at > last.at) last = { s: r.s, at: r.created_at };
    if (r.s === 'radi' && (last_ok === null || r.created_at > last_ok)) last_ok = r.created_at;
    if (r.created_at >= t - SC_D30 && d30[r.s]) d30[r.s].add(r.ip_hash);
  }
  return { now: t, last_ok, last, d30: { radi: d30.radi.size, ne_radi: d30.ne_radi.size, zauzeto: d30.zauzeto.size } };
}

async function scAdminGet(env, url) {
  await scEnsure(env);
  const view = url.searchParams.get('view') || 'queue';
  if (view === 'export') {
    const since = Math.max(0, Math.floor(Number(url.searchParams.get('since')) || 0));
    const r = await env.DB.prepare(`SELECT id, pid, s, cls, amt, unit, cur, ym, net, cc, g, lang, ip_hash, created_at, status,
        price_status, decided_at, decided_by, rule FROM world_checkins WHERE created_at >= ?1 OR decided_at >= ?1 ORDER BY id LIMIT 50000`)
      .bind(since).all();
    return json({ ok: true, now: now(), checkins: r.results });
  }
  if (view !== 'queue') return bad('view');
  // the human queue: prices the script found far from the tariff, and the last automatic hides (14 days, with undo)
  const off = await env.DB.prepare(`SELECT id, pid, s, cls, amt, unit, cur, ym, net, cc, g, lang, created_at, price_status, rule
      FROM world_checkins WHERE price_status = 'off' AND status = 'ok' ORDER BY created_at LIMIT 500`).all();
  const auto = await env.DB.prepare(`SELECT id, pid, cls, amt, unit, cur, ym, net, cc, created_at, price_status, rule, decided_at
      FROM world_checkins WHERE decided_by = 'auto' AND price_status = 'auto_hidden' AND decided_at >= ?1 ORDER BY decided_at DESC LIMIT 300`)
    .bind(now() - 14 * 86400).all();
  const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM world_checkins WHERE created_at >= ?1`).bind(now() - 7 * 86400).first();
  return json({ ok: true, week: (n && n.n) || 0, off: off.results, auto: auto.results });
}

async function scAdminPost(request, env) {
  let b;
  try { b = await request.json(); } catch (e) { return bad('json'); }
  await scEnsure(env);
  const t = now();
  if (Array.isArray(b.auto)) {
    // the weekly script: only prices that are still „new“ change, a human decision is never overwritten
    if (b.auto.length > 5000) return bad('too many');
    const st = [];
    for (const d of b.auto) {
      if (!d || !Number.isInteger(d.id) || !['match', 'off', 'no_ref', 'auto_hidden'].includes(d.price_status)) return bad('auto');
      st.push(env.DB.prepare(`UPDATE world_checkins SET price_status = ?1, decided_at = ?2, decided_by = 'auto', rule = ?3
          WHERE id = ?4 AND price_status = 'new'`).bind(d.price_status, t, clean(d.rule, 40) || 'auto', d.id));
    }
    let n = 0;
    for (let i = 0; i < st.length; i += 100) for (const r of await env.DB.batch(st.slice(i, i + 100))) n += (r.meta && r.meta.changes) || 0;
    return json({ ok: true, n });
  }
  const id = Number(b.id);
  if (!Number.isInteger(id) || id < 1) return bad('id');
  const a = String(b.a || '');
  let res;
  if (a === 'accept' || a === 'reject') {
    // a price far from the tariff: the owner keeps it (accepted, it may count for a candidate) or drops it
    res = await env.DB.prepare(`UPDATE world_checkins SET price_status = ?1, decided_at = ?2, decided_by = 'admin', rule = 'admin'
        WHERE id = ?3 AND amt IS NOT NULL`).bind(a === 'accept' ? 'accepted' : 'rejected', t, id).run();
  } else if (a === 'hide' || a === 'show') {
    // the whole check-in (state too) out of the card, or back
    res = await env.DB.prepare(`UPDATE world_checkins SET status = ?1, decided_at = ?2, decided_by = 'admin', rule = 'admin' WHERE id = ?3`)
      .bind(a === 'hide' ? 'hidden' : 'ok', t, id).run();
  } else return bad('what');
  return json({ ok: true, n: (res && res.meta && res.meta.changes) || 0 });
}

// the router's entry for this block (one line in api(), next to the reports)
async function stanjeApi(request, env, p, m, url) {
  if (p === '/api/svet/stanje') {
    const o = svOrigin(request);
    if (m === 'OPTIONS') {
      if (!o.ok) return new Response(null, { status: 403, headers: { vary: 'origin' } });
      return new Response(null, { status: 204, headers: { ...svCors(o.allow), 'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', 'cache-control': 'no-store' } });
    }
    if (!o.ok) return bad('origin', 403);
    if (m === 'GET') return scGet(env, url, o.allow);
    if (m === 'POST') return scPost(request, env, o.allow);
    return json({ ok: false, error: 'method' }, 405, { ...svCors(o.allow), allow: 'GET, POST, OPTIONS' });
  }
  if (p === '/api/admin/svet/stanje') {
    if (!adminOk(request, env)) return bad('not found', 404);
    if (m === 'GET') return scAdminGet(env, url);
    if (m === 'POST') return scAdminPost(request, env);
    return json({ ok: false, error: 'method' }, 405, { allow: 'GET, POST' });
  }
  return bad('not found', 404);
}
if (globalThis.SVET_TEST) Object.assign(globalThis.SVET_TEST, { scParse, scSummary, scMonthOk });
// ---------------------------------------------------------------- world widgets of blokvolt.com (G5, RUNBOOK 3.42)
// POST /api/svet/vidzet {h, k, l}: one view of /embed/map/ on another site. h = the host site's name, taken by the widget
// from document.referrer (the page that holds the iframe); nothing personal is stored: no IP, no full address, no
// cookie — one counter per day, host, widget and language. One count per host and fingerprint a day (the fingerprint is
// the daily HMAC of the IP, as for the reports, and lives only in the rl table for that day).
// POST /api/svet/zahtev: the "Request access" form of /developers/ (kind 'api' in requests → the bot's „Zahtevi“ topic).
// GET /api/admin/vidzet (owner's key): views of the last 90 days by host.
const VZ_TABLE = 'CREATE TABLE IF NOT EXISTS world_widget_views (day TEXT NOT NULL, host TEXT NOT NULL, k TEXT NOT NULL, l TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, host, k, l))';
const VZ_KINDS = new Set(['map']);
const VZ_HOST = /^(?=.{1,80}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;
function vzParse(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'json' };
  let h = String(b.h == null ? '' : b.h).trim().toLowerCase().replace(/^www\./, '');
  if (h === '') h = '(direct)';
  else if (h === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(h)) h = '(local)';
  else if (!VZ_HOST.test(h)) return { error: 'host' };
  const k = String(b.k || 'map');
  if (!VZ_KINDS.has(k)) return { error: 'kind' };
  const l = worldLang(b.l);
  return { h, k, l };
}
const VZ_IP_DAY = 60;   // V10: views one IP may count per day across all hosts
async function svWidgetApi(request, env, p, m) {
  if (p === '/api/admin/vidzet') {
    if (!adminOk(request, env)) return bad('not found', 404);
    await env.DB.prepare(VZ_TABLE).run();
    const since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    const r = await env.DB.prepare(`SELECT host, k, SUM(n) AS n, MIN(day) AS first, MAX(day) AS last FROM world_widget_views
      WHERE day >= ?1 GROUP BY host, k ORDER BY n DESC LIMIT 500`).bind(since).all();
    return json({ ok: true, since, hosts: r.results });
  }
  const o = svOrigin(request);
  if (m === 'OPTIONS') {
    if (!o.ok) return new Response(null, { status: 403, headers: { vary: 'origin' } });
    return new Response(null, { status: 204, headers: { ...svCors(o.allow), 'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', 'cache-control': 'no-store' } });
  }
  if (!o.ok) return bad('origin', 403);
  const H = svCors(o.allow);
  if (m !== 'POST') return json({ ok: false, error: 'method' }, 405, { ...H, allow: 'POST, OPTIONS' });
  let b;
  try { b = JSON.parse(await request.text()); } catch (e) { return json({ ok: false, error: 'json' }, 400, H); }
  const ip = await ipHash(request, env);
  if (p === '/api/svet/zahtev') {
    if (!b || typeof b !== 'object') return json({ ok: false, error: 'json' }, 400, H);
    if (b.hp) return json({ ok: true }, 200, H);
    if (typeof b.t === 'number' && b.t < 3000) return json({ ok: false, error: 'too fast' }, 429, H);
    const data = {};
    for (const [k, v] of Object.entries(b.data || {})) {
      if (Object.keys(data).length >= 12) break;
      data[clean(k, 40)] = clean(v, 3000);
    }
    if (!String(data.poruka || '').trim()) return json({ ok: false, error: 'empty' }, 400, H);
    const email = normEmail(String(b.email || data.email || ''));
    if (!email) return json({ ok: false, error: 'email' }, 400, H);
    if (!(await allow_(env, 'rq:' + ip, 6))) return json({ ok: false, error: 'limit' }, 429, H);
    const lang = LANGS.has(String(b.lang)) ? String(b.lang) : 'en';
    data.sajt = 'blokvolt.com';
    data.jezik = lang;
    await env.DB.prepare('INSERT INTO requests (kind, slug, data, email, at, ip) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind('api', clean(b.slug, 80) || '/developers/', JSON.stringify(data), email, now(), ip).run();
    return json({ ok: true }, 200, H);
  }
  const r = vzParse(b);
  if (r.error) return json({ ok: false, error: r.error }, 400, H);
  if (!(await allow_(env, 'vzip:' + ip, VZ_IP_DAY))) return json({ ok: true }, 200, H);   // V10: one reader cannot invent unlimited hosts
  if (!(await allow_(env, 'vz:' + r.h + ':' + ip, 1))) return json({ ok: true }, 200, H);   // this reader on this site today
  const day = new Date().toISOString().slice(0, 10);
  await env.DB.prepare(VZ_TABLE).run();
  await env.DB.prepare(`INSERT INTO world_widget_views (day, host, k, l, n) VALUES (?1, ?2, ?3, ?4, 1)
    ON CONFLICT (day, host, k, l) DO UPDATE SET n = n + 1`).bind(day, r.h, r.k, r.l).run();
  return json({ ok: true }, 200, H);
}
if (globalThis.SVET_TEST) Object.assign(globalThis.SVET_TEST, { vzParse });

// ================================================================ MCP server, read-only (MCP1, RUNBOOK 3.54)
// POST /api/mcp — the Model Context Protocol over Streamable HTTP: stateless, no sign-in, no cookies. Three tools on top
// of the static files that the build writes (scripts/mcp_data.py → /assets/map/mcp.json and mcp-<cc>.json): the price
// page's network prices of a country, the open chargers near a point (at most 10 per call) and the cost of a trip by the
// calculators' own formula. Only what the site already publishes for reuse: the networks' own lists, prices per
// connector and the checks on site are not in these files. Nothing a caller sends is stored; the database keeps the
// daily limits (rl) and a counter per day, tool and kind of client (mcp_stat), and the server answers without it too.
// Two eras of the protocol on one address (modelcontextprotocol.io → Versioning, "dual-era"): a request that names
// revision 2026-07-28 is served by it (server/discover, resultType, the header checks, 400 + -32022 for an unknown
// version, 404 + -32601 for an unknown method); `initialize` and the revisions up to 2025-11-25 are served as they were
// (no session id is issued, GET and DELETE answer 405). Every Origin is valid here: the data are public and no request
// carries the caller's authority, so there is nothing a page of another site could reach through a browser.
const MCP_MODERN = ['2026-07-28'];
const MCP_LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MCP_INFO = { name: 'blokvolt', title: 'BlokVolt: EV charging in Serbia and the region', version: '1.0.0' };
const MCP_META = { 'io.modelcontextprotocol/serverInfo': MCP_INFO };
const MCP_HELP = 'BlokVolt (blokvolt.rs, blokvolt.com) is a neutral reference on electric cars and charging in Serbia and six countries of the region: ' +
  'Croatia, Bosnia and Herzegovina, Montenegro, North Macedonia, Albania and Slovenia. charging_prices gives the published prices of ' +
  'the public charging networks of a country; nearby_chargers gives up to 10 public chargers around a point or a town from the open ' +
  'data (OpenStreetMap and Open Charge Map), and the map on the site may show more; trip_cost counts what a trip costs in electricity ' +
  'at home and on public chargers, next to petrol. Prices change, so every result carries the date of its data, its sources and a link ' +
  'to the page on the site. Texts of the networks\' conditions are in the language of the country.';
const MCP_DAY_IP = 300, MCP_DAY_ALL = 5000;    // tool calls a day: one address (IPv6 /64), everyone together
// KATALOG 26.12.2026: Claude calls connectors from Anthropic's own addresses (platform.claude.com/docs/en/api/ip-addresses,
// "Outbound IP addresses"), so one address stands for many people there. Those calls have only the common limit.
const MCP_SHARED = [[160, 79, 104, 21], [153, 61, 208, 20]];
const mcpShared = request => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(ipBucket(request.headers.get('cf-connecting-ip') || ''));
  return !!m && MCP_SHARED.some(([a, b, c, bits]) => +m[1] === a && +m[2] === b && (+m[3] >> (24 - bits)) === (c >> (24 - bits)));
};
const MCP_CORS = {
  'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-max-age': '86400',
  'access-control-allow-headers': 'content-type, accept, authorization, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id, last-event-id',
};
const MCP_CC = {
  RS: ['serbia', 'srbija', 'србија', 'сербия'], HR: ['croatia', 'hrvatska', 'хорватия'],
  BA: ['bosnia and herzegovina', 'bosnia', 'bih', 'bosna i hercegovina', 'босния и герцеговина', 'босния'],
  ME: ['montenegro', 'crna gora', 'черногория'], MK: ['north macedonia', 'macedonia', 'severna makedonija', 'северна македонија', 'северная македония'],
  AL: ['albania', 'shqiperia', 'албания'], SI: ['slovenia', 'slovenija', 'словения'],
};
const MCP_RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const mcpCountryArg = { type: 'string', description: 'Country: RS, HR, BA, ME, MK, AL or SI (an English or local name works too). Serbia when left out.' };
const MCP_TOOLS = [
  {
    name: 'charging_prices', title: 'Public charging prices by network',
    description: 'Published prices of the public EV charging networks of one country (Serbia, Croatia, Bosnia and Herzegovina, ' +
      'Montenegro, North Macedonia, Albania, Slovenia): per kWh or per minute by kind of charger, with the date of the check and a link ' +
      'to the page. Use it for "how much does public charging cost in …" and to compare networks. These are the networks\' list prices, ' +
      'not the price of one charger.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      country: mcpCountryArg,
      network: { type: 'string', description: 'Part of a network name to keep only that network, for example "Petrol" or "Charge&GO".' },
    } },
    annotations: { title: 'Public charging prices by network', ...MCP_RO },
  },
  {
    name: 'nearby_chargers', title: 'Public chargers near a place',
    description: 'Up to 10 public EV chargers nearest to a point or a town in Serbia, Croatia, Bosnia and Herzegovina, Montenegro, ' +
      'North Macedonia, Albania or Slovenia: name, address, network, connectors, power, distance and a link to the charger on the ' +
      'BlokVolt map. Give either latitude and longitude, or place (a town name). The list is the open data of OpenStreetMap and Open ' +
      'Charge Map; chargers are not checked one by one unless the result says so, and the map on the site may show more.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      latitude: { type: 'number', minimum: -90, maximum: 90, description: 'Latitude of the point, in degrees.' },
      longitude: { type: 'number', minimum: -180, maximum: 180, description: 'Longitude of the point, in degrees.' },
      place: { type: 'string', description: 'A town instead of coordinates, for example "Novi Sad", "Zagreb" or "Skopje".' },
      country: { type: 'string', description: 'Country of the town when the name exists in more than one: RS, HR, BA, ME, MK, AL or SI.' },
      radius_km: { type: 'number', minimum: 1, maximum: 100, description: 'How far to look, in km. 10 when left out.' },
      min_power_kw: { type: 'number', minimum: 0, description: 'Only chargers with at least this power, for example 50 for fast DC.' },
      limit: { type: 'integer', minimum: 1, maximum: 10, description: 'How many chargers to return, 1 to 10. 5 when left out.' },
    } },
    annotations: { title: 'Public chargers near a place', ...MCP_RO },
  },
  {
    name: 'trip_cost', title: 'Cost of a trip by electric car',
    description: 'What a distance costs in electricity in one of the seven countries: charging at home at the household tariff and, ' +
      'for a chosen share, on public chargers, with the same trip on petrol and diesel next to it. Uses the tariffs, public prices, ' +
      'fuel prices and the formula of the BlokVolt calculators (17 kWh per 100 km and 10 % charging losses at home unless told ' +
      'otherwise). Motorway tolls and the price of the car are not included.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['distance_km'], properties: {
      distance_km: { type: 'number', exclusiveMinimum: 0, maximum: 100000, description: 'Distance in km (a trip, or a month of driving).' },
      country: mcpCountryArg,
      consumption_kwh_per_100km: { type: 'number', minimum: 5, maximum: 60, description: 'Consumption of the car. The calculator\'s value (17) when left out.' },
      public_share_percent: { type: 'number', minimum: 0, maximum: 100, description: 'Share of the energy taken on public chargers, 0 to 100. 0 (all at home) when left out.' },
      public_price_per_kwh: { type: 'number', minimum: 0, description: 'Price of public charging per kWh in the country\'s currency. The calculator\'s default when left out.' },
      home_tariff: { type: 'string', description: 'Id of a household tariff from an earlier result (home_tariffs). The calculator\'s default when left out.' },
    } },
    annotations: { title: 'Cost of a trip by electric car', ...MCP_RO },
  },
];
const MCP_CHECK = { ok: 'confirmed', nep: 'unconfirmed', prob: 'reported_broken', src: 'unchecked' };
const MCP_ATTR_MAP = '© OpenStreetMap contributors, Open Charge Map, BlokVolt (blokvolt.rs)';

let MCP_DATA = null, MCP_DATA_AT = 0, MCP_ST = {}, MCP_READY = false;
async function mcpAsset(env, request, path) {
  const r = await env.ASSETS.fetch(new Request(new URL(path, request.url)));
  if (!r.ok) throw new Error('asset ' + path + ' ' + r.status);
  return r.json();
}
async function mcpData(env, request) {
  if (MCP_DATA && Date.now() - MCP_DATA_AT < 600000) return MCP_DATA;
  MCP_DATA = await mcpAsset(env, request, '/assets/map/mcp.json');
  MCP_DATA_AT = Date.now();
  MCP_ST = {};
  return MCP_DATA;
}
async function mcpStations(env, request, D, cc) {
  if (!MCP_ST[cc]) MCP_ST[cc] = (await mcpAsset(env, request, D.countries[cc].stations.file)).stations || [];
  return MCP_ST[cc];
}

const mcpFold = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const mcpNum = v => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.replace(',', '.'))) ? Number(v.replace(',', '.')) : null);
const mcpRound = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
function mcpKm(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(a));
}
// 'RS' for nothing, a code or a known name; null for something else
function mcpCountry(D, v) {
  if (v == null || String(v).trim() === '') return 'RS';
  const f = mcpFold(v), up = String(v).trim().toUpperCase();
  if (D.countries[up]) return up;
  for (const cc of Object.keys(D.countries)) {
    if (mcpFold(D.countries[cc].name) === f || (MCP_CC[cc] || []).some(a => mcpFold(a) === f)) return cc;
  }
  return null;
}
const mcpCodes = D => Object.keys(D.countries).map(cc => cc + ' (' + D.countries[cc].name + ')').join(', ');
class McpToolError extends Error {}
const mcpFail = msg => { throw new McpToolError(msg); };

function mcpPrices(D, a) {
  const cc = mcpCountry(D, a.country) || mcpFail('Unknown country. Use one of: ' + mcpCodes(D) + '.');
  const c = D.countries[cc];
  const all = c.prices.networks;
  const q = mcpFold(a.network);
  const nets = q ? all.filter(n => mcpFold(n.name).includes(q)) : all;
  const out = {
    country: cc, country_name: c.name, currency: c.cur, text_language: c.lang, checked: c.prices.checked,
    networks: nets, page: c.pages.prices, source: 'BlokVolt', licence: 'CC BY-NC 4.0',
    note: 'List prices of the networks, not the price of one charger; the app of the network shows the exact price before charging.',
  };
  if (q && !nets.length) out.other_networks = all.map(n => n.name);
  return out;
}

function mcpPlace(D, place, ccArg) {
  const f = mcpFold(place);
  if (!f) return null;
  const order = ccArg ? [ccArg] : Object.keys(D.countries);
  for (const exact of [true, false]) {
    for (const cc of order) {
      for (const t of D.countries[cc].towns) {
        const names = [t[0], t[1].replace(/-/g, ' '), ...(t[4] || [])].map(mcpFold);
        if (exact ? names.includes(f) : (f.length >= 4 && names.some(n => n.startsWith(f)))) return { cc, name: t[0], lat: t[2], lon: t[3] };
      }
    }
  }
  return null;
}

async function mcpNearby(env, request, D, a) {
  let lat = mcpNum(a.latitude), lon = mcpNum(a.longitude), named = null;
  const ccArg = a.country == null || String(a.country).trim() === '' ? null : (mcpCountry(D, a.country) || mcpFail('Unknown country. Use one of: ' + mcpCodes(D) + '.'));
  if (lat == null || lon == null) {
    if (a.place == null || String(a.place).trim() === '') mcpFail('Give latitude and longitude, or place (a town name).');
    named = mcpPlace(D, a.place, ccArg) || mcpFail('The town "' + clean(a.place, 60) + '" is not in the list. Give latitude and longitude of the point instead.');
    lat = named.lat; lon = named.lon;
  }
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) mcpFail('latitude must be between -90 and 90, longitude between -180 and 180.');
  const radius = Math.min(100, Math.max(1, mcpNum(a.radius_km) == null ? 10 : mcpNum(a.radius_km)));
  const limit = Math.min(10, Math.max(1, Math.floor(mcpNum(a.limit) == null ? 5 : mcpNum(a.limit))));
  const minKw = Math.max(0, mcpNum(a.min_power_kw) || 0);
  const dLat = radius / 111, dLon = radius / (111 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
  const ccs = Object.keys(D.countries).filter(cc => {
    const b = D.countries[cc].stations.bbox;
    return lat >= b[0] - dLat && lat <= b[2] + dLat && lon >= b[1] - dLon && lon <= b[3] + dLon;
  });
  const found = [];
  for (const cc of ccs) {
    for (const s of await mcpStations(env, request, D, cc)) {
      const kw = Math.max(s.dc || 0, s.ac || 0);
      if (kw < minKw) continue;
      const km = mcpKm(lat, lon, s.lat, s.lon);
      if (km <= radius) found.push({ cc, s, km, kw });
    }
  }
  found.sort((x, y) => x.km - y.km);
  const out = {
    point: { latitude: lat, longitude: lon, ...(named ? { place: named.name, country: named.cc } : {}) },
    radius_km: radius, found_in_radius: found.length,
    chargers: found.slice(0, limit).map(({ cc, s, km, kw }) => ({
      name: s.n || s.net || 'Charger', address: s.a || '', town: s.t || '', country: cc, network: s.net || '',
      max_power_kw: kw || null, current: s.dc ? 'DC' : (s.ac ? 'AC' : null),
      connectors: (s.c || []).map(x => ({ type: x[0], current: x[1], power_kw: x[2], count: x[3] })),
      access: s.acc === 'customers' ? 'guests or customers only' : 'public',
      check: MCP_CHECK[s.v] || 'unchecked', distance_km: mcpRound(km, 1), latitude: s.lat, longitude: s.lon,
      map_url: D.countries[cc].map + '#' + s.id, data_source: s.u || '',
    })),
    maps: Object.fromEntries(ccs.map(cc => [cc, D.countries[cc].map])),
    notes: ccs.map(cc => cc + ': ' + D.countries[cc].stations.note + ' Data of ' + D.countries[cc].stations.retrieved + '.'),
    source: 'BlokVolt', attribution: MCP_ATTR_MAP, licence: 'ODbL 1.0',
  };
  if (!ccs.length) out.notes = ['The point is outside the covered countries: ' + mcpCodes(D) + '.'];
  return out;
}

function mcpTrip(D, a) {
  const cc = mcpCountry(D, a.country) || mcpFail('Unknown country. Use one of: ' + mcpCodes(D) + '.');
  const c = D.countries[cc];
  const km = mcpNum(a.distance_km);
  if (km == null || km <= 0 || km > 100000) mcpFail('distance_km must be a number of km above 0 (at most 100000).');
  const k100 = mcpNum(a.consumption_kwh_per_100km) == null ? c.calc.kwh100 : mcpNum(a.consumption_kwh_per_100km);
  if (k100 < 5 || k100 > 60) mcpFail('consumption_kwh_per_100km must be between 5 and 60.');
  const share = (mcpNum(a.public_share_percent) == null ? 0 : mcpNum(a.public_share_percent)) / 100;
  if (share < 0 || share > 1) mcpFail('public_share_percent must be between 0 and 100.');
  const tid = a.home_tariff == null || String(a.home_tariff).trim() === '' ? c.home.default : String(a.home_tariff).trim();
  const t = c.home.tariffs.find(x => x.id === tid) || mcpFail('Unknown home_tariff for ' + cc + '. Use one of: ' + c.home.tariffs.map(x => x.id).join(', ') + '.');
  const po = c.public.options.find(x => x.id === c.public.default);
  const own = mcpNum(a.public_price_per_kwh);
  if (own != null && own < 0) mcpFail('public_price_per_kwh cannot be negative.');
  const pp = own == null ? po.per_kwh : own;
  // the calculators' formula (templates/kalkulator.html, templates/com2/_w.html): losses are counted at home only, the
  // public price is per kWh that the car takes
  const need = km * k100 / 100, pubKwh = need * share, homeKwh = need * (1 - share) * (1 + c.calc.loss / 100);
  const homeCost = homeKwh * t.per_kwh, pubCost = pubKwh * pp, total = homeCost + pubCost;
  const fuel = (l100, price) => ({ litres_per_100km: l100, price_per_litre: price, cost: mcpRound(km * l100 / 100 * price) });
  return {
    country: cc, country_name: c.name, currency: c.cur, distance_km: km, consumption_kwh_per_100km: k100,
    energy_to_the_car_kwh: mcpRound(need, 1), total_cost: mcpRound(total), cost_per_100km: mcpRound(total / km * 100),
    home: { share_percent: mcpRound((1 - share) * 100, 1), kwh_from_the_meter: mcpRound(homeKwh, 1), charging_losses_percent: c.calc.loss,
      price_per_kwh: t.per_kwh, tariff: t.id, tariff_name: t.name, cost: mcpRound(homeCost),
      ...(c.home.valid_from ? { tariff_valid_from: c.home.valid_from } : {}), checked: c.home.checked || '', note: c.home.note },
    public: { share_percent: mcpRound(share * 100, 1), kwh: mcpRound(pubKwh, 1), price_per_kwh: pp,
      price_is: own == null ? po.label + (po.note ? ' — ' + po.note : '') : 'given by the caller', cost: mcpRound(pubCost), checked: c.public.checked || '' },
    same_distance_on_fuel: { petrol: fuel(c.fuel.l100_petrol, c.fuel.petrol), diesel: fuel(c.fuel.l100_diesel, c.fuel.diesel), prices_of: c.fuel.date },
    home_tariffs: c.home.tariffs.map(x => ({ id: x.id, name: x.name, price_per_kwh: x.per_kwh })),
    public_prices: c.public.options.map(x => ({ label: x.label, price_per_kwh: x.per_kwh })),
    formula: 'energy = km × kWh/100 km ÷ 100; at home × (1 + losses) × tariff; on public chargers × price per kWh',
    not_included: 'tolls, parking, the fixed items of the electricity bill, the price of the car',
    pages: c.pages, text_language: c.lang, source: 'BlokVolt',
  };
}

function mcpClient(request, msg) {
  const meta = msg && msg.params && msg.params._meta;
  const ci = meta && meta['io.modelcontextprotocol/clientInfo'];
  const s = (String((ci && ci.name) || '') + ' ' + String(request.headers.get('user-agent') || '')).toLowerCase();
  for (const [k, rx] of [['claude', /claude|anthropic/], ['openai', /openai|chatgpt/], ['google', /gemini|google/], ['cursor', /cursor/],
    ['vscode', /vscode|copilot|visual studio/], ['mistral', /mistral/], ['perplexity', /perplexity/], ['inspector', /inspector/],
    ['script', /node|undici|python|curl|go-http|okhttp|axios|deno|bun/]]) if (rx.test(s)) return k;
  return 'other';
}
// false when today's limit is used up; never an error (the server answers without the database too)
async function mcpAllow(request, env, tool, msg) {
  if (!env.DB) return true;
  try {
    if (!MCP_READY) {
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS mcp_stat (day TEXT NOT NULL, tool TEXT NOT NULL, ua TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, tool, ua))').run();
      MCP_READY = true;
    }
    const d = today(), up = 'INSERT INTO rl (k, day, n) VALUES (?1, ?2, 1) ON CONFLICT (k, day) DO UPDATE SET n = n + 1 RETURNING n';
    const r = await env.DB.batch([
      env.DB.prepare(up).bind('mcp:' + await ipHash(request, env), d),
      env.DB.prepare(up).bind('mcp:all', d),
      env.DB.prepare('INSERT INTO mcp_stat (day, tool, ua, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (day, tool, ua) DO UPDATE SET n = n + 1').bind(d, tool, mcpClient(request, msg)),
    ]);
    const n = i => Number((r[i] && r[i].results && r[i].results[0] && r[i].results[0].n) || 0);
    return (n(0) <= MCP_DAY_IP || mcpShared(request)) && n(1) <= MCP_DAY_ALL;
  } catch (e) { return true; }
}

const mcpRes = (status, body, extra = {}) => new Response(body == null ? null : JSON.stringify(body), {
  status, headers: { ...(body == null ? {} : JSON_HEADERS), 'cache-control': 'no-store', ...MCP_CORS, ...extra } });
const mcpErr = (id, code, message, data) => ({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message, ...(data === undefined ? {} : { data }) } });
const mcpB64 = v => {
  const m = /^=\?base64\?(.*)\?=$/.exec(v);
  if (!m) return v;
  try { return new TextDecoder().decode(Uint8Array.from(atob(m[1]), ch => ch.charCodeAt(0))); } catch (e) { return null; }
};

// one JSON-RPC message → { status, body } (body null: nothing to send back)
async function mcpOne(request, env, msg, batch) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0') return { status: 400, body: mcpErr(msg && msg.id, -32600, 'Invalid Request') };
  if (typeof msg.method !== 'string') {                 // a response from the client: nothing to answer
    return 'result' in msg || 'error' in msg ? { status: 202, body: null } : { status: 400, body: mcpErr(msg.id, -32600, 'Invalid Request') };
  }
  const id = msg.id, note = id === undefined || id === null, method = msg.method;
  const params = msg.params && typeof msg.params === 'object' && !Array.isArray(msg.params) ? msg.params : {};
  const meta = params._meta && typeof params._meta === 'object' ? params._meta : {};
  const hv = request.headers.get('mcp-protocol-version');
  const mv = typeof meta['io.modelcontextprotocol/protocolVersion'] === 'string' ? meta['io.modelcontextprotocol/protocolVersion'] : null;
  const supported = [...MCP_MODERN, ...MCP_LEGACY];
  let modern = false, version;
  if (method === 'initialize') {
    version = MCP_LEGACY.includes(params.protocolVersion) ? params.protocolVersion : MCP_LEGACY[0];
  } else {
    version = mv || hv || null;
    if (version && !supported.includes(version)) return { status: 400, body: mcpErr(id, -32022, 'Unsupported protocol version', { supported, requested: version }) };
    modern = MCP_MODERN.includes(version);
    if (!version) version = '2025-03-26';               // a revision without the version header
  }
  if (modern) {
    if (batch) return { status: 400, body: mcpErr(id, -32600, 'Invalid Request: one message per POST') };
    const bad = what => ({ status: 400, body: mcpErr(id, -32020, 'Header mismatch: ' + what) });
    if (hv !== mv) return bad('MCP-Protocol-Version header ' + JSON.stringify(hv) + ' does not match the _meta protocol version ' + JSON.stringify(mv));
    if (!note) {
      if (request.headers.get('mcp-method') !== method) return bad('Mcp-Method header does not match the method ' + JSON.stringify(method));
      if (method === 'tools/call' && mcpB64(request.headers.get('mcp-name') || '') !== String(params.name)) return bad('Mcp-Name header does not match the tool name');
    }
  }
  if (note) return { status: 202, body: null };          // notifications/initialized and the like
  const ok = result => ({ status: 200, body: { jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...result, _meta: MCP_META } : result } });
  const cache = modern ? { ttlMs: 3600000, cacheScope: 'public' } : {};
  if (method === 'initialize') {
    return ok({ protocolVersion: version, capabilities: { tools: { listChanged: false } }, serverInfo: MCP_INFO, instructions: MCP_HELP });
  }
  if (method === 'server/discover' && modern) {
    return ok({ supportedVersions: supported, capabilities: { tools: {} }, instructions: MCP_HELP, ...cache });
  }
  if (method === 'ping' && !modern) return ok({});
  if (method === 'tools/list') return ok({ tools: MCP_TOOLS, ...cache });
  if (method === 'tools/call') {
    const tool = MCP_TOOLS.find(t => t.name === params.name);
    if (!tool) return { status: 200, body: mcpErr(id, -32602, 'Unknown tool: ' + clean(params.name, 60)) };
    const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments) ? params.arguments : {};
    const say = (o, isError) => ok({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o) }],
      ...(typeof o === 'string' ? {} : { structuredContent: o }), isError: !!isError });
    if (!(await mcpAllow(request, env, tool.name, msg))) {
      return say('The daily limit of this server is used up. Try again tomorrow, or open https://www.blokvolt.rs/mapa/ and https://www.blokvolt.rs/javno-punjenje/.', true);
    }
    try {
      const D = await mcpData(env, request);
      const out = tool.name === 'charging_prices' ? mcpPrices(D, args) : tool.name === 'nearby_chargers' ? await mcpNearby(env, request, D, args) : mcpTrip(D, args);
      return say(out, false);
    } catch (e) {
      if (e instanceof McpToolError) return say(e.message, true);
      return say('The data could not be read just now. Try again in a minute.', true);
    }
  }
  return { status: modern ? 404 : 200, body: mcpErr(id, -32601, 'Method not found: ' + clean(method, 60)) };
}

// GET /api/mcp/server-card — the server card of SEP-2127 (final 06.10.2026): identity and address, no list of tools. The
// build writes the catalog that points here (/.well-known/ai-catalog.json) and the older card some scanners still read.
const MCP_CARD = {
  $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
  name: 'rs.blokvolt/ev-charging', version: MCP_INFO.version, title: MCP_INFO.title,
  description: 'EV charging prices, nearby chargers and trip costs for Serbia and six nearby countries. Read-only.',
  websiteUrl: 'https://www.blokvolt.rs/za-programere/',
  remotes: [{ type: 'streamable-http', url: 'https://www.blokvolt.rs/api/mcp', supportedProtocolVersions: [...MCP_MODERN, ...MCP_LEGACY] }],
};
function mcpCard(request) {
  const m = request.method;
  if (m === 'OPTIONS') return new Response(null, { status: 204, headers: { ...MCP_CORS, 'access-control-allow-methods': 'GET, HEAD, OPTIONS' } });
  if (m !== 'GET' && m !== 'HEAD') return new Response('method', { status: 405, headers: { allow: 'GET, HEAD, OPTIONS' } });
  return new Response(m === 'HEAD' ? null : JSON.stringify(MCP_CARD, null, 1), { headers: {
    'content-type': 'application/mcp-server-card+json', 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' } });
}

async function mcp(request, env) {
  const m = request.method;
  if (m === 'OPTIONS') return mcpRes(204, null);
  if (m !== 'POST') return mcpRes(405, mcpErr(null, -32600, 'This MCP endpoint takes POST only (Streamable HTTP, no stream to open).'), { allow: 'POST, OPTIONS' });
  const origin = request.headers.get('origin');
  if (origin && origin !== 'null' && !/^https?:\/\/[^\s/]+$/i.test(origin)) return mcpRes(403, mcpErr(null, -32600, 'Invalid Origin'));
  let msg;
  try {
    const txt = await request.text();
    if (txt.length > 65536) return mcpRes(413, mcpErr(null, -32600, 'Request too large'));
    msg = JSON.parse(txt);
  } catch (e) { return mcpRes(400, mcpErr(null, -32700, 'Parse error')); }
  try {
    if (Array.isArray(msg)) {                            // a batch: only the revisions before 2025-06-18 had them
      if (!msg.length || msg.length > 10) return mcpRes(400, mcpErr(null, -32600, 'Invalid Request'));
      const out = [];
      for (const one of msg) { const r = await mcpOne(request, env, one, true); if (r.body) out.push(r.body); }
      return out.length ? mcpRes(200, out) : mcpRes(202, null);
    }
    const r = await mcpOne(request, env, msg, false);
    return mcpRes(r.status, r.body);
  } catch (e) {
    return mcpRes(500, mcpErr(msg && msg.id, -32603, 'Internal error'));
  }
}
