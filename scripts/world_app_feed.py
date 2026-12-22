# -*- coding: utf-8 -*-
"""World feed for the BlokVolt apps (one app for Serbia and the world, task G11; docs/APP_WORLD_FEED.md, RUNBOOK 3.52).

The apps draw the world map themselves from the same PMTiles and card files as /map/ (R2, content/world/config.json
"data_base") and show countries, prices, "how to pay" and routes natively from this feed — the same checked numbers
as the pages of blokvolt.com of the same build, never parsed from HTML. The Serbian product keeps its own feed
(https://www.blokvolt.rs/app/v1/manifest.json, scripts/app_feed.py, RUNBOOK 3.22); this manifest only points to it
(profiles.RS).

Hook in gen_com.py (one line, after every world module has run):
    __import__('world_app_feed').build(sys.modules[__name__], wc)
Without the world layer (BV_WORLD_PAGES not set) nothing is written.

Output in dist-com (GitHub Pages: every file has the same 10-minute cache, so each file is listed with ?v=<hash>):
  app/v1/manifest.json           schema blokvolt.app.world/1: build, map, languages, fx, regions, profiles, files, links, flags
  app/v1/countries.json          every country of the map: numbers, frame, price summary, home electricity, official count
  app/v1/country/<CC>.json       cities and networks with pages, tariff rows, payment apps, toll system, sources
  app/v1/prices.json             the price index (Europe, countries, cost of 100 km, history)
  app/v1/pay.json                AFIR points (ids), roaming apps and their countries, toll systems
  app/v1/routes.json             the corridors of /routes/ (waypoints, stops, gaps, per-country counts)
  app/v1/sources.json            sources and licences of the map and of the prices (attribution)
  app/v1/mask_rs.geojson         where the app shows the checked Serbian layer instead of the world points (OSM boundary)
  (files.card_prices)            /assets/world/prices-<hash>.json — the map's own price file (network price per country)
  app/v1/names/<lang>.json       countries (name, slug, "in …"), regions, city and network names that differ from English
  app/v1/strings/<lang>.json     interface strings of the world screens (parts map, pages, prices, pay, home, app)
  .well-known/apple-app-site-association, .well-known/assetlinks.json   links of blokvolt.com open in the app

Rules: numbers only from the data of the build; no file carries a clock time (byte-identical for the same data);
data and strings apart; no firm of the register is named here (RUNBOOK §0); budget of app/ — 6 MB for all languages.

CLI:  python3 scripts/world_app_feed.py selftest     (static inputs: strings_app.json, the mask, the registry)
      python3 scripts/qa/world_app_feed_test.py dist-com <pages-dir>   (the built feed against the built pages)
"""
import csv
import hashlib
import json
import os
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORLD = ROOT / 'content' / 'world'
sys.path.insert(0, str(Path(__file__).resolve().parent))
import world_i18n as I   # noqa: E402

SCHEMA = 'blokvolt.app.world/1'
FEED = '/app/v1'
BUDGET = 6 * 1024 * 1024
APP_ID_IOS = '6GRVKGPT2V.rs.blokvolt.app'
RS_MANIFEST = 'https://www.blokvolt.rs/app/v1/manifest.json'
MASK = WORLD / 'app_mask_rs.geojson'
STRING_PARTS = ('map', 'pages', 'prices', 'pay', 'home')   # parts of the site the world screens reuse as they are
FLAGS = {'prices': True, 'pay': True, 'routes': True}      # + reports / checkins from the addresses of config.json
MIN_APP = {'ios': '2.1', 'android': '2.1'}
LINK_KEYS = ('home', 'map', 'hub', 'gnet', 'prices', 'pay', 'routes', 'sources', 'methodology', 'shell_about')
APP_LINKS = ('map', 'hub', 'gnet', 'prices', 'pay', 'routes')   # sections that open in the app (universal / app links)
FORBIDDEN = ('evolako',)
# Control towns of the mask (selftest): centres of the towns as in the data package of the map (places-<date>.json, GeoNames),
# never typed from memory. True = inside (the Serbian layer), False = outside. Pairs across the border first.
MASK_POINTS = (
    ('Subotica', 19.66667, 46.1, True), ('Szeged', 20.14824, 46.253, False),
    ('Bačka Palanka', 19.39664, 45.24966, True), ('Vukovar', 19.00225, 45.35161, False), ('Osijek', 18.6942, 45.55066, False),
    ('Loznica', 19.24267, 44.53118, True), ('Bijeljina', 19.21437, 44.75874, False),
    ('Vršac', 21.30361, 45.11667, True), ('Timișoara', 21.22571, 45.75372, False), ('Drobeta-Turnu Severin', 22.65288, 44.62693, False),
    ('Pirot', 22.58611, 43.15306, True), ('Vidin', 22.88236, 43.99159, False), ('Sofia', 23.32415, 42.69751, False),
    ('Vranje', 21.90028, 42.55139, True), ('Kumanovo', 21.71585, 42.13279, False), ('Skopje', 21.43141, 41.99646, False),
    ('Novi Pazar', 20.51222, 43.13667, True), ('Priština', 21.16688, 42.67272, False), ('Podgorica', 19.26309, 42.44124, False),
    ('Sombor', 19.11222, 45.77417, True), ('Kikinda', 20.46528, 45.82972, True), ('Beograd', 20.46513, 44.80401, True),
    ('Novi Sad', 19.83694, 45.25167, True), ('Niš', 21.90333, 43.32472, True), ('Zagreb', 15.97798, 45.81444, False),
    ('Budapest', 19.04045, 47.49835, False), ('Sarajevo', 18.35644, 43.84864, False),
)
# countries with a feed of their own (kind "full"); every other country is "world". The feed carries data only: what the
# app shows for a kind (its tabs and functions) is built into the app, never switched on from here.
FULL = {'RS': {'manifest': RS_MANIFEST, 'languages': ['sr', 'en', 'ru'], 'currency': 'RSD', 'mask': 'mask_rs'}}


