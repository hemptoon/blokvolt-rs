# -*- coding: utf-8 -*-
"""Builds blokvolt.com — the regional site — into dist-com/ (docs/RUNBOOK.md 3.10 and 3.23).

Two layers, one design (the design system of www.blokvolt.rs: bv.css, bv.js, the same map script):

1. English: the hub `/`, one page per country (`/croatia/` …, from content/com/research/<CODE>.json), `/serbia/`
   (a summary that leads to blokvolt.rs), `/partners/`, `/404.html`.
2. Local sections in the country's language — `/hr/` (Croatian), `/ba/` (Bosnian), `/me/` (Montenegrin), `/al/`, `/xk/`, `/mk/`, `/si/` (Slovenian, SI1) — made of
   Markdown pages in content/com/local/<dir>/*.md (front matter + Jinja widgets from templates/com2/_w.html) with the
   facts of content/com/local/<dir>/country.json and the station list content/com/local/<cc>/stanice.json
   (scripts/region_map.py). UI words: content/com/local/strings.json.

hreflang: every local page names its variants in the other local sections (same `key`), the English country page for
the hub, and — for the pages that exist on blokvolt.rs too (map, prices, apps, home charging, subsidies, buildings,
statistics, method) — the Serbian page on blokvolt.rs with its /en/ and /ru/ versions (build.py writes the same
cluster on the blokvolt.rs side: REGION_ALTS). x-default follows blokvolt.rs where it is in the cluster.

Usage: python3 scripts/gen_com.py   (writes dist-com/; exits 1 on broken internal links or a missing widget value)"""
import hashlib
import json
import os
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import urlparse

import markdown
from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape
from markupsafe import Markup, escape

ROOT = Path(__file__).resolve().parent.parent
COM = ROOT / 'content' / 'com'
LOCAL = COM / 'local'
OUT = Path(os.environ.get('BV_COM_OUT') or ROOT / 'dist-com')   # BV_COM_OUT: build elsewhere (parallel drafts)
RS_DIST = ROOT / 'dist'

cfg = json.load(open(COM / 'site.json', encoding='utf-8'))
SITE = cfg['site']
RS = 'https://www.blokvolt.rs'
CHECKED, CHECKED_ISO, EMAIL = cfg['checked'], cfg['checked_iso'], cfg['email']

# ------------------------------------------------------------------ locales
LOCALES = {
    'hr': dict(key='hr', cc='HR', dir='hr', html='hr', hreflang='hr-HR', og='hr_HR', code='HR', en='/croatia/',
               country='Hrvatska', switch='Hrvatska', cur='EUR', cur_sign='€', dec=',', thou='.',
               lang_en='Croatian', open_local='Otvori vodič na hrvatskom'),
    'ba': dict(key='ba', cc='BA', dir='ba', html='bs', hreflang='bs-BA', og='bs_BA', code='BA', en='/bosnia-and-herzegovina/',
               country='Bosna i Hercegovina', switch='Bosna i Hercegovina', cur='KM', cur_sign='KM', dec=',', thou='.',
               lang_en='Bosnian', open_local='Otvori vodič na bosanskom'),
    'me': dict(key='me', cc='ME', dir='me', html='sr-Latn-ME', hreflang='sr-ME', og='sr_ME', code='ME', en='/montenegro/',
               country='Crna Gora', switch='Crna Gora', cur='EUR', cur_sign='€', dec=',', thou='.',
               lang_en='Montenegrin', open_local='Otvori vodič na crnogorskom'),
    # Albanian for Albania (sq-AL) and for Kosovo: "sq" alone, because Google takes ISO 3166-1 regions only and XK is not one
    'al': dict(key='al', cc='AL', dir='al', html='sq', hreflang='sq-AL', og='sq_AL', code='AL', en='/albania/',
               country='Shqipëria', switch='Shqipëria', cur='ALL', cur_sign='lekë', dec=',', thou='\u00a0', plural='sq', trim=True,
               lang_en='Albanian', open_local='Hap udhëzuesin në shqip'),
    'xk': dict(key='xk', cc='XK', dir='xk', html='sq', hreflang='sq', og='sq_AL', code='XK', en='/kosovo/',
               country='Kosova', switch='Kosova', cur='EUR', cur_sign='€', dec=',', thou='\u00a0', plural='sq', place='Place',
               lang_en='Albanian', open_local='Hap udhëzuesin në shqip'),
    'mk': dict(key='mk', cc='MK', dir='mk', html='mk', hreflang='mk-MK', og='mk_MK', code='MK', en='/north-macedonia/',
               country='Северна Македонија', switch='Северна Македонија', cur='MKD', cur_sign='ден.', dec=',', thou='.',
               plural='mk', script='cyrl', trim=True, lang_en='Macedonian', open_local='Отвори го водичот на македонски'),
}
# /si/ is held back until a native speaker has read it (REL1, owner 11.11.2026): not in LOCALES, so it is not built, not in the
# sitemap and not in any hreflang cluster. The content stays in content/com/local/si/; to release, move the entry back into LOCALES.
# Slovenian (SI1 09.11.2026): four noun forms — 1, 101 one; 2, 102 dual; 3–4, 103–104 few; else many
SI_HELD = {'si': dict(key='si', cc='SI', dir='si', html='sl', hreflang='sl-SI', og='sl_SI', code='SI', en='/slovenia/',
               country='Slovenija', switch='Slovenija', cur='EUR', cur_sign='€', dec=',', thou='.', plural='sl',
               lang_en='Slovenian', open_local='Odpri vodnik v slovenščini')}
