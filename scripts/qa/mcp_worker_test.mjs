// POST /api/mcp — the read-only MCP server (docs/RUNBOOK.md 3.54): the real worker/_worker.js called directly in node,
// with a D1 look-alike on node:sqlite (worker/schema.sql loaded first) and the built dist/ behind env.ASSETS. Checks
// both eras of the protocol on the one address (revision 2026-07-28 with per-request metadata and header checks; the
// `initialize` revisions up to 2025-11-25), the three tools against the files the site publishes (prices, tariffs, the
// open station lists) and against the calculators' formula, what is not there (the networks' own lists, Kosovo), the
// daily limits and that nothing a caller sends is stored.
// Run after a build: node --no-warnings scripts/qa/mcp_worker_test.mjs
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(REPO, 'dist');
if (!existsSync(path.join(DIST, 'assets', 'map', 'mcp.json'))) { console.error('build first (python3 build.py)'); process.exit(2); }
const W = (await import(pathToFileURL(path.join(REPO, 'worker', '_worker.js')).href)).default;
const rd = (...p) => JSON.parse(readFileSync(path.join(REPO, ...p), 'utf8'));
let fails = 0, oks = 0;
const check = (c, what, detail) => {
  if (c) { oks++; console.log('ok   ' + what); } else { fails++; console.log('FAIL ' + what + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 400) : '')); }
};