def _dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'), sort_keys=True)


class Writer:
    """Writes into app/v1.tmp; commit() puts the whole folder in place of app/v1 — a half-written feed is never published."""
    def __init__(self, out, tmp='v1.tmp'):
        self.final = out / 'app' / 'v1'
        self.dir = out / 'app' / tmp
        if self.dir.exists():
            shutil.rmtree(self.dir)
        self.total = 0

    def commit(self):
        if self.final.exists():
            shutil.rmtree(self.final)
        self.dir.rename(self.final)
        self.dir = self.final

    def put(self, rel, obj, raw=None):
        raw = (raw if raw is not None else _dump(prune(obj))).encode('utf-8')
        p = self.dir / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(raw)
        h = hashlib.sha256(raw).hexdigest()
        self.total += len(raw)
        return {'path': f'{FEED}/{rel}?v={h[:10]}', 'sha256': h, 'bytes': len(raw)}


def strict():
    """Previews and CI (BV_WORLD_PREVIEW=1 or BV_APP_FEED_STRICT=1): a fault of the feed stops the build; production goes on
    without the feed (gen_com.py) and the apps keep what they have."""
    return os.environ.get('BV_WORLD_PREVIEW') == '1' or os.environ.get('BV_APP_FEED_STRICT') == '1'


def route_source(cfg):
    """`manifest.route` — where the apps ask for driving routes (navigation on their own map, RUNBOOK 3.52). Data only:
    the address of a Valhalla-compatible server and its limits, from content/world/config.json `app_route`. No key in the
    config → no key in the manifest, and the apps open routes in another app as before. The address is never written into
    the apps (the terms of FOSSGIS recommend exactly that), so changing or removing it here needs no app release."""
    r = cfg.get('app_route')
    if r is None:
        return None
    cov = r.get('coverage') if isinstance(r, dict) else None
    ok = (isinstance(r, dict) and re.fullmatch(r'https://[a-z0-9.-]+(/[A-Za-z0-9._/-]*)?', str(r.get('url') or '')) is not None
          and not str(r.get('url')).endswith('/')
          and (cov == 'world' or (isinstance(cov, list) and len(cov) > 0 and all(
              isinstance(b, list) and len(b) == 4 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in b)
              and -180 <= b[0] < b[2] <= 180 and -90 <= b[1] < b[3] <= 90 for b in cov)))
          and isinstance(r.get('min_interval_s', 2), (int, float)) and r.get('min_interval_s', 2) >= 1
          and (r.get('max_km') is None or (isinstance(r['max_km'], (int, float)) and r['max_km'] > 0))
          and isinstance(r.get('langs', []), list) and all(re.fullmatch(r'[a-z]{2}-[A-Z]{2}', str(x)) for x in r.get('langs', []))
          and str(r.get('provider') or '').strip() != '' and str(r.get('terms') or '').startswith('https://'))
    if not ok:
        raise SystemExit('world_app_feed: content/world/config.json app_route is malformed (url, coverage, min_interval_s, max_km, langs, provider, terms)')
    return {k: r[k] for k in ('url', 'provider', 'terms', 'coverage', 'min_interval_s', 'max_km', 'langs') if r.get(k) is not None}


def prune(x):
    """One rule of the contract: a value that is not known has no key (never null). Lists keep their length."""
    if isinstance(x, dict):
        return {k: prune(v) for k, v in x.items() if v is not None}
    if isinstance(x, list):
        return [prune(v) for v in x]
    return x


def load_app_strings(langs):
    """content/world/strings_app.json {key: {en, sr, ru, …}} → {lang: {key: text}}, list of languages that got English."""
    raw = json.load(open(WORLD / 'strings_app.json', encoding='utf-8'))
    out, fb = {}, []
    for l in langs:
        extra = {}
        p = I.i18n_dir(l) / 'strings_app.json'
        if l not in I.BASE and p.exists():
            extra = json.load(open(p, encoding='utf-8'))
        d, miss = {}, 0
        for k, v in raw.items():
            t = v.get(l) or extra.get(k)
            if not t:
                t, miss = v['en'], miss + 1
            d[k] = t
        out[l] = d
        if miss:
            fb.append(l)
    return out, fb


