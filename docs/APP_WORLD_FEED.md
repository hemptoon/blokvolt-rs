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
   `sources`, `mask_rs` at start (≈ 270 KB in English, ≈ 320 KB with another Latin language and its English fallback,
   ≈ 490 KB in Russian, whose city names are all different; the mask is 123 KB of it and changes very rarely); `country.<CC>` when the country is opened (keep the last ones for
   offline). English is the fallback language: load `names.en` and `strings.en` too when the language is not English.
4. `schema` other than `blokvolt.app.world/1`, or `minApp` above the running version → keep the stored data and show
   the "update the app" state. New optional fields do not change the schema; a removed or renamed field or file is
   `/app/v2/`.
5. No file carries a clock time. `manifest.build` (12 hex characters) names the content of the whole feed: the same
   `build` → nothing changed; two builds on the same data give the same bytes, the manifest included.
6. No network and nothing stored → the screens that need the feed show the offline state; the map needs a network.
7. The manifest answers 404 or is not JSON → keep the stored data and try again later. (A fault of the feed never
   stops the publication of the site: production then goes out without `/app/v1/` until the next good build.)

**Two rules for every file.** A value that is not known **has no key** — there is no `null` in the feed (lists keep
their length: `cost_100km` and `names.routes[].stops` are described where they stand). Numbers are **as in the
data, not rounded**: round once, when you show them — prices to 2 decimals (3 below 0.10), as the site does.
Coordinates are always named (`lat`, `lon`) or, in the two arrays, `center = [lat, lon]` and `bbox = [west, south,
east, north]`.

## 2. manifest.json

| Field | Meaning |
|---|---|
| `schema`, `build`, `site` | `blokvolt.app.world/1`; the hash of the manifest's content (file hashes and every field) — changes exactly when the feed changes; `https://blokvolt.com` |
| `layer_date` | date of the map data the numbers were counted from (`YYYY-MM-DD`) |
| `public` | `false` while the world layer is not released (dev builds) |
| `langs` | languages of this feed, English first; `languages[]` — the registry (the languages of the feed first, in the same order): `code, label, html, hreflang, intl, dec, thou, pct, dir, script, date, months, plural`, `production` (live on the site), `feed` (has files here) |
| `minApp` | `{ios, android}` lowest app version that reads this feed |
| `flags` | facts about this feed and the site, not switches of the app: `prices`, `pay`, `routes` (the files are here), `reports` and `checkins` (the site has these addresses). The server turns on no tab and no function. Build 2.1 does not read `checkins`: drivers' marks are not in the app until release W2 |
| `map` | see §3 |
| `fx` | `{base: "EUR", date, source, rates: {CUR: units per 1 EUR}}` — ECB reference rates of one day; display only |
| `regions` | `order` (6 regions), `countries` `{region: [CC]}`, `tz` (time zone → region, regular expressions) |
| `profiles` | `default: {kind: "world"}`; `RS: {kind: "full", manifest, languages, currency, mask, bbox}` — see §4 |
| `guides` | `{CC: URL}` — web guides of the Balkan countries on blokvolt.com (open in the browser) |
| `counts` | sizes for a quick look |
| `files` | `countries, prices, pay, routes, sources, mask_rs, card_prices` → `{path, sha256, bytes}`; `country.<CC>`, `names.<lang>`, `strings.<lang>` → the same per key |
| `route` | where the apps ask for driving routes (navigation on their own map, since 14.12.2026): `{url, provider, terms, coverage, min_interval_s, max_km, langs}` — a Valhalla-compatible server (`POST {url}/route`, `format: "osrm"`), today the public server of FOSSGIS e.V. under its terms of use (one request per second at most, a User-Agent that names the app, OpenStreetMap attribution with the fixthemap link). `coverage` is `"world"` or frames `[west, south, east, north]`; `langs` — locales the server writes instructions in. From `content/world/config.json` `app_route`; **no key → no navigation in the apps** (routes open in another app). Data only, no secrets |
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
- **Price line of a card** — `files.card_prices` (the file the map of the site reads, `/assets/world/prices-<hash>.json`,
  listed here, not copied): `date`, `fx`, `rates`, `nets {"<CC>|<network>": {n, ac, dc, hpc, cur, l, d, old, u}}`. The
  key is the card's `cc` + `|` + the card's `net` (or `networks[o]` of the point). `ac / dc / hpc` — EUR per kWh with
  VAT, ad hoc; `l` — the same three in the local currency `cur` (`null` for EUR); `d` — the date of the price; `old` —
  older than 12 months; `u {lang: path}` — the network's tariff page. **It is the list price of the network in that
  country, not the price of this station.** Shown as on the site: label `map.c_price`, the values `AC … · DC … · HPC …`
  with `map.c_price_kwh`, under it `map.c_price_note` with the date, `map.c_price_old` when `old`, the link
  `map.c_price_more`. No line when the card has no network, the key is not in `nets`, or all three values are `null`
  (per minute and subscription tariffs are not in this file — they are in `country/<CC>.json` → `tariffs`).
