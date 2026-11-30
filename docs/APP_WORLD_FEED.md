# World feed for the BlokVolt apps — contract `blokvolt.app.world/1`

One app (iOS and Android, `rs.blokvolt.app`) serves Serbia and the world. Serbia keeps its own full feed
(`https://www.blokvolt.rs/app/v1/manifest.json`, schema `blokvolt.app/1`, RUNBOOK 3.22). Everything about the rest of
the world comes from this feed, built with blokvolt.com by `scripts/world_app_feed.py` (RUNBOOK 3.52):

    https://blokvolt.com/app/v1/manifest.json

The apps never parse HTML. Numbers in the feed are the numbers of the pages of the same build; a number that is not in
the data is not in the feed (no estimates, no defaults). No firm of the register is named here; Serbia's "Izdvojeno"
lives only in the Serbian feed.

## 1. How a client loads and updates

1. Read `manifest.json` (GitHub Pages: 10-minute cache; ask at most once per start and once per hour in use).
2. Every other file is listed in `manifest.files` as `{path, sha256, bytes}`; `path` ends with `?v=<first 10 hex of
   sha256>`. A file whose `sha256` is already stored is not downloaded again. Verify `sha256` after a download; on a
   mismatch keep the stored copy.
3. Load on demand: `countries`, the user's language (`names.<lang>`, `strings.<lang>`), `prices`, `pay`, `routes`,
   `sources`, `mask_rs` at start (≈ 250 KB together); `country.<CC>` when the country is opened (keep the last ones for
   offline). English is the fallback language: load `names.en` and `strings.en` too when the language is not English.
4. `schema` other than `blokvolt.app.world/1`, or `minApp` above the running version → keep the stored data and show
   the "update the app" state. New optional fields do not change the schema; a removed or renamed field or file is
   `/app/v2/`.
5. `manifest.generated` is the only clock time in the feed. Data files are byte-identical while the data are the same.
6. No network and nothing stored → the screens that need the feed show the offline state; the map needs a network.

## 2. manifest.json

| Field | Meaning |
|---|---|
| `schema`, `generated`, `site` | `blokvolt.app.world/1`, UTC time of the build, `https://blokvolt.com` |
| `layer_date` | date of the map data the numbers were counted from (`YYYY-MM-DD`) |
| `public` | `false` while the world layer is not released (dev builds) |
| `langs` | languages of this feed, English first; `languages[]` — the registry: `code, label, html, hreflang, intl, dec, thou, pct, dir, script, date, months, plural`, `production` (live on the site), `feed` (has files here) |
| `minApp` | `{ios, android}` lowest app version that reads this feed |
| `flags` | switches read on every start: `prices`, `pay`, `routes`, `reports` (the "report an error" form), `checkins` (drivers' marks) |
| `map` | see §3 |
| `fx` | `{base: "EUR", date, source, rates: {CUR: units per 1 EUR}}` — ECB reference rates of one day; display only |
| `regions` | `order` (6 regions), `countries` `{region: [CC]}`, `tz` (time zone → region, regular expressions) |
| `profiles` | `default: {kind: "world"}`; `RS: {kind: "full", manifest, languages, currency, mask, bbox}` — see §4 |
| `guides` | `{CC: URL}` — web guides of the Balkan countries on blokvolt.com (open in the browser) |
| `counts` | sizes for a quick look |
| `files` | `countries, prices, pay, routes, sources, mask_rs` → `{path, sha256, bytes}`; `country.<CC>`, `names.<lang>`, `strings.<lang>` → the same per key |
| `links` | see §8 |

## 3. The map (`manifest.map`)

The apps draw the same data as https://blokvolt.com/map/ with MapLibre Native.

- `data_base` (R2, `https://tiles.blokvolt.rs/world/`). `latest` → `{"manifest": "<file>"}` → the data manifest
  `manifest-YYYY-MM-DD.json`: `tiles` (one PMTiles file, read with `pmtiles://` and HTTP Range), `cards_base`,
  `cards_split`, `networks[]`, `networks_slug[]`, `power_classes[]`, `access_classes[]`, `source_bits`, `sources{}`,
  `counts`, `bbox`, `redirects` (old place id → kept id), `attribution`, `regional_maps`. A relative address is
  relative to `data_base`.
- Vector layer `tiles.layer` = `sites`. Attributes: `i` place id · `p` power class id (0 unknown, 1 AC up to 7 kW,
  2 AC 11–22, 3 DC under 50, 4 DC 50–149, 5 150 kW and more, 6 AC of unknown power, 7 DC of unknown power) · `o`
  index into `networks[]` (0 = no network) · `c` confidence 0–100 · `a` access (0 public, 1 restricted, 2 unknown) ·
  `s` source bits (1 registry, 2 community, 4 networks, 8 blokvolt).
- No clusters (`clusters: false`): zoomed out, the tiles already carry fewer points; filters are style expressions
  over the attributes and never load data. Power labels from zoom `label_zoom`.
- A tap loads one card file: `cards_base + <prefix>.json`, prefix = geohash of the point, 3 characters, or 4–5 when
  the shorter prefix is in `cards_split`. The point is snapped to the tile grid, so when the id is not in the file,
  try the 8 neighbouring 5-character cells. A card: `n` name, `net`, `kw`, `dc`, `p`, `conn [[type, count, kW]]`,
  `pts`, `acc`, `cc`, `city` (GeoNames id), `src [{k, u}]` (source ids of `sources`, link), `lc` last confirmed
  (`YYYY-MM`), `conf`, `osm`, `more`.
- Base map: `style` (light), `style_dark`, `default_theme`; in the dark theme apply `dark_paint` (`{layer id:
  {paint property: value}}`) to the style. OpenFreeMap needs no key; its attribution and © OpenStreetMap stay visible.
- `reports_api` (POST, the form "report an error") and `checkins_api` — the same addresses and bodies as the site
  (RUNBOOK 3.41 and 3.44). `null` → hide the control.
- Attribution: `sources.json` → `attribution` in the map's info sheet, the sources of the open card (`src[].k` →
  `sources.map[k]`: name, licence, link) in the card.

