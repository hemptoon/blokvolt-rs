"""Data of the read-only MCP server of blokvolt.rs (worker/_worker.js → POST /api/mcp; docs/RUNBOOK.md 3.54).

The server answers from static files that the build writes here, so it needs no database and shows nothing the site does
not already publish for reuse:

  dist/assets/map/mcp.json        per country: the price page's network prices, the home tariffs and public prices the
                                  calculators use, fuel for the comparison, the towns a place name can be looked up in
  dist/assets/map/mcp-<cc>.json   the open station list of one country (OpenStreetMap + Open Charge Map, ODbL)

Serbia: /assets/map/punjaci.json (the open set only — the networks' own lists, prices per connector and the checks on
site are not here, see /za-programere/), the price cards of /mapa/ and /embed/cene/, content/data/kalkulator.json.
Neighbours: the sections of blokvolt.com (content/com/local/<cc>/country.json, stanice.json, mesta.json). Kosovo is not
part of blokvolt.rs (scripts/region_pages.py, RUNBOOK 3.25), so it is not here either.

Self-check: python3 scripts/mcp_data.py   (after a build: reads dist/ and prints what the server would get)
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RG = ('hr', 'ba', 'me', 'mk', 'al', 'si')
NAMES = {'rs': 'Serbia', 'hr': 'Croatia', 'ba': 'Bosnia and Herzegovina', 'me': 'Montenegro', 'mk': 'North Macedonia',
         'al': 'Albania', 'si': 'Slovenia'}
LANG = {'rs': 'sr', 'hr': 'hr', 'ba': 'bs', 'me': 'sr-ME', 'mk': 'mk', 'al': 'sq', 'si': 'sl'}
CUR = {'rs': 'RSD', 'hr': 'EUR', 'ba': 'BAM', 'me': 'EUR', 'mk': 'MKD', 'al': 'ALL', 'si': 'EUR'}
COM = 'https://blokvolt.com'
SEG = {'AC': 'AC', 'DC': 'DC up to 50 kW', 'HPC': 'DC from 50 kW'}


def _pages(d):
    """{key: path} of a local section, from the front matter of its pages (key, slug)."""
    out = {}
    for md in sorted(d.glob('*.md')):
        fm = re.match(r'---\n(.*?)\n---', md.read_text(encoding='utf-8'), re.S)
        if not fm:
            continue
        key = re.search(r'^key:\s*(\S+)\s*$', fm.group(1), re.M)
        slug = re.search(r'^slug:\s*(\S*)\s*$', fm.group(1), re.M)
        if key:
            out[key.group(1)] = f"/{d.name}/{slug.group(1) if slug else ''}"
    return out


def _station(s, net):
    return {'id': s['id'], 'n': s.get('n') or '', 'a': s.get('a') or '', 't': s.get('t') or '', 'lat': s['lat'], 'lon': s['lon'],
            'net': net, 'dc': s.get('dc'), 'ac': s.get('ac'), 'acc': s.get('acc') or '', 'c': s.get('c') or [],
            'u': ((s.get('src') or [{}])[0] or {}).get('u', ''), 'v': (s.get('v') or {}).get('s', '')}


def _bbox(st):
    return [round(min(s['lat'] for s in st), 3), round(min(s['lon'] for s in st), 3),
            round(max(s['lat'] for s in st), 3), round(max(s['lon'] for s in st), 3)]


def _write(dist, cc, retrieved, st):
    p = dist / 'assets' / 'map' / f'mcp-{cc}.json'
    p.write_text(json.dumps({'cc': cc, 'retrieved': retrieved, 'stations': st}, ensure_ascii=False, separators=(',', ':')),
                 encoding='utf-8')
    return {'file': f'/assets/map/mcp-{cc}.json', 'n': len(st), 'retrieved': retrieved, 'bbox': _bbox(st)}


def serbia(dist, site, calc, price_summary, price_date, operators, town_cfg, town_xy, all_in):
    op = {o['slug']: o['name'] for o in operators}
    pj = json.load(open(dist / 'assets' / 'map' / 'punjaci.json', encoding='utf-8'))
    st = [_station(s, op.get(s.get('net') or '', '') or s.get('opn') or '') for s in pj['stations']]
    e, d = calc['eps'], calc['defaults']
    tname = {'vt': 'viša tarifa (dan)', 'nt': 'niža tarifa (noć)'}
    tariffs = [{'id': f"{z['id']}_{t}", 'name': f"{z['name']} ({z['range']}), {tname[t]}", 'per_kwh': round(all_in(z[t]), 4)}
               for z in e['zones'] for t in ('nt', 'vt')]
    fuel = calc['fuel']
    return {
        'name': NAMES['rs'], 'lang': LANG['rs'], 'cur': CUR['rs'], 'map': site + '/mapa/',
        'pages': {'prices': site + '/javno-punjenje/', 'home': site + '/podaci/tarife-eps/', 'calc': site + '/alati/kalkulator-troskova/'},
        'stations': dict(_write(dist, 'rs', pj.get('retrieved', ''), st),
                         note='Open set: OpenStreetMap and Open Charge Map with a check mark per charger. The map on the site also '
                              'shows chargers from the networks\' own lists, which are not part of the open set.'),
        'prices': {'checked': price_date,
                   'networks': [{'name': c['name'], 'how': c.get('sub') or '',
                                 'tariffs': [{'what': a, 'price': b} for a, b in c.get('items') or []],
                                 'note': c.get('note') or '', 'page': (site + c['page']) if c.get('page') else ''}
                                for c in price_summary]},
        'home': {'valid_from': e['valid_from'], 'checked': calc.get('checked', ''), 'default': f"{d['zone']}_{d['tariff']}", 'tariffs': tariffs,
                 'note': 'EPS regulated household price with the renewables and efficiency fees, excise and VAT; fixed items of '
                         'the bill are not included.'},
        'public': {'default': d['public'], 'checked': calc.get('public_checked', ''),
                   'options': [{'id': p['id'], 'label': p['label'], 'per_kwh': p['rsd_kwh'], 'note': p.get('note', '')}
                               for p in calc['public']]},
        'calc': {'kwh100': d['kwh100'], 'loss': d['loss']},
        'fuel': {'petrol': fuel['benzin'], 'diesel': fuel['dizel'], 'date': fuel['date'],
                 'l100_petrol': d['l100_benzin'], 'l100_diesel': d['l100_dizel']},
        'towns': [[c['name'], c['slug'], town_xy[c['name']][0], town_xy[c['name']][1], [a for a in c.get('aliases', []) if a != c['name']]]
                  for c in town_cfg if c['name'] in town_xy],
    }


def neighbour(dist, cc):
    d = ROOT / 'content' / 'com' / 'local' / cc
    C = json.load(open(d / 'country.json', encoding='utf-8'))
    S = json.load(open(d / 'stanice.json', encoding='utf-8'))
    pages = _pages(d)
    for k in ('map', 'prices', 'home'):
        if k not in pages:
            raise SystemExit(f'mcp_data: section {cc} has no page with key {k}')
    nn = C.get('net_names', {})
    st = [_station(s, nn.get(s.get('net') or '', '') or s.get('opn') or '') for s in S['stations']]
    P, K, F = C['power'], C['calc'], C['fuel']
    ids = [t['id'] for t in P['tariffs']]
    if K['tariff'] not in ids:
        raise SystemExit(f"mcp_data: {cc} calc.tariff {K['tariff']!r} is not among power.tariffs")
    nets = []
    for n in C['networks']:
        rows = [{'what': SEG[p['seg']] + (f", {p['power']}" if p.get('power') else '') + (f" — {p['cond']}" if p.get('cond') else ''),
                 'per_kwh': p['v']} for p in n.get('prices', []) if p.get('v') is not None and p.get('seg') in SEG]
        note = n.get('conf_note') if (rows and n.get('conf') in ('medium', 'low')) else ('' if rows else n.get('price_text', ''))
        nets.append({'name': n['name'], 'tariffs': rows, 'valid_from': n.get('valid_from') or '', 'note': note or '',
                     'page': f"{COM}{pages['prices']}#{n['slug']}", 'source': n.get('src') or ''})
    towns = json.load(open(d / 'mesta.json', encoding='utf-8'))['towns'] if (d / 'mesta.json').exists() else []
    return {
        'name': NAMES[cc], 'lang': LANG[cc], 'cur': CUR[cc], 'map': COM + pages['map'],
        'pages': {'prices': COM + pages['prices'], 'home': COM + pages['home'],
                  **({'electricity': COM + pages['electricity']} if 'electricity' in pages else {})},
        'stations': dict(_write(dist, cc, S.get('retrieved', ''), st),
                         note='Open data (OpenStreetMap and Open Charge Map), not checked one by one.'),
        'prices': {'checked': C.get('checked', ''), 'networks': nets},
        'home': {'valid_from': (C.get('electricity') or {}).get('valid_from', ''),   # shown while prices of the next year are announced
                 'default': K['tariff'], 'checked': (C.get('electricity') or {}).get('checked', '') or C.get('checked', ''),
                 'tariffs': [{'id': t['id'], 'name': t['name'], 'per_kwh': t['allin']} for t in P['tariffs']],
                 'note': 'Price per kWh with every fee and VAT, as on the page about charging at home.'},
        'public': {'default': 'default', 'checked': C.get('checked', ''),
                   'options': [{'id': 'default', 'label': 'Public charging, the calculator\'s default', 'per_kwh': K['pub'],
                                'note': K.get('pub_hint', '')}]
                              + [{'id': f'o{i + 1}', 'label': name, 'per_kwh': v, 'note': ''} for i, (name, v) in enumerate(K.get('chips', []))]},
        'calc': {'kwh100': K['kwh100'], 'loss': K['loss']},
        'fuel': {'petrol': F['petrol'], 'diesel': F['diesel'], 'date': F.get('date', ''),
                 'l100_petrol': K['l100_petrol'], 'l100_diesel': K['l100_diesel']},
        'towns': [[t['name'], t['slug'], t['lat'], t['lon'], [a for a in t.get('aliases', []) if a != t['name']]] for t in towns],
    }


def build(dist, site, calc, price_summary, price_date, operators, town_cfg, town_xy, all_in, built):
    """Writes the files and returns {cc: number of stations}."""
    countries = {'RS': serbia(dist, site, calc, price_summary, price_date, operators, town_cfg, town_xy, all_in)}
    for cc in RG:
        countries[cc.upper()] = neighbour(dist, cc)
    for cc, c in countries.items():   # what the worker relies on
        assert c['stations']['n'] > 0 and len(c['stations']['bbox']) == 4, f'mcp_data: {cc} has no stations'
        assert c['home']['default'] in {t['id'] for t in c['home']['tariffs']}, f'mcp_data: {cc} default home tariff'
        assert c['public']['default'] in {o['id'] for o in c['public']['options']}, f'mcp_data: {cc} default public price'
        assert all(isinstance(t['per_kwh'], (int, float)) and t['per_kwh'] > 0 for t in c['home']['tariffs']), f'mcp_data: {cc} home prices'
        assert c['prices']['networks'], f'mcp_data: {cc} has no networks'
    (dist / 'assets' / 'map' / 'mcp.json').write_text(
        json.dumps({'v': 1, 'built': built, 'countries': countries}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return {cc: c['stations']['n'] for cc, c in countries.items()}


if __name__ == '__main__':
    f = ROOT / 'dist' / 'assets' / 'map' / 'mcp.json'
    if not f.exists():
        sys.exit('build first (python3 build.py)')
    m = json.load(open(f, encoding='utf-8'))
    for cc, c in m['countries'].items():
        print(f"{cc} {c['name']}: {c['stations']['n']} stations ({c['stations']['retrieved']}), {len(c['prices']['networks'])} networks "
              f"(checked {c['prices']['checked']}), {len(c['home']['tariffs'])} home tariffs (default {c['home']['default']}), "
              f"public {next(o['per_kwh'] for o in c['public']['options'] if o['id'] == c['public']['default'])} {c['cur']}/kWh, "
              f"{len(c['towns'])} towns")
