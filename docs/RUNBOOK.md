# BlokVolt — maintenance runbook

How www.blokvolt.rs is kept current: what to check, where each fact lives, how to build, deploy and
commit. Written for the people and the scheduled Claude sessions that run the monthly updates.
Everything below uses only the owner's already signed-in browser; no API tokens or passwords are ever
needed or handled.

## 0. Editorial rules (short version of /metodologija/)

- Publish only public, verifiable facts, each with a source URL and a date. Copy prices literally;
  our own conversions go in parentheses (PDV 20 %, 117,2 RSD/€). If something cannot be verified,
  leave the old value, keep its old date, and mention it in the report — never guess.
- Same columns and the same rules for every firm and network, including Evolako (marked "Izdvojeno";
  who runs the site is said on /o-sajtu/; on /mapa/ a line under the title and the map credits say „Mapu održava tim
  Evolako“ — owner's decisions 06.10 and 24.10.2026, nowhere else). No ratings, rankings, affiliate links or paid placements.
  Logos only identify a company: taken from its own website, shown as-is, removed on request (note in
  /metodologija/). Missing information is written as "Ne pominje se", never as "ne".
  Order of firms (owner's decision, 06.10.2026): the "Izdvojeno" firm is listed first in every firm list
  (register, type hubs, cities, similar firms, price page); groups A and B are shown as one section, sorted A–Z;
  the price page sorts by price (`list_key`, `SECTIONS`, `grouped` in build.py). /firme/ ("Kako se čita
  spisak"), /metodologija/, /o-sajtu/ and /pomoc/ko-stoji-iza-blokvolta/ say exactly this — change them together.
  The old label "naša ponuda" and the site-wide Evolako mentions are retired (owner's decision, 23.09.2026):
  some scheduled-task prompts still quote «naša ponuda» — follow this runbook, never bring the label back.
- Short texts: one idea per sentence, details and footnotes in `<details>` or on the source/method pages,
  no filler. `docs/CONTENT_STYLE.md` has the rules and examples.
- App screenshots and receipts: use only the price, tariff, station name, power, kWh, amount, duration
  and date. Never publish account names, e-mails, phone numbers, card digits, fiscal/receipt numbers,
  car plates or anything that shows where the owner was at what time (use the month, not the exact
  timestamp, for receipts).
- Team names may be published since 28.10.2026 (owner's decision: the earlier "no names" rule was only for the early
  stage) — use them where a real contact person helps (press letters, media kit). Site copy itself stays impersonal
  ("vi", no "mi"/"redakcija"); the Android signing certificate keeps "CN=BlokVolt, O=BlokVolt, C=RS".
- Site copy is Serbian (Latin script), calm and factual.
- Every public change gets a line in `content/podaci/izmene.md` (newest date section on top). The home
  page shows the three newest items of /vesti/ (3.15); `news` in `content/data/site.json` is only an old archive of site changes.
- Do not delete files (the GitHub web upload cannot delete anyway). Do not touch other sites or projects.

## 1. Setup in a fresh container

```bash
git clone https://github.com/hemptoon/blokvolt-rs && cd blokvolt-rs
pip install --break-system-packages -q jinja2 markdown beautifulsoup4 pillow playwright   # playwright only for scripts/qa
bash scripts/fetch_fonts.sh >/dev/null      # fonts are not in git
python3 scripts/due.py --ahead 15            # what is overdue / due before the next run
```

The repo is public, so cloning needs no login. Pushing from the container is not possible (no
credentials) — commits go through the owner's browser (section 6).

## 2. Where each fact lives

| Topic | File(s) | Notes |
|---|---|---|
| Last content update date | `content/data/site.json` → `updated` | Set to today (DD.MM.YYYY) on every deploy that changes content. Footer, home, sitemap `lastmod`. |
| Firm register revision date | `content/data/site.json` → `firms_checked` | Only after a full revision of all published firms. Price table, /firme/, city pages. |
| Home stats | `content/data/site.json` → `home_stats` | The first two mirror /podaci/statistika-ev-srbija/; the third (`"b": "auto:putevi"`) is filled in by `build.py` from `content/mapa/putevi-srbije.json`. |
| Fuel prices (calculator, map, apps, /podaci/cena-goriva-i-struje/) | `content/data/gorivo.json` → `weeks` | Since 29.10.2026 the only place of the fuel prices: one entry per weekly decision, newest first — `from` (the Friday the prices apply from), `to`, `dizel` (evrodizel), `benzin` (BMB 95), `source`, `url`. `scripts/gorivo.py` gives the newest week to the calculator, „Moj auto“ and the apps' `data.json` (the old `fuel` shape) and makes the page at build time. 3.1, 3.36. |
| EPS tariffs, fees, taxes | `content/data/kalkulator.json` → `eps`, `checked` | Zones VT/NT without taxes, `oie`, `ee`, `akciza`, `pdv`, `snaga_rsd_kw`, `sources` (+date). |
| Public charging price for the calculator | `content/data/kalkulator.json` → `public`, `public_checked`, `public_basis`, `public_range` | `dc` = average RSD/kWh of recent DC receipts; `ac` = Charge&GO AC 22 kW per-minute price × 60 ÷ 11 kW; `public_range` = min–max RSD/kWh of the DC receipts. |
| Public charging price index | `content/javno/indeks-cena.json` | `updated`, `next_check` (a month name is fine), `rows` (schema below). |
| Price index archive | `content/javno/indeks-arhiva/YYYY-MM.json` | Written by `scripts/snapshot_index.py` (step 6 of 3.3), never edited by hand. One file per month = the last state of the index in that month. From the second month on the build adds `/javno-punjenje/cene/` (last three months side by side, changes first) and a frozen page per past month. |
| Charging networks | `content/operateri/<slug>.json` | Edit these JSON files directly. `scripts/add_operators.py` is a historical import — never re-run it. `prices` is the full dated history shown on the network page; `verified` = last check. |
| Free chargers | `content/javno/besplatni-punjaci.md`, `content/operateri/putevi-srbije.json` | The count (36 installed / 24 working) is repeated elsewhere — see sync points. |
| State motorway chargers, per charger | `content/mapa/putevi-srbije.json` | Hand copy of the three tables (images) on putevi-srbije.rs: site, road, direction, power, status (1 works, 0 does not, -1 being connected). Drives the map status, the table on `/javno-punjenje/putevi-srbije/` and the "24 od 36" stats (home, /javno-punjenje/). See 3.11. |
| Map of public chargers | `content/mapa/punjaci-ocm.json`, `punjaci-osm.json` + `scripts/map_data.py` | Open-data snapshots (OCM CC BY 4.0, OSM ODbL) made by `Scripts/make_chargers.py` in the Evolako iOS app repo; merged by `map_data.py` into `/assets/map/punjaci.json` (ODbL); prices from the index go to `/assets/map/cene.json`. See 3.11. |
| Logos | `static/assets/logos/*.png`, `content/data/logos.json`, `scripts/logos.py` | `<slug>.png` for firms, `op-<slug>.png` for networks (a network without one uses the firm logo of the same slug). See 3.12. |
| EPS tariffs page | `content/data/kalkulator.json` (+ `tarife_next_check`) | Then run `python3 scripts/gen_tarife_eps.py` — the page `/podaci/tarife-eps/` is generated, never edited by hand. Night-tariff hours per region and the single-tariff prices live in the same `eps` block. |
| Wallbox model prices | `content/data/wallbox-modeli.json` | The model-level view of the firm register: re-derive it from `content/firme/*.json` at the quarterly revision, then run `python3 scripts/gen_wallbox.py`. |
| Site search: synonyms, ignored words, „Popularno“ | `content/data/pretraga.json` | See 3.8. A query in the search log (/admin/ → Pretraga) that found nothing although a page answers it → a synonym; `popular` refreshed monthly. |
| Building-billing calculator | `content/data/kalkulator-zgrada.json` | Defaults and the MID meter price range (taken from the register); the page `/alati/racun-u-zgradi/` is a template, no generator. |
| New EV prices | `content/data/ev-modeli.json` | Then run `python3 scripts/gen_ev_modeli.py` (regenerates `/podaci/cene-elektricnih-automobila/`). Update `checked` and `next_check` in the JSON. `subsidy_eur` drives the "after subsidy" column; while no call for applications is open, `subsidy_open: false` hides every price after the subsidy (table, cards, model pages, FAQ, meta descriptions, apps) and shows `subsidy_closed` instead (since 11.12.2026; set it back to true with a new decree). |
| EV brands, importers, showrooms | `content/data/automobili.json` (+ models and prices in `ev-modeli.json`) | `/elektricni-automobili/` and one page per brand, built by `build.py`; the used/import page is `content/podaci/polovni-elektricni-automobili.md`. See 3.32. |
| Rentals, regional charging | `content/data/rent-carsharing.json`, `content/data/region.json` + the pages `content/podaci/rent-a-car-i-car-sharing.md`, `content/javno/region.md` | The pages are hand-written from the JSON; edit both. |
| All other data pages | `content/podaci/*.md`, `content/javno/*.md` | Front matter: `updated`, `next_check`, `modified` (ISO), `sources` (`Label :: URL | Label :: URL`). |
| City pages | `content/data/gradovi.json` | One entry per `/gradovi/<slug>/`: `aliases` matched inside a firm's `city` (a firm can belong to several cities), `regions` matched inside a firm's or operator's `coverage`, `loc`/`acc` the Serbian locative and accusative, `nt_region` one of the regions in `kalkulator.json` → `eps.nt_hours`, `note` one paragraph of local fact (HTML allowed). |
| Firms | `content/firme/<slug>.json` | `verified`, cells/verdicts, `sources`, `brands`. Leads: `"group": "L", "publish": false` (not shown). A checked lead that does not sell home chargers keeps `publish: false` and gets `excluded_reason` (one Serbian sentence) — it is then listed with the reason at the bottom of `/firme/`. |
| Register sub-hubs by type | `content/data/firme-tipovi.json` + `TYPE_RULES` in `build.py` | Texts of `/firme/ugradnja-punjaca/`, `/firme/prodaja-punjaca/`, `/firme/distributeri-punjaca/`, `/firme/solarni-integratori/`, `/firme/elektricari/` (Jinja strings: `n`, `n_firms`, `checked`, `n_price`, `n_d`, `wb_rows`, `wb_models`, `n_brands`, filter `plural`). Who is on which page is decided in `build.py` from the firm's verdicts, group and `kind` — never by hand. |
| News (/vesti/) | `content/vesti/YYYY-MM-DD-<slug>.md` | One file per item; rules and sources in `docs/NEWS_STYLE.md`, procedure 3.15. RSS `/vesti/rss.xml` and the three newest on the home page are built from the same files. |
| News photos | `content/data/foto.json`, `static/assets/img/vest-*`, `static/assets/og/foto/` | Free-licence photos with author, licence, caption, alt; tag pools for items without their own photo. Procedure 3.19. |
| Usage analytics | `content/data/site.json` → `analytics` | Cloudflare Web Analytics is switched on in the Pages project (no code); PostHog only when `posthog_key` is set. See 3.16. |
| Security headers (CSP) | `build.py`, end of file | Written to `dist/_headers` on every build; inline-script hashes are computed automatically. See 3.17. |
| English and Russian pages | `content/i18n/en.json`, `content/i18n/ru.json`, `content/i18n/STYLE.md` | Translation memory {Serbian segment: translation}. `/en/` and `/ru/` are generated from the Serbian pages at build time by `scripts/i18n.py` — never edit `dist/en` or `dist/ru`. See 3.9. |
| Advertising: media kit and booked ads | `content/data/oglasavanje.json`, `templates/oglasavanje.html`, `templates/_oglas.html`, `static/za-firme/` | `/za-firme/oglasavanje/` (SR/EN/RU) and its PDFs are made from the JSON; an ad appears only while an entry in `oglasi` is in its dates. See 3.26. |
| Accounts and the newsletter | `content/data/site.json` → `accounts`, `pregled`; `worker/_worker.js` | "Moj BlokVolt" (/nalog/) and "Nedeljni pregled" (/pregled/). Both off until the owner switches them on. See 3.27. |
| Newsletter issues | `content/pregled/<YYYY-MM-DD>-<slug>.md`, `static/assets/pregled/` (covers), `scripts/pregled.py` | One file per issue; the page /pregled/<slug>/ and the e-mail in three languages come from it; the worker sends after the owner approved the preview. See 3.27 "Sending the issues". |
| Service map for electric cars (/servisi/) | `content/servisi/servisi.json`, `templates/servisi.html`, `static/assets/servisi.js` | Authorized services of the EV brands (importers' lists) and independent EV services (their own sites). See 3.31. |
| Display currency (RSD / EUR / USD) | `static/assets/fx.js` (core, shared with evolako.rs), `static/assets/valuta.js`, `scripts/valuta.py`, `/api/kurs` in `worker/_worker.js` | Default RSD; EUR/USD only by the reader's choice. The fallback rate is in three files that must agree (the build checks it). See 3.29. |

`indeks-cena.json` row schema (one row per app + station/tariff):

```json
{"op": "chargego", "op_name": "Charge&GO", "date": "22.09.2026", "source": "aplikacija Charge&GO",
 "url": "https://chargego.rs/", "conf": "primarni izvor (aplikacija)", "where": "OMV Zemun park, Beograd",
 "charger": "DC 240 kW", "rsd_min": [126.67], "label": "126,67 RSD/min", "who": "", "assume_kw": [120, 60]}
```

- Per-minute tariff: `rsd_min` (list, one or two values) + `assume_kw` (list of realistic average powers;
  the page converts to RSD/kWh = RSD/min × 60 ÷ kW).
- Receipt: `rsd_total` + `kwh` (+ `label` like "760,02 RSD za 12,74 kWh", `op_name` "… — račun",
  `date` as a month, e.g. "septembar 2026").
- Unit tariff (Emobility Spectra): `unit_rsd` + `rsd_per_min`; it is not converted to kWh.
- When a newer value replaces a row, keep the old value as a dated entry in the network's `prices`
  list (`content/operateri/<slug>.json`) so the history stays visible.

### Sync points (numbers repeated in several places)

After changing any of these, grep and update every occurrence:

```bash
grep -rn "43–79\|36 \|radi 24\|24 od 36\|7\.155\|535\|~220\|4–7 RSD" templates content build.py | cut -c1-160
```

- DC receipt range "43–79 RSD/kWh": `templates/javno_index.html` (stat block), `content/javno/region.md`,
  `content/data/kalkulator.json` → `public_range`, and the guides `content/vodici/ko-placa-struju-za-punjenje.md`,
  `punjenje-elektricnog-auta-u-zgradi.md` (240 kWh → "10.300–19.000 RSD", lead "6 do 20 puta") and
  `elektricni-auto-bez-garaze.md` (160 kWh → "6.900–12.600 RSD", savings "5.900 / 11.700 RSD", break-even
  "1.000–2.000 km" for a 100 € garage; the slow AC row "oko 91 RSD" = `public` → `ac` in `kalkulator.json`).
- State chargers "36 / radi 24": the home stat and the /javno-punjenje/ stat are computed from
  `content/mapa/putevi-srbije.json`; by hand: `content/operateri/putevi-srbije.json` (`network`, `card`,
  `network_short`), `content/javno/indeks-cena.json` (the putevi-srbije row), `content/javno/besplatni-punjaci.md`,
  `content/podaci/statistika-ev-srbija.md`.
- Fleet and registrations ("7.155" MUP, "1.166" SAUVD): `content/podaci/statistika-ev-srbija.md`, `content/data/site.json` →
  `home_stats`, and the growing fleet estimate `ev_counter` (3.30) — a new MUP or SAUVD figure changes all of them.
- Home night tariff "kod kuće noću 4–7 RSD": `templates/javno_index.html` (follows the EPS NT prices with taxes).

## 3. Update procedures

Always start with `python3 scripts/due.py --ahead 15`. For every item it lists: open every URL in the
page's `sources`, search for news since the page's `updated` date, fix what changed, then set
`updated` (DD.MM.YYYY), `modified` (YYYY-MM-DD) and a sensible `next_check`. A page that was fully
re-checked without changes also gets the new `updated`/`next_check` dates (that is the truth: it was
checked). Log real changes in `izmene.md`. A changed number on a guide or data page changes its app layer
(`content/app/<path>.json`, all three languages) in the same commit: after the build, `python3 scripts/app_layer.py
--strict` names every app-layer number that is no longer on its page (3.38).

### 3.1 Fuel (every Friday, by the scheduled task; any run may do it)

The Ministarstvo unutrašnje i spoljne trgovine publishes new maximum retail prices every Friday (valid from 15.00 for
seven days). Find the latest announcement (search "cene goriva od petka" / "najviše maloprodajne cene"; Biznis.rs quotes
the ministry, RTS, N1, Novosti, Kurir, 021.rs, mojnovisad.com repeat it). Add it as a new first entry of
`content/data/gorivo.json` → `weeks`: `from`, `to`, `dizel`, `benzin`, `source` (outlet and date), `url` — one entry
per decision, never edit an older one except to fix it against its source; a missed week is added too, with its own
source. No new decision yet → change nothing. The build checks the order and the numbers and makes the page; then 3.36.

### 3.2 EPS household tariffs (monthly)

Open https://www.eps.rs/cir/snabdevanje/Pages/cene.aspx and https://www.eps.rs/lat/vesti/ (price
news). If the regulated prices changed: update the three zones (VT/NT, without akciza and PDV),
`valid_from`, the source list, and the "4–7 RSD" sync point. In December check the OIE fee for the
next year (Vlada decision), the energy-efficiency fee and whether the "plava zona do 1.200 kWh" rule
(announced until the end of 2026) is extended. Set `checked` to today.

### 3.3 Public charging prices (monthly; screenshots come from the owner)

Prices of Charge&GO, Orion eMobility and Emobility Spectra are visible only inside their apps, so the
owner drops screenshots into a folder on their computer before the monthly run (the folder path and the name of its
archive subfolder are in the scheduled task prompt; new files sit in the folder root and processed
ones are moved into `<archive>/YYYY-MM/` inside it — never deleted).

1. List the folder, stage the new files into the container, look at every image (convert HEIC to PNG
   first if needed: `pip install pillow-heif`).
2. For every price screen: app, station, connector/power, tariff (RSD/min, RSD/kWh, start fee, idle fee,
   "jedinica") and the date (file date). For every receipt: station, kWh, amount, duration, month.
3. Update `indeks-cena.json` rows (same app + station → replace, old value → network `prices` history),
   `updated` = today, `next_check` = next month name. Update the network JSON `prices`, `fees`, `verified`.
4. Calculator: recompute `public` (`dc` = average RSD/kWh of the DC receipts of the last ~3 months,
   rounded; `ac` = Charge&GO AC 22 kW RSD/min × 60 ÷ 11, rounded), `public_checked`, `public_range`,
   and the `note` texts. Then the "43–79" sync points.
5. Move the processed files into `<archive>/YYYY-MM/` (mv -n, inside the same folder — no deletions).
6. `python3 scripts/snapshot_index.py` — archives the updated index as `content/javno/indeks-arhiva/YYYY-MM.json`
   (month of `updated`; a second run in the same month overwrites it). The first archive is September 2026;
   the October file makes `/javno-punjenje/cene/` and `/javno-punjenje/cene/2026-09/` appear — check both
   pages after the build, then add a line to `izmene.md` and a news item the first time. Rows are compared by
   operator + location + charger; a row carried over with the same `date` shows as "nije ponovo provereno",
   so never refresh a row's date without having seen the price again.

If no new screenshots arrived, keep the old values and dates; the report tells the owner.

**Since 05.10.2026 the prices come from the owner's Android phone** (a robot reads the apps; method and routes in the
project doc `claude/BlokVolt_Robot_Cene_Android.md`; raw files on the owner's Mac in `~/dev/android/robot/prices/`).
What the site keeps:
- `content/mapa/mreze/chargego-app.txt` — every connector of the Charge&GO app as it showed it
  (`cid|name|address|kW|price`; `izvori.json` key `cga` = date and source). `map_data.app_layer()` gives each matching
  site of the network's list its per-connector prices, cable, hours and "how to find" notes (3.11e).
- Index rows (`indeks-cena.json`): `key` = "where|charger" when two rows share a charger class (the history page
  compares by it), `sum` and `exc` (the Charge&GO summary card: where the class price applies and the exceptions),
  `rsd_kwh` (per-kWh tariffs: eDrive, Yesla), `start_rsd` (start or connection fee), `place_only` (a per-place price:
  goes to `places`, not to the network's tiers), `free_where` (free only at the places named in `where`).
- Fees and "how to charge here" per network: `kako` in `content/operateri/<slug>.json` (steps, payment, without
  registration, after charging, refund, app links, sources, `checked`); the map card and the network page show it.
- Charge&GO tops the balance up when it falls **below 1.000 RSD** (Google Play listing, 28.08.2026; the T&C PDF still
  says 400 — the site uses 1.000). Registered users pay 20 % less than guests; guests reserve at least 2.000 RSD.

Things that can be checked without the owner: whether the state chargers on motorways are still free
and which of them work (https://www.putevi-srbije.rs/index.php/en/electric-chargers — see 3.11), network
sizes and news on the operators' sites (chargego.rs, oriontelekom.rs/emobility, emobility.rs, omv.co.rs,
nis.rs, tesla.com/findus), Lidl eCharge, Parking servis Beograd.

### 3.4 Subsidies (every run until the programme closes)

`content/podaci/subvencije-2026.md`: application deadline (01.12.2026 at the time of writing), budget
used/remaining, changes to the Uredba (Sl. glasnik), list of approved dealers. Official sources first
(the ministry, paragraf.rs for the Uredba text), then media. If the amount changes, also update
`subsidy_eur` in `content/data/ev-modeli.json` and re-run `scripts/gen_ev_modeli.py`.

### 3.5 New EV prices (monthly or when `next_check` is due)

Go brand by brand through `content/data/ev-modeli.json` (importer site, price list PDF, salon page).
Change only what the importer publishes; keep promotions as separate fields as they are now. Update
`checked`, `next_check` (+~2 months), run `python3 scripts/gen_ev_modeli.py`, and check the generated
page's stat block (cheapest model, count under 30.000 €).
The date shown under a price ("cenovnik 01.12.2026") is written by hand in `scripts/ev_rows.py` → `DATES`; a new price
list changes it there too, otherwise the new price stands with the old date.
In the same pass check the brands of `/elektricni-automobili/` (3.32): `content/data/automobili.json` has its own
`checked` / `next_check` (importer, showroom cities, new or announced brands, the classifieds counts on
`/elektricni-automobili/polovni/` with their date).

### 3.5c Pictures are never cut badly — mandatory before every publication (owner's rule 27.10.2026)

The owner, 27.10.2026: every picture must look right — no cut-off faces, heads or objects that make it look
badly placed. This is a hard gate for every publication on blokvolt.rs and evolako.rs, manual or by a scheduled task.

- **Article and news photos are shown whole.** `.art-fig` and `.sec-fig` keep the picture's own ratio
  (`aspect-ratio:auto`, no `object-fit:cover`), and so do guide thumbnails (`.row .th`) and the media-kit
  audience photo. Do not bring back a fixed-ratio box for them.
- **Fixed-ratio boxes that remain** (news cards and `/vesti` list 16:9, picture tiles 3:2, model cards 360:200,
  media-kit cards 16:10) get pictures of the same ratio: news photos 16:9 (1200×675), model images 16:9.
  `scripts/check_images.py` runs in deploy and site checks after the build and fails if any picture loses more
  than 10 % of its area in such a box.
- **The machine check is not enough.** Before saying "published", open the page on desktop and at phone width
  (≈390 px) and look at every picture: faces and heads whole, the car, charger or plug whole, nothing important
  touching the edge. A generated picture with a broken detail (cable sinking into a wall, impossible port,
  extra fingers) is replaced, not published. If a picture fails, the article is not published until it is fixed
  or the picture is removed; scheduled tasks report it instead of publishing.
- **How to look without a browser** (scheduled tasks never open Brave since 25.10.2026): after the build,
  `python3 scripts/qa/cfserve.py dist 8787 &` and `python3 scripts/qa/vis_shots.py /<new page>/,/vesti/,/ /tmp/bv-shots`
  (every page whose pictures changed, plus the list or hub that shows the new card), then open each
  `/tmp/bv-shots/v_*_d.png` and `v_*_m.png` with Read and look at every picture as described above. In the
  report: «Картинки: проверены (компьютер и телефон) — ок» or what was fixed.

### 3.5b Model images (only when a model is added or an image is wrong)

Since 27.10.2026 every model image is a studio illustration generated from a credited Wikimedia
Commons photo (the cut-out photos of 23.09–26.10 looked uneven: reflections, rough edges, mixed light).
`content/data/ev-foto.json` maps `"<brand>||<model>"` (the raw keys of `ev-modeli.json`) to
`static/assets/auto/<slug>.jpg` (top-level `ext: "jpg"`; the old `.png` cut-outs are no longer
referenced) plus author, licence, licence URL and Commons file page **of the source photo**, and `v`
(first 8 hex of the file's SHA-1 — `/assets/*` is served `immutable`, so the `src` carries `?v=` and
must change whenever the file does). `scripts/ev_rows.py` renders the image (cards: full frame,
`object-fit: cover`; tables: 96 px), `scripts/gen_ev_modeli.py` the price page and the credit list.
Models without an image today: JMEV Elight and EWind, Mercedes-Benz GLA and C-Klasa električna (no
suitable free photo on Commons), Audi A2 e-tron (the only Commons photo shows the rear on a
transporter — the generator would invent the front, so no image until a front photo exists).
`page2` / `file2` (optional): a second source photo of the same car by the same author under the same licence; every
credit list then links both.

Rules, non-negotiable:
- The source is a Commons file under a free licence (CC0, CC BY, CC BY-SA) — never a press, dealer or
  search-engine image. Copy author and licence exactly; the illustration is a derivative and is shared
  under the same licence, and the credit text on the pages says so.
- The source must show the model and generation in the table (EV, not the petrol twin; not a concept)
  with the front visible. The output must be the same real car: compare every result with its source
  (shape, lights, grille, badges, wheels, colour) before publishing; a wrong car, wrong direction or
  invented details means regenerate, not "close enough".
- Same frame for all: front three-quarter, nose on the left, whole car at ~72 % of the width, same
  light-grey studio background, no plate, no text, no people.

When Commons has no photo of the current version (facelift), the owner allows (28.10.2026) a photo from the
manufacturer's or importer's own website as the reference; the credit then names that page instead of a Commons
file. Prefer Commons whenever it has the current version (28.10: ID.3 Neo, EV6, E-208, ë-C4, Enyaq were found
there; IONIQ 5 stays — hyundai.rs itself still shows the pre-facelift car).

How it is done (27.10.2026, 122 models, 2.75 credits each):
1. Import the source into Higgsfield with `media_import_url` using the Commons 1920 px thumbnail
   (`/wikipedia/commons/thumb/X/XY/<File>/1920px-<File>`; the original URL often answers 429; when the
   original is narrower than 1920 px use the original). Uploading from the container is blocked.
2. `generate_image_batch` (up to 12 per call), model `gpt_image_2_5`, `quality: high`,
   `resolution: 2k`, `aspect_ratio: 16:9`, the source as `image_references`, this prompt with the model
   name filled in (add "without the display stand, tablet or name board" when the source has one):
   > Recreate the exact car from the reference photo (<Model>): same make and model, identical body
   > shape, lights, grille, badges, wheel design and paint colour; if the reference shows the car from
   > the rear or side, keep the real front design of this exact model. Clean professional studio
   > catalogue photo. Front three-quarter view with the car's nose on the LEFT side of the image and its
   > rear on the right, camera at headlight height, the whole car visible with generous empty space
   > around it: the car takes about 72% of the frame width and is centred. Seamless soft light-grey
   > studio background (#EEEEEA) with a subtle floor and a soft contact shadow, diffuse even studio
   > lighting, windows with neutral dark tinted glass and only soft studio reflections, no licence
   > plate (plain empty plate holder), no text, no people, no other objects. Photorealistic, sharp,
   > true-to-life colours.
3. Review: results live on the Higgsfield CDN (cloudfront), which neither the container nor the Mac
   can download and blokvolt.rs blocks by CSP. Open one result URL in a Brave tab, then build a grid in
   that tab with each result and its Commons source inset; check every car against its source.
4. Capture: in the same tab place four results 2x2 and take a `zoom` screenshot of that area with
   `save_to_disk` (no `scale`, or the saved file is small; move the mouse out of the area first) —
   1456x820 px, each quadrant 728x410. Crop each quadrant 2 px inside, resize to 720x400 and save as
   JPEG quality 86 (~40 KB) to `static/assets/auto/<slug>.jpg`; recompute `v` and `bytes` in
   `ev-foto.json`, run `gen_ev_modeli.py`, build.

Since 25.12.2026 (BMW i3, iX4, iX5, Škoda Peaq; 2.25 credits each) steps 3 and 4 need no browser: the Higgsfield tool
`sandbox_exec` reads the Commons API, downloads the results, puts each next to its source and returns the pictures
(`image_paths`, up to 512 KB a call). There the final file is cut to 720x400 (JPEG 86); the picture returned this way is
the same file byte for byte — compare sha256 before copying it to `static/assets/auto/`. Compare the side and the rear
too, against a photo that shows them (mirrored if needed): from a front-only source the generator invented an upright tail
for the iX4 coupé and a short one for the long Peaq. Give it a second photo of the side and describe the roofline, the
rear window and the pillar in words. Check the balance (`balance`) before writing that there are no credits.

### 3.6 Statistics (quarterly, after SAUVD/ABS figures appear)

`content/podaci/statistika-ev-srbija.md` + `home_stats` in `content/data/site.json`. MUP fleet figures
usually appear via media (RTS, 021.rs); SAUVD quarterly registration figures 3–6 weeks after a quarter.

### 3.6b Wallbox model prices (with the firm register)

Prices in `content/data/wallbox-modeli.json` are the same numbers the register carries per firm, only
organised by model. After the quarterly firm revision, walk the register's price cells again, update
the rows (brand, model, kW, price, VAT status, seller slug, note, product URL), keep `checked` and
`next_check` current and run `scripts/gen_wallbox.py`. Only add a row when the seller publishes the
price itself; "na upit" stays out of the table.

A row checked after the last full pass carries its own `date`: `gen_wallbox.py` shows that date in the row's source line,
and the page's „Ažurirano“ follows the optional `updated` key of the JSON (`checked` stays the date of the last full pass
over every seller). The same device at two sellers gets the same `brand` and the same `model` text before the first
bracket, so the page lists it under „Isti model kod više prodavaca“; what differs (stock, VAT, delivery date, a dearer
faster-delivery price) goes into `note`, `stock`, `vat` or `compare_notes`, never into the model name. The shop of the
„Izdvojeno“ firm (shop.evolako.rs, since 02.12.2026) is listed by the same rule as every seller: only models with a
published price, the same columns, and the note says when the device is delivered. The generator keeps the page's
`thumb:` key, which is set by hand.

### 3.6c Adding a city page

Add an entry to `content/data/gradovi.json` — nothing else is needed: the page, the menu column
"Po gradu", the line on `/firme/` and the sitemap all come from that file. Fill `aliases` with every
spelling that appears in a firm's `city` field (a suburb that officially belongs to the city counts:
Futog and Veternik are Novi Sad), `regions` with the words firms actually use for the area
("vojvodina", "zapadna srbija") — matching is whole-word, so short ones are safe — and write `note`
as one paragraph of something true about that city only. A city with no firm of its own is fine; the
page then says so and lists the firms that cover it from elsewhere. Do not add a city just to have
the page: without a local firm, a local operator or a local fact, it repeats the neighbour's page.

### 3.6d Open data (/preuzimanje/)

Nothing to maintain: `scripts/open_data.py` rebuilds the five CSV files from the same objects the
pages use, on every build. When a dataset gains a column, add it there and to `DL_META` in `build.py`
(title, description, update cadence) — the page, the JSON-LD `Dataset` blocks and the sitemap follow.
A data page that shows the same table (since 09.11.2026: `/podaci/cene-elektricnih-automobila/`, `/podaci/wallbox-modeli/`)
is listed in `DL_PAGE` in `build.py` (its title and description in `DL_TEXT`, shared with `DL_META`): the page gets a line
"Cela tabela u CSV formatu: …" above its sources and a `Dataset` block in its own JSON-LD, so Google's dataset search finds
the table where it is read. The build stops if `DL_PAGE` names a CSV that `open_data.py` does not write.
Keep the promise the page makes: every row carries its source URL and check date, an unpublished
value stays empty rather than estimated, and numbers are written with a comma decimal mark because
the delimiter is a semicolon (Serbian Excel opens that without an import wizard).

### 3.6e Register sub-hubs by type (/firme/<tip>/)

Five pages cut the same register by what the reader needs: firms that say they install
(`verdicts.ugradnja` is "Da…" or "Na upit"), firms that publish a device price (groups A–C),
distributors (`kind` distributer), solar integrators (`kind` solar) and electricians (`kind`
elektricar). Membership follows the data on every build, so a firm edited at the revision moves by
itself. The distributors page also carries the brand index — every value of `brands` across the
register, with the firms that name it. A new hub needs an entry in `firme-tipovi.json`, a rule in
`TYPE_RULES` and at least three firms; a slug must not collide with a firm slug (the build stops if
it does). Numbers in the texts go through `plural` (1 firma / 2 firme / 5 firmi — and 51 is "51 firma").

`brands` lists only the makes the firm's own site names for sale or installation — not "servis ABB",
not a model name whose make is unclear, not the generic word "wallbox". Keep it in step with `offer`
and with the seller rows in `wallbox-modeli.json` (same spelling: "Schneider Electric", "Union (Vestel)").

### 3.7 Firm register (quarterly revision)

For every published `content/firme/*.json`: open the firm's site and price pages from `sources`,
compare every cell, update values and `verified`. A site that is down twice in a row: note it in the
report, do not unpublish silently. Update `brands` together with `offer`. Leads (`group` L, none open
since 23.09.2026): verify with the same columns in a real browser; publish (`publish: true`, proper
group) only when the firm's own site confirms what it sells, otherwise set `excluded_reason`. Never
contact firms to verify — no calls, e-mails or forms to firms or operators without a separate,
explicit go-ahead from the owner (decision of 23.09.2026).
After the full pass set `firms_checked` in `content/data/site.json`, log in `izmene.md`, add a news item.
In the same quarterly run refresh blokvolt.com (section 3.10): the five country files, the four facts per country and the check date, then build and publish it.

### 3.7b Firm cards that open in the lists (since 12.10.2026; layout 13.10.2026)

In every list built from `templates/_firm_list.html` (`/firme/`, the sub-hubs, `/cena-punjaca-za-elektricni-auto.html`)
a firm is a `<details class="frow" id="firma-<slug>">`: closed it looks like the old row; opened it shows, for every firm
the same way (`firm_preview()` in `build.py`): a swipeable rail of offers — one card per model or package from the price
cell (`price_lines()`: `<br>` = new line, „ · “ = new item, a bracketed or bare-number line belongs to the item above),
price first, then the name, the model from the brackets at the end of the label, and the variants at the bottom; chips
for what the price note says about VAT and installation (`PDV_*`, `NO_INSTALL`); one line (two at most) of what is left
of the price note, or for a firm that installs the start of its installation note; four status tiles for the register
columns (verdict only — the full note is the tile's `title` and on the firm page; a firm with all four „Ne pominje se“
gets one sentence instead); coverage, the check date, the firm's site and „Cela stranica firme“. A firm with no price
gets one quiet panel instead of the rail. Arrows scroll the rail (`bv.js`, `[data-offers]`); swipe works without them.
Nothing is entered by hand: write the price cell as before (one model or package per `<br>`, „Model: cena“) and the card
follows. `/firme/#firma-<slug>` opens a card from a link. A new price line is a new translation segment (3.9).
Packages or models are shown only as the firm's own site lists them — never added for one firm only.
The closed row says „sa ugradnjom“ for group A and „bez ugradnje“ for any other firm whose price note says „bez ugradnje“
or „bez montaže“ (`NO_INSTALL` in `build.py`; owner's decision 13.10.2026, the same rule for every firm). A firm whose site
does not say it gets neither — never guess.
The closed row's price (`price_headline`, the first line of the price cell) is the firm's basic home charging station —
the 11 kW one where the firm lists it, otherwise its cheapest station — never a socket-only package or installation
only, even when that is cheaper: the row compares stations, the same way for every firm, Evolako included (owner's
question 13.10.2026: Evolako's START, a socket with a MID meter for 39.000, stands second in its rail, right after the
station the row shows, not in the row).

### 3.8 Site search (/pretraga/ and the suggestions under the home search box) — since 13.10.2026

How it works. `build.py` → `build_search()` writes `dist/assets/search.json` (and `search-en.json`, `search-ru.json`
from the translated pages): per page the title (h1), description, section (last breadcrumb), headings and the first
1.200 characters of the main text, plus `k` (page kind: `kind_of()`) and `dt` (news date). Not in the index: pages with
noindex, ads (`aside.oglas`), the „Izdvojeno“ box (`.promo`), and on every page except the hubs the link cards to other
pages (Povezano, similar firms, news cards: `a.tile`, `a.row`, `a.ncard`) — their words belong to the pages they link
to. `town_entries()` adds one result per town that has chargers on the map but no city page („Kraljevo — 1 javni punjač
na mapi“ → `/mapa/?q=Kraljevo`, in the three languages).

`static/assets/pretraga.js` is the engine and the page code (one file; the build adds `?v=`), on top of MiniSearch
(`static/assets/vendor/minisearch-7.2.0.min.js`, MIT, licence next to it; loaded only when someone searches):
BM25 over title ×5, URL words ×3, headings ×2, description ×2, section ×1,5, text ×1; typos (one wrong letter in
words of 5–7 letters, two from 8) and word beginnings; case, diacritics (č = c, đ = dj) and Cyrillic do not matter
(Serbian Cyrillic is turned into Latin; on /ru/ the Russian words stay and brand names are also tried in Latin);
a light stemmer per language (one ending off, the stem keeps 4 letters: „subvencije“ = „subvencija“, „tesla“ ≠ „test“);
page kinds weigh differently (guides 1,35, data and tools 1,3, city pages 1,25, networks, public charging and car brands
1,2, car models 1,15 — a brand name finds the brand page first, 29.10.2026 — firms and help 1, news 0,8 and less with age, the home page 0,45). All words must match; if no page has all of them,
pages with more of the words come first (with three or more words, at least two). A word that is on no page is
corrected to the nearest word of a title or heading: with no results the results of the corrected query are shown
(„Za „evolnako“ nema stranica“), with results „Možda ste mislili: …“ only when the correction changes the first result.

**`content/data/pretraga.json`** — the only file to maintain: `syn` (groups of words that mean the same thing on this
site; a typed word counts fully, its synonyms a third, phrase synonyms 0,8), `stop` (words a query ignores, per
language), `popular` (six pages under „Popularno“ on /pretraga/ — when the search is empty or finds little; refresh with
the monthly run from the visit counter and Search Console; the build fails if one of them is not in the index).

When nothing is found, /pretraga/ shows: the message, „Popularno“, the three newest news, „Rubrike“ and the box
„Niste našli šta tražite?“ (POST /api/zahtev, kind `pretraga`, with the query; the owner's bot shows it in the BlokVolt
topic like the other requests; no name or e-mail). Under the home search box the same engine suggests up to six pages
while typing (arrows, Enter, Escape) and „Svi rezultati za …“.

**The search log** (what people look for and what is missing): every search that settles (Enter, a click, or 2,5 s
without typing) is sent to `POST /api/pretraga` — the query, the page language, the number of pages found, the corrected
query if one was shown, and for a click only that a result was opened. The worker cuts out e-mail addresses and runs of
digits, folds rows per day, language and query (D1 table `pretraga`, worker/schema.sql) and deletes them after 90 days.
No IP, fingerprint, account or cookie is stored with them (the daily fingerprint only counts calls in `rl`). The owner
reads it on `/admin/` → „Pretraga“ (`GET /api/admin/pretraga?d=7|30|90`): searches, the share without results, the
queries that found nothing, the most frequent ones. The privacy policy (#pretraga) says exactly this — change both
together.

What to do with it, in the monthly run (or when asked): look at „Bez rezultata“. A query that a page answers with other
words → add a synonym group (or the word to the page's description). A topic nobody covers → a candidate for a guide
(say it in the report). Then `node scripts/qa/pretraga_test.mjs` must stay green.

Checks: `node scripts/qa/pretraga_test.mjs` (80 real queries in the three languages against the built indexes: typos,
Cyrillic, towns, synonyms, stop words, suggestions; `--show` prints every answer), `node --no-warnings
scripts/qa/pretraga_worker_test.mjs` (the worker with a D1 look-alike: the log, its cleaning, the owner's view,
„Niste našli“, search by meaning off and on), both in Site checks (3.21); in a browser with a local server:
`python3 scripts/qa/pretraga_ui_test.py /tmp/bv-search-shots` (three languages, help blocks, the question box, the log,
the home suggestions with the keyboard, no JS or CSP errors, phone and desktop screenshots). Add a case to
`pretraga_test.mjs` for every complaint about the search.

### 3.8b Search by meaning (Workers AI, vectors in D1) — built 13.10.2026, on since 13.10.2026

When the words find fewer than three pages, or the query has three or more words (reads like a question), /pretraga/
asks `GET /api/smisao?q=…&l=…` and shows up to five more pages under „Slično po smislu“. The worker embeds the query
with `@cf/baai/bge-m3` (one multilingual model: Serbian, English and Russian queries all compare with the Serbian
pages) and compares it with the stored vectors of the pieces of the pages; the answer is page addresses and scores
only, the query is not stored, nothing is generated (no text from a model reaches the page). Thresholds in the worker:
`SM_MIN` and `SM_SPREAD` below the best score (calibrated on live queries, see the log at the end of this section).

Switched on by one binding of the Pages project `blokvolt` (Settings → Bindings): **Workers AI** named `AI` (added
13.10.2026). Bindings take effect with the next deploy. Without it `/api/smisao` answers `{ok: false, error: "off"}`,
the page stops asking, and no table is created.

Where the vectors live: D1 `sm_vec` (one row a piece: id, build, page, the 1024 numbers as signed bytes in base64,
their length) and `sm_meta` (build, done/total, `gen` — grows with every change, last error, lock). For a search each
isolate loads all rows once (≈650 → 0,7 MB in memory; ~2–6 ms of CPU) and reloads only when `gen` changes; one pass
over all pieces is ~1 ms. **Why not Vectorize:** the dashboard has no button to create a Vectorize index (only Wrangler
or the API), and for a site this size a plain pass is enough. Past ~3 000 pieces the cold load and the pass get close
to the 10 ms CPU of the free plan — then move to Vectorize (`npx wrangler vectorize create blokvolt-smisao
--dimensions=1024 --metric=cosine` on the owner's computer, binding `VEC`; the worker code before 13.10 ~02:00,
commit `07e36bd`, had that version).

The pieces: `build.py` → `build_smisao()` writes `dist/assets/smisao/meta.json` and its parts (≈650 pieces: "<title> —
<heading>: <≤ 900 characters>", at most 8 a page, Serbian pages only, without ads, „Izdvojeno“ and link cards; ≈1 340
pieces on 29.10.2026). A model page (`/elektricni-automobili/<brand>/<model>/`, 3.32) gives two pieces only — its facts
and its charging section, without the general notes marked `.am-gen` — so 83 pages with the same blocks do not crowd the
answers (`SM_PER_MODEL`; with 8 pieces each the first fill also outgrew the 80 steps of `pretraga_worker_test.mjs`). A piece
id is a hash of its page and text, so after a deploy the worker embeds only new or changed pieces and deletes the gone
ones. It does this in steps of 20 pieces: in the background of any /api request (at most once a minute per isolate,
when the store is behind) and on `GET /api/smisao/stanje` (also shows the state: build, pieces, done, last error).
The first fill takes ~33 steps; to finish it at once, open `https://www.blokvolt.rs/` in the owner's browser and call
`/api/smisao/stanje` ~35 times from the console (each answer says what the step did; limit 60 a day per visitor; once the store is up to date the call only reads the state).

Cost: free tier. Workers AI 10 000 neurons a day for the whole account — **shared with the owner's bot** (Whisper,
Mistral): a query ~0,03 neurons, embedding the whole site once ~400. D1: ≈650 rows read when an isolate loads the
vectors, 2–3 rows per search. Limits in the worker (`SM_LIMIT`): 80 searches a day per visitor fingerprint, 900 a day
in all. On the Workers Free plan nothing is billed: over a limit the calls fail and the page shows the word results
only.

Not in the pieces: the other languages, the newsletter digests `/pregled/` (they repeat the news), the change log
`/izmene/` and the correction form `/ispravka/` (they matched everything a little).

Tests: `node --no-warnings scripts/qa/pretraga_worker_test.mjs` (fake Workers AI, the store in a D1 look-alike: fill,
answers, a deploy that changes pages, errors).

**Calibration 13.10.2026** (17 live queries from the owner's browser, `GET /api/smisao`; bge-m3 scores are compressed):
on-topic questions score 0,56–0,76 at the top — „koliko košta struja za punjenje kod kuće“ 0,76 (who pays / price per
kWh / calculator), „subvencija za kupovinu električnog auta“ 0,72, „da li mi treba dozvola skupštine stanara“ 0,73
(the assembly guide first), RU „где бесплатно зарядить машину в Белграде“ 0,68 (free chargers first), EN „can I
install a charger in my apartment building parking“ 0,60, „gde da napunim ako parkiram na ulici“ 0,57 (EV without a
garage first); off-topic ones 0,45–0,52 („kupovina stana u Beogradu“ 0,52, a hairdresser in Novi Sad 0,47, RU weather
0,45; „recept za sarmu“, „football results“, „xyzqwv“ below 0,45). So `SM_MIN` 0,55 and `SM_SPREAD` 0,08. Weak spot:
„koji punjač da kupim za garažu“ leans to pages about garages rather than the wallbox prices — the word search finds
those, the block only adds. Re-check with the search log after a month (RUNBOOK 3.8: queries with few word results).

### 3.9 English and Russian versions (every run that changes text)

`/en/` and `/ru/` are made by `build.py` from the finished Serbian pages (`scripts/i18n.py`). Every piece
of running text, every visible attribute (alt, title, aria-label, placeholder, data-label, data-tpl), the title, the
descriptions and the JSON-LD names are looked up in the translation memory `content/i18n/en.json` /
`ru.json` ({Serbian: translation}). Numbers with separators (dates, prices, decimals) become
placeholders `⟦0⟧`, so a new price or date needs no new translation; a changed sentence does. Text
without a translation stays Serbian on the EN/RU page — nothing breaks — and the build prints it:

```
i18n en: 27147 segments translated, 0 left in Serbian (0 distinct)
```

After every content change:

1. `python3 scripts/i18n.py todo` — writes `content/i18n/todo-en.json` and `todo-ru.json` (key = the
   Serbian segment, value = the first page it is on) and prints the counts.
2. Up to ~150 segments: translate them yourself, following `content/i18n/STYLE.md` (same tags and
   attributes, keep `⟦n⟧` and `{name}` placeholders and entities, numbers as written, proper names
   unchanged, the terminology table, the offer's package names). Write `{key: translation}` with the
   keys copied exactly from the todo file to a scratch JSON per language, then
   `python3 scripts/i18n.py add en <file>` and `python3 scripts/i18n.py add ru <file>`. Rejected lines
   are printed with the reason — fix them and add again.
3. More than that (a new section, many new pages): `python3 scripts/i18n.py batches 28000` writes
   `content/i18n/work/batch-NN.json` ({id, page, sr, en}); translate each batch into
   `content/i18n/work/out-NN-<lang>.json` ({id: translation}) — parallel subagents, one batch each,
   English first so the Russian pass gets `en` as a reference — check each with
   `python3 scripts/i18n.py check <lang> <batch> <out>` and merge with `python3 scripts/i18n.py merge <lang>`.
   `content/i18n/work/` is scratch and not committed.
4. Rebuild (`bash scripts/pack.sh`). Both "left in Serbian" counts should be 0 before deploying. If a run
   has no time for translation, deploy anyway and list the leftovers in the report — those pages show
   the Serbian sentence until the next run.
5. Now and then `python3 scripts/i18n.py prune` drops translations of Serbian text that is gone.

An element whose text sits next to an inline SVG icon (buttons, chips: `<a class="btn"><svg…>Mapa punjača</a>`)
is one segment without the icon; the icon is put back before (or after) the translated text.

A block that exists in one language only (for example links to a Russian-language guide for newcomers on three
/ru/ pages) is written in the Serbian source as `<aside … data-only="ru" lang="ru" translate="no">…</aside>` in the
target language; after translation `build.py` removes it from the other languages (`strip_lang_only`).

Prices marked for the display currency (`<span data-rsd=…>`, 3.29) are not part of a key: `i18n.py` takes the span out
of the key and puts it back around the same price in the translation, and the span's `data-unit` follows the translated
unit ("/min" → "/мин"). Marking a price never makes a sentence untranslated.

Not segments: JavaScript texts live in `<script id="bv-i18n" type="application/json">` blocks in the
templates (calculators, search). Plain strings there are translated like any segment; objects keyed by
`sr`/`en`/`ru` (plural forms, month names, quotation marks) are edited in the template itself. Elements
with `translate="no"` (logo, language menu) are left alone. CSV downloads stay Serbian. Links to
evolako.rs get `?lang=en|ru`.

### 3.10 blokvolt.com — the regional guide: English pages and local-language sections

Since 28.09.2026 blokvolt.com has two layers, both generated by `python3 scripts/gen_com.py` into `dist-com/`
(not committed here; exits 1 on a broken internal link or a broken link to blokvolt.rs, and the CI build runs it):

- **English pages** — home, one page per country (Serbia is a short summary that sends readers to blokvolt.rs/en/;
  Montenegro, Bosnia and Herzegovina, North Macedonia, Croatia, Slovenia, Albania, Kosovo), "For companies and
  suppliers" and a 404. Sources: `content/com/site.json` (country order and slugs, the four short facts per
  country, the Serbia summary, the check date) and `content/com/research/<CODE>.json` (one verified fact file per
  country: `summary`, `stats`, `networks` with `prices`, `electricity`, `subsidies` with `status`
  open / closed / none / unconfirmed / paused, `buildings`, `policy`, `gaps`; every fact with `source`,
  `source_title`, `source_date`, `confidence`). Refresh: one research subagent per country (WebSearch and
  WebFetch only, no workarounds for blocked sites, no ratings, Evolako and BlokVolt excluded).
- **Local sections** — `/hr/` Croatia (10 pages, Croatian), `/ba/` Bosnia and Herzegovina (8, Bosnian), `/me/`
  Montenegro (8, Montenegrin in neutral ijekavian); since 28.09.2026 also `/al/` Albania (8, Albanian, lekë), `/xk/`
  Kosovo (8, Albanian as used in Kosovo — veturë, karikues; €) and `/mk/` North Macedonia (8, Macedonian in
  Cyrillic, ден.). A section exists when `content/com/local/<dir>/country.json` exists. Pages: hub, map, prices, (HR) apps and cards, home vs public charging with the calculator, subsidies,
  travel, (HR) apartment buildings, statistics with a CSV, method.
  - `country.json` holds every number of the section: fleet and new registrations, networks with prices, apps,
    tariffs (all-in price per kWh and its parts), fuel, calculator defaults and chips, subsidies, benefits, road,
    sources. Each price and rule carries its source, `valid from` and the check date; `conf` medium/low shows a note.
  - `NN-<page>.md` — front matter (`key`, `slug`, `template` hub / map / page, `order`, `nav`, `title`,
    `description`, `kicker`, `h1`, `lead`, `card`, `related`) and a body in Jinja + Markdown. Widgets come from
    `templates/com2/_w.html` (`w.stats`, `w.tiles`, `w.price_table`, `w.net_cards`, `w.tariffs`, `w.calc`,
    `w.subsidies`, `w.bars`, `w.sources`, …); numbers through `num()`, `money()` and `pl(n, one, few, many)`
    (the noun form after a number: 1 punjač, 2 punjača, 5 punjača — never write a noun after a data number by hand).
  - `content/com/local/strings.json` — the interface strings of each language, the map included; a section may keep
    its own `content/com/local/<dir>/strings.json` (same keys), which wins (al, xk, mk do).
  - Language: Croatian with Croatian words and dates `28. 9. 2026.`; Bosnian ijekavian, dates `28.09.2026.`;
    Montenegrin as neutral ijekavian (gdje, nisu — not đe, nijesmo). A date that ends a sentence takes no second
    period (the generator removes it). Currency EUR (HR, ME) and KM (BA).
  - Albanian and Macedonian (`LOCALES` in `gen_com.py`): thousands with a non-breaking space (sq) or a dot (mk),
    decimal comma, two noun forms (`plural` sq / mk). Lek and denar prices drop trailing zeros (`trim`: 10,2 lekë,
    28 ден.) and the calculator shows totals in whole lekë/denars. Kosovo: "Kosova" as a place name, nothing about its
    status in the site's own words, schema type `Place`; its pages are not linked from blokvolt.rs and are not in the
    .rs hreflang clusters (`region_pages.rs_alternates`, `gen_com.hreflang`). North Macedonia: "Северна Македонија".
  - North Macedonia home electricity = RKE energy price for the universal supplier (decision each December, valid
    from 1 January) + the transmission and distribution fee per kWh (2,0339 ден. in 2026, from the bill calculator
    that the RKE site links to, "Калкулатор за твојата сметка") + VAT 18 %; the monthly access fee (200 ден.) and
    the municipal lighting fee are not part of the cost of charging. Recheck all three every January.
  - Map: `content/com/local/<cc>/stanice.json` (made by `scripts/region_map.py`, see 3.23) and `cijene.json`
    (made from the networks' prices in `country.json`), shown by the same `map.js` as /mapa/ with the page's
    config (centre, zoom, currency, number format `num` {dec, thou, trim}, the correction e-mail). Stations are
    marked "from open data, not checked". The search box reads Cyrillic as Latin and sh/ch/zh, gj/kj as one letter
    (`sfold` in map.js: "Охрид" finds "Ohrid", "Ниш" finds "Niš"); price matching keeps the plain `fold`.
    Under the map the page carries text that needs no JavaScript (MAPTXT, since 25.12.2026; `gen_com.map_below`,
    `loc_towns.map_towns`, the `below` block of `loc_map.html`): every network of the price page with its number of
    stations on the map and the range of its list prices per kWh by kind of charging (a price with `conf` medium / low
    keeps the note it has on the price page; a network without list prices says `towns.net_no_page`), the section's
    check date, and the towns with a page as links with their number of stations — the same two blocks as on
    blokvolt.rs/mapa/. Search engines and AI assistants read a page without running map.js (in December 2026 ChatGPT sent
    more readers to these map pages than to any other page of the local sections), and a reader without JavaScript gets
    the same. It uses only strings a section already has (`towns.*`, `ac` / `dc` / `hpc`, `per_kwh`, `checked`), so a new
    section gets it by itself; it is the same text for every reader — no page is made for crawlers only.
- **hreflang.** Every local page lists its section siblings and, for the shared topics, the blokvolt.rs page in
  sr / en / ru with `x-default` = the Serbian page; the hub lists the English country page (`x-default`). The list
  of shared topics is `scripts/region_pages.py` (`RS_PAGES`): map, prices, apps, calculator, subsidies, buildings,
  statistics, method. build.py writes the same cluster on the .rs side (head and sitemap), so both sites always
  agree. Codes: `hr-HR`, `bs-BA`, `sr-ME`, `sq-AL`, `sq` (Kosovo), `mk-MK` — never `cnr` or `sq-XK` (Google
ignores them).
- **Design** — the blokvolt.rs design system (`bv.css`, `bv.js`, `map.js`, MapLibre, Onest) plus
  `static/com/com.css`; templates in `templates/com2/`. Share images: `python3 scripts/og_com.py` renders
  `static/com/og-en.png`, `og-hr.png`, `og-ba.png`, `og-me.png`, `og-al.png`, `og-xk.png`, `og-mk.png` (Cyrillic
  font for mk). The English layer and the local sections are impersonal (no "we"/"our" about the site).
- **Town pages (since 09.11.2026, K5).** `/<dir>/gradovi/<slug>/` (hr, ba, me, mk; `qytetet` for al, xk) and an index per
  section, from `content/com/local/<dir>/mesta.json` (GeoNames ≥ 5,000 inhabitants plus listed resorts) and
  `scripts/loc_towns.py` (each station → nearest listed town within 25 km, at build time; `stanice.json` is not changed). A
  town gets a page at ≥ 3 public stations and is then pinned (`page: true`) — the build only prints new towns, pin them in
  `mesta.json` with the next commit; unpin only with a redirect. No hreflang on town pages; all are in the sitemap.
  Self-check: `python3 scripts/loc_towns.py`. Speed label (owner's decision 09.11.2026): "ultrabrzo / HPC" means 150 kW and
  more everywhere; the segment from 50 kW in the local sections is "Brzo (od 50 kW)" (sq "I shpejtë (nga 50 kW)", mk
  "Брзо (од 50 kW)"), strings `hpc` / `hpc_short`.
- **Rules.** No Evolako offer outside the Serbia page; no live statuses of Charge&GO; nothing from Google Maps;
  companies and operators are not contacted from this work.

Refresh: prices, tariffs, fuel and subsidies monthly (edit `country.json` and `research/<CODE>.json`, keep the dates
honest, then set `checked`/`checked_iso` of the section and of `site.json`); the map data monthly by itself (3.23).
After any change: build, look at the changed pages at 1440 and 390 px, then commit here.

**Household electricity prices of the neighbours — every December, for 1 January** (first done 25.12.2026). Pages with key
`electricity`; data in `country.json` → `power` (tariffs, parts, example) and `electricity` (`checked`, `next_check`,
`valid_from`, `prev` = the prices until the day before, shown next to the new ones); the same figures in
`research/<CODE>.json` → `electricity` for the English pages, and in the MCP data (`scripts/mcp_data.py`), so the commit
must deploy blokvolt.rs too: no `[skip deploy]`. Primary sources, opened in the browser (their sites refuse scripts):
- MK: erc.org.mk, decisions of the last ten days of December: EVN Home (energy by block), Elektrodistribucija (LV2) and
  MEPSO (transmission); all-in = (energy + distribution + transmission) × 1.18. Control: the change in % the regulator
  announces must come out of our numbers to the second decimal. The first decision can be replaced within days (2026: a new one on 25.12.).
- ME: epcg.com/cijene (the tables are pictures), network prices against REGAGEN's CEDIS decision; control: EPCG's sample
  bill for 500 kWh. The renewables fee is not charged on the first 300 kWh a month.
- BA: the fee for renewables in the Federation (Službene novine FBiH, mid-December); EPBiH's calculator, ephzhb.ba, reers.ba
  (RS prices change in February), derk.ba (Brčko, February).
- AL: ere.gov.al → Vendimet → the year: the board's decision on the prices of the universal supplier.

**Publish — automatic since 27.10.2026 (owner's decision 26.10.2026: "да" to automatic publishing of blokvolt.com).**
The workflow `.github/workflows/deploy.yml` of `hemptoon/blokvolt-com` runs every hour (minute 23) and by hand (Actions
→ Build and deploy → Run workflow, "force" to rebuild without a change). When `main` or `region-data` of this repository
has moved since the last build (`.github/built-from.json` there), it checks this repository out at that commit, runs
`scripts/com_maps.py` (the neighbours' station lists fresh from region-data, each kept at the committed version if it
shrinks below 80 % or cannot be made), `build.py` (only for the link check into blokvolt.rs) and `scripts/gen_com.py`,
copies `dist-com/` over its own tree (rsync without delete: files that exist only there stay, as with the old upload),
commits that as `github-actions[bot]` and deploys the tree to GitHub Pages (Settings → Pages → Source: "GitHub Actions";
custom domain blokvolt.com unchanged, DNS unchanged). No secrets: this repository is public and the workflow uses
blokvolt-com's own `GITHUB_TOKEN`. So **a commit to `main` here is a release of blokvolt.com** — the same rule as for
blokvolt.rs (commit only what may go live; a commit whose head message contains `[skip deploy]` skips only the
blokvolt.rs deploy, not this one). It goes live at the next scheduled run that GitHub actually starts: on this account
scheduled runs start late and many slots are skipped (measured 12–26.10.2026 on this repository's own schedules: the
02:17 UTC "Site checks" started 5–7 hours late every day, "Pregled tick" ran 2–4 times a day out of 12 slots), so count
on **a few hours, at night up to about 7**. To publish at once: Actions of `hemptoon/blokvolt-com` → Build and deploy →
Run workflow. The Serbia figures of blokvolt.com follow blokvolt.rs by themselves:
`{map_n}`, `{map_ok}` (from `dist/assets/map/stat.json`, written by build.py), `{ps_ok}`/`{ps_n}` (state motorway
chargers, `content/mapa/putevi-srbije.json`) and `{firms}` in the texts of `content/com/site.json` (`gen_com.fill`).
Check a release: Actions of `hemptoon/blokvolt-com` (both jobs green), then the live pages with `?nc=`.

Manual fallback (only if the workflow cannot run, e.g. Actions disabled): switch Pages back to "Deploy from a branch"
(`main`, root — the branch always holds the last built site), or upload by hand as before: commit the sources here first
(section 6), then `python3 scripts/com_payload.py` → upload `/mnt/user-data/outputs/.gh/com-payload.json.gz` at
`https://github.com/hemptoon/blokvolt-com/upload/main` with the same helper input and unpack snippet as in
section 6 (steps 3–6), then run the verification snippet the script prints — it compares every built file with
the repository tree. Files that exist only in the repository are not removed by an upload.
The upload page takes fewer than 100 files ("Yowza, that's a lot of files"), and the payload holds the whole
site (106 files on 29.09.2026). Upload only what differs from the repository: after the helper input holds the
payload, run this instead of the unpack snippet (it compares git blob hashes with the tree of `main`):
```js
const f=document.getElementById('bvpay').files[0];
const obj=JSON.parse(await new Response(f.stream().pipeThrough(new DecompressionStream('gzip'))).text());
const j=await (await fetch('https://api.github.com/repos/hemptoon/blokvolt-com/git/trees/main?recursive=1',{credentials:'omit',cache:'no-store'})).json();
const have=Object.fromEntries(j.tree.filter(x=>x.type==='blob').map(x=>[x.path,x.sha]));
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const dt=new DataTransfer(), changed=[];
for (const [p,v] of Object.entries(obj)) { const bytes=('t' in v)?new TextEncoder().encode(v.t):Uint8Array.from(atob(v.b),c=>c.charCodeAt(0));
  const head=new TextEncoder().encode('blob '+bytes.length+'\0'), all=new Uint8Array(head.length+bytes.length); all.set(head); all.set(bytes,head.length);
  if (have[p]!==hex(await crypto.subtle.digest('SHA-1',all))) { changed.push(p); dt.items.add(new File([bytes],p)); } }
if (changed.length<100) { const inp=document.querySelector('#upload-manifest-files-input'); inp.files=dt.files; inp.dispatchEvent(new Event('change',{bubbles:true})); }
changed.length
```
With 100 or more changed files, upload `changed` in two parts. A change of `bv.css`, `bv.js` or `map.js` changes every
page (the asset version in the links), so expect most pages in the list.

DNS (Spaceship, blokvolt.com): four A records `@` → 185.199.108.153 / 109 / 110 / 111, CNAME `www` →
`hemptoon.github.io`, TXT `_github-pages-challenge-hemptoon` (GitHub domain verification) and TXT `@`
`google-site-verification=…` (Search Console, property `sc-domain:blokvolt.com`) — keep all of them; the Spacemail
records (MX, SPF, DKIM, SRV, `_dmarc`) belong to the mailbox and are never touched.

- **A network whose price was not seen again** in a monthly check keeps its own `"checked"` in `country.json` → `networks[]`
  (the card prints it instead of the section date, since 22.12.2026); a page of the section that was not re-checked has
  `checked` / `checked_iso` in its front matter. Delete both when the price or the page is checked again.

### 3.11 Map of public chargers (/mapa/) and the state motorway chargers (monthly)

Stations: two open snapshots in `content/mapa/` — `punjaci-ocm.json` (Open Charge Map) and
`punjaci-osm.json` (OpenStreetMap). They are made by `Scripts/make_chargers.py` in the Evolako iOS app
repository (it has the network access and the OCM key); that repository is read-only for BlokVolt runs —
ask the owner for fresh copies, or keep the old ones and say so in the report. `scripts/map_data.py`
merges them (docstring: same-site rules, network names, Lidl free only on Liman, bicycle chargers dropped)
into `dist/assets/map/punjaci.json`; the page loads it with `?v=<hash>`.

State chargers (monthly): open the source page, read the three tables (they are images:
`elektro-punjaci-u-funkciji-lat.png`, `…-u-postupku-prikljucenja-lat.png`, `planirani-elektropunjaci-lat.png`
under `/images/putarine/`) and update `content/mapa/putevi-srbije.json`: status per charger, new chargers,
`checked`. A site listed in `ids` takes its name, road, power and status from this file; a working site
missing from both snapshots is added at `lat`/`lon` = the toll plaza or rest area in OpenStreetMap (`pos`
= that OSM element — find it with Overpass/Nominatim from the browser, never guess). The build prints
`putevi-srbije.json: station … is not in the open data any more` when a snapshot dropped a listed id —
fix `ids` then. A site that was on the map from the list alone and later gets an open record in `ids` keeps its public id
with the key `id` (Naplatna stanica Ruma, 25.12.2026): favourites, reports and links go by it. Note: the page text says "N operational" — that is the row count of the
"u funkciji" table, which also holds rows marked "Trenutno nije u funkciji" / "Nije u funkciji"; count the
working chargers from the table image, never from that line (10.10.2026: text "31", table 24 working + 7 down).
The images' Last-Modified header (same-origin fetch from the image tab) shows whether the tables changed. After the update: the "radi 24 od 36" sync points (2), `izmene.md`, and the EN/RU todo —
counts are part of some segments ("185 javnih punjača…", "Na mapi (22)", "24 od 36"), so a new number
means a new translation.

**No clusters (owner's decision 20.10.2026).** The map draws every charger at every zoom, like PlugShare: small dots
on the country view that grow with the zoom (`zr()` in map.js), working and confirmed chargers above the faded ones and
DC above AC (`circle-sort-key`). A tap looks at a box around the finger (14 px on touch screens, 8 px with a mouse): one
charger opens its card, several zoom in on them (+2 at least, zoom 14 at most; event `map_zoom_in_tap`), from zoom 13
the nearest dot opens. The country maps of blokvolt.com use the same map.js. Test: `scripts/qa/map_nocluster_test.py`.
Do not bring number clusters back without the owner's word.

**Price labels never cover a pin or another label (owner's request 28.10.2026; /mapa/, blokvolt.com and the evolako.rs
map, 3.25).** From zoom 12 every pin is a cross of two invisible bars in MapLibre's collision index (layers `pt-box-h`,
`pt-box-v`; `rg-box-h/-v` for the region; half-sizes L × 0.725 L, L = circle radius + stroke + 0.5 px, a favourite's ring
on /mapa/): the cross holds the round pin and leaves its corners free. These layers are the top symbol layers, so MapLibre
places them before any label, and the street and place names of the base map avoid the pins too. The label (`pt-pr`)
takes the first free place around its own pin (`text-variable-anchor-offset`, made by `places()` in map.js and
`capPlaces()` in evomap.src.js): /mapa/ right (as before), upper right, lower right, left, upper left, lower left, below,
above; evolako.rs under the pin (as before), right, left, lower right, lower left, above, upper right, upper left. Labels
avoid each other (`text-padding`; the evolako.rs capsule `icon-padding`). When no place is free the label waits for a
closer zoom — the pin and its power are always drawn. Who gets a place first (`symbol-sort-key`): working and confirmed
chargers, fast DC first, `?` last. MapLibre keeps a label on the side it had while that side stays free (it does not jump
back to the right when zooming in). The offsets of zoom z are computed from L at zoom z + 1 (MapLibre lays a tile out with
the offsets of its zoom and the pins' boxes of the next one) and the text size, and give back MapLibre's baseline shift of
`top…`/`bottom…` places (7/24 em): change a pin's radius, the text size or the capsule's padding and the offsets follow
from the same functions (their L stops), never by hand. Two pins that would overlap at zoom 16 (closer than 32 px, about
27 m; evolako.rs 35 px) are drawn apart by `spread()` with a thin line to the real place (`pt-leg`, from zoom 14): only the
drawing moves (`s._p`), on the country view by less than a pixel; distances, the card, navigation and the lists keep the
real place. Test: `scripts/qa/map_labels_test.py` (pixels: each label drawn in its own colour, the map font from
`scripts/qa/fixtures/glyphs`, Noto Sans Bold 0–255, OFL), about 12 minutes, not in the Site checks workflow.

Checks after the build: `/mapa/` list count, `/mapa/?mreza=putevi-srbije`, a card with status
(`/mapa/#<id>`), `/javno-punjenje/putevi-srbije/` table. MapLibre does not render in a hidden browser tab;
to test the layers in the container, run Playwright with the style and glyph URLs of tiles.openfreemap.org
routed to a tiny local style (the container cannot reach OpenFreeMap).

#### 3.11b Checking every charger (monthly, with the snapshots)

Rule: a charger is **confirmed** only when a network's own list has it at that place, or when it exists on
Google Maps with a driver rating from the last 12 months. Everything else is shown as „Nije potvrđeno“
(or „Prijavljen kvar“ when recent reviews say it does not work). Nothing is copied from Google (no text,
summary, photo or rating) — only our conclusion and the date.

Inputs in `content/mapa/mreze/` (dates in `izvori.json`, change them when a list is refreshed):
- `chargego-raw.txt` — Charge&GO's public map (client.chargego.rs, the `data-locations` attribute),
  `id|lat|lon|name|street|city|access|icon|connectors`; `access=test` and Skopje are skipped.
- `roaming-raw.txt` — the roaming layer of the same portal (Hubject: RS*ORI = Orion eMobility, also the
  state chargers; RS*EDV and RS*ART = eDrive, `ROAM_NET` in map_data.py), `lat|lon|op|n|statuses|date|name|street|city|plugs|power`.
- `tesla.json` — Tesla's own lists of Superchargers and Destination chargers (`tesla.com/findus/list/superchargers/Serbia`
  and `…/chargers/Serbia`, without a locale; the `/destinationchargers/` path renders empty).
- `content/mapa/provera.json` — the hand check: `x` (remove, with the reason), `dup` (join into another
  station), `fix` ([lat, lon] from a network's list), `g` = `g` / `g_old` / `g_none` / `prob` for stations
  on no list (Google check). Stations missing from this file and from the lists count as `g_none`.

`map_data.verify()` matches every open-data station to the nearest official site of a compatible network
(250 m same network, 150 m host network such as OMV/NIS, 100 m unknown network), joins open-data duplicates
of one site, adds official sites the open data lacks (ids `cg-…`, `rm-…`, `te-…`; state-charger roaming
records are never added — they come from `putevi-srbije.json`), and writes two files: `punjaci.json`
(ODbL, open data + `v` flags) and `mreze.json` (the networks' connectors/names for matched stations and the
added stations; not open data). The browser joins them. The build's counts (239 stations, "Potvrđeno: 179"
on 28.09.2026) come from the joined list.

Refresh (browser): open client.chargego.rs, read the element with `data-locations` (Charge&GO) and the
response of the roaming POST `api/public/locations/locations-update` (needs the page's csrf `_token`) into a
page variable, then copy it out in 900-character slices with `javascript_tool` (its output is cut at about
1,000 characters, and `?`, `=` must be replaced before returning). Rewrite the two raw files, update the dates.
Quicker (16.11.2026): build the lines inside the page, write them into a `<pre>` in an `<article>` and read it with
`get_page_text`. The `data-locations` element leaves out a location while it is closed (night, restricted hours: 13 of
91 at 21–23 h on 16.11.2026) — keep such a location from the last list with its old point. The roaming POST gives
positions only; operator, name, address, plugs and power come from `<#baseURL url>evse-location-info/<lat>/<lon>` (one
request a point, 60 a minute at most, ~1.2 s apart). Filter the points by country boxes first (16.11.2026: 496 points,
68 to read, 94 Serbian records) and run the loop in the foreground tab in batches of ~25 that end within 35 s —
background tabs throttle timers. Never a retry loop on 429 and never ids that are not on the list.
25.12.2026: eDrive moved from the code RS*007 to **RS*EDV**; the 28 old RS*007 records (and RO*PLG E03200) are still in the
roaming answer with the last status of 12.10.2026 and often a wrong point (eleven of them on one spot at Bulevar Milutina
Milankovića 5) — skip every record whose `evse_status_last_update` is older than the read by more than a month, and one with no status at all
(E00051 Kraljevo). One plug type and one power in a record: the EVSE count is the plug count (`_rm_conns`). An own site
(`ostale.json`, `opn` „eDrive…“) within 100 m of a roaming record of that network is joined with it in `official_sites()`;
a `tim` site that the roaming map now names leaves `tim.json`. An address country other than SRB does not mean the site is
abroad: `HR*ELC` Emmezeta Bežanijska kosa carries a Croatian town (`ROAM_OPN`: Electrip). The id of a roaming station is made
from its point, so when a network moves a record the station would get a new id and favourites, drivers' reports and links to
it would be lost: put the pair new id → old id into `RM_ID` in `map_data.py`.
Pages that draw only in a visible tab (Google Maps, the Etrel portals) stand still in a tab in the background: take a small
screenshot after each step, or the script in the page times out.
Networks list more in their apps than on their sites: Yesla's site has five places, its app nine chargers, by name
(`YESLA-ZAVICAJ-01/02` = Hotel Zavičaj, Oblakovska 59, confirmed by the hotel's own site, on the map since 25.12.2026;
`YESLA-PIRKE-01`, Rucovićeva 5, is not on the map: the network says neither the exact place nor whether it is open to the
public). JKP Parking servis: chargers in 4 of its 26 garages and car parks (each garage's page, „паркинг-места са пуњачима“).
Google check for the `g_*` stations: search "EV charging station" at the station's coordinates (zoom 18),
open the nearest place within ~100 m, sort reviews by newest; a review younger than 12 months = `g`.
Do not batch more than two places per browser call; Google rate-limits fast loops.
Before writing `g_none`, repeat the search in Serbian („punjač za električna vozila“): some places have only a Serbian name
(25.12.2026: Paraćin, 7 m from the point, not found by two English searches). Always sort by „Newest“ (it works signed out
too): the first reviews shown are the „most relevant“ ones, often years old (25.12.2026: ProCredit Novi Sad looked `g_old` that
way, the newest review was two months old). `checked` in `provera.json` moves only
after this check of all `g_*` stations (the nightly check of evolako.rs is red when it is older than 35 days).

#### 3.11d "Dodaj punjač" — chargers drivers add (owner's decision 20.10.2026)

A button under the zoom buttons of /mapa/ (`AddControl`, only with `cfg.add`, so not on blokvolt.com) starts the add mode:
a pin in the middle of the map, „Ovde sam“ (the driver's own position, kept in the browser), „Dalje“ (zooms to 17 first if
the map is further out; Serbia only). The form in the card panel: kind (DC / AC / ordinary socket / do not know), plugs,
power, who may charge, price (free / paid / do not know), how to find it, optional photo (re-encoded like any photo),
optional nickname (never published) and the required confirmation that the driver saw the charger or the owner's own
site lists it — points copied from other maps and apps are not accepted (/pravila-objavljivanja/#novi-punjac). A charger
already on the map within 60 m is offered first („Otvori karticu tog punjača“).

Backend: `POST /api/novi-punjac` (multipart; honeypot `hp`, at least 4 s after opening, 5 a day per fingerprint, at most
300 waiting) → D1 table `novi` (created on first use, `worker/schema.sql`), the photo into `photos` under `vz-<id>`.
`GET /api/novi-punjaci` lists the approved ones (cached a minute; a decision drops the cache) and map.js adds them as
stations `vz-<id>`: „Nije potvrđeno“ with „Dodato <date>“, the driver's price words (never drawn as free), „Kako se
pronalazi“ in „Gde tačno“. Reports, ratings, photos and short answers work on approved ones (`noviOk`). Moderation: the
section „Novi punjači od vozača“ on /admin/ (links: OSM, Google, `/mapa/?ll=<lat>,<lon>` — our map at zoom 17); `t: 'n'`
in `/api/admin/odluka`, `no` also takes an approved one off later. When a network's list, a check on the spot or recent
reports confirm a driver's charger, add it to the static data (`content/mapa/dopune.json` or a network list) and merge
the `vz-` copy into that station with „Spoji sa: <station> (<m> m)“ (offered for map stations within 400 m; since
09.11.2026): `{t: 'n', a: 'spoji', to: <station id>}` moves its photo (published), reports and facts to the station and
sets the copy to `spojen`, so the driver's contribution stays visible and the place is not shown twice. „Odbij“ is only
for a wrong or fake charger: it deletes the waiting photo. Tests: `scripts/qa/novi_worker_test.mjs` (Miniflare), `scripts/qa/novi_ui_test.py`.
Events: `map_add_start`, `map_add_sent`, `map_add_dup`.

#### 3.11e Other lists: networks' apps, garage operators, owners' sites (`content/mapa/mreze/ostale.json`)

Sites the networks and the owners of places publish themselves, beyond Charge&GO, the roaming map and Tesla: the
Emobility Spectra app (`sp`, read by the robot on the owner's Android phone with roaming switched off in the app's
filter: List → each location → „Location information“; never press SELECT), the Yesla app (`ye`), Best in Parking's
garage pages (`bp`) and owners' own sites (`own`: hotels, ev-charge.rs). `lists` holds the label, URL and date of each
list; a site has `k`, `id` (`sp-…`, `ye-…`, `bp-…`, `own-…`), `n`, `a`, `lat`, `lon`, `c` and the facts of dopune.json
(`loc`, `oh`, `ax`, `fee`, `note`, `al`, `opn`, `acc`), and for `own` its page (`u`, `l`). `official_sites()` loads them
like the other lists: an open-data station within the matching distance becomes that site (Hilton Belgrade =
`osm-n5345818447`), the rest are added to mreze.json; they count as confirmed by that list (`v.by`: sp, ye, bp, own).
Points: the network's own pin when it gives one (Yesla, Best in Parking), otherwise the listed address placed with
OpenStreetMap's Nominatim from the owner's browser (a few requests, one a second) — `loc.q = site`. Never a point from
Google Maps, PlugShare, Chargemap or another charger map or app (20.10.2026: PlugShare's terms forbid copying any part
of it, a private list included; the owner set the goal of reaching its coverage through the networks' and owners' own
sources only. A driver who sees a missing charger adds it through 3.11d). One exception: the team's list, 3.11g (owner's decision
25.10.2026).
A list without a network can carry its own „Kako se puni ovde“: `kako` in its `lists` entry (same fields as
`content/operateri/<slug>.json`: steps ≤ 28 characters, facts, start, pay, after, src) goes to every site of the list,
a site's own `kako` wins; map.js/evomap use it when the network has none (Best in Parking: from the price list and
instructions in the Modena garage, owner's photos 02.11.2026). A site's `cab` (own cable) is carried too. Modena's point
is the owner's on-site one (`loc.q = field`, 09.11.2026), not the operator's pin.
A charger only the residents of a building may use is not put on the map, even when the owner's page names it
(owner's decision 17.11.2026, Erker, Kisačka 66, Novi Sad: „убери с публичной карты“).
Never publish a person's name from an app's „owner“ field (sole proprietors are named after the owner). When a list is
read again, change its date in `lists`, add or remove sites, and say in the report which disappeared. Since 16.11.2026
the Spectra list is read from the network's own web portal (Etrel: `myspectra.etrel.com/DuskyWebApi//noauthlocations`
with the map's centre and radius, `…/noauthlocation?Id=<Id>` for connectors and hours, roaming off) — no phone robot;
Yesla's web map `yesla.rs/app.html` reads the same five sites as the app. Owners' lists read the same day: EKO
(`ekoserbia.com …/usluge/eko-racing-cafe/`: Sopot, Žednik 1 and 2, Ćuprija 1 and 2, Vrčin 2, Niš 2 — AC 22 kW and DC 50 kW,
points from its station finder `find-a-station`, `data-latitude`), Parking servis Beograd (each garage page names its
„parking-mesta sa punjačima“: Obilićev venac 6, Pinki 2, Pionirski park 2, Bežanijska kosa 2), TO Zlatibor (10 places)
(20.10.2026: AK
Tasić Jagodina and CITY TAXI Novi Sad were no longer in the Spectra app).

#### 3.11f Places to stay with a charger (/javno-punjenje/smestaj-sa-punjacem/, since 25.10.2026)

The page is `content/javno/smestaj-sa-punjacem.md`; its list is the token `[[smestaj]]`, which `smestaj_html()` in build.py
fills from the map files just built: every station whose facts say `ax.who: "guests"` or whose name is a hotel,
guest house, resort, villa… (`SMESTAJ_RE`), confirmed ones by town with their source and a „Na mapi“ link
(`/mapa/#<id>`), unconfirmed ones in a closed block. A new place to stay = an `own` site in `ostale.json` (3.11e) with
`ax: {"who": "guests", "t": "Za goste hotela"}` (or „Za goste“), its own page as `u`/`l`, a short `note` of what the
page says (power, free or paid, on request) and `d` = the day its page was read (an `own` site with `d` counts as
confirmed on that day; without `d` the date of the list in `lists.own` applies). Point: the listed address with
Nominatim (3.11e); when Nominatim gives two candidates far apart, the house numbers around it decide (Hotel Helm, Niš,
25.10.2026). Never from booking sites, Google Maps or another charger map.
Best route to new places (25.10.2026): the tourist organisations' hotel lists (novisad.travel, vrnjackabanja.co.rs/hoteli,
zlatibor.org.rs) give each hotel's own site; aggregators (Travelmyth, booking sites) only for names to check. Chain pages:
Marriott's „EV charging hotels“ list for Serbia and its FAQ (St. Regis, AC Hotel Airport City and Sheraton Novi Sad answer
„No“); Hyatt, Radisson, Accor, IHG, Best Western and Wyndham pages did not open from the fetch tool — read them in the
owner's browser at the next quarterly check. Names seen only on third-party sites wait for that check (Hyatt Regency,
Radisson Collection Old Mill, Mövenpick Fruške Terme, Hotel Mons Zlatibor, Zepter Vrnjačka Banja).
Tesla Destination sites (tesla.json, kind `destination`) link to Tesla's chargers list (`source2`), Superchargers to `source`.

#### 3.11g The team's list (`content/mapa/mreze/tim.json`, owner's decision 25.10.2026)

On 25.10.2026 the owner gave a list of 251 chargers from a contact's own collection and lifted the 3.11e rule for it
(„menjaj pravilo i beri kak est'“), with one condition: the public label is „dopuna tima BlokVolt“ — never name the list,
its keeper or where it came from. The raw list is not committed. Sites in `tim.json`: `id` `tim-<slug>` (never an id from
the list), `n`, `a` (Latin), `lat`/`lon` as in the list, `c`, `acc: "customers"` for restricted access, optional facts of
dopune.json. `map_data.official_sites()` loads them with `tim: true`; `verify()` never lets them confirm or absorb an
open-data station and adds them as „Nije potvrđeno“ (`v = {s: nep, g: tim, d}`; card text `v_tim`, „Dodato <date>“,
point note `q_tim`, source `src_tim` linking to /pomoc/odakle-su-podaci/, item 5).
Left out on 25.10.2026: chargers within 150 m of a map station (same site), "Coming Soon", private homes and anything
named after a person or a phone number, staff-only workplace chargers, toll plazas (only `putevi-srbije.json`).
Every site was also searched the same day on the owner's own site and the networks' lists: a charger an allowed source
names is an `own` site in `ostale.json` (with `u`, `l`, `d`, a short `note`), confirmed, and is not in `tim.json`.
Second pass the same evening in the owner's Brave (Google search + the owners' pages): 20 more confirmed. The owner's
own social page (Instagram/Facebook post of the venue or of the network that runs the charger) counts as the owner's
source; so does an official tourist organisation's page that names the charger at that place (TO Zlatibor list, TO
Vojvodine, TO Srbije) — such a site carries `"by": "to"` (card: „Potvrđeno na stranici turističke organizacije“), a
network's own post `"by": "mr"` („na stranici mreže punjača“); a municipality's own news page `"by": "op"` („na stranici opštine“) and a local news report that names the charger at that place `"by": "vs"` („u vesti lokalnog medija“), both since 28.10.2026; default `own`. Directory and aggregator sites (PlanPlus,
OnlyCar, evfix.rs lists of other people's chargers, elektricniautomobili.*, emobilnost.rs — which relies on PlugShare)
never count. beg.aero sits behind a Cloudflare bot check — the page title found by search was taken, nothing bypassed.
`tim.json` `date` is 19.10.2026, the day the list reached the owner (his decision 25.10.2026); the card says „Na spisku
tima od <date>“, not „Dodato“, so the date stays true.
Quarterly, with 3.11b: try again to confirm the `tim` sites (owner's site, network lists, drivers' reports); a confirmed
one moves to `ostale.json`, one that is gone (owner says closed, drivers report „Nema punjača“) is removed.
Recheck 28.10.2026 (all 96, Google in Brave + web search): 2 confirmed (Aqua Park Raj, by `op`; Narodni dom in Idvor, by `vs`); 94 stay unconfirmed. 21st century Zlatibor – Adora (TO Zlatibor list, Krfska 14): no house-level point in OSM or on an owner's site; by the owner's decision 28.10.2026 („stavi po ulici sa napomenom da je tačka približna“) it sits on Krfska near the street's start with `loc.q: "ulica"` (card: `q_ulica`, „Približna tačka na ulici…“). `ulica` is only used on the owner's word; points from booking sites are never taken. A price the venue or tourist organisation publishes for a place without a network app goes in `fee: {paid: true, t, src}` (since 29.10.2026, owner's „da, iznesi cene Zlatibora u blok Cena“): the card's „Cena“ shows `t` as written with „Cena po navodu: <src>“; the list row shows no short price.

#### 3.11c Drivers' reports, ratings, photos (backend)

`worker/_worker.js` (copied to `dist/_worker.js`; `dist/_routes.json` sends only `/api/*` to it) with the
D1 database `blokvolt` (binding `DB`, schema `worker/schema.sql`). Endpoints: `GET /api/stanice`,
`GET /api/stanica/<id>`, `GET /api/foto/<id>.jpg[?v=t]`, `POST /api/stanica/<id>/prijava`,
`POST /api/stanica/<id>/foto`, `POST /api/prijavi`, `POST /api/zahtev` (forms of /ispravka/ and /za-firme/),
`GET /api/zdravlje`. Comments with links/contacts/rude words and every photo wait for moderation.

- **Contact filter.** `CONTACTY` looks for e-mail addresses and phone-like digit runs after dates and times are
  taken out (`DATEY`: 28.09.2026, 28. 9. 2026., 28/09, 2026-09-28, 15.30, 15h30), so "Punio sam 28.09.2026" is
  published at once. Test cases in the 28.09.2026 commit; keep them passing when the regexes change.
- **IP fingerprint.** `ipHash(request, env)` = the first 12 bytes of HMAC-SHA-256 of the IP with the day's random key
  (one-row table `dk`, created by the worker on first use, overwritten on the first request of each UTC day). A plain
  hash of the address is reversible by trying all IPv4 addresses; an old fingerprint without its key is not. The
  privacy policy and /pravila-objavljivanja/ describe exactly this — change the texts if the scheme changes.
- **Reports.** One report per item and fingerprint per day (`rl` key `rx:<c|f>:<id>:<fp>`), so "three visitors"
  in the rules is three different visitors. A comment is hidden for review at 3, a photo at 2. Approving an item in
  moderation resets its `rep` to 0; rejecting keeps it.
- **Errors shown to drivers** (`map.js` `errText`): 429 `too fast` → "Sačekajte nekoliko sekundi…", `queue full`
  → "Za ovaj punjač već mnogo fotografija čeka proveru…", `limit` → "Previše prijava za danas…", a failed upload
  → "Slanje nije uspelo…", a picture the browser cannot open → "Ova slika ne može da se pošalje…". When `/api` does
  not answer, the card says "Prijave vozača sada ne mogu da se učitaju" instead of "Još nema prijava".

Moderation: `/admin/` (noindex) works only after the **owner** sets the secret `ADMIN_KEY` (≥16 characters)
in Cloudflare Pages → Settings → Variables and Secrets (Production) and redeploys; never type the key
yourself. Without it: D1 console queries — `SELECT * FROM photos WHERE status='pending'`,
`UPDATE photos SET status='ok' WHERE id='…'`, `SELECT * FROM checkins WHERE cs='pending'`,
`SELECT * FROM requests WHERE status='new'`. Requests from companies are **not answered** without the
owner's permission (outreach rule). Old form messages (older than 12 months) are deleted by the owner
(privacy policy promise).

Live test after a deploy: `GET /api/zdravlje` → `{"ok":true,…}`; a POST with `"hp":"x"` returns ok and
stores nothing (use it to test routes without creating data).

#### 3.11d Our checked facts per station (`content/mapa/dopune.json`, since 28.09.2026)

Facts that no open database or network list has, checked by hand with a source and a date: the exact point
and how to find the charger, the address with the house number, hours, access (Tesla only, card at the desk,
60 minutes a day), who charges free (`fee.free`: `all` / `limited` / `tesla`), a verification override (`v.by`
`own` = the location owner's own site: IKEA, OMV, Parking servis) and a note. Keys per station id: `n`, `a`,
`lat`, `lon`, `net`, `opn`, `c`, `dc`, `ac` (as in punjaci.json), `loc {q, venue, find}` (`q` = `net` / `osm` /
`ocm` / `site` / `field`), `oh {t, h24, src}`, `ax {who, how, limit, t}`, `fee {free, t, src, note}`, `v`, `al`
(other names, used for search and to match the price table — "OMV Zemun park"), `note`, `src [{d, l, u, upd}]`.
`map_data.dopune()` checks the ids (a station that left the map is printed) and the keys (an unknown key stops
the build), writes `/assets/map/dopune.json` (not open data) and applies it to the station list the pages count
with; the browser joins it after `mreze.json`. Its texts (`venue`, `find`, `t`, `src`, `note`) are translation
segments (`tx:<text>` in the page strings), so a new or changed text needs the EN/RU todo (3.9).

Rules: only facts with a source; drivers' reports are labelled „po vozačima“ with the year; free for Tesla only
(`fee.free: tesla`) shows as free only when „Moj auto“ is a Tesla (or with `?tesla=1`). Keep `tesla.json` (the network
list) and this file in step when Tesla's sites change. Re-check the entries with the monthly map refresh
(3.11): Tesla's price policy, IKEA's hours, the OMV list (the five EasyPark pumps), Ledi MS (2024 data).

Pipeline rules added on 28.09.2026 (`map_data.verify()`): a station without a network is joined to an official
site of another current type only within 40 m (the IKEA chargers, AC, are not part of the Tesla Supercharger
80 m away); the network's address replaces ours when it has the house number and ours does not
(`has_house_no`, road numbers such as "E75 75" do not count); `STREET_FIX` corrects the networks' spelling.

Since 06.10.2026 dopune.json also has `park {t, src}` (parking terms of the host) and `cab {own, src, d}`, and `oh.w`
(the daily open windows in minutes, `[[360, 1560]]` = 06:00–02:00; `h24: true` = always open) for "sada radi /
zatvoreno". Coordinates in dopune.json carry a watermark in the 7th decimal (≤ 0,1 m, 3.28) — edit the 5th or 6th
decimal as usual, the build adds it. Keep the file's hand layout: after a scripted change run
`python3 scripts/fmt_dopune.py` (it rewrites the file in that layout and checks the round trip).

#### 3.11e The networks' app layer and the price data (since 06.10.2026)

- **Charge&GO app → stations.** `app_layer()` groups `chargego-app.txt` by name and address and gives each group to
  the one site of the network's list with the best score (2 × name words + address words, −2 when no power is
  within 8 kW); a tie or a score under 2 attaches nothing (printed). Brands must match (OMV, NIS, BIG, Stop Shop…);
  Skopje/Kocho/Katlanovo are skipped. `app_fields()` writes into `mreze.json`: `pr {d, u: 'min', src, l: [[cur,
  kW, RSD, n]]}` (one line per current, power and price), `cab` when the app says "bez kabla"/"sopstveni kabl",
  `oh {t, h24: false, w, src, d}` from the app's closing notes, `loc.find` (floor, gate; the Futura Park phone number
  is not published — "broj za poziv je u aplikaciji"). The test site Nova Crnja (`cg-74`) is not added.
  Since 16.11.2026 `chargego-app.txt` is read from the network's web client instead of the Android app: for every
  location of the list, `client.chargego.rs/api/v1/locations/location-info/<id>` (connectors with plug name, power,
  price per minute with VAT, accessibility, open hours) — the same fields; a price shown as `?` or 0,00 is left out. A
  location whose name says „uskoro na mreži“ is treated like a test site and not added until the network drops the note
  (`_app_notes()` `soon`; 16.11.2026: OMV Kikinda, Gornji Milanovac, Dragoslava Srejovića).
- **Roaming layer.** `ROAM_NET`: `RS*ORI` = Orion eMobility, `RS*007` = eDrive (Voltic d.o.o.); `EVSE_NAMES` names
  the eDrive EVSEs (E00040 Ingrap-Omni Valjevo, …) because the roaming map shows only the EVSE id.
- **Open data stays open data.** `punjaci.json` (ODbL) has only the open snapshots, the `v` flags and the state
  chargers' status; the own-cable facts (also JP Putevi Srbije's) travel in `mreze.json`. Check after a change: the
  `?v=` hash of punjaci.json changes only when the snapshots or the checks change.
- **cene.json.** `price_table()`: tiers (one price list for the network, by power class) and `places` (a price
  recorded at a place: Orion, Spectra, eDrive, per-place rows). `guard_exact()` adds `places` copies with
  `guard: true` for older map code (the evolako.rs map until its script is replaced, the apps' first versions), which
  takes the only price recorded at a place even for the other current: DeLasol Lapovo has DC 50 and 75 kW in the app
  and AC 22 kW on the list, so the AC station gets a copy of the AC price. map.js skips `guard` entries and never
  takes a place price of the other current. The build prints every guard it adds.
- **tx.json.** English and Russian of the Serbian texts in the map data, from the translation memory (`map_tx()` in
  build.py, after the i18n pass); listed in the app feed as `files.map.tx`. The evolako.rs map reads it.

### 3.12 Logos (when a firm or network is added, or on request)

`static/assets/logos/<slug>.png` (firms) and `op-<slug>.png` (networks), max 360×160, trimmed. Source: the
company's own website (its header logo or apple-touch icon), never a logo site. The container cannot reach
most firm sites: fetch the image in the owner's browser (through `https://images.weserv.nl/?url=…` when the
site sends no CORS header, or a `zoom` screenshot with `save_to_disk` when nothing else works), bring the
raw file into the container, add the slug to `CHOICE` in `scripts/logos.py` (`dark` = shown on a dark tile)
and run it — it trims, resizes and rewrites `content/data/logos.json`. A company that asks for removal:
delete its entry from `CHOICE`, rerun, rebuild (the file itself can stay; nothing links to it).

### 3.13 Illustrations and video

Illustrations: `static/assets/img/<name>-<width>.webp` (480/800/1200/full); the build reads the sizes and
`fig(name, alt)` (templates) or `[[fig:name|alt]]` (Markdown) makes a responsive `<figure>`. Illustrations get no
caption (the owner dropped the „Ilustracija (AI)“ note on 26.09.2026); `/metodologija/#vesti` says in one line
that the guide illustrations are AI-made. Article front matter `image:` / `image_alt:` puts one under the lead;
`thumb:` sets only the small picture in the lists (`/vodici/`, the home page) without adding a figure to the page. The nine current
ones were generated in Higgsfield (gpt_image_2_5, high, 2k; about 2.75 credits each) and brought into the
container as full-size `zoom` screenshots of the image opened in the owner's Chrome (the container cannot
reach the CDN). A few images need no confirmation; a batch of many does (ask the owner first), and every
generation is reported with the credit count. News items use real photos, not illustrations (3.19).

Video: `content/data/video.json` (id, title, channel, poster = an illustration name; check titles with
YouTube oEmbed through WebFetch). `yt(id)` / `[[yt:ID]]` renders a poster; `bv.js` creates the
youtube-nocookie iframe only after a click (privacy policy promise — never embed a live iframe).


Guide cards (/vodici/, home "Vodiči", 28.10.2026): one set of thumbnails `static/assets/img/vd-<name>-480.webp`
(480x360, 4:3), mapped by URL in `CARD_IMG` in `build.py` (it overrides `thumb:`/`image:` for the card only; the
article keeps its own hero image). Style — studio still life on a light-grey background, an object or the same
generic white scale-model car (no brand look-alikes: generate with the existing model car as `image_references`),
no text, no logos. A new guide on a hub gets its own `vd-` thumbnail in the same style.

**Source and pool (01.12.2026).** All `vd-` pictures come from one Higgsfield archive, `predmeti-studio` (52 studio frames
of 28–29.10.2026, list in `claude/Higgsfield_Generacija_2026-11-17.md`; on the owner's Mac in
`Desktop/Автопостинг/Blokvolt + Evolako/13 Предметы на светлом фоне (студия)`). 38 frames were used whole on 28.10.2026;
the other 14 carry a model car that looks like a Tesla, so they are used only as crops without the car. The nine cards
added on 01.12.2026 (`vd-kineski`, `vd-nalog`, `vd-orion`, `vd-ne-radi`, `vd-beograd-nis`, `vd-beograd-subotica`,
`vd-zlatibor`, `vd-brzo-baterija`, `vd-trzni-centri`) and the pool are such crops: one object of a frame, the rest of the
frame replaced by its own grey background. The archive has no more whole frames in this style, and Higgsfield has no
credits (free plan), so new pictures come from the pool:

- `static/assets/img/vd-pool-01-480.webp` … `vd-pool-20-480.webp`, described in `content/data/vd-pool.json` (motif,
  topics, source frame, `same_frame_as` = the card made from the same frame, `used_by`).
  01–03 wallbox white / black / grey; 04 Type 2 cable; 05 CCS2 plug; 06 four plugs in a row; 07 DIN sub-meter;
  08 household meter; 09 circuit breakers; 10 service bell and a blank card; 11 alarm clock; 12 calculator; 13 rising wooden bars;
  14 fuel nozzle (darker background); 15 smartphone; 16 car key with a kraft tag; 17 blank licence plate; 18 white
  suitcase; 19 map with a coastline; 20 service bell. All free on 01.12.2026.
- **A new guide (scheduled task, no browser, no credits):** take the free pool entry whose topics fit best, put
  `"<url>": "vd-pool-NN"` into `CARD_IMG` (patch of build.py) and set `used_by` in `content/data/vd-pool.json` (write) in
  the same outbox item as the guide. Avoid the entry whose `same_frame_as` card sits in the same group when another fits.
  When no free entry fits or the pool is empty, map the guide to the nearest existing `vd-` card by meaning (two cards may
  share a picture). Never leave a card without a picture and never report „нужна миниатюра“ to the owner.
- New pool pictures (when Higgsfield has credits again, or from another archive): same style, 480×360 webp, the next
  number, an entry in `vd-pool.json`. Look at every picture at full size before it goes in: no car that resembles a
  brand, no seams of the cut-out background.
### 3.14 Company updates (/za-firme/) and corrections (/ispravka/)

Both forms post to `/api/zahtev` (stored in D1 `requests`). Readers come first and companies last (owner's decision,
25.09.2026): a firm page ends — after the similar firms — with one quiet line „Predstavljate ovu firmu? Ažurirajte
podatke“, a network page with „Vodite ovu mrežu? Pošaljite podatke“, and the footer has „Za firme i mreže“. No
company prompts in page heads, summary boxes or next to the facts. Publishing company-supplied
data: verify first (reply to the company-domain e-mail or call the number on its site — only with the
owner's permission while the outreach rule holds), then mark the data „prema podacima firme“ with the date
and log it in `izmene.md`. Ratings are never removed on a company's request unless they break the rules.

### 3.15 News (/vesti/) — Monday, Wednesday and Friday, by the scheduled news task

Everything about content is in `docs/NEWS_STYLE.md` (what counts as news, sources with RSS, checking, writing,
file format). The run:

1. Setup (§1), then `ls content/vesti/` — the newest file date is where to start looking.
2. Scan the sources of NEWS_STYLE §2 for news since then; choose at most three items; open the primary source of each.
3. Write the files; `python3 scripts/lint_sr.py content/vesti/<new>.md` must show 0 errors. Photo: leave `image:`
   out (the tag pool gives one) unless a photo in `content/data/foto.json` fits the item better (3.19).
4. If a news item changes a fact stated elsewhere on the site, update that page too (the procedures above) and add
   a line to `izmene.md`. If that page has an app layer (`content/app/<path>.json`, 3.38), update its numbers too.
5. `python3 scripts/i18n.py todo` → translate (3.9) → `bash scripts/pack.sh` with 0 segments left in Serbian.
   Then write the app layer of every new item — `content/app/vesti/<slug>.json`, hero (if the item has a key number)
   and a 2-line brief in sr/en/ru, numbers exactly as on the built pages (3.38, NEWS_STYLE §5) — and run
   `python3 scripts/app_layer.py --strict` (0 errors; `pack.sh` runs it too and stops on an error).
6. Check the new pages in `dist/` (and `scripts/qa/` at 390 and 1440 px), deploy (§5), commit (§6).
7. Report: one line per published item. Nothing new → say so, do not build or deploy.

No messages, comments or forms to anyone — the outreach rule of 3.7 applies to news work as well.

### 3.16 Usage analytics

- **Cloudflare Web Analytics** — switched on 25.09.2026 in Pages → blokvolt → Metrics → Web Analytics. Cloudflare
  adds its beacon (`static.cloudflareinsights.com`) to every deployment; no cookies, no storage in the browser.
  Numbers: Cloudflare dashboard → Analytics → Web analytics. Page views, referrers, countries, devices, Core Web Vitals.
- **Our visit counter** (07.10.2026, the owner's „деплой счетчика“) — the last block of `static/assets/bv.js` sends one
  request per page view (`fetch` with `keepalive`, `no-cors`, text/plain — no preflight; not `sendBeacon`: Brave's Shields
  drop cross-site beacons) to `/api/s/p` on the site itself (since 27.10.2026; before that straight to the bot's
  workers.dev address). The site's worker (`worker/_worker.js`, `visitHit`) hands the request on unchanged through the
  service binding `BOT` (Pages → blokvolt → Settings → Bindings → Service binding `BOT` → Worker `evolako-bot`,
  production; without the binding the hit is dropped with 204 and nothing else changes; test:
  `scripts/qa/schet_worker_test.mjs`) to the founders' Telegram bot (Cloudflare Worker `evolako-bot`, source and docs in the project:
  `claude/Evolako_CRM_Source_2026-09-29.md` → `src/counter.js`, `claude/Evolako_Bot_Telegram_2026-09-28.md`). Sent: host,
  path (no query), referrer host, utm_source/medium/campaign, page language, team mark. Not sent on other hosts
  (pages.dev previews) or from automated browsers (`navigator.webdriver` — Playwright QA). The worker keeps no IP:
  a daily-salted SHA-256 of IP + browser (`vid`) and of IP (`iph`), table `hits` in D1 `evolako-crm` (EU), 365 days.
  `?tim=1` on any page marks the browser as the team's own (`localStorage['evo_tim']`; `?tim=0` removes it); the
  morning report in Telegram (topic Stats) then leaves out that browser and everything from the same IP that day.
  Do Not Track / GPC are not checked: no cookies, no profile, nothing that follows a reader — like Cloudflare Web
  Analytics. CSP: same origin, so `connect-src 'self'` covers it (`build.py`, 3.17) — no worker address anywhere in the
  site's code. evolako.rs sends from its site code (since 28.10.2026 its own static build, repository
  `hemptoon/evolako-web`, branch `site-migration`; before that Webflow) to `https://app.evolako.rs/s/p` (a Pages
  Function of the app `evolako-app` with the same binding, same repository, since 27.10.2026). The privacy policy
  describes it (#merenje-poseta, second paragraph).
- **blokvolt.com** (STATCOM, 11.11.2026, the owner's word 16:54) — the same counter, the only measurement there (no
  third-party analytics, no ads; 3.26). `static/com/bvc.js` (≤ 1 KB, copied to `/assets/bvc.js` by `gen_com.py`, loaded
  `defer` by `templates/com2/base.html`, so on every page of the world shell, the local sections and 404; not in the
  `/embed/` widget) posts straight to `https://evolako-bot.mr-smekhov.workers.dev/s/p` (GitHub Pages has no worker,
  no CSP there). Only from `blokvolt.com` and `www.blokvolt.com`; not from other hosts, localhost or webdriver. The bot
  accepts the host only with a matching Origin; site key `blokvolt.com`; its own block in the morning report (people,
  sources, pages, countries, page languages). Team mark: https://blokvolt.com/?tim=1. Privacy: /about/ (EN/SR/RU,
  `content/com/counter_note.json`) and „Privatnost“ in the methodology page of every local section.
- **PostHog** (EU cloud) — prepared in the code, off while `analytics.posthog_key` in `content/data/site.json` is
  empty. `analytics.consent` (true since 25.09.2026, the owner's choice) picks the mode:
  - `consent: true` — every reader is measured **without cookies** (`cookieless_mode: 'always'`, nothing written to
    the browser) and sees a small banner „Odbij / Dozvoli“ (equal buttons, bottom right; `base.html`, `bv.js`).
    „Dozvoli“ stores `bv:consent=yes` in localStorage; from the next page PostHog runs with its cookie
    (`localStorage+cookie`, `person_profiles: 'identified_only'`) and **session replay** (`maskAllInputs: true`).
    „Odbij“ stores `no`. The privacy policy has „Promeni izbor o kolačiću“ (`data-bv-consent-reset`): it removes the
    choice and every `ph_*` cookie and storage key, reloads, and the banner shows again.
  - `consent: false` — cookieless only, no banner.
  Do Not Track or Global Privacy Control: PostHog is not loaded and no banner is shown. Automated browsers
  (`navigator.webdriver`) are not counted either. The privacy policy follows the mode: text between
  `<!--posthog-->`, `<!--noposthog-->`, `<!--consent-->`, `<!--noconsent-->`, `<!--cookieless-->` markers, and
  front matter `lead_consent` / `description_consent`; it promises replays are kept 30 days at most (PostHog free
  plan) — change that sentence if the plan changes.
  To switch on (the owner creates the account; never sign up or log in yourself):
  1. eu.posthog.com → new project; Project settings → Web analytics: turn on **Cookieless server hash mode**;
     Project settings → General: turn on **Discard client IP data**; Session replay: on (the site masks inputs
     itself); sign the DPA in the organisation settings.
  2. Copy the project API key (`phc_…`, public by design) into `analytics.posthog_key`, build, deploy, commit.
  3. The build then adds `<script id="bv-an">` (and the banner) to every page, the PostHog hosts to the CSP (3.17)
     and the PostHog texts of the privacy policy. Their EN/RU translations are already in the memory (added
     25.09.2026 from a QA build): `BV_QA_POSTHOG_KEY=phc_dummy python3 build.py` builds with a dummy key to look at
     the banner or translate new consent texts; build again without it before packing. Run `i18n.py prune` only
     after such a QA build, or it drops those translations while PostHog is off.
  QA with the banner: Playwright sets `navigator.webdriver`, so override it in an init script
  (`Object.defineProperty(navigator,'webdriver',{get:()=>false})`) and route the PostHog hosts to empty responses.
- **Events** — one entry point, `window.bvTrack(name, props)`; the same names are meant for the future apps.
  Every event carries `lang` and, on firm and network pages, `page` (`firm:<slug>`, `network:<slug>`).

  | Event | Where | Properties |
  |---|---|---|
  | `map_card_open` | map, a charger card opens | `station`, `network`, `verified`, `favourite` |
  | `map_filter` | map chip clicked | `filter`, `favourites` |
  | `map_zoom_in_tap` | map, a tap on several dots at once zooms in (3.11, no clusters) | `n` (chargers under the finger) |
  | `map_add_start` / `map_add_sent` / `map_add_dup` | „Dodaj punjač“ (3.11d): add mode opened, a charger sent, the nearby charger's card opened instead | `source`, `zoom` / `kind`, `photo`, `plugs` / `station` |
  | `map_search` | map search, 1,5 s after typing stops | `query` (≤ 60 chars), `results` |
  | `map_near_me` | „Blizu mene“ | `ok` |
  | `map_navigate` / `map_network_link` / `map_report_error` | card buttons | `station`, `network` |
  | `favourite_add` / `favourite_remove` | star on a card | `station`, `network`, `total` |
  | `checkin_sent` / `photo_sent` | drivers' reports | `station`, `network`, `status`, `rating`, `comment` |
  | `outbound_click` / `contact_phone` / `contact_email` | any link out, tel:, mailto: | `host`, `url` / — / `to` |
  | `form_sent` | /ispravka/, /za-firme/ | `form` |
  | `firm_card_open` | a firm card opened in a list (3.7b) | `firm` (slug), `list` (page path) |
  | `ad_click` | a booked ad (`aside.oglas`) | `ad` (the booking id) |
  | `calculator_used` | first change in a calculator | `calculator` |
  | `video_play` | YouTube poster clicked | `video` |
  | `language_switch` | language menu | `to` |
  | `currency_changed` | display currency switcher (3.29) | `from`, `to`, `surface` (`site`) |
  | `consent_choice` | cookie banner | `choice` (`yes` / `no`) |
  | `account_sign_in` / `account_sign_out` / `account_delete` / `account_settings` | /nalog/ (3.27) | `how` (`code` / `link`), `all`, the settings chosen |
  | `newsletter_signup` / `newsletter_confirm` / `newsletter_on` / `newsletter_off` / `newsletter_monthly` | /pregled/, the boxes, /nalog/ | `src` (page path), `where` |

  With PostHog on, page views, page leaves and clicks (autocapture) are recorded as well.

### 3.17 Security headers

`build.py` writes `dist/_headers` at the end of every build: HSTS, `X-Frame-Options: DENY`, COOP, a
Permissions-Policy (geolocation only for the site itself) and a Content-Security-Policy that allows scripts only
from the site, the SHA-256 hashes of the inline scripts found in the final HTML (calculators, search, /admin/),
Cloudflare Web Analytics and — when switched on — PostHog; `connect-src` also allows our visit counter (3.16). Map tiles come from `tiles.openfreemap.org`, videos
only from `youtube-nocookie.com`. A new third-party script, iframe, font or tile host must be added to the lists in
`build.py`, or the browser blocks it. `scripts/qa/cfserve.py` serves `dist/` with these headers, so CSP errors show
up as console errors in `scripts/qa/qa_all.py` and `map_ui_test.py`.

### 3.18 Favourite chargers and the card actions

The star on a charger card saves the station id in the reader's browser only (`localStorage` key `bv:fav`, at most 300
ids); the chip „Omiljeni“ and `/mapa/?f=fav` show them, and the map draws a green ring around them. Without an account
nothing is sent to the server; ids of stations that disappear from the map are dropped quietly. The privacy policy says
so. A reader signed in to "Moj BlokVolt" (cookie `bv_in`, 3.27) also keeps the list and „Moj auto“ in the account: the
map asks `/api/nalog/ja` once and, when the browser's list belongs to that account (`bv:fav-owner`), joins both lists
and sends every star as well; localStorage stays the offline copy. Nothing changes for readers without the cookie.

Filters: one-of chips (Svi, Omiljeni, Brzi, AC, CHAdeMO, Besplatni, networks) plus the switch „Potvrđeni“, which
combines with any of them (`?ok=1`; the old `?f=ok` still works). Card actions: „Navigacija“ opens Google Maps
everywhere (owner's decision 25.10.2026; before that Apple Maps came first on Apple devices), with the other apps
(Apple Maps on Apple devices, Waze) linked under it; a reader's own choice of app is kept as 'bv:nav2' (until 25.10.2026 'bv:nav', which also stored the old Apple Maps default, so it is ignored); „Podeli“ uses the
system share sheet or copies the `/mapa/#<id>` link. A price whose date is more than a year old gets the warning
`p_old` (the Evolako app shows the same marker).

Since 28.09.2026 the map also has:
- **Tesla** — since 25.10.2026 no separate „Imam Teslu“ switch: a Tesla in „Moj auto“ (or `?tesla=1` for one view)
  makes the Tesla-only chargers usable and free for the reader (by drivers' reports, `fee.free: tesla` in dopune.json),
  as on the evolako.rs map. Without it the two Superchargers are grey pins with „T“, „Samo Tesla“ in the list, and not
  in „Besplatni“; the card says „Vozite Teslu? Izaberite je u „Moj auto“…“. The map removes the old `bv:tesla` key.
- **Prices next to the pins** from zoom 12 (`pt-pr` layer, ASCII only — the map font has no other glyphs
  everywhere; placed around the pin, never over a pin or another label, 3.11): `0 RSD`; receipts of that very charger younger than 90 days as `56-60 RSD/kWh` (they win over the
  network's tariff for the power, also in the card); otherwise `~68 RSD/kWh` = RSD/min × 60 ÷ the power a car
  really gets on that class (DC 30→30, 50→45, 60→50, 110–120→90, 150–180→100, 240→130 kW, interpolated
  between; AC → 11 kW); `?` when the price is unknown. The card shows the same estimate in words.
- **Gde tačno** in the card: address (or „Adresa nije poznata — koristite koordinate“), venue and how to find
  the charger (dopune.json), coordinates with „Kopiraj“, DMS for car navigation, Plus Code (computed in
  map.js), and where the point comes from (network list, OpenStreetMap, Open Charge Map, only the car park).
- Hours and access as badges under the verification line, a note box under the price, and the owner's link
  (with its label) in the sources line. Names from Open Charge Map lose the "Charge&GO -" prefix on screen.
- `?qa=1` exposes `window.bvMapQa()` (the pin properties) for `scripts/qa/map_extra_test.py`.

Since 06.10.2026 (test: `scripts/qa/map_v2_test.py`, with the three tests above):
- **Najbliži punjač** — a button on the map (computer) and next to „Moj auto“ (phone): the three nearest chargers a
  driver can use (works, not Tesla-only, not closed now, confirmed unless the reader asks for the rest; the chip filter
  counts, the search and the visible part of the map do not), straight-line distance, a big route button for the first.
  The location stays in the browser. `?najblizi=1` / `=brzi` opens it (asks first unless the browser already allows
  the location). Route links: Google `dir/?api=1&destination=…&travelmode=driving&dir_action=navigate`, Apple
  `?daddr=…&dirflg=d`, Waze `ul?ll=…&navigate=yes`; the app the reader used last is remembered (`bv:nav2`).
  `?qa=1`: `window.bvNearQa(lat, lon, nep)`.
- **Moj auto** — the reader's car (`bv:car` = {id, cons, cab, opt}; the list is `/assets/map/auta.json` from
  `content/data/ev-specs.json`, open sources with attribution; ev-database.org is not used — its terms forbid it).
  With a car: RSD/km in the list, pins and card, sorting „Najjeftinije za moj auto“, what the car really takes
  (AC: phases × current of the post, DC: the car's 10–80 % average, at most 88 % of the station), charging losses
  (DC 96 %, AC 84–92 %), start fees spread over half the battery, winter consumption (Dec–Feb, half in Nov and Mar),
  a cheaper connector here or a ≥ 40 % cheaper charger within 10 km, petrol (calculator's fuel price) and home at night
  (EPS lower tariff, green/blue zone). A Tesla makes the Tesla-only chargers usable. `?qa=1`: `window.bvCostQa(id)`.
  Signed in, the car is the account's (`car_id`, `car_cons`, `car_cab`, `car_opt`, 3.27): the map takes it on load (a car
  not on the list = no car here), sends every change made in its dialog, and an account without a car takes this
  browser's (unless `bv:fav-owner` is another account's).
- **„Kako se puni ovde“ as a scheme** (owner's decision 25.10.2026, `map.js` howOf/howHtml, the same in `evomap.src.js`): 2–4 steps
  with an icon and a few words, up to three facts, the network's app links, the full `kako` text and sources folded under
  „Detaljno i izvori“. Steps and facts are `kako.steps` / `kako.facts` (`{"i": icon, "t": text}`, icons: app, qr, plug, stop,
  play, card, receipt, noacc, user, timer, free, ok, eye, desk, rfid, car, list, cable, park, info) in
  `content/operateri/<slug>.json`, short versions of the dated `start`/`pay`/`guest`/`after` lines — change both together.
  Every other charger in Serbia gets a general scheme, labelled „Opšte uputstvo“, chosen from dopune.json: `ax.how`
  card-desk / rfid / staff, then guests or customers only, then free, else an unknown network (look for the network and
  the QR code on the charger); an AC-only charger without `cab.own` adds „AC punjači često nemaju kabl“. Never write a
  network's real steps into the general texts. Step captions at most 28 characters (the test fails above that); facts never
  repeat the price box (price, start fee, idle fee); only App Store / Google Play are buttons (this device's store first),
  the network's websites are under „Detaljno“. **Priključci** (owner, 26.10.2026): tiles, one per plug and current
  („CCS2 · DC · 30–75 kW“, ×n), as many in a row as fit, each with a drawing of its plug (`PLUG`, the same stroke as the
  other icons; DC on the volt tint). With „Moj auto“ a plug that does not fit the car is faded („ne odgovara“), a fitting one
  says „vaš auto“ (`plugFit`: DC by the car's plug, CHAdeMO only for CHAdeMO cars, Tesla plug only for a Tesla; Type 2 AC always;
  household sockets unmarked). Card order since 26.10.2026: title, verification, tags, network, Priključci, Cena, Kako se
  puni ovde, „Izdvojeno“ (moved below the how-to: the driver first sees how to charge), status, Gde tačno. evolako.rs keeps
  its own home-charging box inside the price. Test: `scripts/qa/map_kako_test.py` (a scheme for every charger, the
  sample of each kind, nothing wider than the card in SR/EN/RU on computer and phone) and `evomap_test.py`.
- **Card**: per-connector prices from the network's app (`pr`), „Kako se puni ovde“ (the network's `kako`), badges for
  hours with „sada radi do … / zatvoreno, otvara u …“ (Serbian time), „Ponesite svoj Tip 2 kabl“ and parking; closed
  stations are faded on the map and marked in the list. „Izdvojeno“: one line about charging at home at night with one
  link to Evolako (`utm_campaign=kartica`, the page language travels as `lang=`); the map's attribution says „Mapu
  održava tim Evolako“. Since 24.10.2026 the same words stand under the title in the side panel (`.map-by`, the Evolako
  mark from `/assets/logos/evolako.png`, link `utm_campaign=zaglavlje`, event `map_evolako` with `from: zaglavlje`).
  The wording stays „Mapu održava tim Evolako“ — never „partner“ or „ljubaznošću“: both brands belong to the same
  owner, /o-sajtu/ says so, and a „partner“ would contradict it.
- **Drivers' short answers**: after „Radi, uz problem“ / „Ne radi“ a reason chip (`why`); then three optional questions
  (cable on the charger / own, parking free / paid, hours 0–24 / limited) → `POST /api/stanica/<id>/podatak`
  (D1 table `facts`; shown as „Vozači javljaju“ when two different drivers agree within 60 days).
- **„Punjači na putu“** (owner's decision 24.10.2026; `map.js` rt*, the same in `scripts/evomap/evomap.src.js`): the
  reader types a destination (and a start, empty = their location); places come from Photon (`photon.komoot.io`, `lang=en`,
  `default` on /ru/), the route from OSRM on the FOSSGIS server (`routing.openstreetmap.de/routed-car`, light use only,
  attribution and „Ispravi mapu“ link required). Both hosts are in the CSP `connect-src` (build.py). Rows: DC ≥ 50 kW, not
  „Ne radi“, not Tesla-only (unless „Moj auto“ is a Tesla, here and on evolako.rs), usable by the chosen car; within 2/5/10 km
  of the route (straight line), ordered along the route; confirmed only unless the reader asks; chips and search do not
  count. The longest stretch without a fast charger is shown from 100 km. The route stays drawn while its panel or a card
  opened from it is open (phone: „Prikaži rutu na mapi“ hides the sheet and keeps the route); „Najbliži punjač“ and „Moj
  auto“ clear it. Nothing is stored or sent to our servers; the privacy policy says what the two services get.
  `?qa=1`: `window.bvRouteQa()`, `window.bvRouteLineQa(line, km, r, nep)` (evolako.rs: `evmRouteQa`, `evmRouteLineQa` — the
  same rows for the same line). Tests: `scripts/qa/map_route_test.py`, `scripts/qa/evomap_route_test.py` (fixed Photon and
  OSRM answers). The apps do not have it yet (owner, 24.10.2026: after the App Store review).
- **Since 27.10.2026: the destination picked on the map** (owner's request 26.10.2026: „Niš“ could not be typed on a
  keyboard without š, and a long press on Niš did nothing; `map.js` rtPopOpen/rtPress/placeAt, the same in `evomap.src.js`).
  A tap on a city/town/village/hamlet/suburb name of the base map (OpenFreeMap vector tiles, source layer `place`, name in
  the page language: `name:sr-Latn` / `latn(name)` on SR, `name:en` on EN, `name:ru` on RU), a long press (touch: 550 ms,
  cancelled by a move over 10 px, a second finger, a drag or a zoom) and a right click (the browser's menu never opens over
  the map) open a small popup at that place: the name, „Punjači na putu dovde“ (the panel opens with the destination filled
  and the route runs at once from the reader's location or the start already set) and „Polazak odavde“ (sets the start; runs
  when a destination is there). The button says „dovde“, not „do {name}“: Serbian would need the genitive („do Niša“); the
  name is the popup's title and in the button's aria-label. A tapped name is read from the tiles and sent nowhere; a pressed
  point is named by Photon reverse (`photon.komoot.io/reverse`, the point with 5 decimals, `lang` as the search), „Izabrana
  tačka 44.1234 / 20.5678“ when that fails (6 s). A press or tap on a charger keeps opening the charger; nothing opens while
  „Dodaj punjač“ places its pin or on a map without the route button (the country maps of blokvolt.com). Escape and × close
  the popup; on a computer the focus goes to its first button. The route panel says it under the lead (`rt_tip`).
  **Search without diacritics:** Photon's answers are re-ranked — `osm_key` place first (city > town > village > other
  places), then the rest in Photon's order; on top the towns of `scripts/map_data.py` TOWNS (`cfg.towns`; a copy in
  `evomap.src.js`, `evomap_route_test.py` checks it is the same) whose folded name (`sfold`: lowercase, no diacritics,
  đ→d, Cyrillic→Latin) equals the typed text or starts with it (Photon's own entry for that town when it has one, else the
  town from the list, Serbian Cyrillic on /ru/): „Nis“, „Cacak“, „Uzice“, „Zajecar“, „Ниш“ give Niš, Čačak, Užice,
  Zaječar first, in the suggestions and on Enter. Privacy texts (`rt_privacy`, /mapa/ „Odakle su podaci“, the privacy
  policy) name the pressed point. Tests: `map_route_test.py` and `evomap_route_test.py` (a `place` feature mocked under
  one pixel, the long press through CDP touch events, right click, reverse lookup and its failure, drag / two fingers /
  short touch do not open it, a long press on a charger opens the card, the diacritic-free search on SR/EN/RU).

### 3.19 News photos (only in a run with the owner's browser)

Every news item shows a real photo: on `/vesti/` (thumbnail), under the lead of the item (with caption and credit),
on the home page, in „Najnovije vesti“, as `og:image` (1200×630 JPEG) and as the RSS enclosure. No AI images for
news. Files: `static/assets/img/<name>-{480,800,1200}.webp` and `static/assets/og/foto/<name>.jpg`; credits in
`content/data/foto.json` (`src`, `au`, `page`, `lic`, `licurl`, `cap`, `alt`, `file` for Commons). The build stops
when a photo has no credit or a news item names an unknown photo.

- **Which photo.** Front matter `image: <name>` picks one; without it the build takes a photo from the tag's pool
  (`pools` in `foto.json`), oldest item first, never the photo of one of the three items before, so older items
  keep theirs when new ones arrive. The scheduled news task only uses photos already in `foto.json` (it has no
  browser): `image:` only when a listed photo fits the item better than the pool (a BYD item → `vest-byd-atto-3`).
- **Sources.** Unsplash — free photos only, never Unsplash+ (the search API marks them `premium`/`plus`; brand
  accounts such as charger makers are skipped for neutrality); Wikimedia Commons — CC0, CC BY, CC BY-SA. Never
  media, press or dealer photos, never a search-engine find. Author and licence exactly as on the photo page.
- **Honest captions.** `cap` says what the photo shows and where, only as far as the photo page or the picture
  proves it („Brzi punjači u Innerbrazu, Vorarlberg, Austrija“, „Gradska kuća u Novom Sadu“). It never claims to be
  the place, charger or car from the news. Unknown place → no place. CC BY / BY-SA get „isečeno“ (the crop is a
  change the licence asks to mark). No readable number plates or recognisable faces in the frame.
- **How (25.09.2026).** The container cannot reach Unsplash or Commons. In the owner's Chrome: on unsplash.com,
  `fetch('/napi/search/photos?query=…&per_page=20')` (drop `premium`, `plus`, `sponsorship`); on
  commons.wikimedia.org, the API (`generator=search&gsrnamespace=6&prop=imageinfo&iiprop=url|size|extmetadata`).
  Show candidates as a grid of thumbnails over the page and pick from a screenshot. Then show the chosen one at
  exactly 1200×675 CSS px (`object-fit:cover`, `object-position` to choose the crop; Unsplash `?w=2400&q=90`,
  Commons the original file), and `zoom` the region `[0,0,1200·r,675·r]` with `save_to_disk`, where r = screenshot
  frame width ÷ `innerWidth` (0.92 on 25.09, 0.80 on 26.09 — check each time) — about 1455×818 px. Never pass
  `scale` when saving. Look at every capture before using it. A larger image (the home hero) is captured in tiles:
  show it at ~1456 CSS px wide, move it by whole CSS px between four `zoom`s of the same region and stitch them.
- **Not only news.** The list thumbnails (`thumb:`) are in `foto.json` too, outside the pools, so they appear in
  the credits list on `/metodologija/`. The home hero is not (since 06.10.2026): `pocetna-punjenje-v2-*.webp` is an
  AI photo (Higgsfield GPT Image 2.5, 2k; plate reads BLOKVOLT, no real plate, no blur), cropped 2308×1520 from the
  original on the branch `media-raw-2026-09` (`media-raw/pocetna-hero-2026-10-06.png`, crop x 380–2688); the
  `/metodologija/#vesti` sentence about AI illustrations names it. The old Unsplash files `pocetna-punjenje-*` stay
  in `static/` unused. Its frame is set by `.hero2-home` in `bv.css` (aspect 2308/1520, phones 3:2).
- **Files.** `python3 scripts/news_photo.py <capture.png> <name>` writes the three WebP sizes and the OG JPEG.
  Add the entry to `foto.json` (and to a pool if it suits a tag), then the build: the caption+credit and the alt
  text become translation segments (3.9); `/metodologija/#vesti` lists every photo with its credit
  (`[[fotografije]]`), so a pool photo's caption is already translated before an item uses it.

### 3.20 Web app, offline pages and the Android app

The page `/aplikacija/` (26.09.2026): download block with the APK size and version from `content/data/app.json`,
three phone screenshots (`scripts/qa/app_shots.py` renders them from the local build; rerun after a visible
change to the home page, the station card or the prices page), a QR code (`static/assets/app/qr-aplikacija.svg`,
made once with the `qrcode` package — not a build dependency), steps, iPhone and computer, questions and the file
hashes. The footer shows two buttons whenever `app.json` has an `apk` (28.09.2026): „Aplikacija za Android (APK)“ →
`/aplikacija/` and „Web-aplikacija za iPhone i računar“ → `/aplikacija/#iphone`. No App Store or Google Play badges
until there is a store page (the stores' rules allow only their download or pre-order / pre-registration badges,
linked to the listing).

- **Web app.** `static/manifest.webmanifest` (name, colours, icons in `static/assets/app/` drawn by
  `scripts/app_icons.py` from the favicon, three shortcuts) and `static/sw.js`, registered by `bv.js` on https. The
  service worker is network-first: when online nothing is served from its cache. It keeps the last 40 pages and the
  assets they used, so they open without a connection; any other page gets `/offline` (`static/offline.html`, SR/EN/RU
  in one file, not translated by `i18n.py`; always the URL without `.html` — Pages redirects `.html`, and a redirected
  response cannot answer a navigation). It never touches `/api/`, `/admin/` or other sites. `_headers`: `sw.js` no-cache.
  Change the cache names (`bv-core-2` …) only when `CORE_FILES` or the offline page change. Kill switch: replace
  `sw.js` with one that calls `self.registration.unregister()`.
- **Android app** — a Trusted Web Activity, package `rs.blokvolt.app`: it opens `https://www.blokvolt.rs/?src=android`
  full screen in Chrome (or another browser with TWA support; otherwise a Custom Tab). No permissions, no data of its
  own; content and updates come from the site. The Android project is `android/`, generated 25.09.2026 with
  `@bubblewrap/core` 1.25 from `android/twa-manifest.json`, plus a themed-icon layer (`ic_monochrome`) and
  `mavenCentral()` instead of jcenter. Icons come from `static/assets/app/`.
- **Build.** The container cannot reach Google Maven or Gradle (proxy), so the app is built by GitHub Actions:
  `.github/workflows/android.yml` runs on every push that changes `android/**` and puts the **unsigned** APK and App
  Bundle into branch `android-build`, folder `<versionName>-<versionCode>/` with `SHA256SUMS`.
- **Sign** (in the container): `apt-get install -y apksigner zipalign`;
  `git fetch origin android-build && git show origin/android-build:<v>/app-release-unsigned.apk > in.apk`;
  `zipalign -p -f 4 in.apk aligned.apk`;
  `apksigner sign --ks <jks> --ks-key-alias blokvolt --ks-pass file:<pw> --key-pass file:<pw> --out blokvolt.apk aligned.apk`;
  `apksigner verify --print-certs blokvolt.apk`. App Bundle for Google Play:
  `jarsigner -keystore <jks> -storepass:file <pw> app-release.aab blokvolt`.
- **Key.** `blokvolt-android.jks` (PKCS12, alias `blokvolt`, RSA 2048, valid until 2056), certificate SHA-256
  `AA:62:B4:08:E9:FA:69:4E:FB:89:57:99:8E:29:FF:93:4C:6F:DF:CA:71:CA:32:75:F8:B0:0D:82:EE:6A:17:21`. The owner keeps
  the file and its password (handed over 25.09.2026); they never go into the repo, the project docs or a chat log.
  Every update of the APK from the site must be signed with this key, or phones refuse to update. On Google Play
  it is the upload key (Play App Signing); add Play's app-signing certificate to `assetlinks.json` then.
- **On the site.** `static/.well-known/assetlinks.json` (the certificate fingerprints; without it the app shows a URL
  bar), the APK at `/aplikacija/blokvolt.apk` (`static/aplikacija/`), its data in `content/data/app.json`
  (version, code, size, SHA-256, certificate, date) and the page `/aplikacija/` (Android download, iPhone and
  computer instructions). `_headers` serves the APK as `application/vnd.android.package-archive`, attachment.
- **New version.** Raise `versionCode` and `versionName` in `android/app/build.gradle` and `android/twa-manifest.json`,
  commit (§6), wait for the workflow (~5 min, green check on the commit), sign, replace the APK and `app.json`,
  build, deploy, commit. Android developer verification for apps installed outside Google Play becomes mandatory
  worldwide in 2027: before then the owner registers as a developer, or the APK on the site stops installing on
  certified phones.

### 3.21 Automatic checks (GitHub Actions) and the shared quality system

Since 26.09.2026 `.github/workflows/site-checks.yml` checks the site without anyone in a chat:

- **build** — on every push to `main` (except `android/**`) and by hand: `build.py`, `i18n.py todo` must print
  `en 0` and `ru 0`, `check_links.py`, `gen_com.py` (blokvolt.com builds, no broken link), `lint_sr.py --all-news`, `app_layer.py --strict` and its test (3.38). A red build means the last commit broke something
  that the next deploy would publish: fix it before deploying.
- **live** — every night at 02:17 UTC and by hand: `scripts/qa/live_smoke.py` against www.blokvolt.rs and
  blokvolt.com (home, /serbia/, /hr/, /hr/karta/, /ba/, /me/ and the Croatian map data) — key SR/EN/RU pages and their markers, a rotating slice of the sitemap (every page about once in
  two weeks), `/api/zdravlje` and `/api/stanice`, the APK against `app.json` (size, SHA-256), `assetlinks.json`,
  security headers, TLS certificates, the apex redirect, the data date in the footer and the latest news date,
  and DNS through dns.google: name servers of all four domains, SPF/DMARC/MX, the DS of blokvolt.rs. Levels:
  FAIL fails the run (a visitor or a mail server would notice), WARN is shown only (known and pending: no DS yet,
  DMARC `p=none` on the .com domains, no anti-spoofing records on evolako.rs, news older than 21 days, footer
  date older than 40 days). When a pending item is done (DS added, DMARC raised), make its WARN a FAIL.
- Run it by hand in the owner's browser: Actions → Site checks → Run workflow. Locally:
  `python3 scripts/qa/live_smoke.py --base http://127.0.0.1:8787 --local` (pages, APK, headers of `dist/`).
- **Pregled tick** (`.github/workflows/pregled-tick.yml`) is not a check but the newsletter's clock: 12 times a day it posts
  to `/api/posta/tick` (3.27, "Sending the issues"). A red run means the worker did not answer, or answered 503 (`mail_off`:
  `RESEND_API_KEY` is missing while the newsletter is on; `no_index`: the deploy has no `/pregled-mail/index.json`).
- **Status badges** (plain SVG, readable with WebFetch): `…/actions/workflows/site-checks.yml/badge.svg?event=schedule`
  (live) and `…?event=push` (build) under `https://github.com/hemptoon/blokvolt-rs`. GitHub e-mails a failed
  run to the owner.
- **Accessibility** (`.github/workflows/a11y.yml`, every night at 02:47 UTC and by hand): axe-core and three keyboard/zoom
  checks on both live sites — 3.41. Its own badge (`…/actions/workflows/a11y.yml/badge.svg`), so a contrast finding never
  hides a red live check.
- **Shared quality system.** These checks are the BlokVolt part of the system of both projects described in the
  project doc `claude/Evolako_BlokVolt_Sistema_Kachestva_2026-09-26.md`: nightly run on the owner's Mac (04:30),
  the morning QA review task (08:10) that writes findings to `claude/QA_Log.md`, and the morning Telegram report
  (Worker `evolako-report`). The morning review reads the two badges and, on red, the run summary. Do not build a
  second report or alerting channel for BlokVolt.

### 3.22 App content feed (/app/v1/manifest.json)

The BlokVolt apps (iOS first, Android later; repository `~/dev/blokvolt-app` on the owner's Mac) render the site's
own texts and numbers natively and offline. `scripts/app_feed.py` makes them at the end of `build.py`, from the
finished Serbian, English and Russian pages:

- `dist/app/v1/manifest.json` — what exists and the version (`?v=<hash>`) of every file; served with a 5-minute cache,
  CORS open, `noindex` (`_headers`, rule `/app/*`).
- `dist/assets/app/v1/<lang>/guides.json`, `news.json`, `networks.json`, `firms.json`, `pages.json` and
  `dist/assets/app/v1/data.json` (calculator numbers, language-neutral); the map files stay in `/assets/map/` and are
  listed in the manifest. Everything under `/assets` has a one-year immutable cache, so the apps always go through the
  manifest.
- Guides, data pages and news also carry `app`: the short visual layer the apps show above the page (3.38).
- A page becomes blocks (`h2`, `h3`, `p`, `ul`, `ol`, `summary`, `img`, `table`, `details`, `quote`, `callout`,
  `video`, `facts`, `links`, `doc`, `note`) with limited Markdown inline (`**bold**`, `*italic*`, `[text](URL)`,
  `` `code` ``). Links stay absolute; the apps open the ones they know natively.

Since 06.10.2026 the manifest's `api` has `kurs` (`/api/kurs`, the NBS rate of the display currency, 3.29) and `data.json`
has `fx`: the fallback rate in the same format (`stale: true`) for an app that has no network yet.

The contract is `Docs/FEED.md` in the app repository; schema `blokvolt.app/1` (both additions are new optional fields,
no new version) — add them to `Docs/FEED.md` there with the next app change. A change that removes or renames a
field, a block type or a file is a new version (`/app/v2/`) — v1 stays until the apps in the stores have moved on.
After a build, `python3 -c "import json;print(json.load(open('dist/app/v1/manifest.json'))['files'].keys())"` is a
quick look; the app's own tests read a snapshot of the feed (`Fixtures/`).

### 3.23 Map data of the region (branch region-data) — monthly, by itself

`.github/workflows/region-data.yml` runs on the 3rd of every month at 03:41 UTC, when the workflow or
`scripts/region_fetch.py` changes on `main`, and by hand (Actions → Region data → Run workflow). For HR, BA, ME, MK,
AL, XK, SI and RS it writes one commit to the branch `region-data` (replaced every run, never edited by hand):

- `<CC>/osm.json` — every `amenity=charging_station` of OpenStreetMap inside the country's own boundary relation:
  first from the Geofabrik country extract (daily) cut with osmium; if that fails, from the public Overpass servers
  (one round over three mirrors; a mirror with a database older than 72 h or an empty answer does not count); if
  both fail, the previous file is kept and `meta.json` says so. Mappers' names and ids are removed. ODbL 1.0.
- `<CC>/ocm.json` and `referencedata.json` — Open Charge Map from its public export (github.com/openchargemap/ocm-export).
- `meta.json` — when, from where (`source` geofabrik / overpass, `server`, `timestamp_osm_base`), how many.

The build containers cannot reach Overpass, Geofabrik or the GitHub API; raw.githubusercontent.com works. Locally:
`python3 scripts/region_map.py --fetch` copies the branch into `content/com/region-data/` (ignored by git) and writes
`content/com/local/<cc>/stanice.json` (committed) for HR, BA, ME, AL, XK, MK; without `--fetch` it reuses the copy.
Merging: records of one source closer than 40 m are one site; an OSM and an OCM record are one site within 200 m when
both name the same network, otherwise within 60 m (100 m with the same name) with the same top power or a matching
name. Networks come from per-country rules on name, operator, brand and network (`NETS`); Tesla Destination
chargers (OCM, AC only) are shown as the host's Type 2 for guests; OCM records of providers with a non-commercial
licence, private and planned or removed points are left out; Cyrillic addresses are shown in Latin on the Latin
pages (North Macedonia stays Cyrillic) and country names are cut from addresses. Town names are written as the local
pages write them (`TOWN_FIX`: Tirana → Tiranë, Skutari → Shkodër, Prishtina → Prishtinë, Skopje → Скопје) and the
other spellings stay searchable as aliases (`al`); a name that only says "charger" ("EV Charging Station",
"Karikues elektrik", "punjač za električna vozila") counts as no name (`GENERIC_NAME`), so the card shows the
network or the street; "Tesla Taxi" chargers in Kosovo are not Tesla's network. Every station is "from open data, not checked one by one".
blokvolt.com takes the new data by itself at the next run of its workflow after the branch moves (usually within a few
hours; its workflow runs `scripts/com_maps.py`, 3.10). The committed lists here (`content/com/local/<cc>/stanice.json`, used by the region layer of /mapa/, 3.25) are
refreshed with the monthly update: `python3 scripts/com_maps.py`, build, commit. The station counts in the texts follow
the data by themselves.

#### 3.23b Hand corrections of the region's stations (`content/region/ispravke.json`, since 09.11.2026)

The open data of the neighbours has duplicates, dead records and stations that a network's own list confirms. Checked
corrections live in `content/region/ispravke.json`, one entry per line: `{cc, id, action, set | src | dup_of | station,
source_url, checked, note}`. `scripts/region_map.py` applies them every time it writes `content/com/local/<cc>/stanice.json`
— the monthly refresh (3.23), `com_maps.py` in the hourly build of blokvolt.com (3.10) and `--fixes-only` (applies the file
to the committed lists without the region-data cache). So a correction survives both.

- `remove` — only with proof: closed or removed; not on the network's own list **and** deleted in OpenStreetMap; not a
  car charger (bicycles); a record that cannot exist (address in another country); or a duplicate (`dup_of` = the record
  that keeps the site; the removal is skipped when that record is gone, and is a no-op when the merge already joined
  them). "No confirmation found" is never a reason.
- `patch` — fields `n a t lat lon net opn c dc ac acc v al` (`set`) and sources to add (`src`, as in stanice.json). `v` =
  `{"s": "ok", "by": ["mr" | "te" | "own"], "d": …}` only with the network's or owner's own list or page (3.11b): never from
  news, blogs, OSM/OCM edits or the closed aggregators (Google Maps, PlugShare, Chargemap). No `prob` in the region.
- `add` — a station with an official source (`station` in the stanice.json format). When the id is already in the data
  it becomes a patch of that station (except the point); a station within 60 m of another one is not added (warning).
- An id is found by the station's own id or any OSM/OCM record merged into it (from its `src` URLs). A correction whose
  station is not in the data prints `<CC>: ispravke.json: … (skipped)` — a warning, never an error; look at it at the next
  monthly refresh and remove the entry when the source has fixed itself. Each run prints
  `<CC>: hand corrections: removed N, changed N, added N, warnings N`.
- An unknown key or a missing `source_url`/`checked` stops the script. New entries: the same rules for every network.
  Log a real change in `izmene.md`. Croatia's ELEN (HEP) publishes its locations on its own Etrel portal
  (`myhep.etrel.com/DuskyWebApi//noauthlocations?…&searchRadius=…`, details `noauthlocation?Id=`): 230 on 16.11.2026 —
  a station within 60 m gets `v` mr, a missing one is added at the portal's own point (ids `kar4-hr-hrhep-<code>`).
  The first set (270 entries: B1–B3 checks, MAPFIX 09.11.2026) matched the region-data
  of 03.11.2026 without a warning. The words "Potvrđeno … na stranici mreže" of the blokvolt.com cards are `v_mr`, `v_te`,
  `v_own` in the section strings.
- **Monthly check of the region** (last 25.12.2026): read the networks' own lists again, move `d`, `upd` and `checked` of the
  entries they confirm, then `python3 scripts/com_maps.py` (needs 0 warnings) and look at what the lists have and the map does
  not. Lists: ELEN (above; use its codes to tell neighbours apart — Križ Jug `01021` and Križ Sjever `01020` are 221 m apart),
  Tesla (`/findus/list/chargers|superchargers/<Country>`; the Bosnian list also has the marinas Frapa in Dubrovnik and
  Rogoznica), Qelo, Lidl Croatia (37 stores with their charger model in the PDF linked on `lidl.hr/c/e-punionice/s10038053`:
  the same file name = the same list; Brave shows it, its text cannot be read by a script),
  Lidl Slovenia (63 stores), e-GO (in OSM the brand is e-Go and the operator Moon Power), EP BiH (PDF of 20.04.2026), EVN
  (64 rows), and the owners' pages in the file. Eleport no longer publishes a price list per station, Ionity's page is a summer
  campaign: those five keep their November dates.
- **A list with addresses only** (Lidl Croatia and Slovenia, EVN): take the point from OpenStreetMap (Nominatim: the shop, hotel
  or fuel station with the same name or house number; one request in two seconds, never the network's Google Maps link), ids
  `kar12-<cc>-…`. An unnamed charger within 80 m of the store is the store's own: patch it instead of adding a second one.
  No exact object — no point: not on the map yet are 4 Lidl stores (Umag Poduzetnika 3; Murska Sobota, 47 m from another
  charger; Ljubljana BTC; Koper Kolodvorska 5) and 20 EVN places (Bitola, Bogdanci, Delčevo ×2, Kičevo, Kratovo, Kumanovo ×2, Ohrid
  airport, Prilep, Probištip, Radoviš, Struga, Strumica ×2, Tetovo; in Skopje Saraj, Hrom, Gazi Baba, Čair, Sky parking).

### 3.24 Help (/pomoc/)

Nineteen short answers for drivers and companies, one Markdown file each in `content/pomoc/` (front matter: id, title,
h1, description, lead, kicker, section — `mapa-i-podaci`, `doprinos`, `aplikacija`, `firme-i-ispravke` — order, path
`/pomoc/<slug>/`, updated, related, shots, published, modified), rendered by `build.py` with `templates/pomoc.html`
and the hub `templates/pomoc_hub.html` (sections, the six most asked questions `POMOC_TOP`, a filter box). Linked from
the footer ("Pomoć"), the text under /mapa/, /aplikacija/ and /ispravka/. Rules:

- The text describes the site as it is. A question the owner has not decided (response times, limits, what to
  announce) is not written as a promise; write the neutral version and list the decision in the report. `build.py`
  refuses a page with `[ODLUKA` or `[PROVERITI` left in it.
- No counts, prices or dates that change with the data (they would go stale here); say where the reader sees the
  current value (the map's footer line, the card). The quoted interface labels must match the site (`MAP_T` in
  `build.py`, the forms): after changing a label, grep `content/pomoc/` for the old one.
- Pictures: a line `[[shot:<id> | <alt>]]` shows `static/assets/img/pomoc-<id>-<w>.webp` at its natural size with the
  alt text as the caption, and is left out while the picture is missing. `scripts/pomoc_shots.py` makes them from
  `dist/` (cfserve on 8787): phone crops at 390 px, desktop crops at 1440 px, double density; `/api` answers with
  invented sample data and forms are filled with invented data — mark such captions "(primer)". Retake the pictures
  when the map card or a form changes (`python3 scripts/pomoc_shots.py <id> …`). Not made yet (need an Android
  emulator, the iOS simulator, a real Chrome or the map tiles): android-*, ios-*, desktop-instaliraj, mapa-pregled,
  mapa-legenda, mapa-cene-pored-tacaka, mapa-prijava-poslato, foto-dobro-lose.
- Diagrams are HTML (`<div class="flow">`, `<div class="conns">` in the Markdown) so that they are translated with the
  page; the connector pictograms are inline SVG without text.
- "Da li vam je ovo pomoglo?": the vote goes to `/api/zahtev` with `kind: pomoc` (no name, no e-mail); votes are
  stored in `requests` with status `vote` (outside the moderation queue), an optional note after "Ne" as a `new`
  request (shown in the admin queue). Totals: `GET /api/admin/pomoc` with the owner's key.
- English and Russian through the translation memory as usual (3.9).

### 3.25 The region on /mapa/ and the map data for other sites

- **Neighbouring countries.** `build.py` writes `/assets/map/region.json` from `content/com/local/<cc>/stanice.json`
  of HR, BA, ME, AL and MK (not XK: blokvolt.rs does not list Kosovo, see 3.10) with the fields map.js reads, the
  country (`cc`), the network's short name from `country.json` (`nn`) and, per country, the links to its map and price
  page on blokvolt.com. A station already on the Serbian map is skipped. `cfg.region` in the /mapa/ config switches the
  layer on; the country maps of blokvolt.com have no `cfg.region` and do not change.
- In map.js a station with `cc` is drawn from its own source (`rg`, smaller white points with a grey ring,
  under Serbia's layers; no clusters, see 3.11) and never takes a Serbian network's data (`netOf`, `isFree`, `price` return nothing for it).
  The list without zoom, search or "Blizu mene" is Serbia's; the count line adds "u regionu još N" (after the filters).
  Search, the chips "Brzi", "AC", "CHAdeMO" and favourites work across the region; "Potvrđeni", "Besplatni" and the
  network chips are Serbian only. The card: country after the address, the network's short name, the verification box
  "Iz otvorenih baza…", a price box linking to that country's prices on blokvolt.com, connectors, "Gde tačno",
  navigation, "Mapa zemlje na blokvolt.com" (its map with the station open, `#<id>`) and "Podeli"; no reports, photos,
  ratings or "Prijavi grešku" (those are for Serbian chargers). Test: `scripts/qa/map_region_test.py`.
- **Map data for other sites.** `/assets/map/*` is served with `Access-Control-Allow-Origin: *` (like `/app/*`): the
  Evolako charger map on evolako.rs reads it with fetch (licences: punjaci.json ODbL; the rest under the terms of use,
  3.28 — the CORS header stays, nothing that real readers use may break). Read the current file names from
  `/app/v1/manifest.json` (`files.map`, versioned `?v=`; the manifest is cached 5 minutes, the files a year).
  Renaming a map file or changing its format breaks that page: keep the fields its script reads, or tell the
  Evolako side first. **Before a deploy that changes the map data, run the live evolako.rs script against the new
  data**: take the live script tag from `site/snapshot/pages/mapa-punjaca.html` in `hemptoon/evolako-web` (branch
  `site-migration`; Webflow is no longer used since 28.10.2026), load it in Playwright on a mock page with `www.blokvolt.rs/**` routed to `dist/` and compare every station's list
  price, pin and card with the current data (the 06.10.2026 harness is described in the project doc
  `claude/BlokVolt_Karta_v2_Spec_2026-10-06.md`). On 06.10.2026 this found the Lapovo price for the other current
  (now `guard`, 3.11e) and Serbian notes on the EN/RU page (now `tx.json`).
- **The Evolako map script** (`scripts/evomap/`): `evomap.src.js` and `evomap.css` are the source of the map on
  www.evolako.rs/mapa-punjaca; `page_bvq.js` holds the page's EN/RU texts. Since 28.10.2026 (15:36–15:45) evolako.rs
  is not Webflow but its own static build: repository `hemptoon/evolako-web` (public), branch `site-migration`, folder
  `site/`, Cloudflare Pages project `evolako-site`; the page is `site/snapshot/pages/mapa-punjaca.html` (`/en/` and
  `/ru/` are built from it; its CSP allows `https://www.blokvolt.rs` as a host, so a new file name needs no CSP change).
  `python3 scripts/evomap/build.py` (terser 5.51.2 through npx) writes `static/assets/embed/evomap-<10 hex of
  sha256>.js` (the same source always gives the same name), `scripts/evomap/build.json` (file, SRI) and, in
  `/tmp/evomap/`, the footer tag (`<script src=… integrity=… crossorigin="anonymous">`) and the head `<style>` block.
  In that page the end of the body has the politika loader + the comment „Evolako — mapa javnih punjača (evomap)“ +
  that tag; the head has OG/preconnect + the `<style>` block („Mapa punjača — izgled (evomap)“) + `<script>` with
  `page_bvq.js` and `window.EVM_TX` (old fallback; the script prefers `files.map.tx`).
  Since 06.10.2026 the script has the same price engine as /mapa/ (per-connector prices, guard-safe matching), „Moj
  auto“ with RSD/km (the car is kept **in memory only** — evolako.rs's privacy policy names no browser storage but the
  language and the referral code), „Kako se puni ovde“, hours with „sada radi“, own-cable and parking badges, closed
  stations faded and left out of „Najbliži punjač“, a Tesla unlocks the Superchargers. Since 20.10.2026 no number clusters, like /mapa/
  (3.11): every charger at every zoom, a tap on several dots zooms in. Since 28.10.2026 the price capsules never cover a pin or
  another capsule, and pins at one place are drawn apart from zoom 16 (3.11; `scripts/qa/map_labels_test.py`). Since 27.10.2026 the destination of „Punjači na putu“ can be picked
  on the map (a tapped place name, a long press, a right click) and the place search ignores diacritics, as on /mapa/
  (3.18); its TOWNS list is a copy of `scripts/map_data.py` TOWNS — change both together. Since 25.12.2026 both have
  Sokobanja: the bundle `evomap-98d403fd51.js` is on blokvolt.rs, the tag on evolako.rs still loads `evomap-a6d937e5e4.js`
  (it works with the new data; the new tag only adds the town to the search) — replace it with the next release of evolako.rs. It reads `files.map.auta` and
  `files.data` (fuel price) from the feed; `/assets/app/*` and `/assets/embed/*` carry `Access-Control-Allow-Origin: *`.
  Order of a change: source → build.py → deploy blokvolt.rs (the new file next to the old ones) → in
  `hemptoon/evolako-web`, branch `site-migration`, replace only the script tag (`src` and `integrity`) in
  `site/snapshot/pages/mapa-punjaca.html` (the head `<style>` block only if `evomap.css` changed) → `python3
  site/build.py` (no `BUILD ERROR`) and `python3 site/tools/qa_dist.py --shots /tmp/evo-shots --pages mapa-punjaca
  --no-reference` (0 issues) → a line in `site/deploy.request` (date, what, the owner's words) → commit and push to
  `site-migration` only on the owner's „деплой эволако“ / „публикуй эволако“ (the push is the production deploy: the
  workflow „Site preview“ builds, deploys and checks www.evolako.rs) → check the live tag and SRI on
  www.evolako.rs/mapa-punjaca. Webflow (`get_page_freeform_code`, `publish_site`, evolako.webflow.io) is not used
  any more. **Never change or delete a file the live page loads** (another byte = SRI fails = no map); remove old files only after the new tag is live. Keep the live build and the one before it (rollback);
  older builds go in one commit once the live tag is checked (28.10.2026: ten builds removed, `2e49e6f753` live, `702837fd45` kept). Test: the
  Playwright harness in the project doc `claude/BlokVolt_Karta_v2_Spec_2026-10-06.md` (mock page + routes).

### 3.26 Advertising (/za-firme/oglasavanje/): the media kit and booked ads

The media kit is public since 29.09.2026 (owner's decision); an ad appears only when a booking is entered in
`content/data/oglasavanje.json` → `oglasi`. The rules below are printed on the page — change them only with the owner.

- **Where.** Three rubrics (`rubrike`, paths listed there): `vlasnistvo` (7 pages of /podaci/: subsidies,
  registration, import, insurance, loans, servicing, rent-a-car), `na-putu` (tolls and parking, free chargers, apps
  and cards, the region) and `vesti` (every news item and the news list). One advertiser per rubric, one ad per page,
  at the end of the text after the „Ažurirano“ line, labelled „Oglas“. Never on the home page, the map, the register
  of firms and networks, prices, statistics, the guides and calculators about charging at home and in buildings, in
  the apps or on blokvolt.com (there only our own cookie-free visit counter, as on .rs — no third-party analytics
  and no ads; nothing to sell yet).
- **Not accepted:** selling or installing home chargers and wallboxes (the site is edited by the team behind Evolako,
  and the page says so), public charging networks in „Na putu“ or next to news about that network, gambling, alcohol
  and tobacco, crypto and financial schemes, political ads, claims that cannot be checked. **Never for sale:** place,
  order and labels in the register, points, statuses and ratings on the map, prices and the price index, paid
  articles or news to order, removing drivers' ratings and reports.
- **Price** (`cena`, owner's decision 29.09.2026): one price for everyone — 5.000 RSD a month per rubric without VAT,
  at least 3 months, paid in advance; the same for every rubric and every advertiser, and a booked period keeps its
  price. No tiers by traffic and no discounts (the earlier tiers and the −50 % for the first three advertisers were
  dropped). The page shows three worked examples (3 and 6 months, all three rubrics); they are computed from `cena`.
  Change the price only with the owner.
- **Enquiries** come by the form on the page (`/api/zahtev`, kind `firma` with the hidden field `vrsta=oglas` and
  `jezik` = the page language) or to hello@blokvolt.com. The bot (evolako-bot) posts every advertising enquiry to the
  founders' group, topic „Запросы“, as „BlokVolt · запрос на рекламу“ (firm, rubric, month, what, contact, page
  language) and puts it into the CRM as form `oglas` (version of 29.09.2026; the version before it posted them hourly
  as an ordinary firm request with „vrsta: oglas“). No reply, offer or invoice
  without the owner's explicit yes (outreach rule, 3.7). Invoices only after the publisher (preduzetnik) is
  registered — then fill in the invoice line on the page (business name, MB, PIB, whether VAT is charged).
- **Booking** (owner said yes, invoice paid, image and text checked against the rules): add to `oglasi`
  `{"id", "oglasivac", "rubrika", "od", "do", "url", "slika", "naslov", "tekst", "alt", "ne_na": [], "ne_uz": [],
  "en": {"naslov", "tekst", "alt"}, "ru": {…}}`. `od`/`do` are YYYY-MM-DD, both days included; the image is
  `static/assets/oglasi/<slika>`, 1200 × 400, WebP/PNG/JPG ≤ 200 KB, no animation (the text on the image follows the
  same rules); headline ≤ 60 characters, text ≤ 120. `ne_na`: paths where the ad must not stand. `ne_uz`: words that
  keep the ad off a news item (and a news list page) that contains them — for a network its brand and company names,
  e.g. `["Charge&GO", "ChargeGo", "MT-KOMEX"]`. Without `en`/`ru` the Serbian text is shown on all three versions.
  Keep the advertising declaration (who advertises, what, period and form — Zakon o oglašavanju čl. 20) and the
  advertiser's details until 30 days after the end (čl. 45) outside the repository (it is public). Build, check a page
  of the rubric at 390 and 1440 px, deploy, commit; remove the entry after `do` (bv.js already hides it that day).
- **How it works.** `oglas_za()` in `build.py` picks the ad (rubric of the path, dates, `ne_na`, `ne_uz`);
  `templates/_oglas.html` draws it: `rel="sponsored noopener"`, link with
  `utm_source=blokvolt&utm_medium=oglas&utm_campaign=<id>`, text `translate="no"`, translated variants as `data-only`
  blocks. Ads are left out of the site search (`build_search`), the app feed (asides are skipped) and print; the apps
  hide them by CSS (`display-mode` standalone) and bv.js (a tab opened with `?src=android` or `?src=pwa` stays
  without ads). The image and link are served by BlokVolt: no advertiser pixels, scripts or cookies, CSP unchanged.
  A click sends `ad_click` (3.16).
- **Report to the advertiser** after each month: page views of the rubric's pages in Cloudflare Web Analytics
  (filter by path); clicks they see in their own analytics by the UTM tag.
- **Monthly, in the first days of the month:** `posecenost` ← Cloudflare Web Analytics of the Pages project, whole
  site, previous calendar month (`mesec` like "oktobar 2026", `posete`, `pregledi`); set `stanje` to today; build;
  `i18n.py todo` (the visits line is new every month) → translate (3.9); `python3 scripts/medija_kit_pdf.py`; build
  again; deploy; commit. The visits are information for advertisers; the price does not follow them.
- **PDFs.** `scripts/medija_kit_pdf.py` prints the Serbian and English page to
  `static/za-firme/blokvolt-medija-kit-sr.pdf` and `-en.pdf` (A4, three pages: cover and audience; rubrics, the ad
  and the price; rules, steps and press files — print styles `body.mk-page` in bv.css). It loads the lazy photos
  first and re-encodes them as JPEG with pikepdf (about 0.7 MB a file instead of 3 MB; without pikepdf the file is
  just bigger). After any change of the page text or numbers: build → PDF → build (the buttons appear only when both
  PDFs exist). Look at all three pages of both files before deploying: a section must start at the top of a page.
- **Photos** (redesign 29.09.2026): six AI-generated photos (Higgsfield, 29.09.2026; the people in them are not real
  persons) — the hero, the audience, one per rubric and the sample ad. Originals (PNG 2048 × 1360, the ad 2688 × 1152)
  are on the side branch `media-raw-2026-09`, folder `media-raw/` (not served); `scripts/medija_kit_img.py` makes
  `static/assets/img/oglasavanje-<name>-<width>.webp`, the 3:1 sample ad (`oglasavanje-primer-600/1200.webp`) and the
  og:image `static/assets/og/oglasavanje.jpg` (1200 × 630, drawn from HTML with the site font; `--og-only` redraws just
  that). `/assets/` is cached for a year: a changed photo gets a new file name, never the old one. The sample ad on
  the page is a mock-up (class `.mk-ad`, not `.oglas`, which print and the apps hide).
- **Files for the media:** `static/za-firme/blokvolt-logo.svg`, `blokvolt-logo-beli.svg` (dark backgrounds),
  `blokvolt-znak.svg`, `blokvolt-logo.png` (1200 × 304, transparent). Same geometry as the site logo: the 64-unit
  tile `#0B0F17` with the lime bolt `#D9F45B`, "blok" 400 + "volt" 800.

### 3.27 Accounts and the newsletter (/nalog/, /pregled/)

Built 29.09.2026, **off** until the owner switches it on. "Moj BlokVolt" (`/nalog/`): sign-in without a password (a
six-digit code and a one-click link by e-mail), the map's favourites on every device, „Moj auto“ (since 25.10.2026 from the map's list,
see below) and the city, the reader's own reports and photos with their review status, data export and deleting the
account. "Nedeljni pregled" (`/pregled/`): a weekly e-mail — news, public charging prices, new chargers — with double
opt-in. The link in the code mail and the one in the confirmation mail open a page with one button („Prijavite se“,
„Potvrđujem prijavu“) and nothing happens until it is pressed: mail scanners open links, and some run the page's scripts
too. Those pages take the token out of the address bar at once (kept for the tab in sessionStorage, so a reload works).
The six-digit code works only in the browser that asked for it (cookie `bv_n`); the link works anywhere. The issues —
`content/pregled/<date>-<slug>.md`, a page `/pregled/<slug>/` each, sent by the worker after the owner approved a
preview — are described under "Sending the issues" at the end of this section.

**Flags** in `content/data/site.json`: `accounts.enabled`, `pregled.enabled`, `pregled.day` (`ponedeljak` … `nedelja`;
the texts say "stiže petkom", "u petak", and so do the e-mails), and, when switching on, `since` (DD.MM.YYYY, the day it
goes live) in each: the privacy policy dates the change with it (`{{NALOG_OD}}`, `{{PREGLED_OD}}`), and a build with a
feature on and no `since` stops.

- Off: the pages are still built (`/nalog/`, `/pregled/`, `/pregled/potvrda/`, `/pregled/odjava/` and their /en/, /ru/),
  but noindex, not in the sitemap, not in the site search and not linked from anywhere. The privacy policy shows none of
  the new text, and nothing else on the site changes.
- On: `accounts` — a person icon in the header before search (`/nalog/`, "Moj nalog"; a dot while the non-HttpOnly
  cookie `bv_in=1` exists; the page itself stays noindex and out of the sitemap). `pregled` — `/pregled/` indexable and
  in the sitemap, a sign-up box (`templates/_pregled_box.html`) at the end of every news item, on `/vesti/` and on
  `/javno-punjenje/` (topic "cene"), the opt-in checkbox at sign-in and the newsletter section in the account.
- Privacy policy text for either state: markers `<!--nalog-->`, `<!--nonalog-->`, `<!--pregled-->`, `<!--nopregled-->`,
  `<!--posta-->` (either feature on — the site sends e-mail) and `<!--noposta-->`, handled like the PostHog markers
  (3.16); front matter `lead_nalog`, `description_nalog`, `lead_consent_nalog`, `description_consent_nalog`. Put a marker
  pair inside one line or around whole lines only: the removal also eats the line break after a closing marker.
- The same markers (and `lead_nalog`, `description_nalog`) work in `content/pomoc/*.md`: /pomoc/privatnost/,
  /pomoc/brisanje-komentara-i-fotografije/ and /pomoc/kako-radi-mapa/ say "no accounts" / "only in this browser" while
  accounts are off and describe the account when on; such a page then shows `since` as its update. On /mapa/ the „Imam
  Teslu“ tooltip and the empty „Omiljeni“ text (`fav_none`) change the same way (build.py, `templates/mapa.html`). A new
  text that says the site has no accounts or keeps something only in the browser needs the same pair.
- QA builds: `BV_QA_ACCOUNTS=1 BV_QA_PREGLED=1 python3 build.py` (`=0` forces a feature off). The EN/RU texts of all
  four combinations are in the translation memory (0 left in Serbian on 29.09.2026). `i18n.py prune` keeps only the
  texts of the build in `dist/`, so prune from all four: after each QA build save its keys
  (`python3 scripts/i18n.py keys /tmp/k-11.json`, then `k-10`, `k-01` for the builds with `=1 =0` and `=0 =1`), build
  normally and run `python3 scripts/i18n.py prune /tmp/k-*.json`. The same works for the PostHog texts (3.16).

**Backend** — `worker/_worker.js`, section "accounts and the newsletter"; every table is created by the worker on first
use, `worker/schema.sql` documents them: `users`, `auth_codes`, `sessions`, `favs`, `subs`, `consents`, `suppressions`
(and `mail_log` in log mode); `checkins` and `photos` get a `uid` column. The worker counts the schema as ready only
when every statement worked (the one expected error is the `uid` column being there already); otherwise the next request
tries again. An `auth_codes` table of the older shape (one code per address) is replaced: its rows live 15 minutes.
build.py writes the worker's `CFG` line (the city slugs of `gradovi.json`, the newsletter's day).

| Endpoint | What |
|---|---|
| `GET /api/nalog/status` | `{mail}` — can the site send mail (cached 60 s) |
| `POST /api/nalog/kod` | `{email, lang, opt_in?, hp, t}`: code + link by mail, sent after the answer. The code belongs to this browser: cookie `bv_n` (random, HttpOnly, Secure, `Path=/api/nalog`, 15 minutes; the app sends `app: true` and gets `nonce` in the answer instead); asking again from the same browser replaces its code, other browsers keep theirs. Limits: 30 a day per IP fingerprint (mobile networks put many people behind one address); per address from one IP fingerprint 5 an hour and 10 a day; 30 a day per address from everywhere |
| `POST /api/nalog/potvrdi` · `/link` | the code of this browser's `bv_n` (or the app's `nonce`; 5 attempts, then only that code is gone; from one IP fingerprint at most 30 failures a day, then 429) or the link's token → session: cookies `bv_s` (HttpOnly, `Path=/api`) and `bv_in` (hint), 90 days; `{app: true}` returns the token instead, for `Authorization: Bearer` in a native app. `/link` with `{token, peek: true}` only returns the masked address, for the card before the click |
| `GET /api/nalog/ja` | account, favourites, newsletter, `user.owner` (a short hash of the account id for `bv:fav-owner`); renews the session (and cookies) at most once an hour |
| `POST /api/nalog/odjava` · `/podesavanja` · `/omiljeni` · `/pregled` · `/obrisi` | sign out (`all`), car/DC/Tesla/city/language, favourites (`add`, `remove`, `replace`; only ids on /mapa/, at most 300), the newsletter from the account, delete (`confirm: "OBRISI"`) |
| `GET /api/nalog/doprinosi` · `/izvoz` | own reports and photos; everything stored, as a JSON download. A photo waiting for review has no id in either (its id alone opens it) |
| `POST /api/posta/prijava` | newsletter sign-up `{email, lang, topics?, src}` (or `{token}` to sign up again): answered at once; pending + confirmation mail after the answer. `src` is kept only when it is a page path (`^/[a-z0-9/-]{0,79}$`), otherwise `nepoznato`: the sources the server writes itself (`confirm-click`, `nalog`, `one-click`, …) cannot come from a request. 20 a day per IP, 3 a day per address |
| `POST /api/posta/potvrdi` · `GET /api/posta/stanje?t=` · `POST /api/posta/podesavanja` | the button on /pregled/potvrda/ (→ on, consent row `confirm-click`, welcome mail once); state; topics, frequency, language |
| `POST /api/posta/odjava?t=` | one-click unsubscribe (RFC 8058; no origin check, idempotent); `{token}` from the page. A GET goes to `/pregled/odjava/` and changes nothing |
| `POST /api/posta/resend` | Resend's webhook, signed by Svix (below): a hard bounce or a spam complaint → the newsletter of that address off (`bounce`, `complaint`) and the address into `suppressions`; other events are ignored. One Resend team sends for BlokVolt and Evolako and every endpoint of the team gets the events of both: only events whose `data.from` is at the domain of `MAIL_FROM` count, the rest are answered `{ignored, other_sender}` and nothing is stored |
| `GET /api/admin/posta` | owner's key: users, subscribers on / pending / off, subscribers by language, suppressed addresses (runs the cleanup first); `pregled`: the issues with their rows by status, previews and clicks per link, today's sends and the cap |
| `POST /api/admin/posta` | owner's key, `{"stop": "<slug>"}`: the issue's queued rows are cancelled at once and it is never queued or sent again (below) |
| `POST /api/posta/tick` | the sender (below): public, no origin check, idempotent, one at a time and one a minute (`{skipped: "busy"}`); counts only in the answer |
| `GET /api/posta/klik?i=<slug>&l=<n>` | the links in the issues: 302 to link n of the issue's table (www.blokvolt.rs or blokvolt.com only, else /pregled/); counts per issue, link and day |

Answers never tell whether an address has an account or a subscription, not even by their timing: `/nalog/kod` and
`/posta/prijava` answer before any mail work (`ctx.waitUntil`), so a failed send is only logged ("mail not sent: …") and
the reader has „Pošaljite ponovo“. All POSTs except the one-click and the webhook need the site's origin and
`content-type: application/json`; a known path with another method answers 405. On ~2 % of the requests (and on every
`/api/admin/posta`) the worker deletes expired codes and sessions, consent histories 3 years after their last
withdrawal, and unconfirmed sign-ups older than 30 days: their consent rows stay as proof, with a row "isteklo", but
keep only `sha256:` of the address (at most 50 sign-ups a run).

**Mail** goes through Resend (`POST https://api.resend.com/emails`, 8 s timeout, one retry with the same
`Idempotency-Key`). Every send first looks the address up in `suppressions` (SHA-256 only): an address that bounced for
good or marked a mail as spam gets no welcome mail and no issues, and the API answers exactly as if they had been sent;
a sign-in code and a confirmation link, which the reader asks for, still go out. A successful sign-in lifts `bounce`; a
confirmed sign-up and switching the newsletter on in the account (a proved address, an explicit act) lift `bounce` and
`complaint`. Newsletter mail carries `List-Unsubscribe` (the one-click URL and
`mailto:hello@blokvolt.com?subject=odjava`) and `List-Unsubscribe-Post`. Three templates in SR/EN/RU (code,
confirmation, welcome; `mailHtml` in the worker): tables, inline styles, one 520 px column, no remote images, a text
part. Look (28.10.2026): white card on `#F4F3EE`, ink `#0D111A`, secondary `#5C6270`, lime `#D9F45B` only as the thin bar
on top of the card (also a `background-image`, which Gmail's dark mode does not invert) and as the button in dark mode —
never lime text on white, no olive (`#6E8A12` is gone from every mail, the issues too), no mid-tone backgrounds. The
code is one text run (copy gives the six digits), spaced by `letter-spacing` only. Dark mode: `color-scheme: light dark`,
a `prefers-color-scheme: dark` block (Apple Mail, iOS Mail) and `[data-ogsc]` rules (Outlook.com); Gmail inverts by itself. A `mailto` unsubscribe lands in
hello@blokvolt.com and is handled by hand in the D1 console:
`UPDATE subs SET status = 'off', off_at = unixepoch(), off_reason = 'mailto' WHERE email = '…';` and
`INSERT INTO consents (email, kind, granted, text_v, src, at) VALUES ('…', 'pregled', 0, 'pregled-v1', 'mailto', unixepoch());`

**„Moj auto“ in the account (25.10.2026).** The form on /nalog/ offers the map's own list (`NL_CFG.cars` = the cars of
`/assets/map/auta.json`, grouped by make), the models of `ev-modeli.json` the list does not have (`extra_cars`, by name,
with the DC plug asked and the note that the map has no cost per km for them; Tesla Model S and X too) and „Drugi
model“ (any text). A model counts as on the list when its make and first word (+ a one-digit number: „Ioniq 5“) match
(`nalog_cars()` in build.py). The account keeps `car` (the name), `car_id`, `car_cons` (8–40 or empty), `car_cab`,
`car_opt` and `dc` (from the list: CCS2, or CHAdeMO for the Leafs); `tesla` is set by the worker from the car (an id
`tesla-…` or a name with „Tesla“), and an old page that sends `tesla` alone is still obeyed. The car of the account goes
to `bv:car` for the map in this browser. An older account's name („BYD Dolphin“) shows under its make as „Drugi model“
with the rest as text, so the right version can be picked. To add a car with cost per km, add it to `ev-specs.json`. Since 26.10.2026 every model of `ev-modeli.json` has a car there (177 in all: 94 added from
manufacturers' pages and the motoring press, ev-database.org and the sites copying it — fleetnews.co.uk, electrly — not
used). 18 of them (mostly Dongfeng, GAC, JAC, JMEV, BAIC, Voyah, Changan, early Volvo ES90/EX90, Audi A2, MGS5) are
`ac_conf: "low"`: re-check them against the importer's page when it opens, and when a new model appears in
`ev-modeli.json`, add its car the same way (the account then offers it with cost per km instead of by name).

**Favourites in the browser.** `bv:fav` and `bv:car` stay the map's local copy; `bv:fav-owner` says which account the
list belongs to (`user.owner`). On sign-in (and on the map with a session): the same owner → both lists joined; another
owner → the signed-in account's list replaces it, never mixed; no owner and stations the account does not have → /nalog/
asks („U ovom pregledaču ima N omiljenih punjača. Dodati ih u nalog?“ — Dodajte / Ne) and the map leaves the list alone
until then. Signing out („Odjavite se“, „… sa svih uređaja“) and deleting the account remove these keys (and an old `bv:tesla`) from the
browser.

**Secrets and variables** — set by the **owner** in Cloudflare Pages → blokvolt → Settings → Variables and Secrets
(Production), then a redeploy; never type them yourself:

- `RESEND_API_KEY` — **Secret**. Without it every endpoint that must send mail answers 503 `mail_off` and /nalog/ says
  „Prijava trenutno nije dostupna“: this is the backend's real off switch.
- `RESEND_WEBHOOK_SECRET` — **Secret**, for bounces and complaints. In Resend → Webhooks → Add endpoint: URL
  `https://www.blokvolt.rs/api/posta/resend`, events `email.bounced` and `email.complained`; copy the endpoint's signing
  secret (`whsec_…`) into this Pages secret and redeploy. The same Resend team has Evolako's own endpoint (its Supabase
  function `resend-webhook`); each endpoint has its own secret and ignores the other brand's mail. The worker checks the Svix signature (headers `svix-id`,
  `svix-timestamp`, `svix-signature`; HMAC-SHA256 of `id.timestamp.body`, constant-time compare, at most 5 minutes of
  clock difference) and answers 401 to anything else; without the secret it answers 503, and Resend retries later.
  A suppression is lifted by hand in the D1 console: `DELETE FROM suppressions WHERE email_hash = '<hex>';` where the
  hex is `printf '%s' 'adresa@example.com' | sha256sum` (the address trimmed and in lower case).
- `REVIEW_EMAIL` and `REVIEW_CODE` — both **Secrets**, both optional, both needed together: the sign-in address for
  the reviewers of App Store and Google Play (`appreview@blokvolt.rs`; it has no mailbox and none is needed) and its
  fixed six-digit code. For this one address `/api/nalog/kod` stores the fixed code instead of a random one and sends
  nothing; the worker never mails this address (code, welcome, newsletter). Nonce, expiry, five attempts per code and
  all rate limits stay as for any address. The code is written only in Cloudflare and in the review notes of the two
  stores, never in the repository. To switch it off remove either secret and redeploy; to change the code, change the
  secret and the store notes together. Tests: `scripts/qa/nalog_worker_test.mjs`, block "the reviewers' address".
- `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` — both **Secrets**, both optional, both needed together: the ID and the
  contents of the Sign in with Apple key (the `.p8` file, PKCS#8 PEM; Apple Developer → Keys, key «BlokVolt SIWA»,
  team `6GRVKGPT2V`; another team goes into the variable `APPLE_TEAM_ID`). With them the worker honours App Store
  Review Guideline 5.1.1(v): the iPhone app sends Apple's one-time authorization code next to the identity token
  (`POST /api/nalog/apple`, field `code`, from the iPhone app 2.1; iOS commit `478ec77`); after the answer the worker exchanges it at
  `appleid.apple.com/auth/token` (client secret = a five-minute ES256 token signed with the key, `sub` = the token's
  audience) and keeps the refresh token in D1 `apple_tokens` (one row per account, replaced at the next sign-in).
  `/api/nalog/obrisi` deletes the row and revokes the token at `appleid.apple.com/auth/revoke`. The code itself is
  never stored or logged. A failure at Apple is only logged (`apple: …` in the worker's log): the sign-in and the
  deletion succeed all the same. Without the secrets, or when the app sends no code, nothing of this runs. The policy
  page names the token (section „Aplikacija za iPhone“). Tests: `scripts/qa/nalog_worker_test.mjs`, lines `apple: …`.
- Optional: `MAIL_FROM` (default `BlokVolt <obavestenja@mail.blokvolt.com>`), `MAIL_REPLY_TO` (default
  `hello@blokvolt.com`; also the only address the previews and the sender's notices go to), `SITE` (default
  `https://www.blokvolt.rs`), `PREGLED_DAILY_CAP` (newsletter mails per UTC day, default 30; `0` pauses the sending). Never
  set `MAIL_MODE` in production (`log` is for local tests: mail goes to D1 and the cookies lose the Secure flag).
- In Resend (the owner's account): add the domain `mail.blokvolt.com` in the region **Ireland (eu-west-1)** — the privacy
  policy says "EU region" — enter the DNS records Resend shows at Spaceship (blokvolt.com) without touching the
  Spacemail records of the root domain, wait for "Verified", then create an API key with sending access to that domain only.

**Switching on**, in this order: (1) domain verified, key set, redeploy; `GET /api/nalog/status` → `"mail": true`;
(2) one real sign-in by the owner (code and link arrive; a `/pregled/` sign-up, confirmation, one-click unsubscribe;
`/api/admin/posta`); (3) in `site.json` set `"enabled": true` and `"since": "<today>"` for `accounts` and/or `pregled`;
(4) build (0 left in Serbian), look at /nalog/, /pregled/, a news item, the privacy policy and /pomoc/privatnost/ at 390
and 1440 px, add the line to `izmene.md`, deploy, commit. Switching off again: `"enabled": false` (the accounts keep
working for signed-in readers who have the link); to stop everything at once remove `RESEND_API_KEY` (sign-in and
sign-ups stop, sessions stay).

**Tests** (Miniflare is not a site dependency; install it outside the repo):

```bash
npm install --prefix /tmp/mf miniflare@4
MINIFLARE_DIR=/tmp/mf node scripts/qa/nalog_worker_test.mjs            # the worker: 191 checks, in-memory D1
BV_QA_ACCOUNTS=1 BV_QA_PREGLED=1 python3 build.py
MINIFLARE_DIR=/tmp/mf node scripts/qa/nalog_serve.mjs dist 8788 &    # dist like Pages + the worker, MAIL_MODE=log
python3 scripts/qa/nalog_ui_test.py /tmp/bv-nalog                     # browser flows, screenshots, the rendered mails
```

`nalog_serve.mjs` serves `dist/` with `dist/_headers` (the CSP applies) and the real worker with D1; codes and links are
read from its `/__dev/mail` (local only). `BV_SITE=https://www.blokvolt.rs` makes the links in the mails point to the
real site when you only want to look at them. The sender of the issues has its own tests (see "Sending the issues").

**Privacy.** Codes, links and session tokens are stored only as SHA-256; `bv_s` is HttpOnly, `bv_in` only a hint; the
consent log (time, source, text version, the day's IP fingerprint) is append-only; after an account is deleted, and 30
days after a sign-up nobody confirmed, the consent rows keep only `sha256:` of the address; `suppressions` holds only
hashes too; reports and photos stay on the map without the account. The privacy policy (section `#nalog`) says all of
this — change it when the behaviour changes. The query strings `t=` (newsletter token) and `prijava=` (sign-in link)
never reach the analytics: the pages take them out of the address bar, and bv.js gives PostHog (3.16) a `before_send` /
`sanitize_properties` that strips them from every URL property and from the page address in session replay.

#### Sending the issues (since 29.09.2026)

One Markdown file per issue, `content/pregled/<YYYY-MM-DD>-<slug>.md`, read by `scripts/pregled.py`. The slug is the page
`/pregled/<slug>/` and keys the previews, the queue and the clicks: never change it once a preview went out (and files are
never deleted — an issue that will not go out gets `status: stopped`).

```markdown
---
title: Charge&GO menja cene, pet novih punjača na autoputu
date: 02.10.2026
lead: Jedna rečenica o nedelji — preheader mejla i uvod stranice.
cover: /assets/pregled/2026-10-02.jpg
cover_alt: Brzi punjač na odmorištu pored autoputa
status: draft
send_at: 02.10.2026 08:00
approved_hash:
---
## Nedelja u tri rečenice {#uvod}

Tri kratke rečenice o nedelji.

## Vesti {#vesti}

- [Nacrt zakona o punjačima](/vesti/nacrt-zakona-o-punjacima/): cena po kWh na punjačima od 50 kW.

## Cene javnog punjenja {#cene}

…

## Novi punjači na mapi {#punjaci}

…
```

- **Front matter.** `title` (the H1 and the e-mail's subject), `date` (DD.MM.YYYY), `lead` (under the title; the preheader),
  `cover` (a JPEG under `static/` — WebP works too, but Outlook for Windows does not show it — at least 600 px wide, 1200
  looks sharp on phones, under 200 KB; the build puts `?v=<hash>` on it, and a changed picture changes the approved text),
  `cover_alt`, `status`, `send_at` (Belgrade time; needed from `preview` on), `approved_hash` (empty until the approval),
  optional `description` (the page's meta description, default the lead). Any other key stops the build (a typo would
  otherwise pass silently).
- **Sections.** The body is sections only: `## <heading> {#<topic>}`. Topics: `uvod` — the intro, every reader gets it
  (optional; first, at most once) — and the subscription topics `vesti`, `cene`, `punjaci`; a second section of one topic
  takes a suffix (`{#vesti-2}`). A reader gets the intro plus the sections of their topics, and nothing when the issue has
  none of them. `moji` (changes at the reader's favourite chargers, promised on /pregled/ to account holders) is not built
  yet — it needs a different text per reader — and stops the build. Inside a section: paragraphs, `###` subheadings, lists
  (not nested: the translation would lose the outer item), `>` quotes, bold, italics, links. Links only to
  `https://www.blokvolt.rs/…`, `https://blokvolt.com/…` or a site path (`/mapa/`), and site links must lead to a page. No
  pictures (the cover is the only one), tables or raw HTML. `python3 scripts/lint_sr.py content/pregled/<file>.md` checks
  the Serbian as for news.
- **Statuses.**

  | `status` | the page `/pregled/<slug>/` | what the tick does |
  |---|---|---|
  | `draft` | built, noindex, linked from nowhere | nothing |
  | `preview` | the same | once per text: the issue in sr, en and ru to `MAIL_REPLY_TO` (hello@blokvolt.com) only, subject `[PREVIEW <first 8 of the hash>] <title>`, without List-Unsubscribe |
  | `approved` | public — indexable, in the sitemap and under „Prethodni brojevi“ — while the newsletter is on | from `send_at` on: queues every reader once and sends within the budget, but only while `approved_hash` is a previewed hash and still the hash of the file |
  | `stopped` | noindex, unlisted | cancels the rows still queued |

  The safe side for the pages: nothing the owner has not approved is listed or indexable (a draft is still reachable by its
  address, and the repository is public anyway). The build needs the draft's page: the translation memory reads it.
- **The hash.** The build prints `pregled <slug> (<status>): hash <64 hex>; e-mail sr … KB, en … KB, ru … KB; … links` for
  every issue; the same hash is `hash` in `dist/pregled-mail/<slug>.json`. It is the SHA-256 of what is sent — every word in
  the three languages, every link, the cover's address — so any change after the approval makes another one. A preview or
  approved issue with text left in Serbian, a link to a page that does not exist, or an e-mail of 100 KB or more (Gmail
  clips larger ones) stops the build; a draft only warns.

**The run** (the main session, with the owner):
1. Write the issue with `status: draft` and its cover in `static/assets/pregled/`. Build, `python3 scripts/i18n.py todo`,
   translate (3.9), build again: 0 left in Serbian. The fixed texts of the mail (header, footer) are in the memory already
   (the `bv-i18n-mail` block on /pregled/).
2. Set `status: preview` and `send_at`, build (pack), deploy, commit. The next tick sends the three previews to
   hello@blokvolt.com — at most 30 minutes in the morning window, about 10 minutes when the site has traffic, or at once with
   Actions → Pregled tick → Run workflow.
3. The owner reads the three mails and answers «ок» in the chat. Copy the full hash of that preview (the build output, or
   `hash` in `dist/pregled-mail/<slug>.json`; its first 8 characters are in the preview's subject — they must be the same)
   into `approved_hash`, set `status: approved`, build (the output must show the same hash), deploy, commit. Change nothing
   else in this step: a new hash is not sent (the team gets a notice instead).
4. From `send_at` on, the tick queues the readers and sends. With the default cap of 30 a day a larger list takes several
   days, oldest rows first; each mail is made when it goes out, in the reader's language and topics of that moment, and a
   reader who unsubscribed meanwhile is skipped.

A change after the approval (a typo while rows still wait): sending stops and the team gets «Выпуск … не отправлен: текст
изменился после одобрения» once a day. `status: preview` → deploy → a new preview → «ок» → its hash in `approved_hash` +
`status: approved` → deploy; the rows still waiting go out with the new text, nobody gets the issue twice. Once every row
is done, a correction of the page needs no new approval (the build warns that `approved_hash` differs; nothing is sent). An
approved hash that was never previewed: «Выпуск … не отправлен: хэш одобрения не совпадает с превью».

**Stopping.** `status: stopped` + deploy is the lasting way: the queued rows are cancelled and nothing more goes out. At once,
without a deploy, the owner (with the key; never type it yourself): `curl -X POST https://www.blokvolt.rs/api/admin/posta -H
'Authorization: Bearer <ADMIN_KEY>' -H 'content-type: application/json' -d '{"stop":"<slug>"}'` — cancels the queued rows
and marks the issue stopped in D1 (`pg_issues.stopped_at`), so it is never queued or sent again whatever its file says.
Undo in the D1 console: `UPDATE pg_issues SET stopped_at = NULL WHERE slug = '…';` and
`UPDATE pg_queue SET status = 'queued' WHERE slug = '…' AND note = 'admin';`. `PREGLED_DAILY_CAP=0` pauses all sending
(previews and notices still go out); the newsletter switched off in `site.json` makes the tick do nothing; without
`RESEND_API_KEY` no mail goes out at all.

**Budget.** `PREGLED_DAILY_CAP` (Pages variable, optional, default 30) newsletter mails per UTC day; at most 25 per tick
(10 per background tick), about 2 a second (Resend's rate for the whole team — Evolako sends through it too), and within 45
D1 calls and fetches per tick (the free Workers plan allows 50 per request). Resend's own quota (the free plan: 100 a day,
3,000 a month) is shared with the sign-in codes and confirmations: keep the cap well under it. A 429, a 5xx or a timeout ends
the tick and the row waits (failed after 5 attempts); 401 or 403 (the key or the domain) ends it without counting and tells
the team once a day («Рассылка выпуска … остановлена: Resend отвечает 401»); any other refusal fails only that row.

**The tick.** `POST /api/posta/tick` does all of it, from three sources: `.github/workflows/pregled-tick.yml` (every 30
minutes 05:00–09:59 UTC and at 13:23 and 19:23 UTC — 12 runs a day), every normal `/api` request after its answer at most
every 10 minutes, and by hand (`curl -X POST https://www.blokvolt.rs/api/posta/tick`, or Run workflow). The one-row table
`pg_lock` lets one tick run at a time and one a minute; the others answer `{"ok":true,"skipped":"busy"}`. The answer:
`{ok, issues: [{slug, action, queued, sent, cancelled, failed, reason, send_at}], sent, sent_today, cap, stop}` — actions
`none` (draft), `preview_sent`, `previewed`, `preview_failed` or `later` (tried again next tick), `blocked` (`reason`: `not_previewed`,
`hash_changed`), `waiting` (before `send_at`), `enqueued`, `sending`, `done`, `stopped`; `stop` is why sending ended early
(`cap`, `budget`, `time`, `resend_429`, `resend_503`, `resend_timeout`, `resend_401`, …). No address is ever in it. Newsletter
off: `{"ok":true,"skipped":"off"}`; no `RESEND_API_KEY`: 503 `mail_off`; the deploy without `/pregled-mail/index.json`:
503 `no_index`.

**Click counter.** Every link in an issue is `https://www.blokvolt.rs/api/posta/klik?i=<slug>&l=<n>`: n is a line of the
issue's link table (`links` in its file, written by the build; each language's links are their own lines; the settings and
unsubscribe links are not counted). The worker redirects only to www.blokvolt.rs and blokvolt.com (anything else to
/pregled/) and counts per issue, link and day in `pg_clicks` — no IP, no cookie, nothing about the reader. Mail scanners that
open links and the team's clicks in the previews count too.

**After a send**, check: `GET /api/admin/posta` with the owner's key → `pregled.issues[]` — `rows` (queued / sent / failed /
cancelled), `previews`, `enqueued_at`, `clicks` per link with its URL, and `sent_today` against `cap`; the hello@ inbox for
notices; bounces and complaints come through the Resend webhook as before (suppressions); Resend's dashboard (tags `kind`
`pregled` and `issue` = the slug). In the D1 console:
`SELECT status, note, COUNT(*) FROM pg_queue WHERE slug = '…' GROUP BY status, note;` — `note` says why a row was cancelled
(`off` = unsubscribed meanwhile, `suppressed`, `topics`, `stopped`, `admin`, `obrisan` = account deleted) or failed
(`resend <status>`).

**Files and tables.** The build writes `dist/pregled-mail/<slug>.json` — `{slug, date, month, title, send_at (UTC), status,
approved_hash, hash, topics, links, langs: {sr|en|ru: {subject, preheader, head_html, head_text, sections: [{topic, html,
text}], foot_html, foot_text}}}`, the reader's links as `{{PREFS}}` and `{{UNSUB}}` — and `index.json` (the same without
`links` and `langs`), served noindex and no-store (`_headers`), in no sitemap and no search; only the worker reads them
(`env.ASSETS`). Tables (created by the worker; `worker/schema.sql`): `pg_previews`, `pg_issues`, `pg_queue` (one row per
issue and reader; the address is removed 60 days after the row is done and at once when the account is deleted; the
account's export lists the issues sent to it), `pg_clicks`, `pg_lock`. Nothing in `content/podaci/izmene.md` until the
first issue.

**Tests.**

```bash
MINIFLARE_DIR=/tmp/mf node scripts/qa/pregled_sender_test.mjs       # the sender: 80 checks, issue files written by the test
python3 scripts/qa/pregled_build_test.py                             # the build side and three builds (--quick: without builds)
BV_QA_ACCOUNTS=1 BV_QA_PREGLED=1 BV_QA_PREGLED_FIXTURE=1 python3 build.py
MINIFLARE_DIR=/tmp/mf node scripts/qa/nalog_serve.mjs dist 8788 &
python3 scripts/qa/pregled_ui_test.py /tmp/bv-pregled                # end to end: previews, approval, the readers' mails, clicks
```

`BV_QA_PREGLED_FIXTURE=1` adds the test issue `scripts/qa/fixtures/pregled/2026-09-25-qa-probni-broj.md` (made of texts
already in the translation memory) as a preview; `=approved` (or another status) builds it with that status, and approved
takes its own hash — QA builds only. Build again without it before packing.

### 3.28 Protecting the map data from copying (since 06.10.2026)

The owner's rule: **nothing may affect real readers in any scenario** — a measure that could touch a person, a browser
extension, an app or another site we run is not used. Everything shown to a person can be copied (the same way the
robot reads the networks' apps); the aim is to make bulk copying slower, provable and pointless (the data ages).

In use:
1. **Terms of use** — `/politika-privatnosti.html#uslovi`: the database (lists, prices per connector, checks, notes) is
   protected as a database maker's right (ZASP čl. 137–140a, 15 years); systematic extraction and automated collection
   need written consent; text and data mining is reserved for the data files. Open parts and their licences: punjaci.json
   ODbL (OpenStreetMap's condition), the CSV downloads CC BY-NC 4.0 from 06.10.2026 (copies taken before stay CC BY).
2. `robots.txt`: `Disallow: /assets/map/` (with `Allow: /assets/map/punjaci.json`), `/api/`, `/app/`. Pages stay open to
   search engines and AI (llms.txt). Since 25.12.2026 the file says so as a content signal too (3.53).
3. Headers on `/assets/map/*`: `X-Robots-Tag: noindex`, `TDM-Reservation: 1`, `TDM-Policy` (the terms);
   `/.well-known/tdmrep.json` says the same. `Access-Control-Allow-Origin: *` stays (evolako.rs reads the data; apps).
4. **Watermark**: dopune.json coordinates get a 7th decimal from `sha1(id|YYYY-MM of checked)` (+1…9 × 1e-7°, ≤ 0,1 m;
   shown rounded to 5 decimals): a copy shows what was taken and when. Texts of "how to find" and notes are our own words.
5. **Trap link**: `/api/zamka` (hidden in /mapa/, `rel=nofollow`, `aria-hidden`, `tabindex=-1`, disallowed in robots)
   only counts visits per day and fingerprint in D1 (`trap`), returns 204 and blocks nobody. Readers never see it.
6. Write limits on `/api/*` as before; reads are not limited for people.

Rejected (could touch people): CAPTCHA/Turnstile on reading, Cloudflare Bot Fight Mode (breaks native apps), blocking by
IP/ASN/VPN (mobile carriers' CGNAT), restricting CORS to our domains (could break the apps or a page we forgot), fake
stations or poisoned data, sign-in for the map, text as images, loading details lazily (poorer offline).

### 3.29 Display currency (RSD / EUR / USD)

Built 06.10.2026 (founders' decision; the shared spec for Evolako and BlokVolt is `VALUTA_SPEC_2026-10-06.md` in the
project docs). The reader can show sums in euros or dollars; **RSD is the default, always** (no guessing by language,
country or locale), and with RSD every page looks exactly as before. EUR and USD are only what the reader chose: the
switcher next to the language menu (on phones under 440 px it is in the burger menu, „Valuta“), or a link with
`?cur=eur|usd|rsd` (sets and remembers it; anything else is ignored). The choice is kept in `localStorage` `bv:cur` and,
for a reader signed in to "Moj BlokVolt" (3.27), in the account (`users.valuta`, `POST /api/nalog/podesavanja {valuta}`);
on sign-in /nalog/ applies the account's choice, and an account that never chose takes the browser's. Other currencies
(ruble, KM, denar, forint) were considered and rejected — do not add them without the owner.

BlokVolt sells nothing, so every converted sum is a reference sum: the chosen currency first, the dinars after it,
quieter — „≈ 0,49 €/kWh · 58 RSD/kWh“; in tight places (list rows, pin labels) only the converted sum, the dinars in the
tooltip and the card. Where a price is the whole content of a cell or a card line (class `fx-1`), the dinars go under it.
Number format as everywhere on the site: Serbian on every language („≈ 1.064 €“, „≈ 8,43 €“, rates „≈ 0,50 €/min“, under
0,10 three decimals „≈ 0,010 €/min“), `≈` always except for 0. A footnote under the page's main content (only with EUR/USD
and only on pages with converted sums): „Iznosi u evrima i dolarima su informativni, po srednjem kursu NBS na {datum}. Na
punjačima i u računima cene su u dinarima.“ (EN/RU from the translation memory, block `bv-fx-i18n` in `base.html`).

**What converts** — only prices marked in the HTML (`data-rsd`, `data-rsd-lo/hi`, `data-unit`, `data-rate`; the core
`static/assets/fx.js` converts them in the browser):
- the price index and its archive (`_indeks_tabela.html`, cards `_price_summary.html` on /javno-punjenje/ and /mapa/, the
  „43–79 RSD“ stat, the network list), the history page, the network pages (price fact, table, earlier prices);
- firm prices: the register lists (`_firm_list.html`, /firme/, the sub-hubs, /cena-punjaca…), the firm page's price fact,
  city pages; a price a firm publishes in euros stays as published;
- data pages `/podaci/*`: the price cells of their tables (`valuta.fx_tables`: a cell with „<number> RSD“, or a number
  under a header with „(RSD)“) — wallbox models, registration, insurance, tolls, rentals; the EPS tariffs table is marked by
  `scripts/gen_tarife_eps.py`. EV prices are published in euros: nothing to convert;
- calculators: their results (the inline scripts write `data-rsd` and call `bvFx.render`), the tariff table of the cost
  calculator. **Input fields stay in RSD** with their „RSD“ labels and presets (they are copied from Serbian bills);
- the map (`map.js`, a small block „display currency“): the card's price and its per-kWh estimate in full, the list and
  the pin labels only converted (pins in ASCII: „~0,58 EUR/kWh“). A short price with two sums (Emobility Spectra's unit
  tariff „60 RSD po „jedinici“ + 1,20 RSD/min“) is converted sum by sum in the list, „Najbliži punjač“ and „Punjači na
  putu“ (`fxSplit`; `FX.scan` converts only an element whose whole text is one price). The neighbouring countries' layer
  and the country maps of blokvolt.com (their own currency, no `window.bvFx`) never change.

**Never converted** (nothing there is marked): the prose of guides, news and data pages (authors' text with quoted
sources), the media kit and the ad price (/za-firme/oglasavanje/, its PDFs), legal pages, /pregled/ and the newsletter
e-mails, /admin/, the account page's texts, blokvolt.com (no switcher there, `valuta.js` is not loaded). In the map card
the receipt lines (`.price`) and the idle fee are converted like the card price (`fxd`, `FX.scan`; `fx_test.py` expects
it); only the free-text notes (`p.note`) stay as written, in dinars.

**How to mark a new price.** In a template `{{ value|fx }}` (every „<number> RSD[/unit]“ of a data string gets the markup;
`fx(stack=False)` keeps it inline) or `{{ fx_num(v, rate=True, text=…) }}` for one number; in Python `valuta.fx_num`. The
visible text never changes. Never apply it to prose, to quotes from a firm's site, or to anything in the "never" list.

**The rate.** `GET /api/kurs` (worker): `{"base":"RSD","source":"NBS srednji kurs","date":"2026-10-05","rates":{"EUR":117.4948,
"USD":105.0468},"fetchedAt":"…","stale":false}` — the middle rate of the National Bank of Serbia from kurs.resenje.org
(`exchange_middle ÷ parity`, `/api/v1/currencies/eur|usd/rates/today`), checked EUR 100–140 and USD 80–140, kept 6 hours in
the Cloudflare cache and as the last good value in D1 (table `kurs`, created on first use); the source down → the last good
value with `stale: true`; nothing stored → the constants with `stale: true`. CORS `*`, `Cache-Control: public, max-age=3600`;
evolako.rs and the BlokVolt app (manifest `api.kurs`) read it too. The browser keeps a rate 6 hours (`bv:cur:kurs`) and
without one uses the constants. **The fallback constants (05.10.2026) are in three places**: `static/assets/fx.js`
(`FALLBACK`), `worker/_worker.js` (`KURS_FALLBACK`), `scripts/valuta.py` (`FALLBACK`, the app feed) — `build.py` stops when
they differ. Update them with each app release (spec §2).

**The core is shared.** `static/assets/fx.js` is a copy of the core that evolako.rs uses too (`FxCore`, version in its
first line). Its unit tests (`fx.test.js`, jsdom: the spec's table, rounding, formats, parsing, DOM) are kept with the master
copy outside this repository; change the core there, run the tests, and copy the identical file to both sites. The BlokVolt
side lives in `static/assets/valuta.js` (instance with `numLang: 'au'` — only the map scans text, and it mixes the page's number format with Serbian-format price data — switcher, footnote, account) and `scripts/valuta.py`.

**Adding a currency later** (only on the owner's decision): add the code to `CODES`, `SYM`, the texts `TX.names` and the
sanity bounds in `fx.js` (+ the Evolako copy and tests), to `KURS_BOUNDS`, `kursUpstream` and `kursOut` in the worker,
`VALUTE` (account setting), `FALLBACK` in all three files, the option texts in `bv-fx-i18n` (`base.html`, then 3.9), and
the spec. The footnote names euros and dollars — reword it with the owner.

**Tests.**

```bash
node fx.test.js                                                     # the core, next to its master copy (see above)
python3 scripts/qa/valuta_build_test.py                             # the markup and i18n keys (22 checks, no build)
MINIFLARE_DIR=/tmp/mf node scripts/qa/kurs_worker_test.mjs          # /api/kurs: format, cache, D1, stale, constants (25)
MINIFLARE_DIR=/tmp/mf node scripts/qa/nalog_worker_test.mjs         # includes the account's valuta
python3 scripts/qa/cfserve.py dist 8787 &
python3 scripts/qa/fx_test.py /tmp/bv-fx-shots [--before <server of a build without the change>]
```

`fx_test.py`: RSD by default with no conversion (and, with `--before`, the same text as the other build), EUR by the
switcher with the `currency_changed` event, after a reload, `?cur=usd`, the price index, a network page, firm prices, data
tables, both calculators (inputs in RSD, a new input repaints, back to RSD shows the new result), the map card, list and
pins (the two-sum Spectra price in the list and „Najbliži punjač“), the never-converted pages, the EN/RU footnote and
tooltip, the switcher in the burger menu at 360 px, no horizontal scroll at 360/768/1440, and screenshots. cfserve has no
`/api/kurs` (404): the pages must use the constants silently.

### 3.30 The growing EV fleet estimate (since 10.10.2026)

The owner's decision (10.10.2026): the fleet number on the home page and on /podaci/statistika-ev-srbija/ is an
estimate that grows by itself, not the frozen MUP figure. `content/data/site.json` → `ev_counter`:
`anchor` = the last official fleet (`base`, MUP) + new BEV passenger-car registrations since `base_date` (SAUVD),
valid at the end of `anchor_date`; then `rate_per_day` (average of the period base → anchor), in steps of
`step_hours`, for at most `max_days` (then it stops). `build.py` writes the value at build time; `static/assets/bv.js`
recomputes it from `data-evc` on every page view and every 10 minutes — no rebuild is needed for it to move.
Home tile: `home_stats` entry with `"b": "auto:ev"`; in Markdown: `[[evc]]`.

Update when SAUVD publishes a new period or MUP gives a new fleet figure: recompute `anchor`/`anchor_date`
(e.g. SAUVD full year 2026: base + (BEV 2026 − Q1 2026)), `rate_per_day` = new BEV since `base_date` ÷ days, then
the "Kako se računa procena" block on the statistics page (its numbers), `izmene.md`, EN/RU todo. With a new MUP
figure: new `base`/`base_date`, `new_since_base` = 0 if MUP is newer than the last SAUVD period. Used imports, vans
and deregistrations are not counted — the page says so; keep it that way unless a dated source gives them.

### 3.31 Service map for electric cars (/servisi/) — since 24.10.2026, quarterly with the firm revision

The owner's request (24.10.2026): every service in Serbia that repairs electric cars, on its own map like the chargers.
Source file `content/servisi/servisi.json`; the build checks it (`_srv_check()` in build.py stops on a bad entry), writes
`/assets/servisi/servisi.json` and the page `templates/servisi.html` (map + list + all services by town below the map,
which is also what search engines and the site search read). Script: `static/assets/servisi.js` (same layout, card and
click rules as /mapa/; no backend). The data page /podaci/servisi-za-elektricne-automobile/ stays the explainer
(battery, warranty, used cars) and links to the map.

Who is on the map — same rules for everyone:
- `t: "o"` — **ovlašćeni**: a place the brand's Serbian importer lists as a service (not sales only), for a brand that
  sells at least one battery-electric model in Serbia, or whose electric models are common on the road (Nissan Leaf,
  Renault Zoe, BMW i3, VW e-Golf, Hyundai Kona/Ioniq, Kia e-Niro). Plug-in-hybrid-only brands are not on the map.
  `b` = the brand keys (`brands` in the file: `name`, `imp` importer, `ev` the electric models on sale, `u` the importer's
  locator). `ev` on a place = what the importer (`evs: "u"`) or the service's own site (`evs: "s"`) says about
  electric/high-voltage work there, in a few words of ours; the card shows „Uvoznik navodi“ / „Servis navodi“. Media
  articles and sales claims (“we sell electric models”) are not an `ev`. Empty = the card says the importer does not say
  it and to ask the service.
- `t: "n"` — **nezavisni**: only when the firm's own site or own social page says it works on electric cars (not only
  hybrids). `ev` = its own claim in a few words of ours, `s` = services from the fixed vocabulary (`SRV_SVC` in build.py),
  `m` = makes it names. Missing = „Ne pominje se“.
- `t: "p"` — **šlep služba** (since 25.10.2026): a tow firm whose own site or own social page says it carries cars on a
  platform (flatbed). `pl` = that claim in a few words of ours, `ev` = what it says about electric/hybrid cars (else
  empty), `cov` = where it works as it says (town, Serbia, abroad). No brands. Orange on the map, chip „Šlep“
  (`?f=slep`). Electric cars are never towed on their wheels — the roadside page /podaci/pomoc-na-putu/ says why.
- `k: ["limarija"]` (since 25.10.2026) — a body shop: an authorised service whose importer or own site lists a body shop
  („limarija i farbara“), or an independent body shop whose own site says it repairs electric/hybrid cars. `lim` = what
  it says about electric cars after a crash (HV disconnect, battery check) in our words, `lims` u/s like `evs`. Chip
  „Limarija“ (`?f=lim`). Battery work and the check before buying a used car are service codes in `s`
  (`dijagnostika_baterije`, `popravka_baterije`, `bms`, `provera_polovnog`) — chip „Baterija“ (`?f=bat`); the guide is
  /podaci/provera-baterije-polovnog-elektricnog-auta/.
- Never: ratings, reviews, rankings, "recommended", paid placement. Order = distance (Blizu mene) or name, nothing else.
  Evolako does not service cars, so there is no „Izdvojeno“ here.
- Facts only from the importer's or the firm's own pages (and APR); every place has `src` [{l, u, d}]. A brand's official
  locator read in the owner's browser counts as the importer's page, with its own pins (`pos: "src"`): MG
  (mgmotor.rs/map, „Service Store“), Kia (kia.rs/zastupnici, PRODAJA/SERVIS blocks, `data-gmaps_lat/lng`), Nissan
  (nissan.rs/pronadi-distributera.html, „Servis i održavanje“), Suzuki (suzuki-srbija.rs/prodajna-mreza), Lynk & Co
  (lynkco-see.com/rs/zastupnici). The Porsche SCG locators (volkswagen.rs/volkswagen-dileri, vw-privrednavozila.rs/volkswagen-dileri,
  audi.rs/kontakt/pretraga-partnera) show only after Brave Shields are off for the site and the cookie consent is accepted —
  the owner does that himself in his browser (26.10.2026). The list sits in the shadow DOM of `dealer-search-client`: each
  card's „Detalji“ / „Partner-detalji“ opens the address, the „Servis“ hours tab and the phone; the „Planiranje rute“ link
  holds the importer's pin. Never call their API with the key from their script (25.10.2026: refused as circumvention).
  On 26.10.2026: VW 9 partners, VW Commercial 10 (+ Autocentar Manik, service only), Audi 5; Autocentar NR Požarevac (only
  on the older „servisni termin“ page) left the map. The card shows the date of the place's newest source. Never from Google
  Maps, PlugShare or another map (the build refuses those URLs). The point: the source's own pin (`pos: "src"`), or the
  published address placed with OpenStreetMap from the owner's browser — a car shop/workshop in OSM with the firm's name
  or brand on that street, else the house number via Nominatim, one request a second (`pos: "osm"`; the card says so).
  An address that cannot be placed to the house or the firm's own OSM object gets `pos: "none"`: the service is in the
  list and the list by town, not on the map, and the card offers „Potraži adresu na mapi“. Never guess a point, never
  the street's middle. Several firms on one spot (one auto centre) stay separate entries; the card lists the others
  („Na istoj lokaciji“), because a tap on the map reaches only one.
- Phone and website = the firm's published business contacts; no e-mails, no people's names (a sole trader's registered
  name → the trade name). `tel` = the service desk's number when the source names one, `tel2` = one more (not sales,
  showroom or parts).

Keys of a place: `id` (`sv-<slug>`), `n`, `t`, `b`/`m`, `s`, `g` (town; Belgrade municipalities → `g: "Beograd"`,
`ar: "Zemun"`), `ar`, `a` (street and number), `tel`, `tel2`, `web`, `oh` (the service's hours in one short form:
`pon–pet 8–16, sub 8–12`; sales hours only when nothing else is published), `lat`, `lon`, `pos`, `ev`, `evs`, `src`
(`l` = the source's host name, e.g. `renault.rs`). Texts in `ev` and `oh` are translation segments (`tx:<text>` in the
page strings, 3.9). Search: a word that is a town name means that town (so „Niš“ does not find Nissan elsewhere).

Update (with the quarterly firm revision 3.7, or when a reader's correction comes in — /ispravka/ has
„Servis za električne automobile“, `?servis=<id>` prefills it): open each brand's locator, add/remove places, re-check the
independents' own pages (a firm that no longer mentions electric cars leaves the map), new dates in `src` and `checked`,
`izmene.md`, EN/RU todo. Events: `srv_card_open`, `srv_call`, `srv_site`, `srv_find`, `srv_navigate`, `srv_share`, `srv_report`,
`srv_filter`, `srv_near_me`, `srv_city_list`. Test: `scripts/qa/servisi_ui_test.py`.

Two data pages go with the map (since 25.10.2026, `next_check` 15.01.2027, recheck every quarter with the map):
- `/podaci/provera-baterije-polovnog-elektricnog-auta/` — SOH, the ADAC minimums, battery warranty by brand (only from the
  brand's Serbian site; a brand that publishes nothing is named as such), the in-car and app checks, the services that
  publish a battery test and its price (EV Clinic Beograd, Mobilni mali servis: recheck the prices and whether VAT is
  stated), recalls (KBA via ADAC/electrive, NHTSA), the roadworthiness rulebook. Replaces the queued drafts
  `content/_drafts/provera-baterije-polovnog-ev.md` (V034) — its verified facts were merged on 25.10.2026.
- `/podaci/pomoc-na-putu/` — AMSS 1987 and the free towing on E-70/E-75/E-80/E-763, each brand's roadside number as the
  importer publishes it (same columns for every brand; „nije objavljeno“ when the importer publishes none), why an
  electric car goes on a flatbed (Tesla's transport instructions), the tow firms on the map (`t: "p"`). Replaces the
  draft `content/_drafts/pomoc-na-putu-slep-elektricni-auto.md` (V054). Phone numbers: recheck every one at each
  revision — a wrong roadside number is the worst error this page can have.
- `/javno-punjenje/smestaj-sa-punjacem/` (3.11f) replaces the draft `content/_drafts/hoteli-sa-punjacem-u-srbiji.md`.

### 3.32 Electric cars: brands, importers, showrooms (/elektricni-automobili/) — since 24.10.2026

The owner asked (24.10.2026) for a full section on every EV brand that can be bought officially in Serbia and on every
place to buy one unofficially (classifieds, the used market, imports). Pages:

- `/elektricni-automobili/` — the hub (`templates/auto_index.html`): the brands with official sales, A–Z, as cards that
  open in place (since 25.10.2026, the owner asked for "раскрывающиеся карточки по каждой марке/модели"; macros in
  `templates/_auto_cards.html`, same pattern as the firm cards of 3.7b). Closed: logo, name, importer, showroom cities,
  model names, "od <lowest price>" and the number of models. Open, the same blocks for every brand: a rail of model
  cards (photo from `ev-foto.json` or the faded brand logo, name, cheapest published version, price before and after
  the subsidy with the notes of the price table, source link and date; "Najniža cena" on the cheapest when there are
  two or more priced models — a fact, not a rating), four tiles (importer or authorised seller, showroom cities,
  service map or dealer locator, used ads or the used-car guide), the brand site and the brand page. Search (brand,
  model, importer, city), a showroom-city filter (cities with 2+ brands) and price chips (a brand matches when any priced
  model is under 30.000 €, 30.000–50.000 € or over 50.000 € before the subsidy). `#m-<slug>` opens the card
  (`bv.js`, event `brand_card_open`); model photo credits are listed at the bottom of the hub. Then
  announced brands, brands without an importer, electric-van-only brands, the routes to a used or imported car, the
  "before buying" guides, questions.
- `/elektricni-automobili/<slug>/` — one page per brand (`templates/auto_marka.html`): importer, models and prices (the
  same model cards in a grid, since 25.10.2026),
  showrooms, short notes, the used market, news that name the brand (title or lead), sources. Brands without an
  importer get a page only when people search for them (Tesla); the others are a line on the hub (`bez_stranice`).
- `/elektricni-automobili/polovni/` — the article `content/podaci/polovni-elektricni-automobili.md` (front matter `path`):
  classifieds, dealers' used-car programmes, independent importers, import from the EU, leasing and auctions, checks.
- `/elektricni-automobili/<brand>/<model>/` — one page per model with an official price (since 29.10.2026, SEO plan v2.0
  §4.2 (a); `templates/auto_model.html`, built in `build.py` right after the brand pages; 83 pages on 29.10). The model slug
  comes from the JSON model name (`ev_rows.model_slug()`: a final "(…)" and "electric" dropped, `+` → `plus`, diacritics
  folded; hand-written ones in `ev_rows.SLUG`); a published slug changes only with a redirect in `_redirects` (3.12).
  The same blocks for every model, each only when the data has it:
  - price before and after the subsidy with the notes of the price table, the source link and its date, the importer's
    battery (kWh) and WLTP range — all from `ev-modeli.json`;
  - charging (on-board AC in kW with phases and amps, the factory AC option, DC peak, DC time with its window) only from
    the `ev-specs.json` entry mapped by hand in `ev_rows.SPEC`. Map an entry only when it is the priced version (same
    battery, same on-board charger) — never a sibling version or an "od" price whose version is unclear (29 models have no
    entry on 29.10: Spring, Dolphin Surf, INSTER, IONIQ 5/6, ID.3/4/5/7, Enyaq, EQA, i4, iX3 …). A field listed in the
    entry's `est` is never shown; `SPEC_HIDE` hides what the priced version may lack (Twingo: DC only with the option pack);
  - home charging from 10 to 100 % with the calculator's 10 % losses at 2,3 kW (šuko), 3,7 kW (pojačana utičnica) and on an
    11 kW three-phase wallbox limited by the car's AC (a single-phase car takes 3,7 kW there, and gets the row of a 7,4 kW
    single-phase wallbox too); the capacity is the entry's usable kWh (if not an estimate), else the importer's kWh, else
    the entry's estimate — the label says which;
  - the cost of 100 km, only with a mapped entry: its consumption (always an estimate, shown as one) × (1 + losses) × the
    EPS night price of the calculator's default zone with everything on the bill (`all_in`), and × the calculator's public
    DC price with its range (`kalkulator.json` → `public`);
  - where to buy (the brand card's four tiles), the other priced models of the brand, the four models with the nearest
    price before the subsidy (any brand — a fact, not a recommendation), news that name the model, guides
    (`MODEL_BEFORE`), sources (the price; the entry's sources — Open EV Data and © 2019 Chargeprice by name, as their MIT
    licence asks, the others by domain; EPS; the Charge&GO receipts) and the photo credit. The general notes carry the
    class `am-gen`: search by meaning skips them and takes two pieces per model page (3.8b).

  JSON-LD: WebPage, BreadcrumbList and — only when the price is published as it is (not `price_includes_subsidy`) — Car
  with an Offer (price, EUR, source URL, seller). No ratings, no reviews. Title "<model>: cena u Srbiji[, domet][ i
  punjenje]" — "domet" only with a WLTP figure, "punjenje" only with charging data on the page; the description is built
  from parts that drop off the end to stay ≤ 158. Titles and descriptions are one key per model: after a price or data
  change the 3.9 todo lists the new ones — translate them by the same pattern (the existing EN/RU in the memory show it).
  Links to the pages: the model cards on the hub and the brand pages (the name, stretched over the whole card; the source
  link stays clickable on top), the model cell of the price table (`gen_ev_modeli.py`, photo and name), the sitemap, the
  site search (kind `model`, a little under the brand pages; the regression test has model queries) and `llms.txt` (every model with its lowest price and check date). Not shown, because the
  data has no sourced value per model: connectors (the map assumes CCS2 for every car) and winter range (the winter guide
  is still a draft in `content/_drafts/`).

Data: `content/data/automobili.json` holds the brand facts — `status` (`zvanicno` = an official importer or distributor
sells at least one fully electric passenger car; `najava` = entry announced with a named importer; `bez` = no official
importer), `importer` as the official Serbian site or a reliable Serbian outlet names it (`importer_short` for the
table, `importer_note` for how sure it is), `site`, `dealers_url`, `cities`, `notes` (short HTML lines), `sources`
({label, url, date}), `verified`, optional `since`, `aliases` (names that find the brand in news titles), `used_url`
(a classifieds search for the brand), `models` (names only, for brands without models in ev-modeli.json), `lead`/`fact4*`
for announced brands and brands without an importer. Models and prices stay in `content/data/ev-modeli.json`
(`ev` = the brand name there): `scripts/ev_rows.py` builds the price rows once for both the brand pages and
`/podaci/cene-elektricnih-automobila/` (`scripts/gen_ev_modeli.py`, which also takes the importer table from
automobili.json — run it after changing either file and commit the regenerated Markdown).

Monthly, with the EV prices (3.5): open every brand's `site` and `dealers_url`, check the importer, the BEV lineup and the
cities; new brands from the news (announced → `najava`, selling → `zvanicno`); prices in ev-modeli.json with their own
`seen` date. Neutrality: no ratings, no "best", no affiliate or tracking links, the same blocks for every brand, A–Z,
nothing paid; independent importers and classifieds are listed by facts from their own sites, all found ones, without
judging offers. Brand logos (since 25.10.2026, the owner asked for logos instead of monograms): `static/assets/marke/<slug>.png` — for
rows without a page the folded name (`omoda-jaecoo`, `farizon`) — transparent, trimmed, at most 360×132 px, 96-colour
PNG; `build.py` picks the file up by itself (`?v=` = SHA-1) and falls back to the monogram without one; `logo_dark: true`
in automobili.json puts a light logo on the dark badge (BMW). Source order: the header logo of the brand's or the
importer's Serbian site, else the logo in the Wikipedia/Wikimedia Commons infobox when it is the current one (not the
group's and not a Chinese-only mark). Capture in the browser: show the logo alone at 1000×420 on a flat background,
`zoom` with `save_to_disk`, then cut the background to transparency and trim (white logos are recoloured to ink).
Logos are for recognition only; removed on a brand's request (methodology). No photos except the Wikimedia Commons
model photos of `ev-foto.json`.

Rules added with the full check of 24.10.2026 (36 brands with official sales, 84 priced models of 26 brands):
- Price sources (`source_type` in ev-modeli.json): `official` and `pricelist_pdf` (the importer), `official_retailer`
  (the site of an authorised dealer when the importer publishes no price — Volvo Car centar Beograd, AK Kompresor for
  Leapmotor T03; the table says "sajt prodavca"), `media` (shown only as a note under the model, never in the price
  table). A price that already deducts the subsidy is `price_includes_subsidy: true` (Kia EV3 and Niro EV, Lynk & Co 02,
  JMEV Elight); the table always shows the price before the subsidy. Range-extender (REEV/EREV) and plug-in models are
  not listed — the subsidy is only for vehicles "isključivo na električni pogon".
- A brand whose offer cannot be read (the site blocks reading, server errors) does not enter the list until it is
  confirmed; it is named in `texts.unverified` under the table (KGM, Alfa Romeo, DS, Honda, Subaru, Jaguar on 24.10).
  Brands with an importer but no fully electric passenger car are named in `texts.no_bev`.
- `used_url` is the Polovni automobili search `…/auto-oglasi/pretraga?brand=<slug>&fuel%5B%5D=electric`, set only when it
  showed at least one ad of that brand (a wrong slug returns all 653 EV ads under the title "Pretraga automobila" —
  check the title). `seller` (the brand's site names only a dealer) and `no_cities` (text when there are no cities)
  are optional; `h1`/`title` override the default "<brand> u Srbiji" (Changan i Deepal).
- What could not be read on 24.10.2026 (blocked sites, PDF price lists, dynamic dealer locators) and the brands with an
  importer but no BEV are listed in `ev-modeli.json` → `not_found`; start the next check there. Kia Niro EV: the page
  says the price "includes the discount and the possibility of the EKO subsidy" — read as subsidy included (as on
  22.09); keep it unless Kia rewrites the sentence.

### 3.33 Security basics (since 26.10.2026)

Free tools only; nothing here may slow the site down or add steps for visitors.

- **One public address for the API.** Only `/api/*` runs the worker (`_routes.json`); on the production alias
  `blokvolt.pages.dev` the worker answers every `/api/` request with a 301 to `https://www.blokvolt.rs`, so the
  zone's firewall and rate-limit rules cannot be bypassed through it. The static pages on the alias are plain files
  (free, canonical to www); a Bulk Redirect in Cloudflare can send them over too. Preview hosts
  (`<hash>.blokvolt.pages.dev`) stay reachable for checks; never link them anywhere public.
- **Secrets live only in the Cloudflare dashboard** (Pages project → Settings → Variables and Secrets) and in the
  repository's Actions secrets. Never in a file, a commit, a workflow log or a chat message. The repository is
  public: everything in it, including its history and the Actions logs, is readable by anyone.
- **Workflows.** Every action is pinned to a commit hash (the version is in the comment) and wrangler to an exact
  version; `deploy.yml` runs with `contents: read` and keeps no git token after checkout. Update a pin only to a
  release that is at least a week old. A new workflow starts with `permissions: {}` or `contents: read` and gets
  `contents: write` only if it pushes a branch (as `android.yml` and `region-data.yml` do).
- **security.txt.** `build.py` writes `/.well-known/security.txt` (contact `hello@blokvolt.com`); its `Expires`
  is the build date plus 330 days, so it renews with every deploy.
- **Abuse limits.** Write endpoints keep their per-key daily limits in D1 (`allow()`); a new write endpoint gets one
  before it ships. Zone-level rules (Security → WAF) are changed by the owner or with the owner's explicit word.
- **If something looks wrong** (unknown deploy, changed secret, odd traffic): tell the owner at once, do not delete
  anything, note the time. If personal data of users may have leaked, the controller has 72 hours to notify the
  Commissioner (Poverenik, ZZPL čl. 52).

### 3.34 Titles and search snippets (since 26.10.2026)

- Every page title ends with " | BlokVolt" in the code, but `build.py` → `seo_title()` (inside `render()`) drops the
  suffix when the whole title is longer than 60 characters: Google shows about 60, and the brand is in `og:site_name`,
  the JSON-LD and on the page. It happens before translation, so the EN/RU title is looked up by the shortened
  Serbian key; after a change of a long title run the 3.9 todo as usual (a new long title needs its shortened key).
  blokvolt.com follows the same rule: `scripts/gen_com.py` → `seo_title()` in its `render()` (English pages and every
  local section; there is no translation step there).
- The same rule runs once more after translation (`scripts/i18n.py` → `seo_title()`): a Serbian title that fits in 60
  characters may grow in English or Russian ("Audi u Srbiji: …" → "Audi in Serbia: … | BlokVolt", 64), and then the
  EN/RU page drops the suffix by itself. Since 09.11.2026 no page of either site has a title over 60 that still ends
  with " | BlokVolt".
- Write titles the way people search: the main words first ("Cena struje u Srbiji 2026", "Tesla punjači u Srbiji",
  "Punjači za električne automobile u Šapcu"), then what the page answers (cena, lokacije, stanje). Keep a title true
  to the page: no "cena" when the page shows none. The description says the facts in one or two sentences (≤ 158).
- Network pages: `seo_title` and `h1` in `content/operateri/<slug>.json` (README there). Generated pages: the title
  and h1 are in their generator (`scripts/gen_tarife_eps.py`, `scripts/gen_ev_modeli.py`) — edit there, not in the .md.
- Numbers in a title or description that change with the data (counts of chargers, firms) make a new translation key
  each time: prefer stable wording, or a number with a separator (a price like 17.990 €, a date) which becomes ⟦n⟧.
- `/pretraga/` is `noindex` and not in the sitemap: a search results page is not an answer; the pages it finds are.

### 3.35 Town pages (/gradovi/) and the charger lists (since 26.10.2026)

- `/gradovi/<slug>/` exists for the six cities of `content/data/gradovi.json` (they also drive the firm filter and
  accounts) and for the towns of `content/data/mesta.json` (page only). A charger belongs to the town in its `t` field
  (`map_data.near_town`: the nearest of `map_data.TOWNS`, up to 25 km), the same rule for every page, network and firm.
- Add a town to `mesta.json` when at least 3 public chargers on the map have it as `t`, with `loc`/`acc`/`prep` (the
  locative and accusative with their preposition: u Šapcu / u Šabac, na Zlatiboru / na Zlatibor), `aliases` (firm
  cities), `regions` (firm coverage words) and `nt_region` (empty when the EDS area is not certain — then no hours are
  shown; Lazarevac and Mladenovac until checked). A listed town keeps its page even if the count drops later: never
  delete one without a redirect in `_redirects` (3.12). The build checks unique slugs and a `TOWNS` point.
- Each town page: the stations table (name → `/mapa/#id`, network, power, connectors, the map's own "Potvrđeno" /
  "Nije potvrđeno" / "Prijavljen kvar"), the networks present, local firms and firms that come there (covers_city), the
  low-tariff hours, a short note on home charging, and links to the five nearest town pages. `/gradovi/` lists every
  town by region with counts; `/mapa/` links all town pages under the map; the footer links `/gradovi/`.
- Network pages (`/javno-punjenje/<slug>/`) list the network's chargers on the map by town; hosts without a network of
  their own (OMV, NIS Petrol i Gazprom) list the chargers with their name (`OP_HOST_RX`). Putevi Srbije keeps its
  official status table instead.
- Station names, addresses, towns and power are data: `translate="no"` in every language (as on the map). New town
  pages need EN/RU for their title, h1, lead, headings and the town name (3.9); the Russian forms use the hyphenated
  names of the translation memory (Нови-Сад, Врнячка-Баня) and decline only the last part (в Сремска-Митровице).

### 3.36 Fuel and electricity: /podaci/cena-goriva-i-struje/ (since 29.10.2026, every Friday)

- The page answers "cena goriva danas" and "koliko košta 100 km": the maximum fuel prices of the week, 100 km on
  evrodizel, benzin, home electricity at night (blue zone, low tariff, all fees) and a public fast charger (the average
  of the DC receipts of the price index — `kalkulator.json` → `public`), the weekly history with a source per week, an
  interpretation, assumptions and three questions. Listed in /vodici/ (Brojke, thumbnail `vd-gorivo`), linked from the
  calculator (the fuel hint), `/podaci/tarife-eps/` and `llms.txt`.
- It has no .md file: `scripts/gorivo.py` → `page()` writes it at build time from `content/data/gorivo.json` and
  `content/data/kalkulator.json` (EPS zones, fees, consumption defaults — the calculator's 17 kWh + 10 % losses, 5,5 l,
  6,5 l). Text changes go into `scripts/gorivo.py`; `python3 scripts/gorivo.py` prints the page. Neutral like every
  data page: no firm, no "mi", no savings percentage — only amounts derived from the tariffs and prices shown.
- Translation: every number that changes with the fuel prices is in a table cell of its own or carries a separator
  (dates, 1.298, 236,00 in sentences — the ministry's own format), so an ordinary week needs no new EN/RU text. A week
  with changed prices shows "Nedelju ranije: …" instead of "Cene goriva su iste od …" (its translation is in the memory);
  any other new sentence goes through 3.9 as usual. `i18n.py todo` must be 0 before the commit.
- Every Friday the scheduled task «BlokVolt: цена топлива и струи (пт)» (16:47 Belgrade) adds the new decision (3.1),
  rebuilds, runs the checks of section 4, commits to `main` with the owner's standing permission for SEO pages after
  full checks (29.10.2026) and checks the Deploy run. No decision found → it changes nothing and says so.
- The page's app layer (`content/app/podaci/cena-goriva-i-struje.json`, 3.38) on purpose has no fuel price and no
  number of the week (no 236, 1.298, dates of the week): only the home-electricity, fast-charger and consumption
  numbers, so an ordinary Friday needs no change there. A Friday run still ends with `python3 scripts/app_layer.py
  --strict` (0 errors); when the EPS block, the public DC price or the consumption defaults change (3.2, 3.3), the
  validator names the app-layer numbers to update in the same commit.
- `due.py` reports the fuel by `weeks[0].to`. The EPS block, the public DC price and the consumption defaults are not
  this task's: they follow 3.2 and 3.3 (the page follows them by itself).

### 3.37 IndexNow (since 29.10.2026)

- After every deploy the Deploy workflow sends the new and changed URLs to IndexNow (api.indexnow.org: Bing, Yandex,
  Seznam, Naver and the other engines of the protocol). "Changed" = the URL's
  `<lastmod>` in the new `dist/sitemap.xml` differs from the live sitemap downloaded just before the deploy, or the URL
  is new. Pages whose `lastmod` is `site.json` → `updated` (hubs, town pages, firms) are sent on the first content
  deploy of a day. Nothing changed, or the live sitemap could not be downloaded → nothing is sent.
- `scripts/indexnow.py <old sitemap> <new sitemap> [--dry-run]`; the step and the sitemap download are
  `continue-on-error` — a failed ping never fails a deploy. The log line: `IndexNow: sent N URLs → HTTP 200|202`.
- The key is the name of `static/<32 hex>.txt` (the file holds the key) and is served at
  `https://www.blokvolt.rs/<key>.txt`. A new key = a new file; the old one is removed by the owner. No account is
  needed; Bing Webmaster Tools → IndexNow shows what arrived.
- Search Console has no IndexNow: Google still gets the sitemap and, for important pages, a manual indexing request.
- blokvolt.com (since REL1, 11.11.2026): the workflow of `hemptoon/blokvolt-com` serves the same key file at its root and,
  after its deploy, runs `indexnow.py` with `INDEXNOW_HOST=blokvolt.com` per sitemap (`sitemap.xml` and each world sitemap).
  A sitemap that answered 404 before the deploy is passed as an empty `<urlset>`: first publication, all its URLs are sent.

### 3.38 App layer of guides and news (since 29.10.2026)

The apps open every guide, data page and news item with a compact, visual layer; the full page follows below, folded
by section, as „Detaljno“. The apps never invent that layer: it is written by hand, from the page, with the same facts.

**Where it lives.** One file per page, `content/app/<page path>.json` (`/podaci/krediti-i-lizing/` →
`content/app/podaci/krediti-i-lizing.json`, `/punjenje-elektricnog-auta-u-zgradi` →
`content/app/punjenje-elektricnog-auta-u-zgradi.json`, news `/vesti/<slug>/` → `content/app/vesti/<slug>.json`), with
the keys `sr`, `en`, `ru` and, for guides and data pages, `cover`. `scripts/app_feed.py` puts each language's object
into the document as `app` (before `blocks`) in `guides.json` and `news.json`, and the cover also into the list items
of `guides.json` → `groups[].items[]`. The schema string stays `blokvolt.app/1` (the field is optional and additive).

```
"cover":  {"image": "punjenje-u-zgradi", "alt": {"sr": "…", "en": "…", "ru": "…"}}   // file level, guides/data only
"sr": {
  "hero":   {"value": "4,99 %", "label": "…"},          // ONE key figure: value ≤ 10, label ≤ 48 chars; omit if none
  "brief":  ["…", "…", "…"],                            // "Ukratko": 2–3 lines ≤ 95 (news: exactly 2), no full stop
  "keys":   [{"value": "8 god.", "label": "…", "icon": "shield"}],          // 2–4 tiles, value ≤ 12, label ≤ 40
  "steps":  {"title": "…", "items": [{"title": "…", "text": "…"}]},          // 3–5 steps, title ≤ 36, text ≤ 90
  "bars":   {"title": "…", "note": "…", "items": [{"label": "…", "value": 4.99, "display": "4,99 %", "accent": true}]},
            // 3–6 items in one unit, label ≤ 28, display ≤ 12, value = the number of display
  "important": "…",                                     // one "Važno" line ≤ 160
  "paths":  [{"title": "…", "text": "…", "url": "https://www.blokvolt.rs/…"}]   // 2–4 cards, title ≤ 36, text ≤ 90
}
```

In the feed `cover` becomes `{"src", "thumb", "w", "h", "alt", "credit"}`: `static/assets/img/cover-<image>-1200.webp`
and `-640.webp` (16:9) as absolute URLs with `?v=<sha1>` like every other `/assets` file, the size read from the file and
the credit „Ilustracija: BlokVolt (AI)“ / "Illustration: BlokVolt (AI)" / «Иллюстрация: BlokVolt (ИИ)» (the apps show
it under ⓘ). Covers are app-only: the site pages keep their own images. News keep their own photo and get no cover.

Icons are a closed set the apps ship: `bolt, plug, building, users, doc, coins, percent, shield, wrench, battery, car,
road, map, clock, calendar, alert, check, info, phone, globe, leaf, card, parking, receipt`.

**Rules.**
- Every number, price, date, percentage and name must already be on that page in that language, written the same
  way (the site keeps Serbian number format in all three languages: „4,99 %“, „17.990 €“). No new facts, no rounding,
  no new claims; keep the page's hedges („oko“, „najčešće“, „po pravilu“). A firm's or a network's name appears only
  as a fact the page states, never as advice.
- Neutrality (§0): no „najbolji“/"best", no recommendations, no „mi“/„redakcija“/"we"; Evolako is never in the app layer.
- SR Latin, ekavica, „vi“, impersonal; EN plain American; RU «вы», impersonal — the site's own translations of terms.
- Each brief line is one fact a person acts on. `steps` only where the page really describes a sequence, `bars` only
  where a chart reads faster than a table, `paths` only where the page is a fork. A page without an honest single
  number gets no hero. Long tables stay in the blocks (the apps list them with search and „Prikaži još“).
- Tools (`/alati/…`, kind `tool`) get a brief only if the page text supports it.

**When a page changes.** The app layer is part of the page: a commit that changes a fact on the page changes the app
layer in the same commit. The validator finds a stale number — a number of the app layer that is no longer on the
built page of that language — and fails CI.

**Validator.** `scripts/app_layer.py`, called by `app_feed.build()` at the end of every `python3 build.py` (it
prints `app layer: N/N pages; … 0 errors`, or the errors as a warning). Strict: `python3 scripts/app_layer.py
--strict` checks the last build and exits 1 on any error; it runs in `scripts/pack.sh` and in the "Site checks"
workflow. Checked: the fields and their lengths, item counts, icons, path links (on the site, in the page's language,
existing), bars (one unit, value = display), cover files and alt texts, the same structure in the three languages,
forbidden words, every number with its unit (%, €, RSD, km, kW, kWh, years, months) against the page text of that
language, and that every guide, data page and news item has an app layer. Test: `python3 scripts/qa/app_layer_test.py`.

**New pages and news.** A new guide or data page: write `content/app/<path>.json` in the same commit (and a cover
when there is a photo for it). A new news item: hero (if any) and a 2-line brief in the three languages, written after
the translation, when the EN/RU pages exist (NEWS_STYLE §5). Write the EN/RU lines from the built EN/RU page
(`dist/en/…`, `dist/ru/…`), not by translating the Serbian line anew, so the numbers and terms match.

### 3.39 Publishing queue (outbox) for the scheduled tasks (since 09.11.2026)

The sessions of the scheduled tasks cannot push to GitHub (the git proxy gives them read access only, and `add_repo` is
not available there). Since 09.11.2026 a task does not push: it puts the finished files into a queue, and GitHub
publishes them. The main chat can still push directly.

**Queue.** D1 database `blokvolt` (id `4714b7cb-6138-4ac8-ab32-0ceb80c40957`, Cloudflare connector), tables:

- `outbox` — one row per publication: `repo` (`hemptoon/blokvolt-rs` or `hemptoon/evolako-web`), `branch` (`main`;
  for evolako-web `site-migration` for the site, `main` for Evolako pismo), `kind` (`vodic`, `vest`, `b2b`, `novost`,
  `pismo`, `gorivo`, `indeks`, `mesecno`, `pregled`, …), `slug`, `title`, `publish_after` (UTC, `YYYY-MM-DDTHH:MM:SSZ`),
  `status` (`draft` → `queued` → `taken` → `published` / `failed`), `commit_msg` (English, with the session's
  attribution lines), `author` (`BlokVolt <hello@blokvolt.com>` / `Evolako <hello@evolako.com>`), `created_by` (task
  name), and after the run `commit_sha`, `result` (end of the log), `done_at`.
- `outbox_files` — `item_id`, `path`, `op`, `enc` (`text` / `base64`), `body`, `sha256` (of the body exactly as the task
  wrote it; computed in the task's container with `sha256sum`, checked before anything is written).

**How a task enqueues** (Cloudflare connector, `d1_database_query`, parameters always bound with `?1…`, never pasted into
the SQL):
1. `INSERT INTO outbox (repo, branch, kind, slug, title, publish_after, status, commit_msg, author, created_by) VALUES
   (?1, ?2, ?3, ?4, ?5, ?6, 'draft', ?7, ?8, ?9) RETURNING id`.
2. One `INSERT INTO outbox_files (item_id, path, op, enc, body, sha256) VALUES (?1, ?2, ?3, 'text', ?4, ?5)` per file.
3. Check: `SELECT path, length(body), sha256 FROM outbox_files WHERE item_id = ?1` — every file there, lengths as in the
   container. Then `UPDATE outbox SET status = 'queued' WHERE id = ?1`. A row left in `draft` is never published.

**File ops** (`scripts/outbox.py`, the same file in both repositories): `write` (whole file), `patch` (unified diff, `git
apply --3way`; blokvolt-rs: `build.py`, `templates/*.html`, `content/**`), `i18n-en` / `i18n-ru` (blokvolt-rs: the JSON
for `scripts/i18n.py add`, keys exactly as `i18n.py todo` lists them after a build with the new files), `izmene`
(blokvolt-rs: one list line for /izmene/; the script puts it under the publish day's heading, adds the heading's EN/RU,
sets the dates of /izmene/ and `content/data/site.json`; the line's own EN/RU go in `i18n-en`/`i18n-ru`; since 25.12.2026
these lines are applied after every `write` and `patch` of the item, in any order of rows — before that a `patch` of
`site.json` failed with „does not match index“, outbox 55). Placeholders in
`write` bodies get the publish day (Belgrade): `@PUBISO@` → `2026-11-11`, `@PUBDATE@` → `11.11.2026`, `@NEXT30@` →
30 days later as `DD.MM.YYYY` — use them for `published`, `modified`, `updated`, `next_check` and `meta.json` dates, so
a guide that waits in the queue carries the day it really went out. Paths outside the allowed ones (code, workflows,
`worker/`, `scripts/`, `content/_drafts/`) are refused.

**Publishing.** `.github/workflows/outbox.yml` (here at :41, in evolako-web at :23 every hour) gets a GitHub OIDC token
(audience `outbox.blokvolt.rs`), asks `POST /api/outbox/next` (worker, `outboxApi`; accepts only `outbox.yml` on the
default branch of the two repositories — test `scripts/qa/outbox_auth_test.mjs`), applies up to 3 due items one by one,
runs the checks (here: build, i18n todo 0, links, images, app layer, news linter, gen_com; evolako-web site:
`site/content.py check`, `site/build.py`, content self-test; Evolako pismo: `npm test`), commits, pushes with
`GITHUB_TOKEN`, starts Deploy + Site checks (evolako-web: Site preview or Deploy) by `workflow_dispatch` — a push made with
`GITHUB_TOKEN` does not start workflows — and reports to `POST /api/outbox/done`. A failed check means no commit, status
`failed`, the log in `result`; the next item goes on. An item stuck in `taken` comes back after two hours.
The OIDC token lives about 5 minutes and one item takes about as long, so `outbox.py` takes a fresh token for every call
(retrying a 404/5xx a few times). Before applying an item it looks for its commit on the branch (message ends
„outbox item N, RUNBOOK 3.39“): if it is there, the item is reported `published` with that commit and not applied again,
and an `izmene` line already on /izmene/ is not added twice (fix of 11.12.2026: outbox 39, 41 and 42 were committed twice
because the token had expired before `/done`).

**Cadence** is set by `publish_after`: a task takes the next free slot of its kind (guides at least 2 days apart per site — three a week,
B2B guides 7 days, news, fuel prices, the index and letters at once). Before enqueueing, a task checks the queue for the
same slug (`status IN ('draft','queued','taken')`) and for a `failed` row of its kind in the last 7 days — a failed row is
reported to the owner, not re-queued blindly.

**Instructions for the tasks** (Russian, step by step): `docs/OUTBOX.md` (the same file in evolako-web).

**Status for people.** `SELECT id, repo, kind, slug, publish_after, status, commit_sha, substr(result, -300) FROM outbox
ORDER BY id DESC LIMIT 20` — the morning QA review reads it and reports failed rows.

### 3.40 Widgets for other sites (/embed/), the configurator and data for developers (since 09.11.2026)

Owner's decision 09.11.2026: free widgets, no keys or sign-up, as marketing for BlokVolt (like PlugShare's free
embedded map); the open API is a showcase (/za-programere/) — no paid API until there is demand (gate: ≥ 5 sites with the
widget or ≥ 3 serious data requests in 12 weeks; the plan is the project doc `claude/BlokVolt_Vidzet_Karte_Plan_2026-11-09.md`).
Points from the team's working list (source `tim`) are shown in widgets too (confirmed by the owner 09.11.2026) — shown
only, never handed out as data (not in `punjaci.json`, not in answers to data requests without the owner's word).

- **Pages.** `/embed/mapa/` (`templates/embed_mapa.html`) and `/embed/cene/` (`templates/embed_cene.html`), with
  `/en/` and `/ru/` made by i18n like any page. No header or footer, `noindex`, canonical to /mapa/ and /javno-punjenje/,
  not in the sitemap, `<base target="_blank">` (every link opens a new tab, never inside the host's frame).
  `/mapa-za-vas-sajt/` (`templates/vidzet.html` + `static/assets/vidzet.js`) builds the code; `/za-programere/`
  (`templates/za_programere.html`) documents `punjaci.json` (ODbL, CORS) and has the request form (kind `api` →
  `/api/zahtev`, table `requests`, /admin/ queue). Footer links both; /mapa/ links the configurator in "Odakle su podaci".
- **The map widget is map.js** with `cfg.embed = {open: '/mapa/'}` (`M['cfg_embed']` in build.py: the site's config without
  `api`, `add`, `evo`): no reports, ratings, photos, "Dodaj punjač", favourites, "Moj auto" or Evolako line; the card's
  last button is „Otvori na BlokVoltu" (the station on /mapa/, `utm_source=<host>&utm_medium=vidzet`); cooperative
  gestures (Ctrl/⌘ + wheel, two fingers — the host page keeps scrolling); breakpoint 700 px of the frame (`WIDE`), the card
  covers the side list (`CW = 0`). Elements map.js needs but the widget hides (car row, route button, cheap/fav chips) stay
  in the template with `hidden` — removing them breaks map.js. URL: `?grad=<slug>`, `?mreza=<chip net>`, `?f=fast|free`,
  `?ok=1`, `?mesto=<lat>,<lon>&naziv=<text>` (the host's own place: a dark pin with its name, the list ordered by distance).
  `static/assets/embed.css` (layout, scoped to `body.emb`) and `embed.js` (narrow layout's list sheet, host name in the
  signature links). A change of map.js or the map data is a change of every widget on other sites: run the test below.
- **Headers.** `_headers` detaches `X-Frame-Options` and `Content-Security-Policy` for `/embed/*`, `/en/embed/*`,
  `/ru/embed/*` (`! Name`, Cloudflare Pages); those pages carry their CSP as `<meta http-equiv>` (`EMBED_CSP` in build.py,
  everything but `frame-ancestors`, which a meta cannot set — so any site may frame them). No inline scripts there. The
  site CSP has `frame-src 'self'` for the configurator's preview. `scripts/qa/cfserve.py` understands `! Name`.
- **Counting.** bv.js's visit counter runs in the widget: path `/embed/mapa/` with the host site as the referrer — the
  morning report shows who embeds. No cookies; the widget keeps nothing in the browser (no favourites, no car).
- **Never put in a widget:** ads (3.26 does not apply), paid places, the Evolako promo, ratings. Same rules as /mapa/ (§0).
- **Test:** `python3 scripts/qa/embed_test.py /tmp/emb-shots` (with cfserve on 8787): the frame on another origin, no JS/CSP
  errors, wide and narrow layouts, list sheet, card, host pin, network chip, RU, the price widget, the configurator's code
  and preview, no overflow on a phone. Look at the screenshots.
### 3.41 Accessibility (since 09.11.2026)

Owner's word 09.11.2026 («да, давай аудит и все остальные твои пункты»): the site is made usable with a screen reader,
a keyboard only, enlarged text and low vision — quietly, with no "version for the visually impaired" and no overlay
widget. Target: WCAG 2.2 level AA. The statement is `/pristupacnost/` (`content/podaci/pristupacnost.md`), linked only in
the footer's legal line; www.evolako.rs has its own (`/pristupacnost`, evolako-web `site/pristupacnost.py`).

- **Keep it true.** The statement lists what is done and what is not. A change that adds a barrier (a new widget, a map
  layer, a colour) either fixes it or adds a line to „Šta još nije gotovo“ in the same commit, with a line in /izmene/.
- **Colours.** Text uses `--ink`, `--ink2`, `--mut` or `--mut3` (≥ 4.5:1 on white and on `--surface2`); `--mut2` is for
  lines, borders and icons only. Never `opacity` below .7 on text. Lime (`--volt`) is a background, never a text colour
  on white.
- **Colour is never the only sign.** On /mapa/ the pin colour has a word next to it in the list and on the card (price
  column: „Ne radi“, „Besplatno“, „Samo Tesla“; the power dot carries „kW · Brzi (DC)/AC“ for screen readers, `kindSr()`
  in map.js). Charts and tiles say their numbers in text too.
- **Focus.** The global `:focus-visible` ring stays; a component that removes it draws its own (e.g. `.amc-n a::after`).
- **Every link has text.** A station without a name links as its network or „Punjač“ (`_macros.html`).
- **Zoom.** Nothing scrolls sideways at 320 px (400 % zoom); the header hides the globe icon under 375 px for this.
- **Images.** News photos carry the caption of `content/data/foto.json` as their description; a picture with numbers
  (a chart, a price table as an image) never holds a number that is not also in the text.
- **Check.** `python3 scripts/qa/a11y_check.py --site blokvolt --base http://127.0.0.1:8787` against `dist/` (needs
  Playwright Chromium and `npm i --no-save axe-core@4.14`; `AXE_JS=` points elsewhere). FAIL = a serious/critical axe
  rule, no skip link, a focus stop without a ring, sideways scrolling at 320 px; WARN = moderate/minor rules. The
  nightly workflow „Accessibility“ (`.github/workflows/a11y.yml`, 02:47 UTC) runs the same on both live sites
  (www.blokvolt.rs and www.evolako.rs, three languages); badge `…/actions/workflows/a11y.yml/badge.svg`. Audit
  09.11.2026 on the built site: 23 pages before — 111 low-contrast texts, 23 language buttons without their visible
  text in the name, 5 empty links, the menu button off screen at 320 px; after — 0 on 25 pages.

### 3.41 Dev previews and the world layer of blokvolt.com (since 09.11.2026)

Work that is not released goes to **dev previews**, never
to `main`:

- **Branches.** `dev` = `main` + finished tasks. Task branches `g<N>-<slug>` / `k<N>-<slug>` start from `main`, are
  rebased on `dev` before a push when they need it, and are merged into `dev` after their checks. `main` stays production.
- **Workflow** `.github/workflows/preview.yml` runs on every push to `dev`, `g*-*`, `k*-*` (and by hand). It builds both
  sites with the checks of Deploy plus the world selftests, `check_names.py` and `world_pages_check.py`, runs
  `scripts/dev_noindex.py` (robots.txt `Disallow: /`, `X-Robots-Tag: noindex, nofollow` in `_headers`, meta robots in every
  page) and uploads **preview deployments**: blokvolt.rs → Pages project `blokvolt` (`https://<branch>.blokvolt.pages.dev`),
  blokvolt.com → Pages project `blokvolt-com` (`https://<branch>.blokvolt-com.pages.dev`; production branch `release`,
  nothing goes there until the domain move is decided, bvcom README GR). The workflow refuses `main`, `release` and
  `region-data`. No IndexNow, newsletter or D1: previews of `blokvolt` have no D1/AI bindings, so forms and API run in demo mode.
- **World data on dev.** Tiles (`world/<date>/world.pmtiles`), cards, manifest, the K3 pages bundle and the ODbL dump live in
  the public repository `hemptoon/blokvolt-tiles`, served by GitHub Pages at `https://hemptoon.github.io/blokvolt-tiles/`
  (byte ranges for PMTiles, `Access-Control-Allow-Origin: *`). `scripts/dev_world_data.py` downloads them in CI, points the
  manifest at the tiles host for tiles and the ODbL dump, and the cards are served next to the site under `/world-data/`.
  Cloudflare Pages does not answer Range requests (and limits a file to 25 MiB), so the tiles cannot sit next to the site.
  Since REL3 (11.11.2026) updates of the tiles repository are ordinary commits on top (no force push, nothing deleted by
  Claude); old `data/<date>/` and `world/<date>/` folders are removed only by Andrei. Production map data: R2 (below).
- **Frame of the world layer (G0)** — `scripts/world_shell.py`: one menu (Map · Charging stations · Open data; sections that
  do not exist yet are not shown), the footer block (About the data, Download, Sources & licences, Methodology, About), the
  short pages `/about/`, `/sources/`, `/methodology/` (+ `/sr/o-sajtu/ …`, `/ru/o-sajte/ …`) that lead to "About the data"
  without repeating it, the static search index `assets/world/search.json`; the world home at `/`, `/sr/`, `/ru/` is
  `scripts/world_home.py` (3.47, on by default with the world layer since HOME2). All of it runs only with `BV_WORLD_PAGES`; the hourly build of blokvolt.com (3.10) does not set
  it, so production is unchanged until a release of the world layer.
- **Look at a preview:** the run summary lists the URLs; `curl -sI https://dev.blokvolt-com.pages.dev/ | grep -i robots`
  must show `noindex`. A preview differs from production in: noindex, demo API, cards next to the site, the dev home page.
- **Production since the world release (REL1, 11.11.2026, owner: «релиз мира»).** `content/world/config.json`: `public: true`,
  `langs_enabled` en/sr/ru, `data_base` = `https://hemptoon.github.io/blokvolt-tiles/world/` (the tiles repository serves
  `world/latest.json` → `world/manifest-<date>.json` → K7 tiles, `world/cards-<date>/`, `world/places-<date>.json`; the ODbL dump
  stays in `data/<date>/`; a weekly data update writes these too, see the README of the tiles repository), `reports_api`,
  `checkins_api`, `widget_api`, `requests_api` live on the blokvolt.rs worker. Since REL3 (11.11.2026, owner: «R2 готов,
  заливаем nobil») `data_base` = `https://tiles.blokvolt.rs/world/` (R2, see "World data hosting" below); the GitHub Pages
  folder `world/` of the tiles repository stays as the fallback host (switch back = change `data_base`). The hourly workflow of `hemptoon/blokvolt-com` builds the world layer when
  `public` is true (its branch `world-layer`, merged 11.11.2026): world files go only into the Pages artifact, never into that
  repository (rsync exclusions there — extend them when a new top-level world folder appears). With `public`, the English
  menu and home of blokvolt.com lead into the world (`gen_com.WORLD_LINKS`: Map · Prices first, a block on the home), the world
  pages are indexable, `sitemap-world.xml` (index) is in robots.txt and lists every indexable world page (written again after
  G3/G4/G5/G7/G10). `preview.yml` keeps previews in demo mode (`BV_WORLD_CHECKINS=demo`, empty widget/request API). blokvolt.rs
  gets no new links to the world. `/si/` is held back until a native speaker has read it (`gen_com.SI_HELD`,
  `region_pages.SI_HELD`): not built, not in a sitemap or a hreflang cluster; release = move the entry back into `LOCALES`.
- **World data hosting (R2, since REL3 11.11.2026).** The world map of blokvolt.com reads its data in the browser from the R2
  bucket `blokvolt-tiles` (region EEUR) through the custom domain `https://tiles.blokvolt.rs` (the r2.dev address is off).
  Layout `world/` is flat, as `world/` on the tiles repository: `latest.json` → `manifest-<date>.json` → `world-<date>.pmtiles`,
  `cards-<date>/`, `places-<date>.json`, `odbl-<date>.csv.gz` (+ README), `attribution-<date>.json`.
  - **Upload — only by Andrei**, on his word, from the Mac: `bash ~/dev/evdb/product/upload_r2.sh <run folder>` (needs his
    `wrangler login`; Claude never runs wrangler and never holds the keys). The script checks every file before it starts,
    retries each file three times and uploads `latest.json` last (≈3,460 objects, about an hour). Then the same run goes to the
    tiles repository (pages bundle `data/<run>/` + root `latest.json`, read by the hourly build of blokvolt.com through
    `WORLD_DATA`), the page state to `content/world/state/`, and a push to `main`.
  - **CORS** (bucket settings): origins `https://blokvolt.com`, `https://www.blokvolt.com`, `https://www.blokvolt.rs`; methods
    GET, HEAD; request headers range, if-match, if-none-match; exposed etag, content-length, content-range, accept-ranges.
    Dev previews (`*.pages.dev`) are not in CORS and do not need to be: `preview.yml` sets `BV_WORLD_DATA=/world-data/` (cards
    and manifest next to the site, tiles and the ODbL dump on GitHub Pages), so `data_base` of config.json is production only.
  - **Cache** (zone blokvolt.rs, cache rules, free plan): 1) `tiles cache` — `https://tiles.blokvolt.rs/*`: eligible for cache,
    Edge TTL from the origin's cache-control, browser TTL as origin; 2) `tiles latest` — `https://tiles.blokvolt.rs/*latest.json`:
    eligible, Edge TTL ignores cache-control, 10 minutes (second in the list). Objects carry `public, max-age=31536000,
    immutable`, `latest.json` `public, max-age=600`. A new week = new file names, so only `latest.json` changes in place; a
    404 of `latest.json` may also sit in the edge cache up to 10 minutes, so check a fresh upload after that.
  - **No automatic deletion** (only the default rule that aborts unfinished multipart uploads) as long as the weekly upload is
    not automated: old weeks stay in the bucket; Andrei deletes them by hand when he decides.

- **Networks from the operators' own listings (DK1, 16.12.2026).** Norlys (Denmark) wrote that its page showed 239 places and 49
  public ones. The base held 1,462 places that Norlys itself publishes in Overture (PinMeTo feed, website norlys.dk), but the
  Overture records carry no brand, so 229 of them stood on the map without a network and 934 stayed under the threshold 40.
  evdb `scripts/load_overture_networks.py` + `scripts/overture_networks.csv` (country, domain → network) give such a record its
  network; from a feed the company manages itself (PinMeTo, Uberall) it counts like the operator's locator (base 45, access
  public). One rule for every network of a country in the CSV; so far only DK. Denmark: 4,343 → 5,903 places, Norlys 239 →
  1,457, E.ON 276 → 870; no other country changed. A new country = its rows in the CSV after its networks are checked.
- **Share of a network.** Where the country page says "Open data cover only part of the chargers here", a network page gives no
  percentage of the country (`world_pages.first_clause`), only the same line with its source: the share of what we show is not
  a market share there.

### 3.42 World charging prices of blokvolt.com: index, price pages, map card (G3, since 09.11.2026)

The price layer of the world .com (task G3 of the pool `claude/bvcom_tasks/`): the "European EV Charging Price Index",
a page per country (`/charging-prices/<country>/`, SR `/sr/cene-punjenja/…`, RU `/ru/tseny-zaryadki/…`) and per network
in a country, two CSV files (CC BY-NC 4.0, like the .rs CSV of 3.28) and the price line in the card of the world map
(never on the pin, 3.11). Built by `gen_com.py` together with the world layer (`BV_WORLD_PAGES` set); noindex and out of
the sitemap while `content/world/config.json` `public` is false. Code: `scripts/world_prices.py` (pages, index, CSV,
map file), `scripts/world_prices_data.py` (data, validator). Strings: `content/world/strings_prices.json`.

**Data (small, committed, edited by hand):**
- `content/world/tariffs.json` — one row per network × country × plan (ad hoc / subscription): AC, DC, HPC, unit,
  currency, `*_eur` (= price / `fx.json`), fees, monthly fee, VAT, `valid_from`, `source` (https), `source_kind`
  (operator / news), `checked`, `verified_live`, `notes` (English, shown only on EN pages), `layer` (network keys of the
  public layer, for the weights), `hpc_150`, `dc_is_hpc_col`, `exclude` (reason). First filled from T1 (evdb pool, 09.11).
- `content/world/price_weights.json` — public places (confidence ≥ 50) per country and network key by class
  (ac / dc50 / hpc), from the K1 layer `odbl-<date>.csv.gz`: `python3 scripts/world_prices_data.py weights <csv.gz>`
  after every layer build (weekly, with K1 `run_public.sh`).
- `content/world/home_electricity.json` — Eurostat nrg_pc_204 band DC, all taxes, latest semester (published end of
  April and end of October); UK — Ofgem price cap (quarterly). `content/world/fx.json` — ECB reference rates of one day.

**Method (shown on the hub, keep in sync):** ad hoc price per kWh with VAT; rows per minute/session, subscriptions,
`exclude` rows and prices older than 12 months (`valid_from` or the date in a news URL) stay out of the index but stay on
the pages. Classes AC / DC 50–149 / HPC ≥ 150 kW. Country value = average weighted by the network's places of the class
when networks with a price hold ≥ 10 % of the class places whose network is known, else the median of ≥ 2 networks,
else none. Europe = all weighted networks pooled. No ranking of networks; same columns for everyone (RUNBOOK §0).

**Monthly update (first days of the month; the index carries the month of `tariffs.json` `updated`):**
1. Re-check the tariffs: operator price pages first, news only when the operator publishes nothing. Change the row,
   set `checked` (and `verified_live`), keep the old values in `notes` if they changed. Never from Google Maps,
   PlugShare, Chargemap, Electromaps, ABRP or Zapmap (bvcom README §1.4).
2. New ECB rates into `fx.json`; recompute `*_eur` (the validator stops the build when they differ by > 1 %).
3. Home electricity: new Eurostat semester / new Ofgem quarter.
4. `python3 scripts/world_prices_data.py validate` and `python3 scripts/world_prices.py selftest`, build, look at the hub.
5. Old CSV files are not kept in the build: the month is in the file name; an archive of past months comes with G7.

### 3.43 "How to pay" and routes of blokvolt.com (G4, since 10.11.2026; dev only until "релиз G4")

- Code: `scripts/world_pay.py` (hook in `gen_com.py` after `world_prices.run`; menu entries "How to pay · Routes" via
  `world_shell.EXTRA`), templates `templates/com2/world_pay_*.html`, strings `content/world/strings_pay.json` (EN/SR/RU,
  the build stops on a missing language or a forbidden word). Pages: `/how-to-pay/` + `/how-to-pay/<country>/` (countries of the
  world country pages in the G3 scope; SR/RU paths `/sr/kako-platiti/`, `/ru/kak-platit/`) and `/routes/` + `/routes/<id>/`
  (`/sr/rute/`, `/ru/marshruty/`). Same noindex switch as the world layer.
- Data `content/world/pay.json`: AFIR points (EUR-Lex), roaming apps and tolls. Every coverage fact = the official page of the
  app (`url`, `checked`); `countries` holds only the countries that page names; `list_complete: false` when the page has no full
  list (the page then says "Country list not published", never "not listed"). Same columns for every app, no partner links
  (`affiliate` fails the validator). Tolls: system + official page, no prices.
- Data `content/world/routes.json`: on the mac `python3 scripts/world_routes_calc.py <K1 out dir> routes_g4.json` (public layer:
  DC >= 50 kW, reliability >= 70, public, <= 5 km from the waypoint line; greedy stops <= 150 km; gaps listed), then
  `python3 scripts/world_routes_slim.py routes_g4.json content/world/routes.json`. Distance = straight segments + 15 % (stated
  on the page). Trip cost = G3 DC index per country, European DC average where a country has none (named on the page).
- Update: after a new public layer — rerun both scripts; after a new check of an app page — edit `pay.json` (`checked`).
- Check: `python3 scripts/world_pay.py selftest` (also in preview.yml).
### 3.44 Drivers' check-ins on the world map: „works / occupied / how much I paid“ (G6, since 10.11.2026)

The card of the world map of blokvolt.com (/map/, /sr/mapa/, /ru/karta/) has a block „Is it working?“ — Working /
Not working / Occupied — and „How much did you pay?“ (amount, currency, price per kWh / minute / session, month). Places
of the Balkans (cards with `more`) keep the full /mapa/ card and have no block. Code: `static/com/world-map.js`
(`ci*` functions), strings `ci_*` in `content/world/strings_map.json` (EN/SR/RU, also the rules and privacy texts),
worker block „drivers' check-ins (G6)“ in `worker/_worker.js`, table `world_checkins` (`worker/schema.sql`, created by
the worker on first use), weekly script `scripts/world_checkins.py`, owner queue on `/admin/svet/` („Cene vozača“).

**Address of the API — `content/world/config.json` `checkins_api`:** `"demo"` on dev and previews (the form works,
nothing leaves the browser, the card says „Preview version“; previews have no D1, 3.41); the URL
`https://www.blokvolt.rs/api/svet/stanje` in production since the world release (REL1, 11.11.2026); `""` = no
block. `BV_WORLD_CHECKINS` overrides it for one local build (tests).

**API (`/api/svet/stanje`, CORS for blokvolt.com and localhost like the reports of K6):**
- `POST {pid, s?, amt?, unit?, cur?, ym?, cls?, cc?, g?, net?, lang, hp}` — a state, a price or both. No account, no
  CAPTCHA, nothing blocks a reader (3.28): honeypot `hp`; 20 check-ins a day per fingerprint (HMAC of the IP bucket with
  the day key — the same `ipHash` as everywhere, the IP itself is never stored); one per place and fingerprint a day,
  a second one is answered ok and not stored. Price: 0 < amount ≤ 100 000, ISO currency, month YYYY-MM not in the future
  and ≤ 12 months back. pid ≥ 900 000 000 (Balkans) → 400 `balkan`. `lang` = the language of the page: a language of
  the world registry is stored as it is, anything else as `en` (3.48, "Forms and the worker").
- `GET ?pid=` — `last_ok` (last „radi“), `last` (last state), `d30` (distinct drivers per state in 30 days), 90 days
  back, hidden rows excluded, `cache-control: max-age=60`. The card shows „Drivers confirmed it works: 3 days ago ·
  Check-ins in the last 30 days: 5“ (relative date in the page language).
- Admin (`ADMIN_KEY`): `GET /api/admin/svet/stanje?view=export|queue`, `POST {auto:[{id, price_status, rule}]}` (the
  script; changes only prices still `new`, never a human decision), `POST {id, a: accept|reject|hide|show}`.

**Rules for prices (weekly, before the price index; thresholds in `RULES` of the script):** the script compares every
new price with the network's ad hoc list price of `tariffs.json` (3.42; the same row and column choice as the map card)
through `fx.json`: per kWh 0.6–1.6 × the list price → `match`; below 0.25 × or above 4 × → `auto_hidden`; outside
0.03–3.00 EUR/kWh for any network → `auto_hidden`; between → `off` → owner queue on /admin/svet/ (Prihvati / Odbij);
per minute / session, unknown currency or no tariff → `no_ref` (kept, not compared). The card warns the driver once when
a per-kWh price is outside 0.5–2 × the list price; the decision is always the script's.

**Candidates for the index:** the same country, network, class, unit and currency, last 6 months, ≥ 2 different
fingerprints whose prices agree within 3 % (prices `match`, `no_ref` or `accepted`) → one row in
`content/world/checkin_prices.json` with the median, the drivers, the months and the ratio to the list price, status
`candidate`. Nothing on the site uses them yet: a candidate goes into `tariffs.json` / the index only by the owner's
decision and with the methodology text of the index saying so (G7). Drivers' prices are never shown instead of a list
price and never rank networks.

**Weekly run (with the K6 reports, before the layer build):**
`ADMIN_KEY=… python3 scripts/world_checkins.py --api https://www.blokvolt.rs --out <dir> --write-content`, then look at
`queue.md`, decide on /admin/svet/, commit `checkin_prices.json` if it changed. Dry run on a file: `--fixture`.

**Tests:** `MINIFLARE_DIR=/tmp/mf node scripts/qa/svet_stanje_worker_test.mjs` (worker + D1),
`python3 scripts/qa/world_checkins_test.py` (rules, candidates, CLI), `python3 scripts/world_checkins.py --selftest`
(rules on the real tariffs), `python3 scripts/qa/world_checkins_ui_test.py --data <K1 output>` (card in Chromium:
EN/SR/RU × 390/1440, live and demo mode, Balkan card without the block).
### 3.45 The monthly issue of the European EV Charging Price Index and the page for media (G7, since 09.11.2026)

The index of 3.42 becomes a monthly issue that does not change afterwards. Code: `scripts/world_press.py`, templates
`templates/com2/world_press.html` and `world_press_issue.html`, strings `content/world/strings_press.json` (EN/SR/RU).
Built by `gen_com.py` with the world layer, right after the price pages; noindex like the rest of the world layer while
`config.json` `public` is false.

- **Snapshot** `content/world/index_history/<YYYY-MM>.json` (committed): the index of the month frozen from the G3 model
  (Europe, every indexed country, methods, home electricity, ratio, cover, dates of tariffs / weights / FX). Issue
  pages, archive CSV and charts are built from snapshots only, so a published issue keeps its numbers.
- **Pages:** `/press/` (`/sr/za-medije/`, `/ru/dlya-smi/`) — latest issue in key sentences, two charts with iframe
  code, SVG files, how to cite, CSV, contact `hello@blokvolt.com`, archive; `<press>/<YYYY-MM>/` — the issue (tiles, key
  figures, chart, table with the DC change against the previous issue); `<press>/embed/dc-vs-home/` and
  `/embed/europe/` — chart only, noindex, credit link, always the latest issue; `/press/charts/<YYYY-MM>-<chart>-<lang>.svg`;
  past months' index CSV under `/charging-prices/data/` (G3 writes the current month).
- **Key sentences** are generated, never typed: Europe AC/DC/HPC, cheapest and dearest country for DC, DC against home
  electricity, change against the previous issue (Europe and the three countries that moved most), driver check-ins of G6
  when `content/world/checkins_month.json` exists. No ranking of networks (§0).
  `python3 scripts/world_press.py facts <YYYY-MM> <en|sr|ru|de|fr>` prints them for the press release.
- Footer link "For media" in the whole world layer and a link from the price hub appear once a snapshot exists.

**Monthly (after 3.42 steps 1–4, first days of the month):**
0. **Like for like (since 22.12.2026).** Before the snapshot write `content/world/index_history/changes.json` →
   `{"<YYYY-MM>": {"prev": "<YYYY-MM>", "fx_date", "fx": {<rates of the month before>}, "rows": {"<row id>": {ac, dc, hpc of
   the month before}}}}`: only the rows whose price really changed at the operator, with the old price. A network priced for
   the first time, a corrected row and a row without a price any more are NOT listed. The snapshot then stores `prev_like`
   (the month before, restated with this month's networks), and the issue compares with it, so a new network in the index
   never reads as a price rise. Without an entry for the month the plain snapshots are compared, as before.
1. `python3 scripts/world_press.py snapshot` — freezes the month of `tariffs.json` `updated`. It refuses to overwrite a
   different existing snapshot; `--force` only before the issue is announced.
2. `python3 scripts/world_press.py selftest`, build, look at `/press/` and the new issue at 390 and 1440 px.
3. Press release: take `facts` in EN/DE/FR/SR/RU into the drafts (templates kept outside the repo, `~/dev/evdb/work/G7/`).
   Sending to any outlet — only after Andrei's "да" for that letter (project rules). The issue goes out with "релиз G7"
   or, after it, through the publishing queue of 3.39.
4. A scheduled task for steps 1–3 is created only on Andrei's "да"; its prompt is in `~/dev/evdb/work/G7/SCHEDULED_PROMPT.md`.

### 3.46 World map widget, configurator and /developers/ on blokvolt.com (G5, since 10.11.2026; dev only until "релиз G5")

- **Pages** (`scripts/world_embed.py`, called by `gen_com.py` after `world_shell`, only with the world pages): `/embed/map/`, `/sr/embed/mapa/`, `/ru/embed/karta/` — the world map (`static/com/world-map.js` with `cfg.embed`) for an iframe on any site; configurator `/map-for-your-site/`, `/sr/mapa-za-vas-sajt/`, `/ru/karta-dlya-sajta/`; `/developers/`, `/sr/za-programere/`, `/ru/razrabotchikam/`. Words: `content/world/strings_embed.json` (+ `emb_open` in `strings_map.json`).
- **Widget address:** `?zemlja=<cc>&grad=<geonameid>&mreza=<slug,…>&snaga=ac,dc,hpc,nepoznato&tema=tamna`, view in `#z/lat/lon`; the language is the path. The widget has no reports, two-finger gestures (the host page keeps scrolling), the card button and the corner badge open the same view on blokvolt.com with `utm_source=<host>&utm_medium=widget`. Attribution line is always visible. noindex, never in the sitemap.
- **Framing:** `dist-com/_headers` (Cloudflare Pages): `/*` X-Frame-Options SAMEORIGIN; the three widget paths detach it and send `frame-ancestors *`. The page CSP is a `<meta>` (no frame-ancestors). GitHub Pages ignores `_headers`.
- **View count:** POST `/api/svet/vidzet` `{h, k, l}` on the blokvolt.rs worker → D1 `world_widget_views (day, host, k, l, n)`; host name from `document.referrer` only, no IP, no cookie; one count per host and daily IP fingerprint (`rl`); `l` = the language of the widget page (world registry, anything else is counted as `en`, 3.48). Totals: GET `/api/admin/vidzet` (owner's key). **Request access** on /developers/: POST `/api/svet/zahtev` → `requests` kind `api` (the bot's request topic, as /za-programere/). Both routes accept only blokvolt.com origins (`svOrigin`).
- **Demo mode:** with `widget_api` and `requests_api` empty the widget sends nothing and the form says it is a preview (previews: `preview.yml` empties them). Production since the world release (REL1, 11.11.2026): `"widget_api": "https://www.blokvolt.rs/api/svet/vidzet"`, `"requests_api": "https://www.blokvolt.rs/api/svet/zahtev"`.
- **Checks:** `python3 scripts/world_embed.py selftest`; after a build `python3 scripts/qa/world_embed_check.py dist-com [--browser]` (iframe on a mock foreign origin, one count with the host only, link back with utm, configurator code, 360/768/1440 without horizontal scroll); `node scripts/qa/vidzet_world_test.mjs` (field checks of the count).

### 3.47 World home of blokvolt.com: the map on the first screen (HOME2, since 11.11.2026; dev only until "релиз главной")

- **What:** `/`, `/sr/`, `/ru/` = `scripts/world_home.py` + `templates/com2/world_home.html` + `static/com/world-home.{js,css}` + `static/com/world-hero-map.js`; words `content/world/strings_home.json` (en/sr/ru; the build stops on a missing language or key, an extra K8 language needs `i18n/<code>/strings_home.json`). On whenever the world layer is built (`BV_WORLD_PAGES`); `BV_WORLD_HOME=0` puts the old regional home back at `/`. `world_shell.py` no longer writes a home.
- **Why the production home used to be the old one:** the G0 world home was written only with `BV_WORLD_HOME=1`, which only `preview.yml` set; the .com workflow never did, so `gen_com.py`'s `en_home.html` stayed at `/`. Now the world home is the default and needs no flag.
- **Old home → `/western-balkans/`** (EN, same title "EV charging in Serbia and the Western Balkans" so it keeps those searches; in `sitemap.xml`). Linked from the world home ("Regional guides"), the EN footer ("Western Balkans guide"), the "English — region" footer link of every local section, and the EN Balkan menu (Countries / In your language → `/western-balkans/#…`). The Evolako sentence is gone from it and from the home; `/about/` keeps its one neutral line.
- **First screen:** a "night lights" picture of the public layer (`scripts/world_hero.py`: numpy + Pillow, Web Mercator, Natural Earth 1:50m lines from `content/world/home/ne_lines.json`, public domain) — 3 regions (eu, na, ap) × 2 shapes (w ≥ 721 px, t phones), AVIF + WebP, each ≤ 150 KB, in `static/com/hero/`, views in `content/world/home/hero.json`. The region comes from the time zone only (`America/*` → na, Asia/Australia/Pacific/Indian → ap except the Middle East and Caucasus zones in `TZ_WEST`), never from a location request; "Near me" asks only when pressed and opens `/map/#12/lat/lon`. The first tap/click/"Explore the map here" imports `world-hero-map.js` (MapLibre + pmtiles, from `config.data_base`, the same PMTiles as `/map/`) and opens the live map exactly at the picture's view (zoom = picture zoom + log2 of the cover scale), with the same dark ground, the same lines and lime points; no third-party base map. From zoom 7 a button opens the full map at the same view; a tap on a point opens it on `/map/?id=`. Attribution is on screen in both states (L1 §2).
- **Numbers:** places, countries and date from the manifest; country cards (12 Europe, US, CA) = public places and DC 50 kW+ of the pages bundle hub (the numbers of the country pages); Asia-Pacific = countries by size from `hero.json` (`stats.json` of the weekly run), linked to `/map/?zemlja=` (no pages yet); prices = `world_prices` model (weighted DC average vs Eurostat/Ofgem household price, the 6 largest markets that have both); How to pay / routes = `world_pay`. Nothing is typed in by hand; a block without data is not shown.
- **JS budget:** start of the page = `bv.js` + `world-home.js` (≈ 39 KB uncompressed) + two small inline scripts; MapLibre only after the first tap. Animations (section reveal, count-up, price bars) only with JS and never with `prefers-reduced-motion`; content is never hidden without JS. Dark theme by `prefers-color-scheme` on the home (header and body; the first screen is always dark).
- **Markup:** WebSite with SearchAction (`/?q=` fills the search), Organization, hreflang en/sr/ru + x-default, canonical, `og:image` = `/assets/world/hero/og-world.jpg` (made once with `world_hero.py … --og`).
- **Weekly:** `weekly_world.sh` step 5b writes the pictures and `hero.json` to `out/<date>/repo_state/hero/`; UPLOAD.md step 2 says to copy them into the repo with the world state commit. Without it the home keeps last week's pictures (the numbers still come from the new manifest).
- **Checks:** `python3 scripts/world_hero.py selftest`, `python3 scripts/world_home.py selftest` (both in `preview.yml`); after a build — links (gen_com), screenshots 360/768/1440 light and dark, the live map after a click (`data-state=live`).
- **IndexNow note (3.37):** `indexnow.py` now waits until the live key file answers before the first request and retries a 403/429 once after 45 s; `RESEND` lists sitemaps to send again in full until a date (blokvolt.com `sitemap-world-ru-city.xml` until 30.11.2026 — the batch that got 403 on 11.11 because it went out before the key file answered). Remove the entry when a run log shows 200/202 for it.

### 3.48 Languages of the world layer of blokvolt.com — the engine for ~30 languages (LANG0, since 11.11.2026)

The registry and the rules are in `docs/WORLD_I18N.md`; the work plan is `claude/bvcom_tasks/LANG_pool.md` (LANG0 → L2-<code>
→ LANGI). In short:

- `content/world/config.json`: `langs_enabled` = production (en, sr, ru until the owner's „релиз языков“) — the only
  languages that enter a sitemap or IndexNow; `langs_enabled_preview` = what dev previews build (`BV_WORLD_PREVIEW=1`);
  `waves` (1: de fr nl es it pl sv nb da fi pt; 2: the other 16); `market_countries` per language;
  `preview_pages_cap` (1000).
- Coverage: every enabled language gets the home, `/map/`, the hub and **every** country, prices, How to pay, routes, about,
  sources, methodology, download, press, B2B, developers and the widget; **city and network pages only for its
  `market_countries`**. Links to a city/network page that a language does not have go to the map with the filter.
- Previews: a missing translation shows the English string with `[EN] ` (counted in the build log); at most
  `preview_pages_cap` city + network pages per language (largest first) so the deployment stays under 19 000 files
  (`preview.yml` fails at 19 000). Production never caps and never falls back: a missing key stops the build.
- Every build prints `world size forecast (production, no page cap): prod … · wave 1 … · all 27 …` and stops when the
  production languages would pass 800 MB (GitHub Pages: 1 GB).
- Language menu: with more than three languages, native names A–Z (`static/com/world-lang.js` + `world-lang.css`: the
  browser's languages first, keyboard, mobile sheet); a language without the page leads to the nearest page above
  (country → hub). The hint strip „This page is also available in …“ shows once, never redirects, closing is kept in
  `localStorage` `bv:langhint`. With only en/sr/ru the pages are byte-identical to before (except the `?v=` of changed JS).
- **Forms and the worker.** The report form of the map card (`/api/svet/prijava`), the drivers' check-ins
  (`/api/svet/stanje`) and the view count of the widget (`/api/svet/vidzet`) send the language of the page. The worker
  has its own list for them, `WORLD_LANGS` in `worker/_worker.js` = the keys of `langs` in `content/world/config.json`
  (`scripts/qa/svet_lang_test.mjs`, plain Node, in Site checks on every push and in the previews, fails when the two
  differ or when a language of the registry is refused; the Miniflare tests `svet_worker_test.mjs` and
  `svet_stanje_worker_test.mjs` post real forms in de, fr, pt): a language of the registry is stored as it is,
  anything else is stored as `en` — a form is never refused because of a language code. **A new language in the
  registry = the same code in `WORLD_LANGS`, in the same commit.** The language is only shown in `/admin/svet/` and
  counted in its statistics (`by_lang`); nothing is sent or chosen by it. `/api/svet/zahtev` (the form of /developers/)
  keeps sr/en/ru and writes `en` for the others. History: until the fix of 01.12.2026 the three handlers checked
  `LANGS` of the Serbian site (sr, en, ru) and answered 400 `lang`, so reports, check-ins and widget views from the
  pages of the 11 languages released on 13.11.2026 (de, fr, nl, es, it, pl, sv, nb, da, fi, pt) were lost — the card
  showed the general "not sent" message. After a release of new languages, send one test report from a page of a new
  language (owner, or on his word) and look for it in `/admin/svet/`.
- **Access after a report.** An accepted „nije javni“ report gives the place the access `restricted_reported` (worker
  `SV_ACCESS`, `world_reports.ACCESS_DEFAULT` → `overrides.csv`). The card shows an access class through the string
  `acc_<class>`; this one had no string until 01.12.2026 and the card would have shown the raw code. Now
  `acc_restricted_reported` is in `strings_map.json` and in every `i18n/<code>/strings_map.json`, and in
  `world_map.DYN_KEYS` (a missing translation stops the build). A new access class in the data = a new `acc_` string in
  all languages first.
- Currency: an extra language opens the price pages of its own non-euro countries in the local currency (SEK, NOK, DKK, PLN,
  CZK, HUF, RON, BGN, CHF); everywhere else EUR.
- Greek: Onest has no Greek letters; Greek pages load `world-grek.css` (Inter's Greek subset, OFL, mapped into 'Onest').
- Section paths of How to pay, routes, press, B2B, widget, configurator, developers: en/sr/ru in `config.json`
  (`slugs`); another language may set them in its `slugs.json` (`pay`, `routes`, `press`, `b2b`, `embed`, `map_conf`,
  `developers`), otherwise `/<home>/` + the English path (`/de/how-to-pay/`).
- Texts of `pay.json` / `routes.json`: `i18n/<code>/texts.json` → `pay` / `routes`, key = path of the node
  (`afir.points[0]`, `routes[3].stops[1].city`; optional notes `tolls.HR.note`, `apps[2].note`).
- IndexNow (`scripts/indexnow.py`): one request per language, at most 10 000 URLs each (nothing is cut off).
- blokvolt.com production (`hemptoon/blokvolt-com`, branch `lang0-com`, merged only at „релиз языков“): the folders of every
  registry language stay out of that repository (`python3 scripts/world_i18n.py world-paths`), artifact only.
- Checks: `python3 scripts/world_i18n.py selftest`, `… check <code>`, the pseudo-language build of `docs/WORLD_I18N.md`,
  `BV_WORLD_PREVIEW=1 python3 scripts/qa/world_pages_check.py dist-com <pages>` (the same mode as the build).
- LANG1 (11.11.2026, decisions D1–D10 of `LANG_pool.md`): countries "in …" of every language from `countries.csv`
  (press too), press facts from each language's `strings_press`, `{month}` = nominative month + year, optional
  `countries.csv` column `name_nom` → `{name_nom}`, French `{city_de}`, Romanian `{x}%`, configurator `<select>` of all
  languages (section paths stay LANG0's `slugs.json` keys). Rules in `docs/WORLD_I18N.md`; built-site check
  `BV_WORLD_PREVIEW=1 python3 scripts/qa/world_lang_check.py dist-com` (in `preview.yml`).


### 3.49 One world chrome, the country directory, the dark map and /terms/ (HOME3, since 11.11.2026; dev only until "релиз главной и языков")

- **One number per country.** "Charging places" = every place of the map layer (`manifest.counts.sites`; per country
  `stats.json → by_country`). `scripts/world_hero.py --stats` writes the per-country numbers into
  `content/world/home/hero.json → countries` (the weekly run, step 5b, does it already); the home, the hub and the first
  number of a country page read only that. "Public" = `public*` (`counts.public`, tile attribute `a = 0`). The home stops the
  build when the directory does not add up to the manifest of the same date.
- **Regions:** `content/world/regions.json` — one table (Europe incl. Turkey and Cyprus, North America, Latin America,
  Asia incl. the Caucasus and Kazakhstan, Middle East & Africa incl. Israel and the Gulf, Oceania) + time-zone patterns;
  the same helper picks the picture of the first screen and the region tab of the directory. A new country of the data
  that is not in the table shows under Asia with a build warning — add it.
- **Directory** (`templates/com2/world__dir.html`, `static/com/world-dir.js`): home and hub; cards of the largest
  countries, all countries A–Z with the number, "Find a country" (page language, English, the country's own language,
  without accents). A country leads to its page, a Balkan country to its English guide, others to `/map/?zemlja=<cc>`.
- **Map:** `/map/` and the live map of the home open **dark** and with **all places** (`pristup=svi`); "Public only" =
  `?pristup=javni`; not-public places are rings (access not confirmed — the colour of the type; customers only or private —
  orange) with a legend and a badge in the card. Theme: `content/world/config.json → map_theme` (`default`, `style`,
  `style_dark` = OpenFreeMap "dark", `dark_paint` = its recolouring to the palette of the home picture — keep it in step
  with `world_hero.py` BG/SEA/LINE). The toggle keeps the choice in `localStorage` (`bv-map-tema`) and in the address
  (`tema=svetla|tamna`) — THEME (3.50) replaced it with the switch of the whole site. The widget (`/embed/map/`) is unchanged: light, `javni`, its own attribution.
- **Attribution (L1 §2):** one short line "© OpenStreetMap contributors · Sources" in the corner of the picture and the
  map, folds into "ⓘ" after 5 s (never earlier); "ⓘ" opens map data, base map, data date and the number of sources.
  The number of sources is one everywhere: publishers of the layer, Open Charge Map counted once (`ocm:*` providers are
  listed in the dialog but not counted).
- **Chrome:** every world page, the map, 404, `/partners/`, `/western-balkans/`, `/routes/` and the English Balkan guides
  wear the world header (Map · Charging stations · Prices · How to pay · Open data; the logo leads to the home of the
  language) and the world footer (`_wfooter.html`, `world_shell.wfooter`). The local sections keep theirs, with a link to
  the world home of their language. Footer: no data date, no update rhythm, no Evolako.
- **/terms/** (EN), `/sr/uslovi/`, `/ru/usloviya/`: `content/world/terms.json` + `counter_note.json`; other languages
  link to the English page. Facts only (open data "as is", no link with operators or public bodies, licences, corrections,
  privacy: private persons not shown, names masked, daily IP fingerprint, objection/removal within 30 days).
- **/si/** is built again (`gen_com.LOCALES`, `region_pages.LOCALES`): the native reading was replaced by three
  independent agent checks (language, back-translation, facts; 11.11.2026). Re-check before each refresh of the section:
  fuel prices (weekly), IONITY packages, Borzen calls.
- **Checks:** `world_hero.py selftest`, `world_home.py selftest`, `world_pages_check` (no rating words — the footer says
  "networks are not ranked"), `world_i18n.py check` for all languages, screenshots light/dark 360/768/1440.

### 3.50 One light/dark theme for every page of blokvolt.com (THEME, since 12.11.2026; dev only until the release)

- **Where:** `templates/com2/base.html` (every .com page except the widget) — `<html data-theme="dark">` in the markup and a
  tiny inline script at the top of `<head>` that switches to light when `localStorage.bv_theme === "light"` (in try/catch),
  before the first paint; `<meta name="theme-color">` follows. Dark is the default whatever the system setting is (the
  brand's "night lights"). No JavaScript → dark.
- **Switch:** `templates/com2/_header.html` — sun/moon `role="switch"` (checked = dark) in the header; on phones (≤ 960 px,
  RU ≤ 1080 px) the same switch with its name written out in the menu. Name for screen readers: `theme_dark` of
  `content/world/strings_pages.json` (en/sr/ru) and `i18n/<code>/strings_pages.json` (the other 27 — the local sections take
  the language of their page: hr, bs, sr, mk, sq, sl), `gen_com.THEME_LABEL`. Behaviour: `static/com/bvc.js`
  (`window.bvTheme`, event `bv-theme` on `document`, other tabs follow through `storage`).
- **Colours:** `static/com/theme.css` (only .com loads it). **bv.css is shared with www.blokvolt.rs and is not touched** —
  every dark rule sits under `html[data-theme="dark"]`, a .rs page never carries it, and .rs HTML stays byte-identical
  (check: build .rs before and after, `diff -rq dist …` → no `.html`). Tokens of bv.css are overridden with the palette of
  the dark home/map (night #0B0F17, surfaces #141A26/#1B2230/#232B3B, ink #EEF0F3, muted #A6ADBA, lime = pressed state);
  surfaces bv.css paints white are listed in one rule. Mini-maps (`<img>` SVG of world_pages.py) are inverted by a CSS
  filter in the dark; the local-section maps (`map.js` of .rs) keep their light base map with a dark panel.
- **Home:** `world-home.css` follows `html[data-theme]` (no more `prefers-color-scheme`); the first screen has a light
  picture next to the dark one (`world_hero.py` palette "light" = OpenFreeMap positron: land rgb(242,243,240), water
  rgb(194,200,202); files `hero-<region>-<shape>-light.avif/.webp`, ≤ 150 KB, only the picture of the current theme is
  loaded) and the live map uses positron with olive points (`world-hero-map.js` PTS — keep in step with the palette).
- **Map:** `/map/` follows the site theme; `?tema=svetla|tamna` still sets the look for one link without changing the
  visitor's choice; HOME3's own map toggle and its key `bv-map-tema` are gone. The widget is unchanged.
- **"ⓘ" (home and /map/):** the attribution panel is a card of its own above the corner line (on phones in the picture:
  below it), on the colours of the theme; it closes with "ⓘ", Esc, a click elsewhere or a move of the map. "Explore the
  map here" sits top-right (phones: above the text panel), "Open the full map at this view" top-right left of the zoom
  buttons — nothing shares the corner of the attribution. The first 5 s of the line are as before (L1 §2).
- **Search of the home (5a, 12.11.2026):** the results list sits above the buttons and chips (`.wh-search` z-index) on a solid
  ground in both themes; a city without a page opens the map on it (`/map/?grad=<GeoNames id>`, `search-index*.json` →
  `gid_at`, the last field of a city item). Everything else of the search waits for the task SEARCH.
- **Checks:** contrast audit of every page type in both themes (AA), screenshots 390/1440 both themes, the switch with the
  keyboard, the theme kept across pages and languages, no flash of the other theme on a slow network and CPU (screencast),
  .rs HTML unchanged.

### 3.51 One search for the whole of blokvolt.com (SEARCH, since 12.11.2026; dev only until "релиз поиска")

**What.** One component, `static/com/world-search.js` (+ `world-search.css`, added by the script itself), on four places:
the field of the first screen of every home, `/map/` (above the filters — a choice moves the map and sets `mreza` / `snaga`
instead of leaving the page), "Find a country" of the directory (home and hub; countries only) and the 404; plus the noindex
page of all results `/search/?q=` (EN) · `/<code>/search/?q=`. It finds countries (all of the layer), every city with
charging places (`places-<date>.json`, ~13 750; no page → `/map/?grad=<geonameid>`), first-level regions (GeoNames admin1 →
the map framed on their cities), every network of the manifest (page, else `/map/?mreza=`), the sections of the site with
synonyms in 30 languages, every page of prices, how to pay and routes, and "network + place" / "fast + place"
(`ionity munich`, `fast chargers vienna` → the map with filters). Single stations are not searched (the map does that).

**Spelling and typos.** One fold in the build (`scripts/world_search.py fold`) and in the browser (must stay identical —
the index carries ~240 pairs and `world_search_test.mjs` compares them): case, diacritics (ü = u and also ue; ø, å, æ, ß,
ł, ı, đ), Cyrillic and Greek → Latin, hyphens/dots/apostrophes = spaces, St/Sankt/Saint = st. Typos: 1 for 4–7 letters,
2 from 8; beginnings while typing; "Did you mean" when nothing is found. Connector words ("charging stations in",
"Ladestationen", "зарядки в", "punjači u") are dropped unless nothing else is left.

**Ranking.** A whole name > every word whole > beginnings > typos; then the kind and size (country > city > network >
region > page; places of the page and population; networks by the order of the manifest), the visitor's region (time
zone, `content/world/regions.json`) and the market countries of the page language; the name as shown in this language
first; a section named by its own word ("Preise", "карта") first.

**Index — built at every build, after all world pages** (`gen_com.py` → `world_search.run`, needs nothing by hand):
- `/assets/world/search-<code>-0.json` (~2 KB: strings + popular places of each region — the list opens at once);
- `search-<code>.json` (≤ ~65 KB gzip: countries, sections, the largest cities and networks; ready-made dictionary);
- `search-<code>-2.json`, `-3.json`… (the long tail in columns, each ≤ 300 KB gzip — the build adds files as the data
  grows and stops if one is still larger); the browser loads them right after the first and adds them when idle.
- Sources: the bundle (`places`, pages, manifest networks), `content/world/names/*`, `i18n/<code>/countries.csv` and
  `cities.csv`, `content/world/search.json` (synonyms, connector and power words, country / network / region aliases,
  networks that are one for a driver: `network_merge`), `content/world/search/cities15000.tsv.gz` (GeoNames CC BY 4.0 names,
  population and region of the 34 006 places of geonamescache 3.0.2 that evdb uses — regenerate only if evdb changes that
  list: `python3 scripts/world_search_geo.py <cities15000.json> <rg_cities1000.csv>`).
- Strings: `content/world/strings_search.json` (en/sr/ru) + `i18n/<code>/strings_search.json` (part `search` of LANG0).
- Pages with a field get the version (`?v=`) and the placeholder at the end of the build (`world_search.stamp`).

**Checks.** `python3 scripts/world_search.py selftest`; `node scripts/qa/world_search_test.mjs dist-com` (in `preview.yml`;
409 queries in 30 languages — `scripts/qa/world_search_queries.json`; pass: ≥ 95 % in the top 3, exact names first,
fold identical); `node scripts/qa/world_search_ui.mjs dist-com <shots>` (Playwright + Chrome, by hand: 5 places × 360/768/1440
× both themes, keyboard, ARIA, phone sheet, nothing covers the list, speed at 4× CPU + slow 4G: first suggestions ≤ 300 ms
after the first focus, ≤ 30 ms a key press).
**Not done here:** the old K3 index (`search-index*.json`) is still written by `world_pages.py` and read by nothing.

### 3.52 World feed for the apps — /app/v1/ on blokvolt.com, app links on both domains (G11, since 30.11.2026)

One app (`rs.blokvolt.app`, iOS and Android) serves Serbia and the world. Serbia keeps its feed on blokvolt.rs (3.22);
the world screens of the app (map of the world, countries, prices, how to pay, routes) read
`https://blokvolt.com/app/v1/manifest.json`, schema `blokvolt.app.world/1`. The contract — every field, how a client
updates, the map data on R2, the mask — is `docs/APP_WORLD_FEED.md`; change the two together.

- **Build.** `scripts/world_app_feed.py`, one line in `gen_com.py` after the world search. It runs only with the world
  layer (`BV_WORLD_PAGES`; without it: "world app feed: skipped") and takes everything from the same objects as the
  pages: the pages bundle (countries, cities, networks), `world_home.counts_by_country()` (all places of a country),
  the price model of `world_prices.py`, `pay.json`, `routes.json`, `official_counts.json`, `home_electricity.json`,
  `fx.json`, `regions.json`, the language registry and strings of `world_i18n.py`, `BV_WORLD_MANIFEST` (sources and
  licences; without it — `sources_pages.json`). So the feed follows the weekly data and the monthly prices by itself;
  nothing is edited by hand. No file carries a clock time — the manifest has `build`, the hash of its content: the
  same data give the same bytes, and the apps download only what changed (`sha256` in the manifest).
- **Profiles.** The app has one setting, «Zemlja»: a country or «Ceo svet». The two kinds of profile (`world`, `full`)
  and their tabs are built into the app; `profiles` of the manifest says only which country is `full` and where its
  feed, languages, currency and mask are (`FULL` in the script). The feed carries data only — it never turns on a tab
  or a function.
- **A fault never stops the site.** The hook in `gen_com.py` catches every error of the feed: a preview or CI build
  (`BV_WORLD_PREVIEW=1` or `BV_APP_FEED_STRICT=1`) fails, production prints `::error::world app feed NOT built …`,
  removes `app/` and publishes the site without it — the apps keep the data they have. The feed is written to
  `app/v1.tmp` and moved in one step; `.well-known` is written first. A strict build also writes the feed twice and
  compares the bytes.
- **Strings only the apps have** — `content/world/strings_app.json` `{key: {en, sr, ru}}`: the one source of the new
  shell strings of both apps (tab «Putovanje», «Zemlja», first start, trip banner …). Another language shows the
  English text until `content/world/i18n/<code>/strings_app.json` `{key: text}` exists (`app_english` in its strings
  file). The strings of the site (`strings_map/pages/prices/pay/home.json`) go into the feed as they are — a change of
  a string on the site changes the app.
- **Mask of the Serbian layer** — `content/world/app_mask_rs.geojson`: where the app shows the checked layer of
  blokvolt.rs and hides the world points. The boundary of Serbia in OpenStreetMap through geoBoundaries (gbOpen
  SRB-ADM0, data of 19.01.2023, ODbL 1.0, © OpenStreetMap contributors — in `properties`), one outer ring of about 6,200
  points, simplified to about 22 m. Never drawn, not a statement on borders. A coarse outline (the first one, Natural
  Earth 1:10m, was wrong by 1–2 km) hides chargers of the neighbours' border towns, so `selftest` refuses a ring under
  2,000 points. To update: take the current ADM0 of geoBoundaries (or the OSM relation), simplify to no more than
  about 25 m, keep `properties` (source, licence, attribution, bbox), and run `python3 scripts/world_app_feed.py
  selftest`: the control towns of `MASK_POINTS` stay on their side (Subotica / Szeged, Bačka Palanka / Vukovar, Loznica /
  Bijeljina, Vršac / Timișoara and Drobeta-Turnu Severin, Pirot / Vidin, Vranje / Kumanovo, Novi Pazar / Priština …;
  coordinates from the data package, never from memory), **every station of the Serbian map is inside and no station
  of the neighbours' lists (`content/com/local/<cc>/stanice.json`) is**. Small border places that are in no data file
  of the repository (Horgoš / Röszke, Mali Zvornik / Zvornik, Ilok, Kladovo, Šid / Tovarnik, Dimitrovgrad / Dragoman,
  Preševo, Kosovska Mitrovica) are checked by hand on the map when the file changes.
- **Size.** `app/` may take 6 MB for all languages (production of blokvolt.com: 3.48); the build stops above it. On
  the data of 12.11.2026 and 14 languages — 1.9 MB in 88 files (the mask 123 KB). A new language adds ≈ 55 KB. `forecast()` of
  `world_pages.py` counts `/app/` too: ≈ +2 MB towards the 800 MB limit of production (788 → ≈ 790 MB).
- **After the merge (production).** The workflow `deploy.yml` of `hemptoon/blokvolt-com` publishes blokvolt.com. The
  feed goes into the Pages artifact only — `scripts/world_i18n.py world-paths` prints `--exclude=/app/`, so that
  repository gets no commit of the feed. `/.well-known/` is **not served** until the step
  `actions/upload-pages-artifact` there gets `include-hidden-files: true` (the action leaves hidden files out by
  default — check its README; the owner's change in that repository): until then the links of blokvolt.com do not
  open in the app, the feed works. Check: `curl -sI https://blokvolt.com/app/v1/manifest.json` → 200,
  `…/.well-known/apple-app-site-association` → 200 without a redirect, `…/.well-known/assetlinks.json` → 200
  `application/json`; the same two on www.blokvolt.rs.
- **App links.** blokvolt.com: `/.well-known/apple-app-site-association` is written by the build from the language
  registry (map, directory, networks, prices, how to pay and routes of every built language; `/embed/`, `/assets/`,
  `/app/` stay in the browser) and `/.well-known/assetlinks.json` is a copy of `static/.well-known/assetlinks.json`,
  so the certificates of the app live in one file. GitHub Pages serves the file without an extension as
  `application/octet-stream`, which Apple accepts; `.nojekyll` keeps the folder in the site. blokvolt.rs:
  `static/.well-known/apple-app-site-association` — the five sections the Android app already opens (`/mapa/`,
  `/servisi/`, `/elektricni-automobili/`, `/vesti/`, `/vodici/`, with `/en/` and `/ru/`), served as
  `application/json` (`_headers` in `build.py`). A new native section of the app = a line in this file, in the
  Android manifest and in the iOS entitlements (`applinks:www.blokvolt.rs`, `applinks:blokvolt.com`); Apple's servers
  cache the file for about a day.
- **Checks.** `python3 scripts/world_app_feed.py selftest` (strings, mask, registry — no data needed; in Preview) and
  `python3 scripts/qa/world_app_feed_test.py dist-com "$PAGES"` after a build with the world layer (in Preview): every
  listed file with its hash and size, keys of every language against English, no empty text, the budget, no firm
  named, and the numbers of every country file against the English pages of the same build (places, public, DC 50+,
  150 kW+, the DC price, city and route pages) and against the bundle.
- **Live check.** `scripts/qa/live_smoke.py` (nightly): `apple-app-site-association` of www.blokvolt.rs names the app
  (FAIL when missing, WARN when not served as JSON); on blokvolt.com the manifest of the feed with the hash of
  `countries.json` and the association file (WARN only — blokvolt.com is published by its own hourly workflow).
- **Changing the contract.** A new optional field needs no new version; removing or renaming a field or a file is
  `/app/v2/` next to v1, and v1 stays until the apps in the stores have moved on. `MIN_APP` in the script is the
  lowest app version that reads the feed. A switch for the apps without a release: `flags`.
- **Not in the feed on purpose:** the search index (the apps search countries, cities and networks of the feed and
  places through the same geocoder as the routes), the points themselves (PMTiles and cards on R2, read directly), the
  texts of the long pages (methodology, terms — the app opens the site).

**Routes for the apps' navigation (`manifest.route`, since 14.12.2026; owner 14.12.2026: «не пишем, опираемся на опубликованные правила и включаем навигацию без вопроса»).** `content/world/config.json` `app_route` names the routing server the apps use for turn-by-turn directions: today `https://valhalla1.openstreetmap.de`, the public Valhalla of FOSSGIS e.V., free, under its terms (https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/ — read 03.12.2026: one request per second at most, a User-Agent naming the app, OpenStreetMap attribution with the fixthemap link, a contact e-mail on the app's site and store pages, no heavy or substantially commercial use, no guarantee, permission may be withdrawn at any time). The apps take the address only from this field. **To switch navigation off for every installed app, remove `app_route` and release** (the apps then open routes in another app, as 2.0 did); to move to another server, change the object. Nothing is paid for and no key is involved; a server of our own is the step for the day the traffic grows.

### 3.53 Agent readiness: content signals, API catalog, Link headers (AGENT, since 25.12.2026)

Owner's word 25.12.2026 ("да" to the small agent-readiness commit after the AI-traffic review; journal entry
"25.12 · AIREADY"). Decided with it: no separate version of the site for bots, no Markdown copies of pages, and AI crawlers
stay allowed in Cloudflare (blokvolt.rs → Security → Settings → "AI Crawler and Agent access policies": Search, Training,
Agents = Allow). The Cloudflare-managed robots.txt stays OFF: it would add `ai-train=no` and Disallow lines for AI crawlers.

- **robots.txt** (`build.py`): `Content-Signal: search=yes, ai-input=yes` in the `User-agent: *` group, with a one-line
  comment that points to contentsignals.org. `ai-train` is absent on purpose (an absent signal neither grants nor
  restricts): the owner approved "search and AI answers" only, so `ai-train=yes|no` needs his word. The Disallow lines and
  the TDM reservation of 3.28 are unchanged.
- **/.well-known/api-catalog** (RFC 9727, a linkset in JSON): the open data that /za-programere/ and /preuzimanje/ already
  publish — `punjaci.json` (ODbL) and the CSV files (CC BY-NC 4.0) — each with `service-doc` and `license`. It is made from
  `DATASETS`, so a new CSV appears in it by itself, and the build fails when an address of ours in it is not a file of the
  build. `_headers`: `Content-Type: application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"`, CORS `*`.
  It opens nothing new: no points of the private list (3.40), no per-connector prices.
- **Link headers** (RFC 8288) on `/`, `/en/` and `/ru/` (`_headers`): `api-catalog`, `service-doc` → /za-programere/,
  `describedby` → /llms.txt, `sitemap`.
- **llms.txt**: /za-programere/ and /mapa-za-vas-sajt/ are in "Glavne stranice".
- **Checks.** `scripts/qa/live_smoke.py::check_agent` (nightly, warnings only). After a deploy: Cloudflare dashboard →
  blokvolt.rs → Agent Readiness → Diagnostics → Rescan — "Content Signals", "API Catalog" and "Link Headers" turn green
  (25.12.2026 before the change: level 1 — 3 of 5, level 2 — 0 of 3). By hand:
  `curl -sI https://www.blokvolt.rs/ | grep -i ^link` and
  `curl -sI https://www.blokvolt.rs/.well-known/api-catalog | grep -i content-type`.
- **Not done, on purpose:** Markdown negotiation (Cloudflare's "Markdown for Agents" is a Pro feature; Google and Bing
  advise against separate versions for bots), an MCP server card (the server itself exists since 25.12.2026, 3.54; the
  card's format is still moving) and a skills index,
  blokvolt.com (GitHub Pages; its robots.txt carries no content signal yet).

### 3.54 MCP server for AI assistants: read-only, three tools (MCP1, since 25.12.2026)

Owner's decision 25.12.2026 («делаем MCP»): a small read-only server, on the same free worker, separate from Evolako. It
is not a traffic lever — assistants read the pages without it (3.53); it gives a place in the assistants' connector
directories, a subject for a note to the media and exact answers with our name where it is connected.

- **Address.** `POST https://www.blokvolt.rs/api/mcp` — the Model Context Protocol over Streamable HTTP, stateless, no
  sign-in, no key, no cookies; JSON answers only (no stream). `worker/_worker.js`, the last section; `api()` sends
  `/api/mcp` there before the database check, so the server answers without D1 too.
- **How it is found.** `/.well-known/ai-catalog.json` (build.py) names the server card `GET /api/mcp/server-card`
  (SEP-2127, final 06.10.2026: identity and address, no tools; constant `MCP_CARD` in the worker) and
  `/.well-known/mcp/server-card.json` is the earlier shape (SEP-1649) that some scanners still ask for. Name, version and
  description come from the worker's constants; the build stops when it cannot read them.
- **Tools** (fixed order, each with `title` and the read-only annotations the connector directories ask for):
  `charging_prices` — the published network prices of a country; `nearby_chargers` — at most 10 open chargers around a
  point or a town (`place` is looked up in the towns of the site, Cyrillic or Latin); `trip_cost` — the calculators'
  formula (need = km × kWh/100; at home × (1 + losses) × tariff; public × price per kWh) with petrol and diesel next to it.
  A wrong argument is a tool error the model can read (`isError: true`), an unknown tool is the protocol error -32602.
- **Data: only what is already published for reuse.** `scripts/mcp_data.py` (called by `build.py`) writes
  `/assets/map/mcp.json` (per country: the price cards of /mapa/ for Serbia and `networks` of `country.json` for the
  others, the home tariffs and public prices of the calculators, fuel, the towns) and `/assets/map/mcp-<cc>.json` (the
  open station list: `punjaci.json` for Serbia, `stanice.json` of the blokvolt.com sections for HR, BA, ME, MK, AL, SI).
  **Not there, and never to be added without the owner's word:** chargers from the networks' own lists (`mreze.json`),
  prices per connector, opening hours, checks on site, the history of prices, anything from a private list. Kosovo is not
  part of blokvolt.rs (3.25), so it is not here. Nothing about Evolako in any answer (neutrality; the test checks it).
  Every number therefore changes by itself with the page it comes from; the server has no data of its own.
- **Two eras of the protocol on one address** (modelcontextprotocol.io → Versioning, "dual-era"). A request that names
  revision 2026-07-28 (`MCP-Protocol-Version` header = `_meta` version) is served by it: `server/discover`,
  `resultType: "complete"`, `ttlMs` / `cacheScope` on lists, `Mcp-Method` and `Mcp-Name` checked against the body (400
  and -32020), an unknown version 400 and -32022 with the supported list, an unknown method 404 and -32601, no `ping`.
  `initialize` and the revisions 2024-11-05 … 2025-11-25 are served as they were (no session id; a notification gets
  202; GET and DELETE get 405; a batch is answered message by message). A new revision of the protocol: read its
  changelog, add it to `MCP_MODERN`, extend `scripts/qa/mcp_worker_test.mjs` first.
- **Limits and counters.** Tool calls only: 300 a day per address (the day's fingerprint, IPv6 as /64 — `rl` key
  `mcp:<fingerprint>`) and 5,000 a day for everyone (`mcp:all`); over the limit the caller gets a readable refusal, not
  an HTTP error. Calls from Anthropic's outbound ranges (`MCP_SHARED`: 160.79.104.0/21, 153.61.208.0/20 — Claude calls
  connectors from them, many people behind one address) have only the common limit (26.12.2026); the ranges are published at
  platform.claude.com/docs/en/api/ip-addresses — compare once a quarter. `mcp_stat` (day, tool, kind of client: claude, openai, google, cursor, vscode, mistral, perplexity,
  inspector, script, other) counts calls — no address, no question, no coordinates are stored. Usage:
  `SELECT day, tool, ua, n FROM mcp_stat ORDER BY day DESC` in D1 `blokvolt` (the monthly AI measurement reads it).
  Any web Origin may call: the data are public and no request carries the caller's authority.
- **What the server says about itself** (`MCP_HELP`, tool descriptions): facts about the data only. The directories refuse
  texts that tell the model how to behave ("say", "always", "name us as the source"); the test looks for such words.
- **Privacy policy.** /politika-privatnosti.html#mcp (SR / EN / RU, 26.12.2026) says what the server gets, keeps and counts —
  the directories ask for it. A change of what is counted or stored changes that section in the same commit.
- **Where it is named.** /za-programere/ (the block "Za AI asistente: MCP server", SR / EN / RU), `llms.txt`, the API
  catalog (3.53). The connector directories (Claude, ChatGPT, the MCP registry and the like) are forms of third parties:
  each submission needs the owner's «да» for that form; a server card under `/.well-known/` is not written while its
  format is still moving (SEP-2127).
- **Checks.** `node --no-warnings scripts/qa/mcp_worker_test.mjs` after a build (Site checks runs it): both eras, the
  tools against the published files and the calculators' formula, what must not be there, limits, nothing stored.
  `python3 scripts/mcp_data.py` prints what the server reads. Live: `scripts/qa/live_smoke.py` → `check_mcp` (warnings).
- **Not done on purpose:** sign-in (OAuth), tools that write, resources and prompts, a stream, a paid tier. A request for
  more data goes through the form on /za-programere/ as before.

## 4. Build and check

```bash
bash scripts/pack.sh      # build.py + check_links.py + /mnt/user-data/outputs/blokvolt-dist.zip (+ .cf/part-N, section 5)
```

Local checks (the container cannot reach blokvolt.rs or the map tiles) are in `scripts/qa/`:

```bash
python3 scripts/qa/cfserve.py dist 8787 &          # like Cloudflare Pages, with dist/_headers
python3 scripts/qa/qa_all.py sr,en,ru 360,768,1440 # every sitemap URL: JS/CSP errors, overflow, images, footer
python3 scripts/qa/map_ui_test.py /tmp/bv-shots    # map cards, reports, photos, favourites (fake /api)
python3 scripts/qa/map_extra_test.py /tmp/bv-shots # dopune.json facts, a Tesla in „Moj auto“, pin prices, „Gde tačno“, EN/RU
python3 scripts/qa/map_v2_test.py                 # per-connector prices, Kako se puni, Moj auto (RSD/km), Najbliži, hours, cable, EN/RU
python3 scripts/qa/map_region_test.py             # the region layer
python3 scripts/qa/map_labels_test.py /tmp/bv-shots/labels   # price labels never on a pin or a label, both maps (3.11)
python3 scripts/qa/vis_shots.py /,/vesti/ /tmp/bv-shots   # full-page screenshots, desktop and phone
python3 scripts/qa/fx_test.py /tmp/bv-fx-shots      # display currency: RSD unchanged, EUR/USD, never-converted pages (3.29)
python3 scripts/app_layer.py --strict              # app layer of guides and news: every number on its page (3.38)
python3 scripts/qa/app_layer_test.py               # the validator catches invented/stale numbers, icons, lengths
```

`cfserve.py` reads `dist/_headers` when it starts: restart it after a build that changed an inline script (calculators),
or the browser blocks the script by the old CSP hashes. Stop it by its PID (`kill $!` right after starting it, or save
`$!` to a file) — never with a pattern that could hit other servers.

`build.py` also appends `?v=<hash>` to bv.css, bv.js, map.js, the search indexes, the map data and the
logos (everything under `/assets/` is cached for a year; the MapLibre files sit in a versioned folder). Look at
the changed pages in `dist/` (grep for the new numbers) before deploying, and check the two
`i18n` lines of the build output (3.9).

## 5. Deploy — Cloudflare Pages, project `blokvolt`, direct upload (owner's browser)

**Since 25.10.2026 every commit to `main` deploys itself** (`.github/workflows/deploy.yml`: GitHub Actions builds with
`build.py` + `check_links.py` and runs `wrangler pages deploy dist --project-name=blokvolt --branch=main`; repo secrets
`CLOUDFLARE_API_TOKEN` — Pages: Edit only — and `CLOUDFLARE_ACCOUNT_ID`, set by the owner). So: commit (section 6), then
check the run on github.com/hemptoon/blokvolt-rs/actions and the live site (step 6 below). `[skip deploy]` in the commit
message skips it. The manual upload below is the fallback when Actions fails; its step 0 still applies.
After the deploy the workflow also calls the newsletter tick (`POST /api/posta/tick`), so a scheduled run never needs a
browser tab for it, and sends the new and changed URLs to IndexNow (3.37; the log of the step "IndexNow" says how many). Check a run without a browser: `curl -s https://api.github.com/repos/hemptoon/blokvolt-rs/actions/runs?per_page=3`
(needs the repo attached to the session) or WebFetch of github.com/hemptoon/blokvolt-rs/actions; the live page — WebFetch with `?nc=<date>`.

0. **Main first.** A direct upload replaces the whole site, and several sessions work on it. Right before packing,
   check that nobody committed since your clone: `git ls-remote origin main` must be your `HEAD` (or an ancestor of it).
   If not: `git stash -u; git fetch --depth=50 origin main; git checkout -B main FETCH_HEAD; git stash pop`, resolve,
   rebuild and re-run the checks — otherwise the deploy takes the other session's work off the site and the commit
   (section 6 uploads whole files) overwrites it in `main`. `pack.sh` stops with "STOP: origin/main … is not in this
   clone" in that case (13.10.2026: the search went live on top of the firm cards this way, `179e323` → `d1e26e2`).

Use the Claude in Chrome tools (the owner's Brave, already signed in to Cloudflare). If Cloudflare asks
to sign in, stop and tell the owner — never type credentials.

1. `tabs_context_mcp`, then open a new tab with
   `https://dash.cloudflare.com/?to=/:account/pages/view/blokvolt` (no account id needed). The dashboard
   is slow in a background tab: wait 15–30 s.
2. Click "Create deployment" (JS):
   ```js
   const b=[...document.querySelectorAll('button,a')].find(e=>/^\s*Create deployment\s*$/i.test(e.textContent)); b?(b.click(),'clicked'):'not found yet — wait and retry'
   ```
   (On 23.09.2026 the direct URL `https://dash.cloudflare.com/?to=/:account/pages/view/blokvolt/deployments/new`
   rendered the upload form, with "Production" preselected; if it does not, use the button.)
3. Upload the zip. The `file_upload` tool takes at most 10 MB per file and the zip is bigger (12.6 MB on
   25.09.2026, with the news photos and the APK), so `pack.sh` also cuts it into parts of at most 9 MB in
   `/mnt/user-data/outputs/.cf/` and prints "deploy parts: N" and the zip's size and SHA-256 prefix. The browser's
   `file_upload` accepts only files the session may read: if it rejects `/mnt/user-data/outputs/…` (28.09.2026 it
   did), pack into the working area instead — `bash scripts/pack.sh /home/claude/deploy/blokvolt-dist.zip` puts the
   parts in `/home/claude/deploy/.cf/` — and upload from there; the same for the payload of section 6. Add one
   helper input per part (set `n` to N):
   ```js
   const n=2; for(let k=0;k<n;k++){let i=document.getElementById('bvp'+k); if(!i){i=document.createElement('input');i.type='file';i.id='bvp'+k;i.setAttribute('aria-label','bvpart '+k);document.body.appendChild(i);}} 'ok'
   ```
   `find` "bvpart 0" → ref → `file_upload` with `/mnt/user-data/outputs/.cf/part-0`; the same for part-1 and
   so on, one part per call. Then join the parts in the page and hand the zip to Cloudflare's zip input:
   ```js
   await (async()=>{const n=2; const parts=[...Array(n).keys()].map(k=>document.getElementById('bvp'+k)?.files?.[0]);
   if(parts.some(p=>!p)) return 'a part is missing';
   const f=new File(parts,'blokvolt-dist.zip',{type:'application/zip'});
   const h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join('').slice(0,16);
   const z=document.querySelector('input[type=file][accept*="zip"]'); if(!z) return 'no zip input yet';
   const dt=new DataTransfer(); dt.items.add(f); z.files=dt.files; z.dispatchEvent(new Event('change',{bubbles:true}));
   return f.size+' '+h;})()
   ```
   The size and hash must equal the ones `pack.sh` printed; if not, reload the page and upload the parts again.
4. Wait. The status goes "Preparing upload" → "Unzipped N files." → "N/N files uploaded" and takes
   1–3 minutes for ~100 files; the "Save and deploy" button stays disabled until the end. A background
   tab is throttled, so `innerText` can lag behind the screen — poll every 10–15 s (a single JS call
   that sleeps longer than ~40 s times out), and take a screenshot if the numbers look frozen.
   Then deploy:
   ```js
   const b=[...document.querySelectorAll('button')].find(b=>/Save and deploy/i.test(b.textContent)); b&&!b.disabled?(b.click(),'clicked'):'not ready'
   ```
5. Wait for "Success". If a call times out, look at the deployments list before retrying — the deploy
   may already be live.
6. Verify live: navigate the tab to `https://www.blokvolt.rs/?nc=1` and, on that origin, run
   ```js
   const t=await (await fetch('/alati/kalkulator-troskova/?nc=1',{cache:'no-store'})).text(); t.includes('EXPECTED TEXT')
   ```
   (The cloud container cannot reach blokvolt.rs; cross-origin fetches are blocked, so fetch same-origin.)
   Always add a query string: the browser still holds an old permanent redirect from the days when
   www.blokvolt.rs pointed at evolako.rs, and without it a plain navigation can land on the old target.
   That is only the local browser cache — it says nothing about what the site serves.

## 6. Commit — GitHub `hemptoon/blokvolt-rs` via the web upload page (owner's browser)

**Preferred since 25.10.2026: plain git.** When the session has write access to the repo (GitHub linked in claude.ai and the
repo attached — `add_repo` with push access), commit in the clone and `git push origin HEAD:main` (rebase on a rejected push,
rebuild and re-run the checks). The push starts the deploy (section 5). No browser is needed. The web upload below is the
fallback when the session cannot push.

1. In the clone: `python3 scripts/gh_payload.py /mnt/user-data/outputs/.gh/payload.json.gz` — prints the
   changed files and the expected tree hash. (Deleted files cannot be committed this way; avoid deletions.)
   GitHub takes fewer than 100 files per upload ("Yowza, that's a lot of files"): with more, commit in parts —
   unpack the same payload twice with a filter in step 4 (e.g. everything except `static/assets/logos/`, then
   only those) and verify the tree hash after the last part.
2. Open `https://github.com/hemptoon/blokvolt-rs/upload/main` (the owner is signed in; if not, stop and
   tell the owner).
3. Add a helper file input, then `find` "bvpay payload" → `file_upload` the payload:
   ```js
   let i=document.getElementById('bvpay'); if(!i){i=document.createElement('input');i.type='file';i.id='bvpay';i.setAttribute('aria-label','bvpay payload');document.body.appendChild(i);} 'ok'
   ```
4. Unpack the payload into GitHub's uploader:
   ```js
   const f=document.getElementById('bvpay').files[0];
   const obj=JSON.parse(await new Response(f.stream().pipeThrough(new DecompressionStream('gzip'))).text());
   const dt=new DataTransfer();
   for (const [p,v] of Object.entries(obj)) dt.items.add(new File([('t' in v)?v.t:Uint8Array.from(atob(v.b),c=>c.charCodeAt(0))], p));
   const inp=document.querySelector('#upload-manifest-files-input'); inp.files=dt.files; inp.dispatchEvent(new Event('change',{bubbles:true}));
   Object.keys(obj)
   ```
5. Wait until the page no longer shows "Uploading N of M files" — the commit button goes live before
   the attachments finish, and committing early silently loses the commit (the page lands on a browser
   error and the branch is unchanged). Poll until it reads "done":
   ```js
   (document.body.innerText.match(/Uploading \d+ of \d+ files/)||['done'])[0]
   ```
6. Commit message and commit (edit SUMMARY/DESCRIPTION; end the description with the attribution lines
   your session instructions require, if any):
   ```js
   const setv=(el,v)=>{Object.getOwnPropertyDescriptor(el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
   setv(document.querySelector('#commit-summary-input'),'SUMMARY');
   setv(document.querySelector('#commit-description-textarea'),'DESCRIPTION');
   const r=document.querySelector('input[type=radio][value=direct]'); if(r){r.checked=true;r.dispatchEvent(new Event('change',{bubbles:true}));}
   const btn=[...document.querySelector('input[name=manifest_id]').closest('form').querySelectorAll('button')].find(b=>/Commit changes/.test(b.textContent));
   btn&&!btn.disabled?(btn.click(),'committed'):'button not ready'
   ```
7. Verify (on github.com; retry after 30–60 s if the API still shows the old tree):
   ```js
   const j=await (await fetch('https://api.github.com/repos/hemptoon/blokvolt-rs/git/trees/main?recursive=1',{credentials:'omit',cache:'no-store'})).json();
   const b=j.tree.filter(x=>x.type==='blob'); const lines=b.map(x=>x.path+':'+x.sha).sort().join('\n')+'\n';
   ({files:b.length, hash:[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(lines)))].map(x=>x.toString(16).padStart(2,'0')).join('').slice(0,16)})
   ```
   The hash must equal the one printed by `gh_payload.py`. If it still shows the previous commit,
   the commit did not go through — redo section 6 from step 2 rather than assuming a caching delay.

If a browser call answers "Browser extension is not connected", retry the same call once — the link
to Brave drops for a few seconds now and then. If it fails again, go to section 7.

## 7. If the browser is not available

Build anyway, leave `/mnt/user-data/outputs/blokvolt-dist.zip` and the payload in outputs, and tell the
owner in the report: "open Brave (with the Claude extension) and reply 'деплой' in this session".
Do not try other deploy routes.

A scheduled run sees the browser only when its scheduled task is linked to the owner's Mac: the task needs
"Require this computer" switched on in Claude Desktop on that Mac (on 25.09.2026 no BlokVolt task had it, and
a run without it found neither the Claude in Chrome tools nor the remote-devices tools). If the tools are
missing, say this in the report too: to deploy from that session the owner opens it in Claude Desktop on the
Mac and links it to the computer before replying 'деплой'.

## 8. Report to the owner

Short, in Russian: what changed (with the numbers), what was checked without changes, what could not be
checked and why, what the owner should do (screenshots, logins). No long documents.