## 4. Profiles and the mask of the Serbian layer

`profiles.RS.kind = "full"`: for Serbia the app has the checked layer of blokvolt.rs (prices, verification, services,
cars, guides, news) in `languages` and `currency`. The tiles carry no country code, and the world layer also has
places in Serbia, so:

- `files.mask_rs` (GeoJSON, one polygon, `bbox` in `profiles.RS.bbox`) is the territory where the Serbian layer is
  shown. **While the Serbian layer is active (the app holds the Serbian feed), a world point inside the mask is not
  drawn and cannot be selected.** Test: bbox first, then point-in-polygon (even-odd). With MapLibre: a `within`
  filter on the world layer, or filtering of tapped features.
- Without the Serbian feed (first start without a network) the world points inside the mask are shown as anywhere.
- The mask is never drawn and is not a statement on borders. Source: Natural Earth 1:10m (public domain), simplified.
- A language outside `profiles.RS.languages` shows the Serbian sections in English (`strings.app.profile_rs_langs`).

## 5. Data files (language-neutral)

**countries.json** — `layer_date`, `world {places, countries, public, dc50, hpc, networks, country_pages, city_pages,
network_pages}`, `items[]`, one per country of the map:

- always: `cc`, `region`, `page` (has a country page and a country file), `places` (every charging place on the map);
- without a page: `public` when known. Nothing else is known — show the number and the map;
- with a page: `continent`, `bbox [w, s, e, n]`, `center [lat, lon]`, `zoom`, `public`, `ac`, `dc`, `dc50` (DC 50 kW
  and more), `hpc` (150 kW and more) — public places; `networks`, `cities` (city pages), `connectors [[type, places]]`,
  `langs` (languages of its page), `has_prices`, `has_pay`; optional `currency`, `prices {ac, dc, hpc: {eur, method
  "w" weighted | "m" median, n networks, cover}}` (EUR per kWh with VAT, ad hoc), `home {eur, src, period}` (household
  electricity), `dc_to_home`, `official {n, unit points | points_semi | stations, source, date, url}`.

**country/<CC>.json** — `cities[] {gid, name (English base name), slug, lat, lon, n, pop}` (every city with a page,
largest first), `networks[] {key, name, slug, n, page}`, `power {class id: places}`, `sources [[id, places]]`,
`tariffs[]` (when the country is in the price layer; `tariffs_updated`): `id, network, slug, plan adhoc |
subscription, unit kWh | min | session, currency, ac, dc, hpc` (local currency), `ac_eur, dc_eur, hpc_eur`,
`session_fee, idle_fee` (text of the price list), `sub_month`, `vat`, `valid_from`, `price_date`, `checked`, `source`,
`source_kind operator | news`, `hpc_150`, `dc_is_hpc_col` (the `dc` column is below 50 kW; the 50 kW+ price is in
`hpc`), `stale` (older than a year), `index` (counts in the index), `out` (why not), `notes_en` (English only);
`pay {apps [id], toll {system, url, operator, checked}, networks [{key, dc50}]}`.