- Access of a card (`acc`): `map.acc_<value>`. One value has no string on the site yet — `restricted_reported` (after
  an accepted report "not public"): `app.acc_restricted_reported`. An unknown value → `map.acc_unknown`, never the code.
- Base map: `style` (light), `style_dark`, `default_theme`; in the dark theme apply `dark_paint` (`{layer id:
  {paint property: value}}`) to the style. OpenFreeMap needs no key; its attribution and © OpenStreetMap stay visible.
- `view {lat, lon, zoom}` — the first view of the world map (MapLibre itself wants `[lon, lat]`).
- `reports_api` (POST, the form "report an error") and `checkins_api` — the same addresses and bodies as the site
  (RUNBOOK 3.41 and 3.44). No key → no control. Send the language of the interface in `lang`; when the answer is
  the error `lang` (the API knew only `sr`, `en`, `ru` until the site's fix of December 2026), send `en`.
- Attribution: `sources.json` → `attribution` in the map's info sheet, the sources of the open card (`src[].k` →
  `sources.map[k]`: name, licence, link) in the card.

## 4. Profiles («Zemlja») and the mask of the Serbian layer

The app has one setting, «Zemlja» (Country): a country or «Ceo svet» (Whole world). It decides the prices, the
payment pages and the content; the map always covers the whole world. The app suggests a country from the phone's
region, the operator's network or the time zone (`regions.tz`); it does not use the location for that.

There are two kinds of profile, and **both are built into the app** — the feed carries data only and never turns on
a tab or a function (App Review 2.3.1):

- `world` — «Mapa · Cene · Putovanje · Više». Countries, "how to pay" and the routes are sections inside «Putovanje».
  It is the profile of «Ceo svet» and of every country without an entry of its own in `profiles`.
- `full` — «Mapa · Cene · Auta · Vodiči · Više»: a country with a feed of its own.

`profiles` says only which country is of which kind and where its data are: `default: {kind: "world"}`,
`RS: {kind: "full", manifest, languages, currency, mask, bbox}` — the feed of blokvolt.rs (checked chargers with
prices, services, cars, guides, news). Build 2.1 knows `full` for RS only: `kind: "full"` of any other country is
read as `world`. A tab is shown only when the app has content for it.

In `countries.json` the item of such a country has `profile` (`"profile": "RS"`): «Srbija» in the world directory
opens the card of the full profile with the numbers of the Serbian feed, not a world country screen, and its `places`
(the open-data count of the world layer) is not shown next to the checked numbers.

The tiles carry no country code, and the world layer also has places in Serbia, so:

- `files.mask_rs` (GeoJSON, one polygon, `bbox` in `profiles.RS.bbox`) is the territory where the Serbian layer is
  shown. **While the Serbian layer is active (the app holds the Serbian feed), a world point inside the mask is not
  drawn and cannot be selected.** Test: bbox first, then point-in-polygon (even-odd). With MapLibre: a `within`
  filter on the world layer, or filtering of tapped features.
- Without the Serbian feed (first start without a network) the world points inside the mask are shown as anywhere.
- The mask is never drawn and is not a statement on borders. Source: the boundary of Serbia in OpenStreetMap through
  geoBoundaries (gbOpen SRB-ADM0), ODbL 1.0, © OpenStreetMap contributors (`properties` of the file and
  `sources.json → mask_rs`; the line goes into the app's list of sources). One outer ring of about 6,200 points,
  simplified to about 22 m; inner rings are left out. **Do not simplify it on the client:** border towns lie hundreds
  of metres from the line, and a coarse outline hides the chargers of the neighbours' towns (Drobeta-Turnu Severin,
  Tovarnik) or shows the world layer in Serbian ones (Mali Zvornik).
- A language outside `profiles.RS.languages` shows the Serbian sections in English (`strings.app.country_full_langs`).

## 5. Data files (language-neutral)