# HOME3 (11.11.2026): no native reader will come (owner, 20:01) — three independent checks by agents (language, back-translation,
# facts against Slovenian primary sources) replaced the reading; the fixes are in content/com/local/si/ and /si/ is built again.
LOCALES.update(SI_HELD)
EN = dict(key='en', html='en', hreflang='en', og='en_GB', code='EN', dec='.', thou=',')
# page keys that blokvolt.rs has too: one hreflang cluster across both domains (build.py writes the .rs side from
# the same list, scripts/region_pages.py)
from region_pages import RS_PAGES  # noqa: E402
MD_EXT = ['extra', 'sane_lists', 'md_in_html']
# a number never ends a line apart from its unit: 26 %, 0,35 €, 22 kW, 138 km, 3.000 kWh
NBSP_RE = re.compile(r'(\d) (%|€|KM|kWh|kW|km|h\b|mil\.|min\b|lekë|lek\b|ден\.?|кWh|км|мин)')
# a date written with the ordinal period ("28. 9. 2026.", "03.04.2026.") that ends a sentence takes no second period
DOT_RE = re.compile(r'(\d{4}\.)((?:</a>|</b>|</strong>|</em>)*)\.(?!\.)')

STRINGS = json.load(open(LOCAL / 'strings.json', encoding='utf-8'))
# a section may keep its UI words next to its pages (content/com/local/<dir>/strings.json); they win over the shared file
for _l in LOCALES.values():
    _f = LOCAL / _l['dir'] / 'strings.json'
    if _f.exists():
        STRINGS[_l['key']] = json.load(open(_f, encoding='utf-8'))


# ------------------------------------------------------------------ helpers
def num(x, d=0, loc=None):
    """1234.5 -> '1.234,5' (local) or '1,234.5' (English). Sections with prices in lek or denars (loc trim=True) drop
    trailing zeros: 10,2 lekë, 40 lekë, 2,58 ден. — "10,200 lekë" would read as ten thousand."""
    loc = loc or EN
    if x is None:
        return ''
    s = f'{abs(float(x)):,.{d}f}'
    if loc.get('trim') and '.' in s:
        s = s.rstrip('0').rstrip('.')
    s = s.replace(',', '§').replace('.', loc['dec']).replace('§', loc['thou'])
    return ('−' if float(x) < 0 else '') + s


def money(x, loc, d=2, unit=None):
    return f'{num(x, d, loc)} {unit or loc["cur_sign"]}'


def dom(u):
    return (urlparse(u).netloc or u).replace('www.', '')


URL_RE = re.compile(r'https?://[^\s<>"\')\]]+')


def linkify(t):
    if t is None:
        return ''
    s = str(escape(t))

    def rep(m):
        u = m.group(0).rstrip('.,;:')
        return f'<a href="{u}" rel="noopener nofollow">{dom(u.replace("&amp;", "&"))}</a>' + m.group(0)[len(u):]
    return Markup(URL_RE.sub(rep, s))


def ver(p):
    return hashlib.sha1(p.read_bytes()).hexdigest()[:10]


env = Environment(loader=FileSystemLoader([str(ROOT / 'templates' / 'com2'), str(ROOT / 'templates')]),
                  autoescape=select_autoescape(['html']), trim_blocks=True, lstrip_blocks=True)
env.filters['domain'] = dom
env.filters['lk'] = linkify
env.filters['mono'] = lambda n: ''.join(w[0] for w in re.findall(r'[^\W_]+', n or '?')[:2]).upper() or '?'
env.filters['tojson_safe'] = lambda o: Markup(json.dumps(o, ensure_ascii=False).replace('</', '<\\/'))
env.filters['zip'] = lambda a, b: zip(a, b)


def pl(n, one, few, many):
    """Noun form after a number in Croatian, Bosnian and Montenegrin: 1, 21, 101 -> one; 2-4, 22-24 -> few; else many."""
    n = abs(int(round(float(n))))
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


def plural_for(loc):
    """pl() of a local section. Albanian: 1 -> one, everything else plural (21 karikues/stacione). Macedonian: 1, 21, 101
    -> one, else plural (the 'few' and 'many' forms are the same). Pages call pl(n, one, few, many) in every language;
    in Albanian and Macedonian pass the plural twice."""
    rule = loc.get('plural')
    if rule == 'sq':
        return lambda n, one, few, many=None: one if abs(int(round(float(n)))) == 1 else few
    if rule == 'sl':
        def sl(n, one, *forms):
            # pl(n, one, few, many) or pl(n, one, two, few, many): the dual falls back to `few` when not given
            two, few, many = (forms if len(forms) == 3 else (forms[0],) + tuple(forms))
            m = abs(int(round(float(n)))) % 100
            return one if m == 1 else two if m == 2 else few if m in (3, 4) else many
        return sl
    if rule == 'mk':
        return lambda n, one, few, many=None: one if (abs(int(round(float(n)))) % 10 == 1 and abs(int(round(float(n)))) % 100 != 11) else few
    return pl


