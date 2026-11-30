# -*- coding: utf-8 -*-
"""The built world feed of the apps against the built pages of blokvolt.com (RUNBOOK 3.52, docs/APP_WORLD_FEED.md).

    python3 scripts/qa/world_app_feed_test.py dist-com [<pages-dir>]

Checks: schema and required keys of the manifest; every listed file exists with its sha256 and size, and nothing in
app/v1/ is unlisted; every built language has names and strings with the keys of English and no empty text; no clock
time in the data files; the size budget; no firm of the register named; the numbers of every country file equal the
numbers on the English country page of the same build (and the bundle, when <pages-dir> is given); price and pay pages
exist where the feed says so; the mask; the two .well-known files. Exit 1 on any failure."""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import world_app_feed as F   # noqa: E402
import world_i18n as I   # noqa: E402

OK, FAIL = [0], []


def chk(cond, msg):
    if cond:
        OK[0] += 1
    else:
        FAIL.append(msg)
        print('FAIL', msg)


def text_of(p):
    h = p.read_text(encoding='utf-8')
    h = re.sub(r'<(script|style)\b.*?</\1>', ' ', h, flags=re.S)
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', h)).replace('&nbsp;', ' ').replace(' ', ' ')


def main(dist, pages=None):
    dist = Path(dist)
    app = dist / 'app' / 'v1'
    m = json.load(open(app / 'manifest.json', encoding='utf-8'))
    chk(m.get('schema') == F.SCHEMA, f'schema is {m.get("schema")}')
    for k in ('generated', 'site', 'layer_date', 'langs', 'minApp', 'flags', 'map', 'languages', 'fx', 'regions', 'profiles', 'files', 'links'):
        chk(k in m, f'manifest has no {k}')
    for k in ('data_base', 'latest', 'style', 'style_dark', 'default_theme', 'dark_paint', 'tiles'):
        chk(m['map'].get(k) not in (None, '', {}), f'manifest.map has no {k}')
    chk(m['map']['data_base'].startswith('https://') and m['map']['data_base'].endswith('/'), 'map.data_base is an https folder')
    chk(m['profiles']['RS']['manifest'] == F.RS_MANIFEST and m['profiles']['RS'].get('mask') == 'mask_rs' and len(m['profiles']['RS'].get('bbox') or []) == 4,
        'profiles.RS names the Serbian manifest, the mask and its frame')
    chk(m['profiles']['default'].get('tabs') == list(F.TABS['world']) and m['profiles']['RS'].get('tabs') == list(F.TABS['full']),
        'profiles name their tabs (world: map, prices, travel, more; full: map, prices, cars, guides, more)')
    langs = m['langs']
    chk(langs[:1] == ['en'] and len(langs) == len(set(langs)), 'langs start with en, no repeats')
    reg = {x['code']: x for x in m['languages']}
    chk(all(l in reg and reg[l]['feed'] for l in langs), 'every feed language is in languages[] with feed=true')

    # files: listed ↔ on disk, hashes, sizes
    listed, total = {}, (app / 'manifest.json').stat().st_size

    def walk(name, v):
        if isinstance(v, dict) and 'path' in v:
            listed[v['path'].split('?')[0]] = (name, v)
        else:
            for k, x in v.items():
                walk(f'{name}.{k}', x)
    walk('files', m['files'])
    for path, (name, v) in sorted(listed.items()):
        f = dist / path.lstrip('/')
        if not f.exists():
            chk(False, f'{name}: {path} is not in the build')
            continue
        raw = f.read_bytes()
        total += len(raw) if path.startswith('/app/v1/') else 0
        h = hashlib.sha256(raw).hexdigest()
        chk(h == v['sha256'] and len(raw) == v['bytes'] and v['path'].endswith('?v=' + h[:10]), f'{name}: sha256, bytes and ?v= match the file')
    on_disk = {'/' + str(p.relative_to(dist)) for p in app.rglob('*') if p.is_file()} - {'/app/v1/manifest.json'}
    in_app = {p for p in listed if p.startswith('/app/v1/')}   # card_prices is the site's own file under /assets/world/
    chk(on_disk == in_app, f'files on disk and in the manifest differ: {sorted(on_disk ^ in_app)[:5]}')
    cp = m['files'].get('card_prices')
    chk(bool(cp) and cp['path'].startswith('/assets/world/prices-'), 'card_prices lists the price file of the map')
    if cp and (dist / cp['path'].split('?')[0].lstrip('/')).exists():
        pj = json.load(open(dist / cp['path'].split('?')[0].lstrip('/'), encoding='utf-8'))
        chk(bool(pj.get('nets')) and all('|' in k and ('ac' in v and 'dc' in v and 'hpc' in v and 'd' in v) for k, v in pj['nets'].items()),
            'card_prices: keys <CC>|<network>, values with ac, dc, hpc and the date')
        chk(any(('"' + cp['path'].split('?')[0] + '"') in p.read_text(encoding='utf-8') for p in [dist / 'map' / 'index.html'] if p.exists()),
            'card_prices is the file the map page itself reads')
    chk(total <= F.BUDGET, f'app/ is {total} bytes — above the budget {F.BUDGET}')
    for l in langs:
        chk(l in m['files']['names'] and l in m['files']['strings'], f'{l}: names and strings are listed')

    blob = ' '.join(p.read_text(encoding='utf-8') for p in app.rglob('*') if p.is_file())
    chk(not any(x in blob.lower() for x in F.FORBIDDEN), 'no firm of the register is named in the feed')
    prod = [l for l in langs if reg[l]['production']]
    for p in app.rglob('*.json'):
        if p.name != 'manifest.json':
            d = json.load(open(p, encoding='utf-8'))
            chk('generated' not in d, f'{p.relative_to(dist)} carries no clock time')
            chk(d.get('schema') == F.SCHEMA, f'{p.relative_to(dist)} names the schema')

    # strings and names
    en = json.load(open(app / 'strings' / 'en.json', encoding='utf-8'))
    parts = [k for k, v in en.items() if isinstance(v, dict)]
    chk(set(parts) >= set(F.STRING_PARTS) | {'app', 'pay_data'}, f'strings parts: {parts}')
    for l in langs:
        s = json.load(open(app / 'strings' / f'{l}.json', encoding='utf-8'))
        for part in parts:
            if part == 'pay_data':
                chk(set(s[part]) >= {k for k in en[part] if k.startswith('afir.')}, f'{l}: pay_data has every AFIR point')
                continue
            chk(set(s[part]) == set(en[part]), f'{l}: strings.{part} has the keys of English ({len(set(en[part]) ^ set(s[part]))} differ)')
            empty = [k for k, v in s[part].items() if v in (None, '', {}) or (isinstance(v, str) and not v.strip())]
            chk(not empty, f'{l}: empty strings in {part}: {empty[:5]}')
        if l in prod:
            chk('[EN] ' not in json.dumps({k: v for k, v in s.items() if k != 'app'}, ensure_ascii=False), f'{l}: no [EN] stand-ins in a production language')
        n = json.load(open(app / 'names' / f'{l}.json', encoding='utf-8'))
        chk(all(v.get('name') for v in n['countries'].values()), f'{l}: every country has a name')
        chk(len(n['regions']) == len(m['regions']['order']), f'{l}: every region has a name')

    # numbers against the pages of the same build
    C = json.load(open(app / 'countries.json', encoding='utf-8'))
    names_en = json.load(open(app / 'names' / 'en.json', encoding='utf-8'))['countries']
    L = m['links']['en']
    items = {x['cc']: x for x in C['items']}
    chk(len(items) == len(C['items']) and all(x.get('places') or x.get('public') for x in C['items']), 'every country has a number, no repeats')
    with_page = [x for x in C['items'] if x['page']]
    chk(set(m['files']['country']) == {x['cc'] for x in with_page}, 'a country file for every country with a page, and only for those')
    fmt = lambda x: f'{x:,}'
    n_pages = n_prices = n_pay = 0
    for x in with_page:
        slug = names_en[x['cc']].get('slug')
        page = dist / (L['hub'] + f'{slug}/index.html').lstrip('/')
        if not (slug and page.exists()):
            chk(False, f"{x['cc']}: no English country page {L['hub']}{slug}/")
            continue
        t = text_of(page)
        n_pages += 1
        for k in ('places', 'public', 'dc50', 'hpc'):
            chk(fmt(x[k]) in t, f"{x['cc']}: {k} = {fmt(x[k])} is on {L['hub']}{slug}/")
        cd = json.load(open(app / 'country' / f"{x['cc']}.json", encoding='utf-8'))
        chk(len(cd['cities']) == x['cities'] and all(c['slug'] and c['name'] for c in cd['cities']), f"{x['cc']}: cities of the file = cities of the list")
        chk(len({c['slug'] for c in cd['cities']}) == len(cd['cities']), f"{x['cc']}: city slugs are unique")
        if cd['cities'] and not I.pages_cap():   # a preview build keeps only part of the city pages (preview_pages_cap)
            c0 = cd['cities'][0]
            cp = dist / (L['hub'] + f"{slug}/{c0['slug']}/index.html").lstrip('/')
            chk(cp.exists(), f"{x['cc']}: the page of the largest city {c0['slug']} exists")
        if x.get('has_prices'):
            pp = dist / (L['prices'] + f'{slug}/index.html').lstrip('/')
            chk(pp.exists() and bool(cd.get('tariffs')), f"{x['cc']}: price page and tariff rows")
            n_prices += 1
            if pp.exists() and x.get('prices', {}).get('dc'):
                chk(f"{x['prices']['dc']['eur']:.2f}" in text_of(pp), f"{x['cc']}: DC price {x['prices']['dc']['eur']:.2f} is on the price page")
        else:
            chk(not (dist / (L['prices'] + f'{slug}/index.html').lstrip('/')).exists(), f"{x['cc']}: no price page, as the feed says")
        if x.get('has_pay'):
            chk((dist / (L['pay'] + f'{slug}/index.html').lstrip('/')).exists(), f"{x['cc']}: pay page exists")
            n_pay += 1
    if pages:
        idx = json.load(open(Path(pages) / 'index.json', encoding='utf-8'))
        bc = {p['cc']: p for p in idx['pages'] if p['type'] == 'country'}
        chk(set(bc) == {x['cc'] for x in with_page}, 'countries with a page = country pages of the bundle')
        chk(all(items[cc]['public'] == p['n'] for cc, p in bc.items()), 'public places = the bundle (index.json n)')
        chk(sum(x['cities'] for x in with_page) == idx['counts']['cities'], f"city pages: {sum(x['cities'] for x in with_page)} = {idx['counts']['cities']}")
        chk(m['layer_date'] == idx['date'], 'layer_date = date of the bundle')
    P = json.load(open(app / 'prices.json', encoding='utf-8'))
    hub = dist / (L['prices'] + 'index.html').lstrip('/')
    if hub.exists() and P['europe'].get('dc'):
        chk(f"{P['europe']['dc']:.2f}" in text_of(hub), f"the European DC price {P['europe']['dc']:.2f} is on {L['prices']}")
    R = json.load(open(app / 'routes.json', encoding='utf-8'))
    for rt in R['routes']:
        chk((dist / (L['routes'] + f"{rt['id']}/index.html").lstrip('/')).exists(), f"route page {rt['id']} exists")
    pay = json.load(open(app / 'pay.json', encoding='utf-8'))
    chk(set(pay['countries']) == {x['cc'] for x in with_page if x.get('has_pay')}, 'pay countries = countries with has_pay')

    # mask and .well-known
    g = json.load(open(app / 'mask_rs.geojson', encoding='utf-8'))
    chk(F.inside(g, 20.457, 44.787) and not F.inside(g, 15.982, 45.815), 'mask: Beograd inside, Zagreb outside')
    wk = dist / '.well-known'
    a = json.load(open(wk / 'apple-app-site-association', encoding='utf-8'))
    comp = a['applinks']['details'][0]['components']
    chk(a['applinks']['details'][0]['appIDs'] == [F.APP_ID_IOS], 'apple-app-site-association names the app')
    chk(all(any(c['/'] == m['links'][l][k] + '*' and not c.get('exclude') for c in comp) for l in langs for k in F.APP_LINKS),
        'apple-app-site-association: every app section of every language')
    chk(comp[0].get('exclude') and comp[0]['/'] == '/app/*', 'apple-app-site-association: the feed itself stays in the browser')
    al = json.load(open(wk / 'assetlinks.json', encoding='utf-8'))
    chk(al[0]['target']['package_name'] == 'rs.blokvolt.app' and al[0]['target']['sha256_cert_fingerprints'], 'assetlinks.json names the app and its certificates')
    chk((dist / '.nojekyll').exists(), '.nojekyll is in the build (GitHub Pages serves .well-known)')

    print(f"world app feed test: {OK[0]} ok, {len(FAIL)} failed — {len(C['items'])} countries, {n_pages} country pages compared, "
          f"{n_prices} price pages, {n_pay} pay pages, {len(langs)} languages, {len(listed) + 1} files, {total // 1024} KB")
    return 1 if FAIL else 0


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(print(__doc__) or 2)
    sys.exit(main(*sys.argv[1:3]))