def mask_rs():
    g = json.load(open(MASK, encoding='utf-8'))
    geom = g['features'][0]['geometry'] if g.get('type') == 'FeatureCollection' else g.get('geometry', g)
    rings = geom['coordinates'] if geom['type'] == 'Polygon' else [r for poly in geom['coordinates'] for r in poly]
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    return g, [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)]


def inside(g, lon, lat):
    """Point in the mask (even-odd over every ring) — the rule the apps use; here for the checks."""
    geom = g['features'][0]['geometry'] if g.get('type') == 'FeatureCollection' else g.get('geometry', g)
    polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
    hit = False
    for poly in polys:
        c = False
        for ring in poly:
            n = len(ring)
            for i in range(n):
                x1, y1 = ring[i][:2]
                x2, y2 = ring[(i + 1) % n][:2]
                if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                    c = not c
        hit = hit or c
    return hit


# ------------------------------------------------------------------ parts
def fx_source(fx):
    """The name of the source of the rates without the working notes of content/world/fx.json (text after the first ';')."""
    return (fx.get('source') or '').split(';')[0].strip() or None


def languages(langs):
    """The registry in one order: the languages of the feed as in `langs`, then the rest as the registry lists them."""
    reg, prod = I.registry(), set(I.prod_langs())
    out = []
    for code in list(langs) + [c for c in reg if c not in langs]:
        if code not in reg:      # the pseudo-language of a local check
            continue
        r = reg[code]
        out.append({'code': code, 'label': r['label'], 'html': r['html'], 'hreflang': r['hreflang'], 'intl': r.get('intl'),
                    'dec': r['dec'], 'thou': r['thou'], 'pct': r['pct'], 'dir': r.get('dir', 'ltr'), 'script': r.get('script', 'latn'),
                    'date': r.get('date'), 'months': r.get('months'), 'plural': r.get('plural'),
                    'production': code in prod, 'feed': code in langs})
    return out


def links(G, langs):
    out = {'site': G.SITE, 'app_sections': list(APP_LINKS)}
    for l in langs:
        s = I.slugs(l)
        d = {k: s[k] for k in LINK_KEYS if s.get(k)}
        d['net'] = s['net']                                    # segment: <hub><country>/<net>/<network slug>/
        d['about_data'] = s['hub'] + s['about'] + '/'
        d['download'] = s['hub'] + s['download'] + '/'
        d['terms'] = __import__('world_shell').terms_url(l)    # terms of use of the world site (English page where a language has none)
        out[l] = d
    out['patterns'] = {'country': '{hub}{country}/', 'city': '{hub}{country}/{city}/', 'network': '{hub}{country}/{net}/{network}/',
                       'prices_country': '{prices}{country}/', 'prices_network': '{prices}{country}/{tariff}/', 'pay_country': '{pay}{country}/',
                       'route': '{routes}{route}/',
                       'place': '{map}?id={pid}', 'map_country': '{map}?zemlja={cc}', 'map_city': '{map}?zemlja={cc}&grad={gid}',
                       'map_network': '{map}?zemlja={cc}&mreza={network}'}
    return out


def price_summary(c):
    if not c:
        return None
    out = {}
    for k in ('ac', 'dc', 'hpc'):
        v = c['cls'][k]
        if v['value'] is not None:
            out[k] = {'eur': v['value'], 'method': v['method'], 'n': v['n'], 'cover': v['cover']}
    return out or None


def tariff_row(r):
    keep = ('id', 'network', 'plan', 'unit', 'currency', 'ac', 'dc', 'hpc', 'ac_eur', 'dc_eur', 'hpc_eur', 'session_fee', 'idle_fee',
            'sub_month', 'vat', 'valid_from', 'checked', 'source', 'source_kind', 'hpc_150', 'dc_is_hpc_col')
    d = {k: r.get(k) for k in keep if r.get(k) is not None}
    d['price_date'] = r.get('price_date') or None
    d['stale'] = bool(r.get('stale'))
    d['index'] = not r.get('out')            # the row counts in the index (ad hoc, per kWh, not older than a year)
    if r.get('out'):
        d['out'] = r['out']                  # none | plan | unit | excl | stale
    if r.get('notes'):
        d['notes_en'] = r['notes']           # the site shows the note on the English page only
    return d