**countries.json** — `layer_date`, `world {places, countries, public, dc50, hpc, networks, country_pages, city_pages,
network_pages}`, `items[]`, one per country of the map:

- always: `cc`, `region`, `page` (has a country page and a country file), `places` (every charging place on the map);
  `profile` when the country has a profile of its own (§4);
- without a page: `public` when known. Nothing else is known — show the number and the map;
- with a page: `continent`, `bbox [w, s, e, n]`, `center [lat, lon]`, `zoom`, `public`, `ac`, `dc`, `dc50` (DC 50 kW
  and more), `hpc` (150 kW and more) — public places; `networks`, `cities` (city pages), `connectors [{type, n}]`,
  `langs` (languages of its page), `has_prices`, `has_pay`; optional `currency`, `prices {ac, dc, hpc: {eur, method
  "w" weighted | "m" median, n networks, cover}}` (EUR per kWh with VAT, ad hoc), `home {eur, src, period}` (household
  electricity), `dc_to_home`, `official {n, unit points | points_semi | stations, source, date, url}`.

**country/<CC>.json** — `cities[] {gid, name (English base name), slug, lat, lon, n, pop}` (every city with a page,
largest first), `networks[] {key, name, slug, n, page}` (the largest networks and every network with a page — fewer than
`items[].networks`, the count of all networks of the country), `power {"0"…"7": places}` (keys are the class ids as text), `sources [{id, n}]`,
`tariffs[]` (when the country is in the price layer; `tariffs_updated`): `id, network, slug, plan adhoc |
subscription, unit kWh | min | session, currency, ac, dc, hpc` (local currency), `ac_eur, dc_eur, hpc_eur`,
`session_fee, idle_fee` (text of the price list), `sub_month`, `vat`, `valid_from`, `price_date`, `checked`, `source`,
`source_kind operator | news | none` (`none`: the network was checked and publishes no price — a row without numbers), `hpc_150`, `dc_is_hpc_col` (the `dc` column is below 50 kW; the 50 kW+ price is in
`hpc`), `stale` (older than a year), `index` (counts in the index), `out` (why not), `notes_en` (English only);
`pay {apps [id], toll {system, url, operator, checked}, networks [{key, dc50}]}`.

**prices.json** — `updated`, `month`, `fx_date`, `home_period`, `unit {currency, per, vat, plan}`, `europe {ac, dc, hpc}` and `europe_n`,
`countries[] {cc, indexed, networks_priced, networks_checked, prices, home, dc_to_home, cost_100km}` (`cost_100km`:
rows = `cars[]`, columns = `profiles[]`, EUR; the one place with `null` — a cell that cannot be computed), `cars[] {name, kwh_100km}`, `profiles[] {key, home, ac, dc}` (shares;
the label is `strings.prices[key]`), `history[] {month, europe, europe_n, countries}`, `rules`.

**pay.json** — `afir {url, url_consolidated, checked, points [{i, para}]}`, `apps[] {i, id, name, maker, url, url2,
checked, list_complete, countries}`, `tolls {CC: {system, url, operator, checked}}`, `countries` (with a pay page).
Texts: `strings.pay_data` — `afir.points[i]`, `apps[i].note`, `tolls.CC.note`; toll systems: `strings.pay["sys_" +
system]`.

**routes.json** — `layer_date`, `rule`, `routes[] {id, waypoints [{name, lat, lon}], km, km_straight, n_fast, n_hpc,
gaps [{from_km, to_km}], countries [{cc, n, hpc, nets [{name, n}]}], stops [{pid, km, off_km, lat, lon, cls, kw, net,
name, cc, pts}]}`. Names: `names.routes[id] {title, waypoints[], stops[]}` — lists as long as the lists of the route;
a stop without a town has `""`.

**sources.json** — `attribution` (one line), `map {id: {name, licence, licence_url, attribution, url}}`, `kinds`,
`prices` (tariffs, home electricity, exchange rates), `mask_rs {source, licence, attribution}`, `open_data` (ODbL,
the download page).

## 6. Files per language

**names/<lang>.json** — `countries {CC: {name, in ("in Germany"), slug (when the country page exists in the
language)}}`, `regions {id: name}`, `cities {gid: name}` and `networks {key: name}` **only where the name differs from
the English base name** of the country files, `routes`.

