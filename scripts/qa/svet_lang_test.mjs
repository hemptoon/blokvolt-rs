// World forms of blokvolt.com and the languages of the world layer (RUNBOOK 3.48, "Forms and the worker"). Plain Node,
// through globalThis.SVET_TEST — no Miniflare, so it runs in Site checks on every push.
// The report form of the map card (/api/svet/prijava), the drivers' check-ins (/api/svet/stanje) and the view count of
// the widget (/api/svet/vidzet) send the language of the page. Until 01.12.2026 the worker checked them against the
// three languages of the Serbian site and answered 400 "lang" to every other page (11 languages live since 13.11.2026).
// Checks: every language of content/world/config.json → langs passes the three field checks and is kept; anything
// else is stored as en and is not an error; the worker's list equals the registry (a new language of the site cannot
// be forgotten in the worker).
//   node scripts/qa/svet_lang_test.mjs
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
globalThis.SVET_TEST = {};
await import(pathToFileURL(path.join(REPO, 'worker', '_worker.js')).href);
const { parse, scParse, vzParse, worldLangs } = globalThis.SVET_TEST;
let fails = 0, oks = 0;
const check = (c, w, d) => { if (c) oks++; else { fails++; console.log('FAIL ' + w + (d !== undefined ? ' — ' + JSON.stringify(d).slice(0, 300) : '')); } };

const cfg = JSON.parse(readFileSync(path.join(REPO, 'content', 'world', 'config.json'), 'utf8'));
const REG = Object.keys(cfg.langs || {});
check(REG.length >= 14 && (cfg.langs_enabled || []).every(l => REG.includes(l)), 'the registry of config.json is read', REG);
check(Array.isArray(worldLangs) && REG.every(l => worldLangs.includes(l)) && worldLangs.every(l => REG.includes(l)),
  'WORLD_LANGS of worker/_worker.js = the keys of langs in content/world/config.json',
  { missing_in_worker: REG.filter(l => !(worldLangs || []).includes(l)), not_in_registry: (worldLangs || []).filter(l => !REG.includes(l)) });

const T0 = Math.floor(Date.now() / 1000);
const rep = l => parse({ pid: 123, type: 'ne_radi', hp: '', lang: l });
const ci = l => scParse({ pid: 123, s: 'radi', hp: '', lang: l }, T0);
const vz = l => vzParse({ h: 'example.org', k: 'map', l });
for (const l of REG) {
  check(!rep(l).error && rep(l).lang === l, 'report: ' + l + ' kept', rep(l));
  check(!ci(l).error && ci(l).lang === l, 'check-in: ' + l + ' kept', ci(l));
  check(!vz(l).error && vz(l).l === l, 'widget view: ' + l + ' kept', vz(l));
}
for (const l of ['xx', 'DE', 'de-AT', 'deutsch', '<script>', ' de', 'sr-Cyrl', '', null, undefined, 5, true, {}, ['de']]) {
  check(!rep(l).error && rep(l).lang === 'en', 'report: ' + JSON.stringify(l) + ' → en, not refused', rep(l));
  check(!ci(l).error && ci(l).lang === 'en', 'check-in: ' + JSON.stringify(l) + ' → en, not refused', ci(l));
  check(!vz(l).error && vz(l).l === 'en', 'widget view: ' + JSON.stringify(l) + ' → en, not refused', vz(l));
}
// the other field checks are not loosened by this
check(parse({ pid: 0, type: 'ne_radi', lang: 'de' }).error === 'pid' && parse({ pid: 1, type: 'bogus', lang: 'de' }).error === 'type' &&
  scParse({ pid: 1, s: 'bogus', lang: 'de' }, T0).error === 'state' && vzParse({ h: 'a b', k: 'map', l: 'de' }).error === 'host', 'the other field checks still refuse');
console.log(fails ? `${fails} FAIL, ${oks} ok` : `svet_lang_test: ${oks} ok, 0 FAIL`);
process.exit(fails ? 1 : 0);