def build(G, wc):
    if wc is None:
        print('world app feed: skipped (no world layer in this build)')
        return None
    import world_home
    import world_map as WM
    import world_pages as W
    langs = list(I.langs())
    if wc.public:   # first and on its own: it needs only the registry, so a fault in the data never removes it
        well_known(G, langs)
    else:
        print('world app feed: the world layer is not public — no .well-known (links do not open in the app yet)')
    cfg = wc.cfg
    site, N = wc.site, wc.N
    PR = getattr(G, 'WORLD_PRICES', None)
    M = PR['model'] if PR else None
    psite = PR['site'] if PR else None
    PAYR = getattr(G, 'WORLD_PAY', None)
    pay_countries = set(PAYR.countries) if PAYR else set()
    P = json.load(open(WORLD / 'pay.json', encoding='utf-8'))
    RT = json.load(open(WORLD / 'routes.json', encoding='utf-8'))
    REG = json.load(open(WORLD / 'regions.json', encoding='utf-8'))
    FX = json.load(open(WORLD / 'fx.json', encoding='utf-8'))
    HOME = json.load(open(WORLD / 'home_electricity.json', encoding='utf-8'))
    official = W.official_counts().get('countries', {})
    by_cc = world_home.counts_by_country()
    reg_of = {cc: r for r, ccs in REG['regions'].items() for cc in ccs.split()}
    hub = next(p for p in site.pages if p['type'] == 'hub')['data']
    cpages = {p['cc']: p for p in site.pages if p['type'] == 'country'}
    public_below = {x[0]: x[1] for x in hub.get('countries_below', [])}

    def write(w):
        """Every file of the feed into the folder of w; called twice in a strict build to prove the bytes repeat."""
        files = {'country': {}, 'names': {}, 'strings': {}}
        en_city = {}       # gid -> English name (the base name of the country files)
        net_keys = set()

        # ---------------- countries.json + country/<CC>.json
        items = []
        for cc in sorted(set(by_cc) | set(cpages)):
            p = cpages.get(cc)
            e = {'cc': cc, 'region': reg_of.get(cc), 'page': bool(p)}
            if cc in FULL:
                e['profile'] = cc                               # the app opens the country's own profile, not a world screen
            if by_cc.get(cc):
                e['places'] = by_cc[cc]                         # every charging place of the map in the country
            if not p:
                if cc in public_below:
                    e['public'] = public_below[cc]
                items.append(e)
                continue
            d, st = p['data'], p['data']['stats']
            if 'places' not in e:
                e['places'] = d.get('n_all')
            c = M.countries.get(cc) if M else None
            e.update(continent=d.get('continent'), bbox=d['bbox'], center=d['center'], zoom=d['zoom'], public=st['n'], ac=st['ac'], dc=st['dc'],
                     dc50=st['dc50'], hpc=st['hpc'], networks=st['n_nets'], cities=len(d['city_pages']),
                     connectors=[{'type': t, 'n': n} for t, n in st['conn'][:8]],
                     langs=[l for l in langs if site.has(cc, l)], has_prices=bool(psite and cc in psite.countries), has_pay=cc in pay_countries)
            if M and cc in M.countries:
                e['currency'] = __import__('world_prices_data').CURRENCY.get(cc, 'EUR')
                ps = price_summary(c)
                if ps:
                    e['prices'] = ps
                if c.get('home') is not None:
                    e['home'] = {'eur': c['home'], 'src': c.get('home_src'), 'period': HOME.get('period')}
                if c.get('ratio'):
                    e['dc_to_home'] = c['ratio']
            oc = official.get(cc)
            if oc:
                e['official'] = {k: oc[k] for k in ('n', 'unit', 'source', 'date', 'url') if oc.get(k) is not None}
            items.append(e)

            cities = []
            for gid, n in d['city_pages']:
                info = d['city_info'][str(gid)]
                name = N.city_name(info, 'en')
                en_city[gid] = (info, name)
                cities.append({'gid': gid, 'name': name, 'slug': N.city_slugs[(cc, gid)], 'lat': info['lat'], 'lon': info['lon'], 'n': n,
                               'pop': info.get('pop') or None})
            nets, seen = [], set()
            for net, n in list(st['nets']) + [x for x in d['net_pages'] if x[0] not in {y for y, _ in st['nets']}]:
                if net in seen:
                    continue
                seen.add(net)
                net_keys.add(net)
                nets.append({'key': net, 'name': N.net_name(net, 'en'), 'slug': N.net_slug(net), 'n': n, 'page': (cc, net) in site.net_pages})
            cd = {'schema': SCHEMA, 'cc': cc, 'layer_date': wc.date, 'cities': cities, 'networks': nets,
                  'power': st.get('power'), 'sources': [{'id': k, 'n': n} for k, n in (st.get('sources') or [])]}
            if M and cc in M.countries:
                rows = [tariff_row(r) for r in M.rows if r['cc'] == cc]
                for r in rows:
                    if psite and (cc, r['network']) in psite.slug:
                        r['slug'] = psite.slug[(cc, r['network'])][1]
                cd['tariffs'] = rows
                cd['tariffs_updated'] = M.T['updated']
            pay = {}
            apps = [a['id'] for a in P['apps'] if cc in a['countries']]
            if apps:
                pay['apps'] = apps
            t = (P.get('tolls') or {}).get(cc)
            if t:
                pay['toll'] = {k: t[k] for k in ('system', 'url', 'operator', 'checked') if t.get(k)}
            if cc in pay_countries and M:
                import world_pay
                pay['networks'] = [{'key': k, 'dc50': v.get('dc50') or 0} for k, v in world_pay.pay_order(M.W['networks'].get(cc, {}))[:10]]
            if pay:
                cd['pay'] = pay
            files['country'][cc] = w.put(f'country/{cc}.json', cd)
        hs = hub['stats']
        world = {'places': sum(by_cc.values()) if by_cc else None, 'countries': len(by_cc) or None, 'public': hs['n'], 'dc50': hs['dc50'],
                 'hpc': hs['hpc'], 'networks': hs['n_nets'], 'country_pages': len(cpages), 'city_pages': hub.get('n_city_pages'),
                 'network_pages': hub.get('n_net_pages')}
        files['countries'] = w.put('countries.json', {'schema': SCHEMA, 'layer_date': wc.date, 'world': world, 'items': items})

        # ---------------- prices.json
        if M:
            cars = M.cars()
            import world_prices as WP
            pc = []
            for cc, c in M.countries.items():
                if not c['nets_priced'] and c.get('home') is None:
                    continue
                row = {'cc': cc, 'indexed': bool(c['indexed']), 'networks_priced': len(c['nets_priced']), 'networks_checked': len(c['nets_checked'])}
                ps = price_summary(c)
                if ps:
                    row['prices'] = ps
                if c.get('home') is not None:
                    row['home'] = c['home']
                if c.get('ratio'):
                    row['dc_to_home'] = c['ratio']
                cost = [list(M.profile_cost(c, car['cons'])) for car in cars]
                if any(v is not None for cs in cost for v in cs):
                    row['cost_100km'] = cost             # EUR; rows = cars, columns = profiles
                pc.append(row)
            hist = []
            hd = WORLD / 'index_history'
            for f in sorted(hd.glob('20??-??.json')) if hd.exists() else []:   # changes.json is not a month
                h = json.load(open(f, encoding='utf-8'))
                hist.append({'month': h['month'], 'europe': h.get('europe'), 'europe_n': h.get('europe_n'),
                             'countries': {cc: {k: v.get(k) for k in ('ac', 'dc', 'hpc', 'home') if v.get(k) is not None} for cc, v in (h.get('countries') or {}).items()}})
            files['prices'] = w.put('prices.json', {
                'schema': SCHEMA, 'updated': M.T['updated'], 'month': M.month, 'fx_date': M.FX['date'], 'home_period': HOME.get('period'),
                'unit': {'currency': 'EUR', 'per': 'kWh', 'vat': True, 'plan': 'adhoc'}, 'europe': dict(M.europe), 'europe_n': M.europe_n,
                'countries': pc, 'cars': [{'name': c['name'], 'kwh_100km': c['cons']} for c in cars],
                'profiles': [{'key': k, 'home': a, 'ac': b, 'dc': c_} for k, a, b, c_ in WP.PROFILES], 'history': hist,
                'rules': {'stale_days': WP.STALE_DAYS, 'min_cover': WP.MIN_COVER}})

        # ---------------- pay.json, routes.json, sources.json, mask
        files['pay'] = w.put('pay.json', {
            'schema': SCHEMA, 'updated': P['updated'],
            'afir': {'url': P['afir']['url'], 'url_consolidated': P['afir'].get('url_consolidated'), 'checked': P['afir']['checked'],
                     'points': [{'i': i, 'para': x.get('para')} for i, x in enumerate(P['afir']['points'])]},
            'apps': [{'i': i, **{k: a.get(k) for k in ('id', 'name', 'maker', 'url', 'url2', 'checked', 'list_complete', 'countries') if a.get(k) is not None}}
                     for i, a in enumerate(P['apps'])],
            'tolls': {cc: {k: t[k] for k in ('system', 'url', 'operator', 'checked') if t.get(k)} for cc, t in (P.get('tolls') or {}).items()},
            'countries': sorted(pay_countries)})
        routes = []
        for rt in RT['routes']:
            routes.append({'id': rt['id'], 'waypoints': [{'name': n, 'lat': la, 'lon': lo} for n, la, lo in rt['waypoints']], 'km': rt['km'],
                           'km_straight': rt['km_straight'], 'n_fast': rt['n_fast'], 'n_hpc': rt['n_hpc'],
                           'gaps': [{'from_km': a, 'to_km': b} for a, b in rt['gaps']],
                           'countries': [{'cc': c['cc'], 'n': c['n'], 'hpc': c['hpc'], 'nets': [{'name': k, 'n': n} for k, n in c.get('nets') or []]}
                                         for c in rt.get('countries') or []],
                           'stops': [{k: s.get(k) for k in ('pid', 'km', 'off_km', 'lat', 'lon', 'cls', 'kw', 'net', 'name', 'cc', 'pts')} for s in rt['stops']]})
        files['routes'] = w.put('routes.json', {'schema': SCHEMA, 'layer_date': RT.get('layer_date'), 'rule': RT.get('rule'), 'routes': routes})
        mp = os.environ.get('BV_WORLD_MANIFEST')   # the manifest of the data package (sources with licences); optional
        man = json.load(open(mp, encoding='utf-8')) if mp and Path(mp).exists() else {}
        attribution = man.get('attribution')
        if not attribution:   # no data manifest in this build: the same line from the sources of the layer (sources_pages.json)
            used = [k for k, _ in hs.get('sources') or [] if k in wc.sources]
            attribution = ' · '.join(dict.fromkeys(wc.sources[k].get('attribution') or wc.sources[k]['name'] for k in used))
            print('world app feed: WARNING BV_WORLD_MANIFEST is not set — attribution and licences come from sources_pages.json')
        if not attribution:
            raise SystemExit('world app feed: no attribution line for the map data (ODbL / CC BY need it)')
        mg, mbbox = mask_rs()
        src = {'schema': SCHEMA, 'layer_date': wc.date, 'attribution': attribution, 'map': man.get('sources') or wc.sources,
               'kinds': {k: v.get('kind') for k, v in wc.sources.items() if v.get('kind')},
               'prices': {'tariffs': 'row',   # the source of a price stands in its tariff row: source, source_kind, checked
                          'home_electricity': HOME.get('source'), 'fx': {'source': fx_source(FX), 'date': FX.get('date')}},
               'mask_rs': {k: (mg.get('properties') or {}).get(k) for k in ('source', 'licence', 'attribution')},
               'open_data': {'licence': 'ODbL 1.0', 'licence_url': 'https://opendatacommons.org/licenses/odbl/1-0/', 'download': G.SITE + links(G, ['en'])['en']['download']}}
        files['sources'] = w.put('sources.json', src)
        # the price line of a place card: the site's own file of the map (world_prices.prepare), listed, not copied
        mj = (PR or {}).get('map_json')
        if mj and (G.OUT / mj.lstrip('/')).exists():
            raw = (G.OUT / mj.lstrip('/')).read_bytes()
            h = hashlib.sha256(raw).hexdigest()
            files['card_prices'] = {'path': f'{mj}?v={h[:10]}', 'sha256': h, 'bytes': len(raw)}
        files['mask_rs'] = w.put('mask_rs.geojson', None, raw=_dump(mg))

        # ---------------- names/<lang>.json, strings/<lang>.json
        app_s, app_fb = load_app_strings(langs)
        site_s = {part: I.load(part, tuple(langs)) for part in STRING_PARTS}
        cn = {r['cc']: r for r in csv.DictReader(open(WORLD / 'names' / 'countries.csv', encoding='utf-8'))}
        all_cc = [x['cc'] for x in items]
        import world_pay
        for l in langs:
            countries = {}
            for cc in all_cc:
                if cc not in cn:
                    continue
                e = {'name': N.country(cc, l), 'in': N.country_u(cc, l)}
                if cc in cpages and site.has(cc, l):
                    e['slug'] = N.country_slug(cc, l)
                countries[cc] = e
            cities = {}
            if l != 'en':
                for gid, (info, en) in en_city.items():
                    nm = N.city_name(info, l)
                    if nm != en:
                        cities[str(gid)] = nm
            nets = {k: N.net_name(k, l) for k in sorted(net_keys) if N.net_name(k, l) != N.net_name(k, 'en')}
            rnames = {}
            for ri, rt in enumerate(RT['routes']):
                rnames[rt['id']] = {'title': PAYR.route_title(rt, l) if PAYR else None,
                                    'waypoints': [world_pay.town(x[0], l) for x in rt['waypoints']],
                                    'stops': [I.data_text(l, 'routes', f'routes[{ri}].stops[{si}].city', s['city']) if isinstance(s.get('city'), dict) else ''
                                              for si, s in enumerate(rt['stops'])]}
            names = {'schema': SCHEMA, 'lang': l, 'countries': countries, 'cities': cities, 'networks': nets, 'routes': rnames,
                     'regions': {r: site_s['home'][l]['tab_' + r] for r in REG['order'] if site_s['home'][l].get('tab_' + r)}}
            files['names'][l] = w.put(f'names/{l}.json', names)
            st = {'schema': SCHEMA, 'lang': l, 'app': app_s[l], 'app_english': l in app_fb}
            for part in STRING_PARTS:
                st[part] = site_s[part][l]
            pd = {}
            if PAYR:
                for i, t in enumerate(PAYR.afir_points(l)):
                    pd[f'afir.points[{i}]'] = t
                for i, a in enumerate(P['apps']):
                    t = PAYR.app_note(i, a, l)
                    if t:
                        pd[f'apps[{i}].note'] = t
                for cc in (P.get('tolls') or {}):
                    t = PAYR.toll(cc, l)
                    if t and t.get('note'):
                        pd[f'tolls.{cc}.note'] = t['note']
            st['pay_data'] = pd
            files['strings'][l] = w.put(f'strings/{l}.json', st)

        # ---------------- manifest.json
        mt = cfg.get('map_theme') or {}
        flags = dict(FLAGS, reports=bool(cfg.get('reports_api')), checkins=bool(cfg.get('checkins_api')))
        manifest = {
            'schema': SCHEMA, 'site': G.SITE, 'layer_date': wc.date,
            'public': bool(wc.public), 'langs': langs, 'minApp': MIN_APP, 'flags': flags,
            'map': {'data_base': cfg['data_base'], 'latest': cfg['data_base'].rstrip('/') + '/latest.json',
                    'reports_api': cfg.get('reports_api') or None, 'checkins_api': cfg.get('checkins_api') or None,
                    'style': mt.get('style'), 'style_dark': mt.get('style_dark'), 'default_theme': {'tamna': 'dark', 'svetla': 'light'}.get(mt.get('default'), 'dark'),
                    'dark_paint': mt.get('dark_paint') or {},
                    'tiles': {'layer': 'sites', 'id': 'i', 'power': 'p', 'network': 'o', 'confidence': 'c', 'access': 'a', 'sources': 's'},
                    'view': {'lat': WM.VIEW['center'][1], 'lon': WM.VIEW['center'][0], 'zoom': WM.VIEW['zoom']},   # the first view of /map/
                'label_zoom': 12, 'clusters': False},
            'languages': languages(langs), 'fx': {'base': 'EUR', 'date': FX.get('date'), 'source': fx_source(FX), 'rates': FX.get('rates')},
            'regions': {'order': REG['order'], 'countries': {r: REG['regions'][r].split() for r in REG['order']}, 'tz': {k: v for k, v in REG.get('tz', {}).items() if k != 'about'}},
            'profiles': {'default': {'kind': 'world'}, 'RS': dict(FULL['RS'], kind='full', bbox=mbbox)},
            'guides': {x['code']: (G.SITE + x['url'] if str(x.get('url', '')).startswith('/') else x.get('url')) for x in G.countries if x.get('url')},
            'counts': {'countries': len(items), 'country_files': len(files['country']), 'routes': len(routes), 'languages': len(langs)},
            'route': route_source(cfg),
            'files': files, 'links': links(G, langs)}
        manifest = prune(manifest)
        # no clock time anywhere: `build` names the content (every file hash and every field of the manifest), so two
        # builds on the same data give the same manifest byte for byte and the site's repository gets no empty commits
        manifest['build'] = hashlib.sha256(_dump(manifest).encode('utf-8')).hexdigest()[:12]
        w.put('manifest.json', None, raw=_dump(manifest))
        return manifest, items, files, app_fb

    w = Writer(G.OUT)
    manifest, items, files, app_fb = write(w)
    blob = ' '.join(p.read_text(encoding='utf-8') for p in w.dir.rglob('*') if p.is_file()).lower()
    bad = [x for x in FORBIDDEN if x in blob]
    if bad or w.total > BUDGET:
        shutil.rmtree(w.dir, ignore_errors=True)
        raise SystemExit(f'world app feed: forbidden word in the feed: {bad}' if bad else
                         f'world app feed: {w.total} bytes — above the budget of {BUDGET} (docs/APP_WORLD_FEED.md §7)')
    if strict():   # previews and CI: the same data must give the same bytes (the apps download by sha256)
        w2 = Writer(G.OUT, 'v1.chk')
        write(w2)
        diff = [str(f.relative_to(w.dir)) for f in sorted(w.dir.rglob('*')) if f.is_file()
                and not ((w2.dir / f.relative_to(w.dir)).exists() and f.read_bytes() == (w2.dir / f.relative_to(w.dir)).read_bytes())]
        n2 = sum(1 for f in w2.dir.rglob('*') if f.is_file())
        shutil.rmtree(w2.dir, ignore_errors=True)
        if diff or n2 != sum(1 for f in w.dir.rglob('*') if f.is_file()):
            shutil.rmtree(w.dir, ignore_errors=True)
            raise SystemExit(f'world app feed: two passes over the same data differ: {diff[:5]}')
    w.commit()
    print(f"world app feed: {len(items)} countries ({len(files['country'])} with a file), {len(langs)} languages, "
          f"{sum(1 for _ in w.dir.rglob('*.json*'))} files, {w.total // 1024} KB of {BUDGET // 1024} KB; app strings in English: {', '.join(app_fb) or '—'}")
    return manifest