**strings/<lang>.json** — parts `map`, `pages`, `prices`, `pay`, `home` are the strings of the site (same keys, same
texts; `{name}` placeholders; plural keys `pl_*` are `"one|few|many"` for en/sr/ru and `{CLDR category: text}` for
the other languages; two keys hold a link in HTML: `map.ch_ft_data`, `pages.ft_data`), `pay_data` (§5), `app` — the
strings only the apps have (`content/world/strings_app.json`: en, sr, ru). Another language gets the English text and
`app_english: true` until `content/world/i18n/<code>/strings_app.json` exists. `app` is the one source of the new
shell strings for iOS and Android: the tab «Putovanje» (`tab_travel`), the setting «Zemlja» (`country_title`,
`country_world`, `country_full_note`, `country_world_note`, `country_set` …), the first start (`onb_*`), the trip
banner (`travel_*`), currency, `layer_date`, errors. Strings the apps already have (the other tabs,
language, theme, share) are not repeated here.

A label the site already has is taken from the site parts, never written again: cities `pages.h_cities`, networks
`pages.h_nets`, charging places `pages.st_places`, public `pages.st_public`, fast `pages.st_dc50_pub`, 150 kW+
`pages.st_hpc_pub`, sources `pages.h_sources`, charging prices `prices.kick_country`, no prices `prices.no_prices`,
home electricity `prices.lg_home`, old price `map.c_price_old`, how to pay `pay.nav_pay`, stops `pay.h_stops`, gaps
`pay.th_gaps`, access classes `map.acc_*`, report types `map.r_*`, check-ins `map.ci_*`.

Numbers and dates are formatted by the client from `languages[]` (`dec`, `thou`, `pct`, `date`, `months`).
Currency: prices are in EUR; the local price of a tariff row is in the row; other conversions use `fx.rates`, for
display only, with the date of the rates.

## 7. Size

Budget of `app/` — **6 MB for all languages** (production of blokvolt.com has a size limit); the build stops above
it. `card_prices` (≈ 67 KB) is a file of the site and is not counted. On the data of 12.11.2026 with 14 languages: 1.9 MB, 88 files; the manifest 34 KB, the largest start file `names/ru.json` 171 KB, the largest
country file (US) 172 KB.

## 8. Links (`manifest.links`)

Per language: `home, map, hub, gnet, prices, pay, routes, sources, methodology, shell_about, about_data, download,
terms` (paths; `terms` — the terms of use of the world site, the English page where the language has none; the privacy
policy is not here — the app has its address from blokvolt.rs) and `net` (a path segment). `patterns` builds and parses addresses: `country`, `city`, `network`,
`prices_country`, `prices_network`, `pay_country`, `route`, `place` (`?id=<pid>`), `map_country`, `map_city`,
`map_network`; `{country}` = `names.<lang>.countries[CC].slug`, `{city}` and `{network}` = the slugs of the country
file, `{tariff}` = `tariffs[].slug`. A language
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

## 10. After the merge (production of blokvolt.com)

blokvolt.com is published by the workflow `deploy.yml` of the repository `hemptoon/blokvolt-com` (hourly, from `main` of
blokvolt-rs). Two things there decide what is live:

- **The feed** goes into the Pages artifact with the rest of the world layer and is kept out of that repository's own
  commits (`scripts/world_i18n.py world-paths` prints `--exclude=/app/`). Nothing to change there: after the first
  build `https://blokvolt.com/app/v1/manifest.json` answers 200.
- **`.well-known`** — the artifact is made by `actions/upload-pages-artifact` (v5.0.0), which leaves hidden files and
  folders out unless told otherwise, so `/.well-known/` is **not** served until that step gets one line (to check
  against the action's README; the owner's change in that repository):

      - uses: actions/upload-pages-artifact@…  # v5.0.0
        with:
          path: ${{ runner.temp }}/artifact
          include-hidden-files: true

  Until then the links of blokvolt.com do not open in the app; the feed works.

Check after the first production build and again after that line:

    curl -sI https://blokvolt.com/app/v1/manifest.json                         # 200
    curl -sI https://blokvolt.com/.well-known/apple-app-site-association      # 200, no redirect
    curl -sI https://blokvolt.com/.well-known/assetlinks.json                 # 200, application/json
    curl -sI https://www.blokvolt.rs/.well-known/apple-app-site-association   # 200, application/json
    curl -s  https://app-site-association.cdn-apple.com/a/v1/blokvolt.com     # Apple's copy (about a day later)

The app's entitlements name `applinks:blokvolt.com` and `applinks:www.blokvolt.rs` — the hosts that answer without a
redirect.