**prices.json** — `updated`, `month`, `fx_date`, `home_period`, `unit`, `europe {ac, dc, hpc}` and `europe_n`,
`countries[] {cc, indexed, networks_priced, networks_checked, prices, home, dc_to_home, cost_100km}` (`cost_100km`:
rows = `cars[]`, columns = `profiles[]`, EUR), `cars[] {name, kwh_100km}`, `profiles[] {key, home, ac, dc}` (shares;
the label is `strings.prices[key]`), `history[] {month, europe, europe_n, countries}`, `rules`.

**pay.json** — `afir {url, url_consolidated, checked, points [{i, para}]}`, `apps[] {i, id, name, maker, url, url2,
checked, list_complete, countries}`, `tolls {CC: {system, url, operator, checked}}`, `countries` (with a pay page).
Texts: `strings.pay_data` — `afir.points[i]`, `apps[i].note`, `tolls.CC.note`; toll systems: `strings.pay["sys_" +
system]`.

**routes.json** — `layer_date`, `rule`, `routes[] {id, waypoints [[name, lat, lon]], km, km_straight, n_fast, n_hpc,
gaps [[from km, to km]], countries [{cc, n, hpc, nets}], stops [{pid, km, off_km, lat, lon, cls, kw, net, name, cc,
pts}]}`. Names: `names.routes[id] {title, waypoints[], stops[]}`.

**sources.json** — `attribution` (one line), `map {id: {name, licence, licence_url, attribution, url}}`, `kinds`,
`prices` (tariffs, home electricity, exchange rates), `mask_rs`, `open_data` (ODbL, the download page).

## 6. Files per language

**names/<lang>.json** — `countries {CC: {name, in ("in Germany"), slug (when the country page exists in the
language)}}`, `regions {id: name}`, `cities {gid: name}` and `networks {key: name}` **only where the name differs from
the English base name** of the country files, `routes`.

**strings/<lang>.json** — parts `map`, `pages`, `prices`, `pay`, `home` are the strings of the site (same keys, same
texts; `{name}` placeholders; plural keys `pl_*` are `"one|few|many"` for en/sr/ru and `{CLDR category: text}` for
the other languages; two keys hold a link in HTML: `map.ch_ft_data`, `pages.ft_data`), `pay_data` (§5), `app` — the
strings only the apps have (`content/world/strings_app.json`: en, sr, ru; another language gets English until
`content/world/i18n/<code>/strings_app.json` exists — then `app_english` is `true`).

Numbers and dates are formatted by the client from `languages[]` (`dec`, `thou`, `pct`, `date`, `months`).
Currency: prices are in EUR; the local price of a tariff row is in the row; other conversions use `fx.rates`, for
display only, with the date of the rates.

## 7. Size

Budget of `app/` — **6 MB for all languages** (production of blokvolt.com has a size limit); the build stops above
it. On the data of 12.11.2026 with 14 languages: 1.8 MB, 88 files; the manifest 34 KB, a start ≈ 250 KB, the largest
country file (US) 172 KB.

## 8. Links (`manifest.links`)

Per language: `home, map, hub, gnet, prices, pay, routes, sources, methodology, shell_about, about_data, download`
(paths) and `net` (a path segment). `patterns` builds and parses addresses: `country`, `city`, `network`,
`prices_country`, `pay_country`, `route`, `place` (`?id=<pid>`), `map_country`, `map_city`, `map_network`;
`{country}` = `names.<lang>.countries[CC].slug`, `{city}` and `{network}` = the slugs of the country file. A language
without a page of a country has no slug for it: share the English address.

`app_sections` are the sections that open in the app. `/.well-known/apple-app-site-association` (appID
`6GRVKGPT2V.rs.blokvolt.app`) lists exactly those paths for every built language; `/.well-known/assetlinks.json` is
the certificate list of `rs.blokvolt.app` (the same file as on blokvolt.rs). Widgets (`/embed/…`), assets and the
feed stay in the browser. An address the app cannot place opens in the browser.

## 9. Preview

A push to a task branch `g<N>-…` builds a dev preview of blokvolt.com with the real world data (RUNBOOK "Dev previews",
`.github/workflows/preview.yml`): noindex, never production. The feed of the branch `g11-app-world-feed`:

    https://g11-app-world-feed.blokvolt-com.pages.dev/app/v1/manifest.json

A preview differs from production in three things the apps must not rely on: it is built for the languages of
`langs_enabled_preview` (30, the missing translations are English marked `[EN] `), `site` and the absolute links still
name `https://blokvolt.com`, and the check-ins API answers in demo mode. The paths in `files` are relative to the host
the manifest came from, so an app pointed at the preview host (a debug setting) reads the whole feed from it. The map
data are the same in both (`map.data_base`, R2).