def well_known(G, langs):
    """Links of blokvolt.com that open in the app: iOS universal links and Android App Links. The map, the directory, the
    prices, how to pay and the routes in every built language; widgets, assets, the feed and the rest stay in the browser."""
    wk = G.OUT / '.well-known'
    wk.mkdir(exist_ok=True)
    comps = [{'/': '/app/*', 'exclude': True}, {'/': '/assets/*', 'exclude': True}, {'/': '/world-data/*', 'exclude': True}]
    paths = []
    for l in langs:
        s = I.slugs(l)
        comps.append({'/': s['embed'] + '*', 'exclude': True})
        for k in ('download', 'about'):                     # under the directory, but pages of the site (no native screen)
            comps.append({'/': s['hub'] + s[k] + '/*', 'exclude': True})
        paths += [s[k] for k in APP_LINKS]
    for p in sorted(set(paths)):
        comps.append({'/': p.rstrip('/')})                  # /map
        comps.append({'/': p + '*'})                        # /map/ and everything under it
    aasa = {'applinks': {'details': [{'appIDs': [APP_ID_IOS], 'components': comps}]}}
    (wk / 'apple-app-site-association').write_text(json.dumps(aasa, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    src = ROOT / 'static' / '.well-known' / 'assetlinks.json'   # one list of certificates for blokvolt.rs and blokvolt.com
    if src.exists():
        (wk / 'assetlinks.json').write_bytes(src.read_bytes())


# ------------------------------------------------------------------ selftest (static inputs, no data bundle)
def selftest():
    errs = []
    raw = json.load(open(WORLD / 'strings_app.json', encoding='utf-8'))
    for k, v in raw.items():
        for l in I.BASE:
            if not (isinstance(v, dict) and isinstance(v.get(l), str) and v[l].strip()):
                errs.append(f'strings_app.json: {k} has no {l}')
        if any(x in json.dumps(v, ensure_ascii=False).lower() for x in FORBIDDEN):
            errs.append(f'strings_app.json: {k} names a firm')
    g, bbox = mask_rs()
    geom = g['geometry']
    rings = geom['coordinates'] if geom['type'] == 'Polygon' else [r for poly in geom['coordinates'] for r in poly]
    if len(rings) != 1 or len(rings[0]) < 2000:
        errs.append(f'app_mask_rs.geojson: one outer ring with at least 2,000 vertices is expected ({len(rings)} rings, {sum(map(len, rings))} vertices) — '
                    'a coarse outline hides chargers of the neighbours\' border towns')
    if not (g.get('properties') or {}).get('attribution') or not g['properties'].get('licence'):
        errs.append('app_mask_rs.geojson: properties.attribution and properties.licence are required')
    for name, lon, lat, want in MASK_POINTS:
        if inside(g, lon, lat) != want:
            errs.append(f'app_mask_rs.geojson: {name} is {"outside" if want else "inside"} the mask')
    # the two facts the mask exists for: every station of the checked Serbian map is inside, none of the neighbours' is
    n_in = n_out = 0
    for f in ('punjaci-osm.json', 'punjaci-ocm.json'):
        d = json.load(open(ROOT / 'content' / 'mapa' / f, encoding='utf-8'))
        for st in next(v for v in d.values() if isinstance(v, list) and v and isinstance(v[0], dict) and 'latitude' in v[0]):
            n_in += 1
            if not inside(g, st['longitude'], st['latitude']):
                errs.append(f"app_mask_rs.geojson: station {st['id']} of the Serbian map is outside the mask")
    for cc in ('hr', 'ba', 'me', 'mk', 'xk', 'al', 'si'):
        f = ROOT / 'content' / 'com' / 'local' / cc / 'stanice.json'
        if not f.exists():
            continue
        d = json.load(open(f, encoding='utf-8'))
        for st in (d.get('stations') if isinstance(d, dict) else d) or []:
            if st.get('lat') is None:
                continue
            n_out += 1
            if inside(g, st['lon'], st['lat']):
                errs.append(f"app_mask_rs.geojson: station {st.get('id')} of {cc.upper()} is inside the mask")
    if not (18.5 < bbox[0] < 19.5 and 22.5 < bbox[2] < 23.5 and 41.5 < bbox[1] < 43 and 45.5 < bbox[3] < 46.5):
        errs.append(f'app_mask_rs.geojson: unexpected frame {bbox}')
    for l in I.prod_langs():
        s = I.slugs(l)
        for k in APP_LINKS:
            if not str(s.get(k) or '').startswith('/'):
                errs.append(f'slugs of {l}: {k} is missing')
    if not (ROOT / 'static' / '.well-known' / 'assetlinks.json').exists():
        errs.append('static/.well-known/assetlinks.json is missing')
    for e in errs:
        print('FAIL', e)
    print(f'world_app_feed selftest: {len(raw)} app strings; mask frame {bbox}, {len(rings[0]) if rings else 0} vertices, {len(MASK_POINTS)} control towns, '
          f'{n_in} Serbian stations inside, {n_out} stations of the neighbours outside; {len(I.prod_langs())} production languages; errors: {len(errs)}')
    return 1 if errs else 0


if __name__ == '__main__':
    sys.exit(selftest() if sys.argv[1:2] == ['selftest'] else (print(__doc__) or 0))