env.globals['pl'] = pl
# only the local sections that have content are linked from menus and footers
BUILT = [l for l in LOCALES.values() if (LOCAL / l['dir'] / 'country.json').exists()]
env.globals['LOCALS_ALL'] = BUILT
# HOME3: the footer of every local section links to the world home in its language (when that language is built),
# otherwise to the English world home
_WL = {'hr': ('hr', 'Karta punionica u svijetu'), 'ba': ('bs', 'Karta punjača u svijetu'), 'me': ('sr', 'Mapa punjača u svijetu'),
       'mk': ('mk', 'Карта на полначи во светот'), 'al': ('sq', 'Harta e karikuesve në botë'), 'xk': ('sq', 'Harta e karikuesve në botë'),
       'si': ('sl', 'Zemljevid polnilnic po svetu')}


def _world_local_home():
    if not os.environ.get('BV_WORLD_PAGES'):
        return {}
    import world_i18n as _I
    out = {}
    for k, (wl, label) in _WL.items():
        out[k] = (_I.slugs(wl)['home'], label, wl) if wl in _I.langs() else ('/', label, 'en')
    return out


env.globals['WORLD_LOCAL_HOME'] = _world_local_home()
env.globals['COUNTER_NOTE'] = json.load(open(ROOT / 'content' / 'com' / 'counter_note.json', encoding='utf-8'))   # STATCOM: /about/


def _theme_labels():
    """THEME (12.11.2026): the screen-reader name of the light/dark switch in the header of every .com page, by the primary
    language tag of the page (sr-Latn-ME → sr): strings_pages.json → theme_dark (en/sr/ru) and i18n/<code>/strings_pages.json
    (the other 27, the languages of the local sections included); English where a language has none."""
    W = ROOT / 'content' / 'world'
    out = dict(json.load(open(W / 'strings_pages.json', encoding='utf-8'))['theme_dark'])
    for f in sorted((W / 'i18n').glob('*/strings_pages.json')):
        t = json.load(open(f, encoding='utf-8')).get('theme_dark')
        if t:
            out[f.parent.name] = t
    return out


env.globals['THEME_LABEL'] = _theme_labels()


# ------------------------------------------------------------------ writing pages
URLS = []   # (path, priority, lastmod, alternates)


def write(path, html):
    dest = OUT / ('index.html' if path == '/' else path.strip('/') + '/index.html' if path.endswith('/') else path.lstrip('/'))
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(html, encoding='utf-8')


def seo_title(t):
    """Same rule as build.py (RUNBOOK 3.34): a title longer than 60 characters drops the " | BlokVolt" suffix."""
    if isinstance(t, str) and t.endswith(' | BlokVolt') and len(t) > 60:
        return t[:-len(' | BlokVolt')]
    return t


def render(tpl, path, ctx, priority='0.7', lastmod=None, sitemap=True):
    base = dict(SITE=SITE, RS=RS, CHECKED=CHECKED, CHECKED_ISO=CHECKED_ISO, EMAIL=EMAIL, canon=path, path=path)
    base.update(ctx)
    if 'title' in base:
        base['title'] = seo_title(base['title'])
    html = env.get_template(tpl).render(**base)
    write(path, html)
    if sitemap and not base.get('noindex'):
        URLS.append((path, priority, lastmod or CHECKED_ISO))
    return html


# ------------------------------------------------------------------ English layer
def rs_map_stat():
    """Serbian numbers that change with blokvolt.rs, for the texts of site.json (the Serbia facts):
    {map_n} stations on the map and {map_ok} confirmed — from dist/assets/map/stat.json, which build.py writes (the
    automatic build of blokvolt.com runs build.py first; without dist/, content/com/site.json → map_fallback);
    {ps_ok} of {ps_n} state motorway chargers working — content/mapa/putevi-srbije.json (checked monthly, RUNBOOK 3.11);
    {firms} — published firms of the register (content/firme/, as rs_firm_count)."""
    out = {}
    try:
        s = json.load(open(RS_DIST / 'assets' / 'map' / 'stat.json', encoding='utf-8'))
    except Exception:
        s = cfg.get('map_fallback') or {'n': 0, 'ok': 0}
    out['map_n'], out['map_ok'] = f"{s['n']:,}", f"{s['ok']:,}"
    ps = json.load(open(ROOT / 'content' / 'mapa' / 'putevi-srbije.json', encoding='utf-8'))
    ch = [c for site in ps['sites'] for c in site['chargers']]
    out['ps_n'], out['ps_ok'] = str(len(ch)), str(sum(1 for c in ch if c.get('status') == 1))
    n = 0
    for p in (ROOT / 'content' / 'firme').glob('*.json'):
        f = json.load(open(p, encoding='utf-8'))
        if f.get('publish') and f.get('group') != 'L':
            n += 1
    out['firms'] = str(n)
    return out


MAPV = rs_map_stat()


def fill(t):
    """{map_n}, {map_ok}, {ps_ok}, {ps_n} and {firms} in the texts of site.json (the Serbia facts) become the numbers of
    blokvolt.rs (rs_map_stat), so the Serbia page and card of blokvolt.com never fall behind the Serbian site."""
    for k, v in MAPV.items():
        t = t.replace('{' + k + '}', v)
    return t


countries = []
for c in cfg['countries']:
    c = dict(c)
    c['url'] = f"/{c['slug']}/"
    c['facts'] = [fill(f) for f in c['facts']]
    countries.append(c)
LOCAL_OF = {l['cc']: l for l in BUILT}