// ---------------------------------------------------------------- D1 on node:sqlite (the part of the API the worker uses)
function d1(db) {
  const conv = v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a.map(conv)),
    first: async col => { const r = db.prepare(sql).get(...args); return r == null ? null : col ? r[col] : { ...r }; },
    all: async () => ({ results: db.prepare(sql).all(...args).map(r => ({ ...r })), success: true }),
    run: async () => {
      if (/\breturning\b/i.test(sql)) { const rows = db.prepare(sql).all(...args); return { success: true, results: rows, meta: { changes: rows.length } }; }
      const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes) } };
    },
    _exec: () => (/\breturning\b|^\s*select/i.test(sql) ? { results: db.prepare(sql).all(...args).map(r => ({ ...r })) } : db.prepare(sql).run(...args)),
  });
  return {
    prepare: sql => stmt(sql),
    batch: async list => { db.exec('BEGIN'); try { const out = list.map(s => s._exec()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    exec: async sql => db.exec(sql),
  };
}
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(path.join(REPO, 'worker', 'schema.sql'), 'utf8'));
const ASSETS = {
  fetch: async req => {
    const u = new URL(typeof req === 'string' ? req : req.url);
    const f = path.join(DIST, decodeURIComponent(u.pathname));
    return existsSync(f) ? new Response(readFileSync(f), { headers: { 'content-type': 'application/json' } }) : new Response('not found', { status: 404 });
  },
};
const env = { DB: d1(sqlite), ASSETS };
const ctx = { waitUntil() {}, passThroughOnException() {} };
const rows = (sql, ...a) => sqlite.prepare(sql).all(...a).map(r => ({ ...r }));

const V = '2026-07-28';
let seq = 0;
async function raw(body, { method = 'POST', headers = {}, ip = '10.1.0.1', e = env } = {}) {
  const res = await W.fetch(new Request('https://www.blokvolt.rs/api/mcp', {
    method, headers: { 'cf-connecting-ip': ip, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  }), e, ctx);
  const t = await res.text();
  let j = null; try { j = JSON.parse(t); } catch (err) {}
  return { status: res.status, j, t, h: res.headers };
}
// a request of revision 2026-07-28: per-request _meta and the mirrored headers
function modern(method, params = {}, o = {}) {
  const p = { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': o.metaV || V, 'io.modelcontextprotocol/clientInfo': { name: 'TestClient', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } };
  const h = { 'mcp-protocol-version': o.headV || V, 'mcp-method': o.headMethod || method, ...(method === 'tools/call' && o.name !== false ? { 'mcp-name': o.name || String(params.name) } : {}), ...(o.headers || {}) };
  return raw({ jsonrpc: '2.0', id: ++seq, method, params: p }, { headers: h, ip: o.ip, e: o.e });
}
const tool = async (name, args, o) => { const r = await modern('tools/call', { name, arguments: args }, o); return { ...r, res: r.j && r.j.result, out: r.j && r.j.result && r.j.result.structuredContent }; };
const legacy = (method, params, o = {}) => raw({ jsonrpc: '2.0', ...(o.note ? {} : { id: ++seq }), method, ...(params ? { params } : {}) }, { headers: o.headers || {}, ip: o.ip });

const DATA = rd('dist', 'assets', 'map', 'mcp.json');
const km = (la1, lo1, la2, lo2) => { const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2; return 2 * 6371.0088 * Math.asin(Math.sqrt(a)); };
const r2 = x => Math.round(x * 100) / 100;

// ---------------------------------------------------------------- the files: only the open layer, no Kosovo
const open = rd('dist', 'assets', 'map', 'punjaci.json').stations.map(s => s.id).sort();
const rsSt = rd('dist', 'assets', 'map', 'mcp-rs.json').stations;
check(JSON.stringify(rsSt.map(s => s.id).sort()) === JSON.stringify(open), 'data: Serbia has exactly the chargers of the open set punjaci.json', [rsSt.length, open.length]);
const netList = (rd('dist', 'assets', 'map', 'mreze.json').add || []).map(s => s.id);
check(netList.length > 0 && !rsSt.some(s => netList.includes(s.id)), 'data: no charger from the networks\' own lists (mreze.json)', netList.length);
check(JSON.stringify(Object.keys(DATA.countries)) === JSON.stringify(['RS', 'HR', 'BA', 'ME', 'MK', 'AL', 'SI']) && !existsSync(path.join(DIST, 'assets', 'map', 'mcp-xk.json')),
  'data: seven countries, Kosovo is not among them', Object.keys(DATA.countries));
check(!/evolako/i.test(JSON.stringify(DATA)), 'data: no offer of ours in the answers (neutrality)');

// ---------------------------------------------------------------- revision 2026-07-28
let r = await modern('server/discover');
check(r.status === 200 && r.j.result.resultType === 'complete' && r.j.result.supportedVersions.includes(V) && r.j.result.supportedVersions.includes('2025-11-25')
  && r.j.result.capabilities.tools && r.j.result._meta['io.modelcontextprotocol/serverInfo'].name === 'blokvolt' && r.j.result.ttlMs > 0 && r.j.result.cacheScope === 'public'
  && typeof r.j.result.instructions === 'string', 'modern: server/discover names the versions, the tools capability and the server', r.j);
check(r.h.get('access-control-allow-origin') === '*' && r.h.get('cache-control') === 'no-store' && !r.h.get('mcp-session-id'), 'modern: CORS for every origin, no caching, no session id');
r = await modern('tools/list');
const tools = r.j.result.tools;
check(r.status === 200 && r.j.result.resultType === 'complete' && r.j.result.ttlMs > 0 && tools.map(t => t.name).join() === 'charging_prices,nearby_chargers,trip_cost', 'modern: tools/list gives the three tools in a fixed order', tools && tools.map(t => t.name));
check(tools.every(t => t.title && t.description.length > 80 && t.inputSchema.type === 'object' && t.inputSchema.additionalProperties === false
  && t.annotations.title && t.annotations.readOnlyHint === true && t.annotations.destructiveHint === false), 'tools: each has a title, a description, a closed input schema and the read-only annotations');

// prices
let t = await tool('charging_prices', {});
const rs = DATA.countries.RS;
check(t.status === 200 && t.res.isError === false && t.out.country === 'RS' && t.out.currency === 'RSD' && t.out.checked === rd('content', 'javno', 'indeks-cena.json').updated
  && t.out.networks.length === rs.prices.networks.length && t.out.networks.some(n => /Charge&GO/.test(n.name) && n.tariffs.some(x => /RSD\/min/.test(x.price)))
  && t.out.page === 'https://www.blokvolt.rs/javno-punjenje/' && JSON.parse(t.res.content[0].text).country === 'RS',
  'prices: Serbia by default — the price cards of the map with the date of the price index; the text block is the same JSON', t.out && [t.out.checked, t.out.networks.length]);
t = await tool('charging_prices', { country: 'hrvatska', network: 'petrol' });
const hrPetrol = rd('content', 'com', 'local', 'hr', 'country.json').networks.find(n => n.slug === 'petrol');
check(t.out.country === 'HR' && t.out.networks.length === 1 && t.out.networks[0].name === 'Petrol'
  && JSON.stringify(t.out.networks[0].tariffs.map(x => x.per_kwh)) === JSON.stringify(hrPetrol.prices.map(p => p.v))
  && t.out.networks[0].page === 'https://blokvolt.com/hr/cijene/#petrol' && t.out.currency === 'EUR',
  'prices: a country by its local name, one network — the same numbers as the price page of blokvolt.com', t.out && t.out.networks);
t = await tool('charging_prices', { country: 'AL' });
check(t.out.networks.every(n => !n.tariffs.length && n.note), 'prices: a network without a price list says why instead of a number', t.out && t.out.networks.map(n => [n.name, n.tariffs.length]));
t = await tool('charging_prices', { country: 'RS', network: 'nema-takve' });
check(t.res.isError === false && t.out.networks.length === 0 && t.out.other_networks.length === rs.prices.networks.length, 'prices: an unknown network name gives the names that exist');
for (const c of ['XK', 'Kosovo', 'Germany']) {
  t = await tool('charging_prices', { country: c });
  check(t.res.isError === true && /Unknown country/.test(t.res.content[0].text) && !t.out, `prices: "${c}" is not a country of this server (a tool error the model can read)`);
}

// nearby
const ns = rs.towns.find(x => x[1] === 'novi-sad');
t = await tool('nearby_chargers', { place: 'novi sad' });
let brute = rsSt.map(s => ({ id: s.id, km: km(ns[2], ns[3], s.lat, s.lon) })).filter(x => x.km <= 10).sort((a, b) => a.km - b.km);
check(t.res.isError === false && t.out.point.place === 'Novi Sad' && t.out.found_in_radius === brute.length && t.out.chargers.length === Math.min(5, brute.length)
  && t.out.chargers.every((c, i) => c.map_url === 'https://www.blokvolt.rs/mapa/#' + brute[i].id && Math.abs(c.distance_km - brute[i].km) < 0.06 && c.country === 'RS')
  && /OpenStreetMap/.test(t.out.attribution) && t.out.licence === 'ODbL 1.0',
  'nearby: a town by name — the five nearest of the open set within 10 km, nearest first, each with its link on the map', t.out && [t.out.found_in_radius, brute.length]);
const hrSt = rd('dist', 'assets', 'map', 'mcp-hr.json').stations;
t = await tool('nearby_chargers', { latitude: 45.8131, longitude: 15.9775, radius_km: 5, min_power_kw: 50, limit: 50 });
brute = hrSt.filter(s => Math.max(s.dc || 0, s.ac || 0) >= 50 && km(45.8131, 15.9775, s.lat, s.lon) <= 5);
check(t.out.found_in_radius === brute.length && brute.length > 0 && t.out.chargers.length === Math.min(10, brute.length) && t.out.chargers.every(c => c.max_power_kw >= 50 && c.distance_km <= 5
  && c.map_url.startsWith('https://blokvolt.com/hr/karta/#')), 'nearby: a point in Zagreb, fast chargers only — never more than 10 in one answer, links to the Croatian map', t.out && [t.out.found_in_radius, t.out.chargers.length]);
for (const name of ['Скопје', 'skopje', 'Shkup']) {
  t = await tool('nearby_chargers', { place: name, radius_km: 20 });
  check(t.res.isError === false && t.out.point.country === 'MK' && t.out.chargers.length > 0, `nearby: "${name}" is found (Cyrillic, Latin and the other name)`, t.res.content[0].text.slice(0, 120));
}
t = await tool('nearby_chargers', { latitude: 48.8566, longitude: 2.3522 });
check(t.res.isError === false && t.out.chargers.length === 0 && /outside the covered countries/.test(t.out.notes[0]), 'nearby: a point far away gives an empty list and says why');
t = await tool('nearby_chargers', {});
check(t.res.isError === true && /latitude and longitude, or place/.test(t.res.content[0].text), 'nearby: nothing to look around — a tool error that says what to give');
t = await tool('nearby_chargers', { place: 'Atlantida' });
check(t.res.isError === true && /not in the list/.test(t.res.content[0].text), 'nearby: an unknown town — a tool error, no guess');
t = await tool('nearby_chargers', { latitude: 'x', longitude: 20, place: '<script>' });
check(t.res.isError === true, 'nearby: a broken latitude with a strange place is refused');

// trip cost: the calculators' formula on the calculators' data
const K = rd('content', 'data', 'kalkulator.json'), E = K.eps;
const allin = x => (x + E.oie + E.ee) * (1 + E.akciza) * (1 + E.pdv);
const fuelRs = rd('content', 'data', 'gorivo.json').weeks[0];
t = await tool('trip_cost', { distance_km: 100 });
let hp = allin(E.zones.find(z => z.id === K.defaults.zone)[K.defaults.tariff]);
check(t.res.isError === false && t.out.currency === 'RSD' && t.out.home.tariff === 'plava_nt' && Math.abs(t.out.home.price_per_kwh - hp) < 0.0001
  && t.out.energy_to_the_car_kwh === 17 && t.out.home.kwh_from_the_meter === 18.7 && t.out.total_cost === r2(18.7 * r2(hp * 10000) / 10000) && t.out.public.cost === 0
  && t.out.cost_per_100km === t.out.total_cost && t.out.same_distance_on_fuel.petrol.cost === r2(K.defaults.l100_benzin * fuelRs.benzin),
  'trip: 100 km in Serbia at home — 17 kWh + 10 % at the night tariff of the blue zone, petrol next to it', t.out && [t.out.total_cost, t.out.home.price_per_kwh, hp, t.out.same_distance_on_fuel]);
const HR = rd('content', 'com', 'local', 'hr', 'country.json');
t = await tool('trip_cost', { country: 'HR', distance_km: 500, consumption_kwh_per_100km: 20, public_share_percent: 50 });
hp = HR.power.tariffs.find(x => x.id === HR.calc.tariff).allin;
let want = 500 * 20 / 100 * 0.5 * (1 + HR.calc.loss / 100) * hp + 500 * 20 / 100 * 0.5 * HR.calc.pub;
check(t.out.currency === 'EUR' && t.out.total_cost === r2(want) && t.out.public.kwh === 50 && t.out.home.kwh_from_the_meter === 55 && t.out.public.price_per_kwh === HR.calc.pub
  && t.out.same_distance_on_fuel.diesel.cost === r2(500 * HR.calc.l100_diesel / 100 * HR.fuel.diesel), 'trip: Croatia, half on public chargers — the section\'s tariff, public price and fuel', t.out && [t.out.total_cost, want]);
t = await tool('trip_cost', { country: 'MK', distance_km: 200, public_share_percent: 100, public_price_per_kwh: 40, home_tariff: 'vt1' });
check(t.out.total_cost === 200 * 17 / 100 * 40 && t.out.home.cost === 0 && t.out.home.tariff === 'vt1' && t.out.public.price_is === 'given by the caller', 'trip: the caller\'s own public price and a named home tariff are used', t.out && t.out.total_cost);
for (const [a, rx] of [[{ distance_km: 0 }, /distance_km/], [{}, /distance_km/], [{ distance_km: 100, home_tariff: 'nema' }, /Unknown home_tariff.*plava_nt/], [{ distance_km: 100, public_share_percent: 140 }, /public_share_percent/], [{ distance_km: 50, consumption_kwh_per_100km: 2 }, /consumption/]]) {
  t = await tool('trip_cost', a);
  check(t.res.isError === true && rx.test(t.res.content[0].text), 'trip: a wrong value is a tool error that names it — ' + JSON.stringify(a), t.res.content[0].text);
}

// protocol errors of revision 2026-07-28
r = await modern('tools/call', { name: 'delete_everything', arguments: {} });
check(r.status === 200 && r.j.error.code === -32602 && /Unknown tool/.test(r.j.error.message), 'modern: an unknown tool is a protocol error -32602', r.j);
r = await modern('tools/list', {}, { headMethod: 'tools/call' });
check(r.status === 400 && r.j.error.code === -32020, 'modern: Mcp-Method that differs from the body — 400 and -32020', r.j);
r = await modern('tools/call', { name: 'trip_cost', arguments: { distance_km: 10 } }, { name: false });
check(r.status === 400 && r.j.error.code === -32020, 'modern: tools/call without Mcp-Name — 400 and -32020', r.j);
r = await modern('tools/call', { name: 'trip_cost', arguments: { distance_km: 10 } }, { name: 'charging_prices' });
check(r.status === 400 && r.j.error.code === -32020, 'modern: Mcp-Name of another tool — 400 and -32020', r.j);
r = await modern('tools/call', { name: 'trip_cost', arguments: { distance_km: 10 } }, { name: '=?base64?' + Buffer.from('trip_cost').toString('base64') + '?=' });
check(r.status === 200 && r.j.result.isError === false, 'modern: Mcp-Name in the Base64 form is decoded before the comparison', r.j);
r = await modern('tools/list', {}, { headV: '2025-11-25' });
check(r.status === 400 && r.j.error.code === -32020, 'modern: the version in the header differs from the one in _meta — 400 and -32020', r.j);
r = await raw({ jsonrpc: '2.0', id: ++seq, method: 'tools/list', params: {} }, { headers: { 'mcp-protocol-version': V, 'mcp-method': 'tools/list' } });
check(r.status === 400 && r.j.error.code === -32020, 'modern: the header names 2026-07-28 but the body has no _meta — 400 and -32020', r.j);
r = await modern('tools/list', {}, { headV: '2030-01-01', metaV: '2030-01-01' });
check(r.status === 400 && r.j.error.code === -32022 && r.j.error.data.requested === '2030-01-01' && r.j.error.data.supported.includes(V) && r.j.error.data.supported.includes('2025-06-18'),
  'modern: an unknown version — 400 and -32022 with the versions that work', r.j);
r = await modern('resources/list');
check(r.status === 404 && r.j.error.code === -32601, 'modern: a method the server does not have — 404 and -32601', r.j);
r = await modern('ping');
check(r.status === 404 && r.j.error.code === -32601, 'modern: ping is gone in 2026-07-28', r.j);

// ---------------------------------------------------------------- the `initialize` revisions
r = await legacy('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'old', version: '1' } });
check(r.status === 200 && r.j.result.protocolVersion === '2025-06-18' && r.j.result.capabilities.tools && r.j.result.serverInfo.name === 'blokvolt' && r.j.result.instructions
  && !('resultType' in r.j.result) && !r.h.get('mcp-session-id'), 'legacy: initialize answers in the asked revision, without a session id', r.j);
r = await legacy('initialize', { protocolVersion: '2099-01-01', capabilities: {}, clientInfo: { name: 'new', version: '1' } });
check(r.j.result.protocolVersion === '2025-11-25', 'legacy: initialize with an unknown revision gets the newest handshake revision', r.j);
r = await legacy('notifications/initialized', undefined, { note: true });
check(r.status === 202 && r.t === '', 'legacy: a notification is accepted with 202 and no body', [r.status, r.t]);
r = await legacy('tools/list', {}, { headers: { 'mcp-protocol-version': '2025-06-18' } });
check(r.status === 200 && r.j.result.tools.length === 3 && !('resultType' in r.j.result) && !('ttlMs' in r.j.result), 'legacy: tools/list in the old shape', r.j && Object.keys(r.j.result));
r = await legacy('tools/call', { name: 'trip_cost', arguments: { distance_km: 100 } });
check(r.status === 200 && r.j.result.isError === false && r.j.result.structuredContent.currency === 'RSD' && !('resultType' in r.j.result), 'legacy: tools/call without a version header (the revisions before 2025-06-18)', r.j && r.j.result && r.j.result.isError);
r = await legacy('ping');
check(r.status === 200 && JSON.stringify(r.j.result) === '{}', 'legacy: ping', r.j);
r = await legacy('server/discover', {});
check(r.status === 200 && r.j.error.code === -32601, 'legacy: a method of the new revision is "not found" in the old one', r.j);
r = await raw([{ jsonrpc: '2.0', id: 901, method: 'tools/list' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 902, method: 'ping' }]);
check(r.status === 200 && Array.isArray(r.j) && r.j.map(x => x.id).join() === '901,902', 'legacy: a batch is answered message by message', r.j && r.j.length);
r = await raw([{ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': V } } }], { headers: { 'mcp-protocol-version': V, 'mcp-method': 'tools/list' } });
check(r.status === 200 && r.j[0].error.code === -32600, 'modern: no batches in 2026-07-28', r.j);

// ---------------------------------------------------------------- the transport
r = await raw(null, { method: 'GET' });
check(r.status === 405 && /POST/.test(r.h.get('allow') || ''), 'transport: GET opens no stream — 405', r.status);
r = await raw(null, { method: 'DELETE' });
check(r.status === 405, 'transport: DELETE — 405 (there is no session to end)', r.status);
r = await raw(null, { method: 'OPTIONS', headers: { origin: 'https://example.org', 'access-control-request-method': 'POST' } });
check(r.status === 204 && r.h.get('access-control-allow-origin') === '*' && /mcp-protocol-version/.test(r.h.get('access-control-allow-headers')) && /mcp-name/.test(r.h.get('access-control-allow-headers')),
  'transport: the preflight allows the protocol\'s headers', r.status);
r = await raw('{not json');
check(r.status === 400 && r.j.error.code === -32700, 'transport: a body that is not JSON — -32700', r.j);
r = await raw({ hello: 'world' });
check(r.status === 400 && r.j.error.code === -32600, 'transport: JSON that is not JSON-RPC — -32600', r.j);
r = await raw({ jsonrpc: '2.0', id: 5, result: {} });
check(r.status === 202, 'transport: a response sent by the client is taken and not answered', r.status);
r = await raw('x'.repeat(70000));
check(r.status === 413, 'transport: a body over 64 KB is refused', r.status);
r = await raw({ jsonrpc: '2.0', id: 6, method: 'tools/list' }, { headers: { origin: 'javascript:alert(1)' } });
check(r.status === 403, 'transport: an Origin that is not a web origin — 403', r.status);
r = await raw({ jsonrpc: '2.0', id: 7, method: 'tools/list' }, { headers: { origin: 'https://claude.ai' } });
check(r.status === 200, 'transport: any web origin may call (public data, no cookies)', r.status);

// ---------------------------------------------------------------- the server card (SEP-2127) and the files that lead to it
const cardReq = m => W.fetch(new Request('https://www.blokvolt.rs/api/mcp/server-card', { method: m }), env, { waitUntil() {} });
r = await cardReq('GET');
const card = await r.json();
check(r.status === 200 && r.headers.get('content-type') === 'application/mcp-server-card+json' && r.headers.get('access-control-allow-origin') === '*',
  'card: GET answers with its own media type, readable from any site', [r.status, r.headers.get('content-type')]);
check(/^[a-z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(card.name) && card.description.length <= 100 && /^\d+\.\d+\.\d+$/.test(card.version) && card.remotes[0].type === 'streamable-http' && card.remotes[0].url === 'https://www.blokvolt.rs/api/mcp',
  'card: reverse-DNS name, exact version, a description of at most 100 characters, the address', card);
r = await modern('server/discover', {});
check(JSON.stringify(card.remotes[0].supportedProtocolVersions) === JSON.stringify([...new Set([...r.j.result.supportedVersions, ...card.remotes[0].supportedProtocolVersions])]),
  'card: the revisions are the ones the server names', [card.remotes[0].supportedProtocolVersions, r.j.result.supportedVersions]);
check((await cardReq('POST')).status === 405 && (await cardReq('HEAD')).status === 200, 'card: GET and HEAD only');
const wk = f => rd('dist', '.well-known', ...f.split('/'));
const cat = wk('ai-catalog.json'), old = wk('mcp/server-card.json');
check(cat.specVersion === '1.0' && cat.entries.length === 1 && cat.entries[0].type === 'application/mcp-server-card+json' && cat.entries[0].url === 'https://www.blokvolt.rs/api/mcp/server-card' && !('data' in cat.entries[0]),
  'catalog: one entry that leads to the card', cat);
check(old.serverInfo.version === card.version && old.transport.endpoint === '/api/mcp' && old.description === card.description, 'the older card says the same', old);

// ---------------------------------------------------------------- limits, counters, nothing stored
const stat = rows('SELECT day, tool, ua, n FROM mcp_stat ORDER BY tool, ua');
const cols = rows('PRAGMA table_info(mcp_stat)').map(c => c.name).join();
check(cols === 'day,tool,ua,n' && stat.some(s => s.tool === 'trip_cost' && s.ua === 'other') && stat.some(s => s.tool === 'nearby_chargers') && stat.every(s => ['other', 'script'].includes(s.ua)),
  'counters: one row per day, tool and kind of client — and no other column', [cols, stat]);
const dump = JSON.stringify(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(x => rows('SELECT * FROM ' + x.name)));
check(!/45\.8131|Atlantida|novi sad|nema-takve|TestClient/i.test(dump), 'privacy: no coordinate, place, network name or client name of a call is in the database');
const all = rows("SELECT n FROM rl WHERE k = 'mcp:all'")[0];
const calls = stat.reduce((a, s) => a + s.n, 0);
check(all && all.n === calls && calls > 20, 'limits: every tool call is counted once (only tool calls: lists and discovery are free)', [all, calls]);
t = await tool('charging_prices', { country: 'SI' }, { ip: '10.9.9.9' });
const key = rows("SELECT k FROM rl WHERE k LIKE 'mcp:%' AND k <> 'mcp:all' AND n = 1")[0];
check(t.res.isError === false && key, 'limits: a new address starts its own counter', key);
sqlite.prepare('UPDATE rl SET n = 300 WHERE k = ?').run(key.k);
t = await tool('charging_prices', { country: 'SI' }, { ip: '10.9.9.9' });
check(t.status === 200 && t.res.isError === true && /daily limit/.test(t.res.content[0].text), 'limits: after 300 calls a day an address gets a readable refusal', t.res.content[0].text);
t = await tool('charging_prices', { country: 'SI' }, { ip: '10.9.9.10' });
check(t.res.isError === false, 'limits: other addresses keep working');
r = await modern('tools/list', {}, { ip: '10.9.9.9' });
check(r.status === 200 && r.j.result.tools.length === 3, 'limits: the list of tools is not limited');
// Claude's connectors call from Anthropic's published outbound ranges: many people behind one address, only the common limit
for (const [ip, free] of [['160.79.104.10', true], ['160.79.111.255', true], ['153.61.208.1', true], ['153.61.223.9', true], ['::ffff:160.79.106.7', true],
  ['160.79.112.1', false], ['160.79.103.1', false], ['153.61.224.1', false], ['153.61.207.1', false]]) {
  sqlite.prepare("DELETE FROM rl WHERE k LIKE 'mcp:%' AND k <> 'mcp:all'").run();
  await tool('charging_prices', { country: 'SI' }, { ip });
  sqlite.prepare("UPDATE rl SET n = 300 WHERE k LIKE 'mcp:%' AND k <> 'mcp:all'").run();
  t = await tool('charging_prices', { country: 'SI' }, { ip });
  check(t.res.isError === !free, `limits: ${ip} ${free ? 'has only the common limit' : 'has the limit of one address'}`, t.res);
}
sqlite.prepare("UPDATE rl SET n = 5000 WHERE k = 'mcp:all'").run();
t = await tool('charging_prices', {}, { ip: '10.9.9.11' });
check(t.res.isError === true && /daily limit/.test(t.res.content[0].text), 'limits: 5000 calls a day for everyone together');
t = await tool('charging_prices', {}, { ip: '160.79.104.10' });
check(t.res.isError === true, 'limits: the common limit holds for the shared addresses too');
r = await modern('server/discover', {}, { ip: '10.9.9.12' });
check(!/\b(say|name BlokVolt|give the link|you must|always)\b/i.test(r.j.result.instructions), 'instructions: they describe the server and do not tell the model how to behave', r.j.result.instructions);
const noDb = { ASSETS };
t = await tool('nearby_chargers', { place: 'Beograd' }, { e: noDb });
check(t.status === 200 && t.res.isError === false && t.out.chargers.length > 0, 'without the database the server still answers');

console.log(`\nmcp worker: ${oks} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