def en_switch():
    return [('en', '/', 'English', 'en'), ('rs', RS + '/', 'Srbija', 'sr')] + \
           [(l['key'], f"/{l['dir']}/", l['switch'], l['hreflang']) for l in BUILT]


EN_NAV = [('/#countries', 'Countries', 'countries'), ('/#local', 'In your language', 'local'), ('/serbia/', 'Serbia', 'serbia'),
          ('/partners/', 'For companies', 'partners')]


def _world_public():
    """True when this build carries the world layer (BV_WORLD_PAGES) and content/world/config.json says "public": true."""
    if not os.environ.get('BV_WORLD_PAGES'):
        return False
    try:
        return bool(json.load(open(ROOT / 'content' / 'world' / 'config.json', encoding='utf-8')).get('public'))
    except (OSError, ValueError):
        return False


# REL1 (11.11.2026): once the world layer is public, the English menu and home lead into it (map and prices first)
WORLD_LINKS = _world_public()
# HOME2 (11.11.2026): with the world layer the home page is the world home (scripts/world_home.py); the regional home
# is /western-balkans/ — linked from the footer of every page and from the world home ("Regional guides")
WORLD_HOME = bool(os.environ.get('BV_WORLD_PAGES')) and os.environ.get('BV_WORLD_HOME', '1') != '0'
WB_PATH = '/western-balkans/'
env.globals['WB_PATH'] = WB_PATH
env.globals['WORLD_HOME'] = WORLD_HOME
if WORLD_HOME:   # the Balkan anchors of the English menu now live on /western-balkans/
    EN_NAV = [(WB_PATH + h[1:] if h.startswith('/#') else h, n, k) for h, n, k in EN_NAV]
WORLD_PAY = None
if WORLD_LINKS:
    EN_NAV = [('/map/', 'Map', 'map'), ('/charging-prices/', 'Prices', 'prices')] + EN_NAV


def rs_firm_count():
    n = 0
    for p in (ROOT / 'content' / 'firme').glob('*.json'):
        f = json.load(open(p, encoding='utf-8'))
        if f.get('publish') and f.get('group') != 'L':
            n += 1
    return n


def collect_sources(r):
    seen, out = set(), []

    def add(url, title, date):
        if not url or not str(url).startswith('http') or url in seen:
            return
        seen.add(url)
        out.append({'url': url, 'title': title or dom(url), 'date': date or ''})

    def walk(o):
        if isinstance(o, dict):
            if 'source' in o:
                add(o.get('source'), o.get('source_title'), o.get('source_date'))
            for v in o.values():
                if isinstance(v, (dict, list)):
                    walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk({k: v for k, v in r.items() if k != 'home_companies'})
    for h in r.get('home_companies', []):
        add(h.get('url'), f"{h['name']} — company website", h.get('source_date'))
    return out


def build_english(local_hubs):
    n_rs = rs_firm_count()
    research, all_sources, n_companies = {}, set(), n_rs
    pages = []
    en_ctx = dict(LOC=EN, S=STRINGS['en'], NAV=EN_NAV, SWITCH=en_switch(), home='/', COUNTRIES=countries, LOCALS=local_hubs,
                  WORLD_LINKS=WORLD_LINKS)
    if WORLD_HOME:   # HOME3: the English pages (404, /partners/, /western-balkans/, the Balkan guides) wear the world header and footer
        import world_shell
        en_ctx.update(NAV=world_shell.nav('en'), WFOOT=world_shell.wfooter('en', sys.modules[__name__]))
    for c in countries:
        if c['code'] == 'RS':
            continue
        r = json.load(open(COM / 'research' / f"{c['code']}.json", encoding='utf-8'))
        research[c['code']] = r
        srcs = collect_sources(r)
        all_sources.update(s['url'] for s in srcs)
        n_companies += len(r.get('home_companies', []))
        loc = LOCAL_OF.get(c['code'])
        alts = []
        if loc:
            alts = [('en', SITE + c['url']), (loc['hreflang'], SITE + f"/{loc['dir']}/"), ('x-default', SITE + c['url'])]
        # RUNBOOK 3.34: the words people search first, ≤ 60 characters where the country name allows
        title = f"EV charging in {c['name']}: networks, prices, subsidies"
        if len(title) > 60:
            title = f"EV charging in {c['name']}: networks and prices"
        title += ' | BlokVolt'
        desc = (f"{c['name']}: public charging networks and prices, home electricity, subsidies and apartment-building "
                f"rules, each with a source; checked {r['checked']}.")
        render('en_country.html', c['url'], dict(en_ctx, c=c, r=r, glance=list(zip(('EV fleet', 'Public charging', 'Subsidies', 'Home chargers'), c['facts'])),
                                                 sources=srcs, n_sources=len(srcs), title=title, description=desc, alts=alts,
                                                 section='countries', local=loc), priority='0.8')
        pages.append(c['url'])
    # the growing EV fleet estimate of blokvolt.rs (content/data/site.json -> ev_counter, RUNBOOK 3.30): "b": "auto:ev"
    _rsx = json.loads(json.dumps(cfg['serbia']))
    _evc = json.load(open(ROOT / 'content' / 'data' / 'site.json', encoding='utf-8')).get('ev_counter')
    for _st in _rsx['stats']:
        if _st['b'] == 'auto:ev' and _evc:
            import datetime as _dt
            _t0 = _dt.datetime.fromisoformat(_evc['anchor_date'] + 'T23:59:59+00:00')
            _h = max(0.0, min((_dt.datetime.now(_dt.timezone.utc) - _t0).total_seconds() / 3600, _evc['max_days'] * 24))
            _v = int(_evc['anchor'] + _evc['rate_per_day'] * int(_h // _evc['step_hours']) * _evc['step_hours'] / 24)
            _st['b'] = f'{_v:,}'
            _st['evc'] = f"{_evc['anchor']}|{_evc['anchor_date']}|{_evc['rate_per_day']}|{_evc['step_hours']}|{_evc['max_days']}"
        _st['b'], _st['t'] = fill(_st['b']), fill(_st['t'])
    _rsx['facts'] = [[fill(a), fill(b)] for a, b in _rsx['facts']]
    _rsx['links'] = [[u, fill(t), fill(d)] for u, t, d in _rsx['links']]
    render('en_serbia.html', '/serbia/', dict(en_ctx, RSX=_rsx, n_rs_firms=n_rs, section='serbia', alts=[],
                                              title='EV charging in Serbia: chargers, installers, subsidies | BlokVolt',
                                              description=(f"Serbia in short: {MAPV['map_n']} public chargers on the map, {n_rs} home-charger installers, "
                                                           'EPS electricity prices and the €5,000 subsidy. Full guide on blokvolt.rs.')),
           priority='0.8')
    # HOME2 (11.11.2026): the regional home moved to /western-balkans/ (same title, so it keeps the Balkan searches of the
    # old home); / is the world home of scripts/world_home.py whenever the world layer is built (BV_WORLD_HOME=0: old home at /)
    wb_ctx = dict(en_ctx, n_companies=n_companies, n_sources=len(all_sources), n_rs_firms=n_rs, section='', alts=[],
                  title='EV charging in Serbia and the Western Balkans | BlokVolt',
                  description=('Charging maps, prices and subsidies for Serbia, Croatia, Bosnia and Herzegovina, Montenegro, '
                               'North Macedonia, Albania, Kosovo and Slovenia.'))
    render('en_home.html', WB_PATH, dict(wb_ctx, WB=True), priority='0.9')
    if not WORLD_HOME:
        render('en_home.html', '/', dict(wb_ctx, WB=False), priority='1.0')
    render('en_partners.html', '/partners/', dict(en_ctx, section='partners', alts=[], title='For companies and suppliers | BlokVolt',
                                                  description='How to get a company listed or corrected on BlokVolt — free and by the same rules for everyone — and where charging-hardware quotations go.'),
           priority='0.3')
    render('en_404.html', '/404.html', dict(en_ctx, section='', alts=[], title='Page not found | BlokVolt',
                                            description='This page does not exist.', noindex=True), sitemap=False)
    return len(all_sources), n_companies


# ------------------------------------------------------------------ local layer
FM_RE = re.compile(r'^---\n(.*?)\n---\n(.*)$', re.S)


def front_matter(text):
    m = FM_RE.match(text)
    if not m:
        raise SystemExit('no front matter')
    meta = {}
    for line in m.group(1).splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        k, _, v = line.partition(':')
        meta[k.strip()] = v.strip()
    return meta, m.group(2)


def load_local(loc):
    d = LOCAL / loc['dir']
    C = json.load(open(d / 'country.json', encoding='utf-8'))
    st = json.load(open(LOCAL / loc['cc'].lower() / 'stanice.json', encoding='utf-8'))
    pages = []
    for p in sorted(d.glob('*.md')):
        meta, body = front_matter(p.read_text(encoding='utf-8'))
        meta['file'] = p.name
        meta['body'] = body
        meta['order'] = int(meta.get('order', 50))
        pages.append(meta)
    pages.sort(key=lambda m: m['order'])
    for m in pages:
        m['path'] = f"/{loc['dir']}/{m['slug']}" if m.get('slug') else f"/{loc['dir']}/"
    return C, st, pages


def map_stats(st):
    ss = st['stations']
    by_net = {}
    for s in ss:
        if s['net']:
            by_net[s['net']] = by_net.get(s['net'], 0) + 1
    return {'n': len(ss), 'dc50': sum(1 for s in ss if (s['dc'] or 0) >= 50), 'hpc': sum(1 for s in ss if (s['dc'] or 0) >= 150),
            'ac': sum(1 for s in ss if not s['dc']), 'by_net': by_net, 'retrieved': st['retrieved'], 'osm_base': st['osm_base'],
            'ocm_export': st['ocm_export'], 'public': sum(1 for s in ss if s['acc'] == 'public')}


def price_file(C, loc):
    """/assets/region/<cc>/cijene.json for the map (map.js 'nets'): per-kWh tiers by current and power."""
    nets = {}
    for n in C['networks']:
        tiers = []
        for p in n.get('prices', []):
            if p.get('v') is None or p.get('seg') not in ('AC', 'DC', 'HPC'):
                continue
            cur = 'ac' if p['seg'] == 'AC' else 'dc'
            lo, hi = p.get('lo', 0), p.get('hi', 1000)
            tiers.append({'cur': cur, 'lo': lo, 'hi': hi, 'v': p['v'], 'label': f"{num(p['v'], 2, loc)} {loc['cur_sign']}/kWh",
                          'extra': p.get('cond', ''), 'date': n.get('valid_from') or n.get('checked') or '', 'src': n.get('src_label', ''), 'where': []})
        nets[n['slug']] = {'name': n['name'], 'kwh': True, 'tiers': tiers, 'places': [], 'receipts': [],
                           'note': n.get('map_note', ''), 'site': n.get('site', ''),
                           'page': f"/{loc['dir']}/{C['slugs']['prices']}#{n['slug']}"}
    return {'about': 'Our table of public charging prices per network (not open data).', 'nets': nets}


def map_below(loc, C, M, S, st):
    """The text under the map of a local section that needs no JavaScript (MAPTXT 25.12.2026, RUNBOOK 3.10): every network
    of the price page with its number of stations on the map and the range of its list prices per kWh by kind of
    charging, then the towns with a page — the same two blocks as on blokvolt.rs/mapa/. Search engines and AI assistants
    read the page without running map.js, and a reader without JavaScript gets the same. Only strings the section
    already has; a price that is not from the network's own list keeps the note it has on the price page (conf). None
    when the section has no town list."""
    import loc_towns as lt
    tw = lt.map_towns(S, loc, st)
    if tw is None:
        return None
    T, idx_path, towns = tw
    nets = []
    for n in C['networks']:
        rows = []
        for seg, label in (('AC', S['ac']), ('DC', S['dc']), ('HPC', S['hpc'])):
            v = [p['v'] for p in n.get('prices', []) if p.get('seg') == seg and p.get('v') is not None]
            if v:
                rows.append((label, num(min(v), 2, loc) + ('–' + num(max(v), 2, loc) if max(v) != min(v) else '')
                             + '\u00a0' + S['per_kwh']))
        note = (n.get('conf_note') or S.get('conf_' + n['conf'], '')) if rows and n.get('conf') in ('medium', 'low') else ''
        nets.append(dict(slug=n['slug'], name=n['name'], n=M['by_net'].get(n['slug'], 0), rows=rows, note=note))
    return dict(T=T, idx_path=idx_path, towns=towns, nets=nets, nets_h=T['nets_prices'].rstrip(' →').strip())


def hreflang(key, loc, all_pages):
    alts = []
    for l2 in LOCALES.values():
        pg = all_pages.get(l2['key'], {}).get(key)
        if pg:
            alts.append((l2['hreflang'], SITE + pg['path']))
    if key == 'hub':
        alts.append(('en', SITE + loc['en']))
        alts.append(('x-default', SITE + loc['en']))
    elif key in RS_PAGES and loc['key'] != 'xk':   # blokvolt.rs does not list /xk/ (scripts/region_pages.py)
        rp = RS_PAGES[key]
        alts += [('sr', RS + rp), ('en', RS + '/en' + rp), ('ru', RS + '/ru' + rp), ('x-default', RS + rp)]
    if len(alts) < 2:
        return []
    return alts


def build_local(loc, C, st, pages, all_pages):
    S = STRINGS[loc['key']]
    M = map_stats(st)
    if loc['key'] == 'si':   # HOME3 /si/ check: dates of the map data as Slovenian writes them (3. 11. 2026)
        import loc_towns as _lt
        for _k in ('retrieved', 'osm_base', 'ocm_export'):
            M[_k] = _lt.date_local(M.get(_k), loc)
    by_key = {p['key']: p for p in pages}
    NAV = [(p['path'], p['nav'], p['key']) for p in pages if p.get('nav')]
    SWITCH = en_switch()
    # map and price data for the map page
    reg = OUT / 'assets' / 'region' / loc['cc'].lower()
    reg.mkdir(parents=True, exist_ok=True)
    (reg / 'stanice.json').write_text(json.dumps(st, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (reg / 'cijene.json').write_text(json.dumps(price_file(C, loc), ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    # statistics CSV (CC BY 4.0)
    if C.get('csv'):
        rows = ['﻿' + ';'.join(C['csv']['head'])] + [';'.join(str(x) for x in r) for r in C['csv']['rows']]
        (OUT / loc['dir']).mkdir(parents=True, exist_ok=True)
        (OUT / loc['dir'] / C['csv']['file']).write_text('\n'.join(rows) + '\n', encoding='utf-8')
    ctx0 = dict(LOC=loc, S=S, C=C, M=M, NAV=NAV, SWITCH=SWITCH, home=f"/{loc['dir']}/", PAGES=by_key, pl=plural_for(loc),
                num=lambda x, d=0: num(x, d, loc), money=lambda x, d=2, unit=None: money(x, loc, d, unit), EN_URL=loc['en'])
    body_tpl_head = "{% import '_w.html' as w with context %}"
    for p in pages:
        ctx = dict(ctx0, page=p, section=p['key'])
        text = env.from_string(body_tpl_head + p['body']).render(**ctx)
        html = markdown.markdown(text, extensions=MD_EXT, output_format='html')
        html = html.replace('<table>', '<div class="tw"><table>').replace('</table>', '</table></div>')
        html = NBSP_RE.sub('\\1\u00a0\\2', html)
        html = DOT_RE.sub('\\1\\2', html)
        related = [by_key[k.strip()] for k in p.get('related', '').split(',') if k.strip() in by_key]
        tpl = {'hub': 'loc_hub.html', 'map': 'loc_map.html'}.get(p.get('template', 'page'), 'loc_page.html')
        extra = {}
        if p.get('template') == 'map':
            extra['map_cfg'] = json.dumps({
                'style': 'https://tiles.openfreemap.org/styles/positron', 'font': ['Noto Sans Bold'],
                'stations': f"/assets/region/{loc['cc'].lower()}/stanice.json?v={ver(reg / 'stanice.json')}",
                'prices': f"/assets/region/{loc['cc'].lower()}/cijene.json?v={ver(reg / 'cijene.json')}",
                'center': C['map']['center'], 'zoom': C['map']['zoom'], 'cur': loc['cur'],
                'num': {'dec': loc['dec'], 'thou': loc['thou'], 'trim': bool(loc.get('trim'))},
                'fix': 'mailto:' + EMAIL + '?subject=' + S['map_fix_subject'].replace(' ', '%20') + '%20{id}',
            }, ensure_ascii=False).replace('</', '<\\/')
            extra['map_i18n'] = json.dumps(S['map'], ensure_ascii=False)
            extra['chips'] = [(slug, C['net_names'].get(slug, slug), n) for slug, n in sorted(M['by_net'].items(), key=lambda x: -x[1]) if n >= 3][:7]
            extra['below'] = map_below(loc, C, M, S, st)
        render(tpl, p['path'], dict(ctx, **extra, title=p['title'], description=p['description'], meta=p, body=Markup(html),
                                    related=related, alts=hreflang(p['key'], loc, all_pages)),
               # a page checked later than the rest of its section (front matter checked / checked_iso) says so itself
               priority=p.get('priority', '0.7'), lastmod=p.get('checked_iso') or C.get('checked_iso'))
    return M


# ------------------------------------------------------------------ assets, sitemap, link check
def copy_assets():
    a = OUT / 'assets'
    for rel in ('bv.css', 'bv.js', 'map.js', 'favicon.svg', 'apple-touch-icon.png'):
        (a / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / 'static' / 'assets' / rel, a / rel)
    shutil.copytree(ROOT / 'static' / 'assets' / 'vendor' / 'maplibre-6.11.1', a / 'vendor' / 'maplibre-6.11.1', dirs_exist_ok=True)
    fonts = ROOT / 'static' / 'assets' / 'fonts'
    (a / 'fonts').mkdir(parents=True, exist_ok=True)
    for f in fonts.glob('onest-*.woff2'):
        shutil.copy2(f, a / 'fonts' / f.name)
    if len(__import__('world_i18n').langs()) > 3 and (fonts / 'inter-greek-wght-normal.woff2').exists():   # LANG0: Greek pages (world-grek.css)
        shutil.copy2(fonts / 'inter-greek-wght-normal.woff2', a / 'fonts' / 'inter-greek-wght-normal.woff2')
    shutil.copy2(ROOT / 'static' / 'com' / 'com.css', a / 'com.css')
    shutil.copy2(ROOT / 'static' / 'com' / 'theme.css', a / 'theme.css')   # THEME 12.11.2026: light / dark of every page
    shutil.copy2(ROOT / 'static' / 'com' / 'bvc.js', a / 'bvc.js')   # visit counter (STATCOM 11.11.2026, RUNBOOK 3.16)
    shutil.copy2(ROOT / 'static' / 'com' / 'ft-lights.webp', a / 'ft-lights.webp')   # POLISH: lights of the footer word (world_footer_lights.py)
    (a / 'og').mkdir(exist_ok=True)
    for f in (ROOT / 'static' / 'com').glob('og-*.png'):
        shutil.copy2(f, a / 'og' / f.name)
    logos = ROOT / 'static' / 'com' / 'logos'
    if logos.exists():
        shutil.copytree(logos, a / 'logos', dirs_exist_ok=True)


def bust():
    a = OUT / 'assets'
    v = {n: ver(a / n) for n in ('bv.css', 'bv.js', 'map.js', 'com.css', 'theme.css', 'bvc.js')}
    for p in OUT.rglob('*.html'):
        t = p.read_text(encoding='utf-8')
        for n, h in v.items():
            t = t.replace(f'/assets/{n}"', f'/assets/{n}?v={h}"')
        p.write_text(t, encoding='utf-8')


def link_check():
    bad = []
    for p in OUT.rglob('*.html'):
        for href in re.findall(r'href="([^"]+)"', p.read_text(encoding='utf-8')):
            if href.startswith('/') and not href.startswith('//'):
                path = href.split('#')[0].split('?')[0]
                if not path:
                    continue
                t = OUT / path.lstrip('/')
                if not (t.is_file() or (t / 'index.html').is_file()):
                    bad.append((p.relative_to(OUT), href))
            elif href.startswith(RS + '/') and RS_DIST.exists():
                path = urlparse(href).path
                t = RS_DIST / path.lstrip('/')
                if not (t.is_file() or (t / 'index.html').is_file() or t.with_suffix('.html').is_file() or path == '/'):
                    bad.append((p.relative_to(OUT), href))
    return bad


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    loaded, all_pages, local_hubs = {}, {}, []
    for loc in LOCALES.values():
        if not (LOCAL / loc['dir'] / 'country.json').exists():
            continue
        C, st, pages = load_local(loc)
        loaded[loc['key']] = (C, st, pages)
        all_pages[loc['key']] = {p['key']: p for p in pages}
        hub = next(p for p in pages if p['key'] == 'hub')
        local_hubs.append(dict(loc=loc, path=hub['path'], title=hub['h1'], lead=hub.get('card', hub.get('lead', '')), C=C))
    if os.environ.get('BV_WORLD_PAGES'):   # HOME3: menu and footer entries before the English pages, which now wear them too
        __import__('world_pay').prepare()   # G4: menu entries How to pay · Routes (scripts/world_pay.py)
    __import__('world_prices').prepare(sys.modules[__name__])   # G3: price file of the map card + URLs (scripts/world_prices.py)
    __import__('world_press').prepare(sys.modules[__name__])   # G7: footer link to /press/ (scripts/world_press.py)
    n_sources, n_companies = build_english(local_hubs)
    for key, (C, st, pages) in loaded.items():
        M = build_local(LOCALES[key], C, st, pages, all_pages)
        print(f"/{LOCALES[key]['dir']}/: {len(pages)} pages, map {M['n']} stations (DC ≥ 50 kW {M['dc50']})")
    import loc_towns; loc_towns.build(sys.modules[__name__], loaded)   # town pages of the local sections (scripts/loc_towns.py)
    copy_assets()
    __import__('world_map').build(sys.modules[__name__])   # world map /map/ /sr/mapa/ /ru/karta/ (K2, scripts/world_map.py)
    bust()
    (OUT / 'CNAME').write_text('blokvolt.com\n', encoding='utf-8')
    (OUT / 'README.md').write_text(
        '# blokvolt.com\n\nThe regional site of BlokVolt: an English guide to EV charging in Serbia and its neighbours and local-language '
        'sections (' + ', '.join(f"/{l['dir']}/" for l in BUILT) + '). Served by GitHub Pages (custom domain blokvolt.com).\n\nThis repository holds the built site only. '
        'Pages are generated by `scripts/gen_com.py` in [hemptoon/blokvolt-rs](https://github.com/hemptoon/blokvolt-rs) from `content/com/`. '
        'The workflow `.github/workflows/deploy.yml` of this repository looks every hour (GitHub may start scheduled runs hours late) '
        'and builds and publishes the site by itself when blokvolt-rs has changed; to publish at once, run it by hand (Actions → Build and deploy → Run workflow). '
        'Edit the data there; do not edit the HTML here by hand. Procedure: `docs/RUNBOOK.md`, sections 3.10 and 3.23.\n\n'
        'Map data: © OpenStreetMap contributors (ODbL 1.0) and Open Charge Map (CC BY 4.0); see /assets/region/<cc>/stanice.json.\n',
        encoding='utf-8')
    (OUT / '.nojekyll').write_text('\n', encoding='utf-8')
    (OUT / 'robots.txt').write_text(f'User-agent: *\nAllow: /\n\nSitemap: {SITE}/sitemap.xml\n', encoding='utf-8')
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u, pr, lm in URLS:
        sm.append(f'  <url><loc>{SITE}{u}</loc><lastmod>{lm}</lastmod><priority>{pr}</priority></url>')
    sm.append('</urlset>')
    (OUT / 'sitemap.xml').write_text('\n'.join(sm) + '\n', encoding='utf-8')
    import world_pages; wc = world_pages.run(sys.modules[__name__], local_hubs)  # K3: world pages when BV_WORLD_PAGES is set
    import world_shell; world_shell.run(sys.modules[__name__], wc)  # G0: world menu/footer pages, search index, dev home
    __import__('world_prices').run(sys.modules[__name__], wc)  # G3: price index and price pages (with the world layer only)
    global WORLD_PAY
    WORLD_PAY = __import__('world_pay').run(sys.modules[__name__], wc)  # G4: how to pay + routes (with the world layer only)
    __import__('world_press').run(sys.modules[__name__], wc)  # G7: monthly issue of the index, /press/, embeds, archive CSV
    import world_b2b; world_b2b.run(sys.modules[__name__], wc)  # G10: /data-for-business/ (EN/SR/RU) with the request form
    import world_embed; world_embed.run(sys.modules[__name__], wc)  # G5: /embed/map/, /map-for-your-site/, /developers/
    import world_home; world_home.run(sys.modules[__name__], wc)  # HOME2: world home /, /sr/, /ru/ with the map first
    __import__('world_search').run(sys.modules[__name__], wc)  # SEARCH: one search index per language + /search/ (after all pages)
    try:   # G11: world feed for the apps /app/v1/ + .well-known (scripts/world_app_feed.py, RUNBOOK 3.52)
        __import__('world_app_feed').build(sys.modules[__name__], wc)
    except (Exception, SystemExit) as e:   # the feed never stops the publication of the site: previews and CI fail, production goes on
        if os.environ.get('BV_WORLD_PREVIEW') == '1' or os.environ.get('BV_APP_FEED_STRICT') == '1':
            raise
        shutil.rmtree(OUT / 'app', ignore_errors=True)   # no half-written feed: the apps keep the data they have
        print(f'::error::world app feed NOT built ({type(e).__name__}: {e}) — blokvolt.com is published without /app/v1/')
    if wc is not None:
        world_pages.forecast(wc)  # LANG0: size of production per language set (stops the build above 800 MB)
    if wc is not None and wc.public:  # REL1: the world sitemaps again, now with the pages of G0/G3/G4/G5/G7/G10 written after world_pages
        world_pages.write_sitemaps(wc)
    bad = link_check()
    files = [p for p in OUT.rglob('*') if p.is_file()]
    print(f'blokvolt.com: {len(URLS)} pages in the sitemap, {len(files)} files, {n_companies} companies, {n_sources} English sources; broken links: {len(bad)}')
    for b in bad:
        print('  broken:', *b)
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
