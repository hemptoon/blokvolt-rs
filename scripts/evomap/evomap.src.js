/* Evolako — mapa javnih punjača (www.evolako.rs/mapa-punjaca), 29.09.2026; „Najbliži punjač“ 30.09.2026.
   Stanice: otvoreni podaci (OpenStreetMap ODbL, Open Charge Map CC BY 4.0), spiskovi mreža i JP „Putevi Srbije“;
   cene po mreži sa datumom i izvorom. Sve to čita se iz otvorenog fida blokvolt.rs (CORS), isti tim ga vodi.
   Mapa: MapLibre GL 5 (jsDelivr, SRI) + OpenFreeMap. Ništa se ne šalje i ne čuva; lokacija („Blizu mene“, „Najbliži punjač“)
   ostaje na uređaju. „Punjači na putu“ (24.10.2026): upisana mesta (i tačka izabrana dugim pritiskom, 27.10.2026) idu u
   Photon, a tačke rute u OSRM (FOSSGIS) — samo iz
   pregledača, evolako.rs ih ne dobija. Skripta se od 30.09.2026 učitava kao fajl sa blokvolt.rs (/assets/embed/, SRI), ne iz footer koda stranice.
   Jezik: document.documentElement.lang (sr | en | ru) — prekidač jezika na sajtu menja ga, mapa se odmah precrta.
   Boje pinova kao u aplikaciji Evolako: DC — tamni, AC — plavi, ne radi / samo Tesla — sivi, nepotvrđeni — bledi. */
(function () {
  'use strict';
  var d = document, root = d.getElementById('evm');
  if (!root) {
    // the page keeps a native container; if it is ever lost, the map still appears right under the page header
    var ph = d.querySelector('.v3-ph');
    if (!ph) return;
    var sec = d.createElement('div');
    sec.className = 'evm-sec';
    sec.innerHTML = '<div class="evm-wrap"><div id="evm" class="evm"></div></div>';
    ph.parentNode.insertBefore(sec, ph.nextSibling);
    root = d.getElementById('evm');
  }
  if (root.getAttribute('data-ready')) return;
  root.setAttribute('data-ready', '1');
  root.classList.add('evm');

  var FEED = 'https://www.blokvolt.rs';
  // kućna struja noću, sa svim naknadama — ista stopa kao u kalkulatoru na sajtu i u aplikaciji (RSD po kWh)
  var HOME_KWH = 6;
  var ML = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl';
  var ML_JS = 'sha384-5+cfbwT0iiub6VsQAdn6yz16nr6sDiQoHx6tm4O8OVYXHYOxcffFmCJBL0dgdvGp';
  var ML_CSS = 'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK';
  var STYLE = 'https://tiles.openfreemap.org/styles/positron', FONT = ['Noto Sans Bold'];
  var SRB = [[18.82, 42.23], [23.01, 46.19]];
  var MOB = 900; // the same breakpoint as the CSS
  var INK = '#0B1220', BLUE = '#2E6BFF', DEEP = '#2358E0', SLATE = '#828DA3';

  var S = {
    sr: {
      search: 'Grad, adresa ili mreža', search_l: 'Pretraga punjača', near: 'Blizu mene', loading: 'Učitavam punjače…',
      load_err: 'Mapa trenutno ne može da se učita. Pokušaj ponovo za minut.', no_map: 'Mapa ne može da se prikaže u ovom pregledaču — lista punjača je ispod.',
      ok: 'Potvrđeni', all: 'Sve', fast: 'Brzi (DC ≥ 50 kW)', free_c: 'Besplatni', filters: 'Filteri',
      count_all: 'Punjača: {n}', count: 'Prikazano {n} od {all}', in_view: 'U ovom delu mape: {n}', all_serbia: 'Cela Srbija',
      sorted_near: 'najbliži prvi', more: 'Prikaži još ({n})', none: 'Nema punjača za ovaj izbor.', no_location: 'Lokacija nije dostupna.',
      l_dc: 'Brzi DC', l_ac: 'AC', l_off: 'Ne radi ili samo Tesla', l_nep: 'Nije potvrđeno', list_l: 'Lista punjača',
      fs_on: 'Mapa preko celog ekrana', fs_off: 'Zatvori prikaz preko celog ekrana', zin: 'Uvećaj', zout: 'Umanji',
      coop_w: 'Za zumiranje mape drži Ctrl i skroluj', coop_m: 'Za zumiranje mape drži ⌘ i skroluj', coop_t: 'Mapu pomeraš sa dva prsta',
      close: 'Zatvori', price: 'Cena', conn: 'Priključci', where: 'Gde tačno', access: 'Pristup', customers: 'Samo za goste ili kupce',
      navigate: 'Navigacija', nav_in: 'Otvori u:', share: 'Podeli', copied: 'Link je kopiran', copy: 'Kopiraj', copied_ll: 'Kopirano',
      report: 'Prijavi grešku', site: 'Sajt mreže', net_known: 'Mreža', operator: 'Operater', net_unknown: 'Mreža nije poznata', data: 'Podaci', map_w: 'Mapa',
      v_ok: 'Potvrđeno', v_nep: 'Nije potvrđeno', v_prob_t: 'Prijavljen kvar', v_checked: 'Provereno {d}',
      v_cg: 'na spisku lokacija mreže Charge&GO', v_rm: 'na roming mapi Charge&GO', v_te: 'na zvaničnom spisku Tesla',
      v_ps: 'na spisku JP „Putevi Srbije“', v_g: 'skorašnje ocene vozača na Google mapama', v_own: 'na sajtu vlasnika lokacije',
      v_sp: 'u aplikaciji mreže Emobility Spectra', v_ye: 'u aplikaciji mreže Yesla', v_bp: 'na sajtu operatera garaže Best in Parking',
      src_sp: 'aplikacija Emobility Spectra', src_ye: 'aplikacija Yesla', src_own: 'sajt vlasnika lokacije',
      v_none: 'Punjač je samo u otvorenim bazama: nema ga ni na spisku mreža ni na Google mapama. Možda više ne postoji ili nije javan. Proveri pre polaska.',
      v_tim: 'Punjač je sa radnog spiska tima. Još ga nije potvrdio spisak mreže, sajt vlasnika mesta ni prijava vozača. Proveri pre polaska.', v_tim_d: 'Na spisku tima od {d}',
      v_to: 'na stranici turističke organizacije', v_mr: 'na stranici mreže punjača', v_op: 'na stranici opštine', v_vs: 'u vesti lokalnog medija', src_tim: 'dopuna tima BlokVolt', q_tim: 'Tačka je iz dopune tima i može odstupati nekoliko desetina metara.',
      v_old: 'Punjač je u otvorenim bazama i na Google mapama, ali bez skorijih potvrda: nijedna ocena vozača iz poslednjih godinu dana. Proveri pre polaska.',
      v_prob: 'Vozači u skorašnjim recenzijama pišu da punjač ne radi. Proveri pre polaska.',
      v_test: 'Po spisku mreže punjač je u probnom radu i još nije otvoren za sve. Proveri u aplikaciji pre polaska.',
      status: 'Stanje punjača', st_ok: 'radi', st_off: 'ne radi', st_kw60: 'do 60 kW', st_dc_only: 'samo DC konektor', st_toll: 'do otvaranja naplatne stanice',
      st_src: 'Po spisku JP „Putevi Srbije“ od {d}',
      per_min: 'RSD/min', per_kwh: 'RSD/kWh', free: 'Besplatno', off: 'Ne radi', tesla_only: 'Samo Tesla',
      p_unknown: 'Cena nije poznata. Proveri u aplikaciji mreže.', p_free: 'Besplatno', p_exact: 'Cena na ovom punjaču',
      p_tier: 'Cena mreže za {c}', p_receipt: 'Račun: {l}, {k} RSD po kWh', p_range: 'Između cena za {a} i {b}',
      p_seen: 'Zabeležene cene ove mreže:', p_old: 'Cena je starija od godinu dana. Proveri u aplikaciji mreže.',
      p_list: 'Cenovnik mreže, {d}', p_est: '≈ {k} RSD po kWh ako auto puni sa {w} kW', p_by_receipt: 'Po računima sa ovog punjača ({d})',
      idle: 'Zauzeće posle punjenja: {x}', p_tesla_only: 'Samo za Tesla vozila', p_venue: 'Cena po navodu: {s}', p_tesla_fee: '{t} — {s}.',
      home_t: 'Kod kuće, noću: ≈ {k} RSD po kWh', home_s: 'sa svim naknadama, kao u kalkulatoru na sajtu', home_a: 'Pogledaj pakete',
      promo_t: 'Najjeftinije je kod kuće', promo_s: 'Noću ≈ {k} RSD po kWh, sa svim naknadama. Punjač u garaži tvoje zgrade, ugradnja za jedan dan.',
      promo_a: 'Proveri svoju garažu', near_t: 'okolina: {t}', charger: 'Punjač', schuko: 'Šuko', other: 'Ostalo',
      addr_none: 'Adresa nije poznata — koristi koordinate.', q_net: 'Tačka je sa spiska mreže.', q_osm: 'Tačka je iz OpenStreetMap-a.',
      q_ocm: 'Tačka je iz Open Charge Map-a i može odstupati nekoliko desetina metara.', q_site: 'Približna tačka: parking ili objekat, ne sam punjač.', q_ulica: 'Približna tačka na ulici: tačan ulaz nije poznat, proverite adresu.',
      q_field: 'Tačka je proverena na licu mesta.', mail_s: 'Greška na mapi: {id}', mail_b: 'Šta nije tačno:', src_rm: 'Charge&GO roming',
      map_l: 'Mapa javnih punjača', updated: 'provereno {d}', base: 'baza: {b}',
      nr_btn: 'Najbliži punjač', nr_title: 'Najbliži punjači', nr_sub: 'Potvrđeni punjači koji rade · udaljenost vazdušnom linijom',
      nr_sub_all: 'Uključeni su i nepotvrđeni · udaljenost vazdušnom linijom', nr_fast: 'Samo brzi (DC)', nr_nav_to: 'Navigacija do {t}, {d}',
      nr_opens: 'Otvara se u: {a}', nr_change: 'Promeni', nr_nep: 'Prikaži i nepotvrđene', nr_unfilter: 'Ukloni filter',
      nr_wait: 'Tražim tvoju lokaciju…', nr_denied: 'Pregledač nema dozvolu za lokaciju. Dozvoli je za ovaj sajt u podešavanjima pregledača, pa pokušaj ponovo.',
      nr_unavail: 'Lokacija trenutno nije dostupna. Pokušaj ponovo za minut.', nr_retry: 'Pokušaj ponovo', nr_privacy: 'Lokacija ostaje na tvom uređaju.',
      nr_far: 'Na mapi su punjači u Srbiji.', nr_find: 'Pronađi najbliže',
      nr_ask: 'Za najbliže punjače treba tvoja lokacija. Pregledač je traži tek kad pritisneš dugme i ne šalje je sajtu.',
      // 06.10.2026: „Moj auto“ (cena po km), cena po priključku, „Kako se puni ovde“, radno vreme, kabl
      car_btn_l: 'Moj auto:', car_pick: 'izaberi — cena po km', car_title: 'Moj auto',
      car_intro: 'Izaberi auto i mapa pokazuje koliko te košta kilometar na svakom punjaču. Izbor važi dok je stranica otvorena.',
      car_make: 'Marka', car_model: 'Model', car_cons: 'Potrošnja (kWh na 100 km)', car_cons_ph: 'npr. {x}', car_cab: 'Imam svoj Tip 2 kabl',
      car_opt: 'Auto ima opcioni punjač od {k} kW', car_save: 'Primeni', car_clear: 'Bez auta', car_none: '— izaberi —',
      car_load_err: 'Spisak auta trenutno ne može da se učita. Pokušaj ponovo za minut.', car_src: 'Podaci o autima: Open EV Data, Chargeprice, P3, ADAC i proizvođači; potrošnja je procena.',
      per_km: 'RSD/km', cheap: 'Najjeftinije za moj auto', sorted_cheap: 'najjeftinije za tvoj auto prvo',
      cost_t: 'Za tvoj {car}: ≈ {x} RSD/km', cost_100: '100 km ≈ {x} RSD', cost_kw: 'auto ovde prima ≈ {w} kW, ≈ {k} RSD po kWh',
      cost_start: 'sa naknadom za pokretanje {s} RSD, raspoređenom na pola baterije', cost_winter: 'zimi je potrošnja veća ≈ {p} %',
      cost_alt: 'Jeftinije ovde: {c} — ≈ {x} RSD/km', cost_near: 'Jeftinije u blizini: {t}, {d} — ≈ {x} RSD/km',
      cost_near_free: 'Besplatno u blizini: {t}, {d}.', cost_cmp: 'Benzin ≈ {b} RSD/km · kod kuće noću ≈ {h} RSD/km',
      cost_na: 'Za {car} ovde nema cene po kilometru.', cost_no_dc: '{car} ne može da puni na DC priključku ovog punjača.',
      cost_pick: 'Izaberi auto — cena po kilometru', home_km: 'Kod kuće, noću: ≈ {h} RSD/km za tvoj auto',
      promo_km: 'Noću ≈ {h} RSD/km za tvoj auto, sa svim naknadama. Punjač u garaži tvoje zgrade, ugradnja za jedan dan.',
      p_station: 'Cena ovog punjača u aplikaciji mreže · {d} · {s}',
      kako_t: 'Kako se puni ovde — {n}', kako_pay: 'Plaćanje:', kako_guest: 'Bez registracije:', kako_after: 'Posle punjenja:',
      kako_refund: 'Povraćaj:', kako_apps: 'Aplikacija:', kako_checked: 'Provereno {d}',
      hw_t: 'Kako se puni ovde', hw_general: 'Opšte uputstvo', hw_more: 'Detaljno i izvori', hw_gen: 'Tačan postupak za ovo mesto nije objavljen.', hw_gen_unk: 'Mreža ovog punjača nije poznata.', hw_tell: 'Znaš kako? Piši nam.', hw_sites: 'Sajt:', conn_mine: 'tvoj auto', conn_no: 'ne odgovara', hw_g_desk: 'Uzmi karticu na info pultu', hw_g_tap: 'Prisloni karticu na punjač', hw_g_plug: 'Priključi kabl', hw_g_rfid: 'Prisloni RFID karticu na punjač', hw_g_start: 'Sačekaj da punjenje krene', hw_g_park: 'Parkiraj na mesto za punjenje', hw_g_staff: 'Javi se osoblju', hw_g_ask: 'Javi se recepciji ili osoblju', hw_g_help: 'Ako ne krene, pitaj osoblje', hw_g_look: 'Na punjaču potraži naziv mreže i QR kod', hw_g_qr: 'QR kod vodi na aplikaciju ili plaćanje', hw_g_plugstart: 'Priključi kabl i pokreni punjenje', hw_g_cable: 'AC punjači često nemaju kabl — ponesi svoj Tip 2',
      oh_open: 'sada radi do {t}', oh_closed: 'sada zatvoreno, otvara u {t}', closed_now: 'sada zatvoreno',
      cab_own: 'Ponesi svoj Tip 2 kabl', src_cga: 'aplikacija Charge&GO',
      // 24.10.2026: „Punjači na putu“ (Photon + OSRM/FOSSGIS)
      rt_btn_l: 'Punjači na putu:', rt_btn_v: 'upiši odredište — brzi od 50 kW', rt_btn_set: 'do {t} · brzih: {n}',
      rt_title: 'Brzi punjači na putu', rt_lead: 'Upiši kuda ideš — mapa pokazuje brze punjače (DC od 50 kW) duž rute.',
      rt_from: 'Polazak', rt_to: 'Odredište', rt_me: 'Moja lokacija', rt_to_ph: 'Grad ili adresa', rt_go: 'Prikaži punjače', rt_wait: 'Računam rutu…',
      rt_h: '{h} h {m} min', rt_m: '{m} min', rt_map: 'Prikaži rutu na mapi',
      rt_sub: 'Potvrđeni brzi punjači do {r} km od puta, redom od polaska.', rt_sub_all: 'Uključeni su i nepotvrđeni · brzi punjači do {r} km od puta, redom od polaska.',
      rt_car: 'Samo oni na kojima može da puni tvoj {car}.', rt_r: 'do {r} km', rt_r_l: 'Udaljenost od puta',
      rt_at: '{km} km od polaska', rt_off: '{d} od puta', rt_on: 'uz put',
      rt_none: 'Na ovoj ruti nema brzih punjača do {r} km od puta.', rt_nep: 'Prikaži i nepotvrđene ({n})',
      rt_gap: 'Najduži deo puta bez brzog punjača: {x}. Napuni pre toga.', rt_area: 'Na mapi su punjači u Srbiji; van Srbije punjači se ne prikazuju.',
      rt_dest: 'Navigacija do odredišta', rt_need: 'Upiši odredište.', rt_nf: 'Mesto „{q}“ nije pronađeno. Probaj samo sa imenom grada.',
      rt_denied: 'Pregledač nema dozvolu za lokaciju. Upiši polazak ili dozvoli lokaciju u podešavanjima pregledača.',
      rt_unavail: 'Lokacija trenutno nije dostupna. Upiši polazak.', rt_noroute: 'Ruta između ova dva mesta nije pronađena.',
      rt_same: 'Polazak i odredište su na istom mestu.', rt_err: 'Ruta trenutno ne može da se izračuna. Pokušaj ponovo za minut.',
      rt_privacy: 'Upisana mesta i tačku izabranu dugim pritiskom pregledač šalje servisu Photon (Komoot), a tačke rute servisu OSRM (FOSSGIS), samo radi pretrage i rute. Evolako ih ne dobija i ne čuva.',
      rt_attr: 'Ruta i adrese: © OpenStreetMap, OSRM · FOSSGIS, Photon', rt_fix: 'Ispravi mapu',
      rt_tip: 'Odredište možeš da izabereš i na mapi: dodirni ime mesta ili dugo pritisni bilo koju tačku (na računaru desni klik).',
      rt_pop_go: 'Punjači na putu dovde', rt_pop_go_l: 'Punjači na putu do odredišta {t}', rt_pop_from: 'Polazak odavde',
      rt_pop_wait: 'Tražim ime mesta…', rt_pt: 'Izabrana tačka'
    },
    en: {
      search: 'City, address or network', search_l: 'Search chargers', near: 'Near me', loading: 'Loading chargers…',
      load_err: 'The map can’t load right now. Try again in a minute.', no_map: 'The map can’t be shown in this browser — the charger list is below.',
      ok: 'Confirmed', all: 'All', fast: 'Fast (DC ≥ 50 kW)', free_c: 'Free', filters: 'Filters',
      count_all: 'Chargers: {n}', count: 'Showing {n} of {all}', in_view: 'In this part of the map: {n}', all_serbia: 'All of Serbia',
      sorted_near: 'nearest first', more: 'Show more ({n})', none: 'No chargers for this selection.', no_location: 'Location is not available.',
      l_dc: 'Fast DC', l_ac: 'AC', l_off: 'Not working or Tesla only', l_nep: 'Not confirmed', list_l: 'Charger list',
      fs_on: 'Full-screen map', fs_off: 'Close full-screen map', zin: 'Zoom in', zout: 'Zoom out',
      coop_w: 'Hold Ctrl and scroll to zoom the map', coop_m: 'Hold ⌘ and scroll to zoom the map', coop_t: 'Use two fingers to move the map',
      close: 'Close', price: 'Price', conn: 'Connectors', where: 'Where exactly', access: 'Access', customers: 'Guests or customers only',
      navigate: 'Directions', nav_in: 'Open in:', share: 'Share', copied: 'Link copied', copy: 'Copy', copied_ll: 'Copied',
      report: 'Report an error', site: 'Network website', net_known: 'Network', operator: 'Operator', net_unknown: 'Network unknown', data: 'Data', map_w: 'Map',
      v_ok: 'Confirmed', v_nep: 'Not confirmed', v_prob_t: 'Reported broken', v_checked: 'Checked {d}',
      v_cg: 'on the Charge&GO list of locations', v_rm: 'on the Charge&GO roaming map', v_te: 'on Tesla’s official list',
      v_ps: 'on the JP “Putevi Srbije” list', v_g: 'recent driver ratings on Google Maps', v_own: 'on the location owner’s website',
      v_sp: 'in the Emobility Spectra network app', v_ye: 'in the Yesla network app', v_bp: 'on the garage operator Best in Parking’s website',
      src_sp: 'Emobility Spectra app', src_ye: 'Yesla app', src_own: 'owner’s website',
      v_none: 'This charger is only in the open databases: it is neither on the networks’ lists nor on Google Maps. It may no longer exist or may not be public. Check before you set off.',
      v_tim: 'This charger is from the team’s working list. It has not yet been confirmed by a network list, the venue owner’s website or a driver report. Check before you set off.', v_tim_d: 'On the team list since {d}',
      v_to: 'on a tourist organisation page', v_mr: 'on the charging network’s page', v_op: 'on the municipality’s page', v_vs: 'in a local news report', src_tim: 'BlokVolt team addition', q_tim: 'The point comes from a team addition and may be off by a few dozen metres.',
      v_old: 'This charger is in the open databases and on Google Maps, but without recent confirmation: no driver rating from the past year. Check before you set off.',
      v_prob: 'Drivers say in recent reviews that this charger doesn’t work. Check before you set off.',
      v_test: 'According to the network’s list, this charger is in trial operation and not yet open to everyone. Check the app before you set off.',
      status: 'Charger status', st_ok: 'working', st_off: 'not working', st_kw60: 'up to 60 kW', st_dc_only: 'DC connector only', st_toll: 'until the toll station opens',
      st_src: 'According to the JP “Putevi Srbije” list of {d}',
      per_min: 'RSD/min', per_kwh: 'RSD/kWh', free: 'Free', off: 'Not working', tesla_only: 'Tesla only',
      p_unknown: 'Price unknown. Check the network’s app.', p_free: 'Free', p_exact: 'Price at this charger',
      p_tier: 'Network price for {c}', p_receipt: 'Receipt: {l}, {k} RSD per kWh', p_range: 'Between the prices for {a} and {b}',
      p_seen: 'Recorded prices of this network:', p_old: 'This price is more than a year old. Check it in the network’s app.',
      p_list: 'Network price list, {d}', p_est: '≈ {k} RSD per kWh if the car charges at {w} kW', p_by_receipt: 'From receipts at this charger ({d})',
      idle: 'Idle fee after charging: {x}', p_tesla_only: 'Tesla vehicles only', p_venue: 'Price as stated by: {s}', p_tesla_fee: '{t} — {s}.',
      home_t: 'At home, at night: ≈ {k} RSD per kWh', home_s: 'all fees included, as in the calculator on this site', home_a: 'See the kits',
      promo_t: 'Charging at home is cheapest', promo_s: 'At night ≈ {k} RSD per kWh, all fees included. A charger in your building’s garage, installed in one day.',
      promo_a: 'Check your garage', near_t: 'near {t}', charger: 'Charger', schuko: 'Schuko', other: 'Other',
      addr_none: 'Address unknown — use the coordinates.', q_net: 'The point is from the network’s list.', q_osm: 'The point is from OpenStreetMap.',
      q_ocm: 'The point is from Open Charge Map and may be off by a few dozen metres.', q_site: 'Approximate point: the car park or building, not the charger itself.', q_ulica: 'Approximate point on the street: the exact entrance is unknown, check the address.',
      q_field: 'The point was checked on site.', mail_s: 'Map error: {id}', mail_b: 'What is wrong:', src_rm: 'Charge&GO roaming',
      map_l: 'Map of public chargers', updated: 'checked {d}', base: 'database: {b}',
      nr_btn: 'Nearest charger', nr_title: 'Nearest chargers', nr_sub: 'Confirmed chargers that work · straight-line distance',
      nr_sub_all: 'Unconfirmed ones included · straight-line distance', nr_fast: 'Fast only (DC)', nr_nav_to: 'Directions to {t}, {d}',
      nr_opens: 'Opens in: {a}', nr_change: 'Change', nr_nep: 'Show unconfirmed too', nr_unfilter: 'Remove filter',
      nr_wait: 'Finding your location…', nr_denied: 'Your browser doesn’t have permission to use your location. Allow it for this site in your browser settings, then try again.',
      nr_unavail: 'Your location isn’t available right now. Try again in a minute.', nr_retry: 'Try again', nr_privacy: 'Your location stays on your device.',
      nr_far: 'The map shows chargers in Serbia.', nr_find: 'Find the nearest',
      nr_ask: 'To find the nearest chargers, the map needs your location. Your browser asks for it only when you press the button and doesn’t send it to this site.',
      car_btn_l: 'My car:', car_pick: 'choose — price per km', car_title: 'My car',
      car_intro: 'Choose your car and the map shows what a kilometre costs at every charger. The choice lasts while this page is open.',
      car_make: 'Make', car_model: 'Model', car_cons: 'Consumption (kWh per 100 km)', car_cons_ph: 'e.g. {x}', car_cab: 'I have my own Type 2 cable',
      car_opt: 'The car has the optional {k} kW on-board charger', car_save: 'Apply', car_clear: 'No car', car_none: '— choose —',
      car_load_err: 'The car list can’t load right now. Try again in a minute.', car_src: 'Car data: Open EV Data, Chargeprice, P3, ADAC and the makers; consumption is an estimate.',
      per_km: 'RSD/km', cheap: 'Cheapest for my car', sorted_cheap: 'cheapest for your car first',
      cost_t: 'For your {car}: ≈ {x} RSD/km', cost_100: '100 km ≈ {x} RSD', cost_kw: 'the car takes ≈ {w} kW here, ≈ {k} RSD per kWh',
      cost_start: 'with the {s} RSD start fee spread over half the battery', cost_winter: 'in winter consumption is ≈ {p} % higher',
      cost_alt: 'Cheaper here: {c} — ≈ {x} RSD/km', cost_near: 'Cheaper nearby: {t}, {d} — ≈ {x} RSD/km',
      cost_near_free: 'Free nearby: {t}, {d}.', cost_cmp: 'Petrol ≈ {b} RSD/km · at home at night ≈ {h} RSD/km',
      cost_na: 'No price per kilometre for {car} here.', cost_no_dc: '{car} can’t charge at this charger’s DC connector.',
      cost_pick: 'Choose your car — price per kilometre', home_km: 'At home, at night: ≈ {h} RSD/km for your car',
      promo_km: 'At night ≈ {h} RSD/km for your car, all fees included. A charger in your building’s garage, installed in one day.',
      p_station: 'Price at this charger in the network’s app · {d} · {s}',
      kako_t: 'How to charge here — {n}', kako_pay: 'Payment:', kako_guest: 'Without registration:', kako_after: 'After charging:',
      kako_refund: 'Refund:', kako_apps: 'App:', kako_checked: 'Checked {d}',
      hw_t: 'How to charge here', hw_general: 'General guide', hw_more: 'Details and sources', hw_gen: 'The exact steps for this place are not published.', hw_gen_unk: 'The network of this charger is not known.', hw_tell: 'Know how? Write to us.', hw_sites: 'Website:', conn_mine: 'your car', conn_no: 'does not fit', hw_g_desk: 'Get a card at the info desk', hw_g_tap: 'Hold the card to the charger', hw_g_plug: 'Plug in the cable', hw_g_rfid: 'Hold an RFID card to the charger', hw_g_start: 'Wait for charging to start', hw_g_park: 'Park in the charging spot', hw_g_staff: 'Ask the staff', hw_g_ask: 'Ask at reception or the staff', hw_g_help: 'If it does not start, ask the staff', hw_g_look: 'Look for the network name and QR code on the charger', hw_g_qr: 'The QR code leads to the app or payment', hw_g_plugstart: 'Plug in and start charging', hw_g_cable: 'AC chargers often have no cable — bring your own Type 2',
      oh_open: 'open now until {t}', oh_closed: 'closed now, opens at {t}', closed_now: 'closed now',
      cab_own: 'Bring your own Type 2 cable', src_cga: 'Charge&GO app',
      rt_btn_l: 'Chargers on the way:', rt_btn_v: 'enter a destination — fast, 50 kW and up', rt_btn_set: 'to {t} · fast: {n}',
      rt_title: 'Fast chargers on the way', rt_lead: 'Type where you’re going — the map shows fast chargers (DC 50 kW and up) along the route.',
      rt_from: 'From', rt_to: 'To', rt_me: 'My location', rt_to_ph: 'City or address', rt_go: 'Show chargers', rt_wait: 'Calculating the route…',
      rt_h: '{h} h {m} min', rt_m: '{m} min', rt_map: 'Show the route on the map',
      rt_sub: 'Confirmed fast chargers within {r} km of the road, in order from the start.', rt_sub_all: 'Unconfirmed ones included · fast chargers within {r} km of the road, in order from the start.',
      rt_car: 'Only those where your {car} can charge.', rt_r: 'within {r} km', rt_r_l: 'Distance from the road',
      rt_at: '{km} km from the start', rt_off: '{d} from the road', rt_on: 'by the road',
      rt_none: 'There are no fast chargers within {r} km of the road on this route.', rt_nep: 'Show unconfirmed too ({n})',
      rt_gap: 'Longest stretch without a fast charger: {x}. Charge before it.', rt_area: 'The map covers chargers in Serbia; outside Serbia no chargers are shown.',
      rt_dest: 'Directions to destination', rt_need: 'Enter a destination.', rt_nf: '“{q}” wasn’t found. Try just the name of the town.',
      rt_denied: 'Your browser doesn’t have permission to use your location. Enter a starting point or allow location in your browser settings.',
      rt_unavail: 'Your location isn’t available right now. Enter a starting point.', rt_noroute: 'No route was found between these two places.',
      rt_same: 'The start and the destination are in the same place.', rt_err: 'The route can’t be calculated right now. Try again in a minute.',
      rt_privacy: 'Your browser sends the places you type and a point picked by pressing and holding to Photon (Komoot), and the route points to OSRM (FOSSGIS), only for the search and the route. Evolako neither receives nor keeps them.',
      rt_attr: 'Route and addresses: © OpenStreetMap, OSRM · FOSSGIS, Photon', rt_fix: 'Fix the map',
      rt_tip: 'You can also pick the destination on the map: tap a place name or press and hold any point (right-click on a computer).',
      rt_pop_go: 'Chargers on the way here', rt_pop_go_l: 'Chargers on the way to {t}', rt_pop_from: 'Start from here',
      rt_pop_wait: 'Looking up the place name…', rt_pt: 'Selected point'
    },
    ru: {
      search: 'Город, адрес или сеть', search_l: 'Поиск зарядок', near: 'Рядом со мной', loading: 'Загружаю зарядки…',
      load_err: 'Карта сейчас не загружается. Попробуй ещё раз через минуту.', no_map: 'В этом браузере карту показать не получится — список зарядок ниже.',
      ok: 'Подтверждённые', all: 'Все', fast: 'Быстрые (DC ≥ 50 кВт)', free_c: 'Бесплатные', filters: 'Фильтры',
      count_all: 'Зарядок: {n}', count: 'Показано {n} из {all}', in_view: 'В этой части карты: {n}', all_serbia: 'Вся Сербия',
      sorted_near: 'сначала ближайшие', more: 'Показать ещё ({n})', none: 'Нет зарядок для этого выбора.', no_location: 'Местоположение недоступно.',
      l_dc: 'Быстрая DC', l_ac: 'AC', l_off: 'Не работает или только Tesla', l_nep: 'Не подтверждено', list_l: 'Список зарядок',
      fs_on: 'Карта на весь экран', fs_off: 'Закрыть карту на весь экран', zin: 'Приблизить', zout: 'Отдалить',
      coop_w: 'Чтобы изменить масштаб, зажми Ctrl и прокрути', coop_m: 'Чтобы изменить масштаб, зажми ⌘ и прокрути', coop_t: 'Двигай карту двумя пальцами',
      close: 'Закрыть', price: 'Цена', conn: 'Разъёмы', where: 'Где именно', access: 'Доступ', customers: 'Только для гостей или покупателей',
      navigate: 'Маршрут', nav_in: 'Открыть в:', share: 'Поделиться', copied: 'Ссылка скопирована', copy: 'Скопировать', copied_ll: 'Скопировано',
      report: 'Сообщить об ошибке', site: 'Сайт сети', net_known: 'Сеть', operator: 'Оператор', net_unknown: 'Сеть неизвестна', data: 'Данные', map_w: 'Карта',
      v_ok: 'Подтверждено', v_nep: 'Не подтверждено', v_prob_t: 'Сообщают о поломке', v_checked: 'Проверено {d}',
      v_cg: 'в списке локаций сети Charge&GO', v_rm: 'на роуминговой карте Charge&GO', v_te: 'в официальном списке Tesla',
      v_ps: 'в списке JP «Putevi Srbije»', v_g: 'свежие оценки водителей на Google Картах', v_own: 'на сайте владельца локации',
      v_sp: 'в приложении сети Emobility Spectra', v_ye: 'в приложении сети Yesla', v_bp: 'на сайте оператора гаража Best in Parking',
      src_sp: 'приложение Emobility Spectra', src_ye: 'приложение Yesla', src_own: 'сайт владельца',
      v_none: 'Эта зарядка есть только в открытых базах: её нет ни в списках сетей, ни на Google Картах. Возможно, её уже нет или она не публичная. Проверь перед поездкой.',
      v_tim: 'Зарядка из рабочего списка команды. Её пока не подтвердили ни список сети, ни сайт владельца места, ни отзыв водителя. Проверь перед поездкой.', v_tim_d: 'В списке команды с {d}',
      v_to: 'на странице туристической организации', v_mr: 'на странице зарядной сети', v_op: 'на странице общины', v_vs: 'в новости местного СМИ', src_tim: 'дополнение команды BlokVolt', q_tim: 'Точка из дополнения команды и может отклоняться на несколько десятков метров.',
      v_old: 'Эта зарядка есть в открытых базах и на Google Картах, но без свежих подтверждений: ни одной оценки водителей за последний год. Проверь перед поездкой.',
      v_prob: 'Водители в недавних отзывах пишут, что зарядка не работает. Проверь перед поездкой.',
      v_test: 'По списку сети зарядка в тестовом режиме и открыта ещё не для всех. Проверь в приложении перед поездкой.',
      status: 'Состояние зарядки', st_ok: 'работает', st_off: 'не работает', st_kw60: 'до 60 кВт', st_dc_only: 'только разъём DC', st_toll: 'до открытия пункта оплаты',
      st_src: 'По списку JP «Putevi Srbije» от {d}',
      per_min: 'RSD/мин', per_kwh: 'RSD/кВт·ч', free: 'Бесплатно', off: 'Не работает', tesla_only: 'Только Tesla',
      p_unknown: 'Цена неизвестна. Проверь в приложении сети.', p_free: 'Бесплатно', p_exact: 'Цена на этой зарядке',
      p_tier: 'Цена сети для {c}', p_receipt: 'Чек: {l}, {k} RSD за кВт·ч', p_range: 'Между ценами для {a} и {b}',
      p_seen: 'Записанные цены этой сети:', p_old: 'Цене больше года. Проверь её в приложении сети.',
      p_list: 'Прайс-лист сети, {d}', p_est: '≈ {k} RSD за кВт·ч, если машина заряжается на {w} кВт', p_by_receipt: 'По чекам с этой зарядки ({d})',
      idle: 'Плата за простой после зарядки: {x}', p_tesla_only: 'Только для автомобилей Tesla', p_venue: 'Цена по данным: {s}', p_tesla_fee: '{t} — {s}.',
      home_t: 'Дома ночью: ≈ {k} RSD за кВт·ч', home_s: 'со всеми сборами, как в калькуляторе на сайте', home_a: 'Посмотреть комплекты',
      promo_t: 'Дешевле всего — дома', promo_s: 'Ночью ≈ {k} RSD за кВт·ч, со всеми сборами. Зарядка в гараже твоего дома, монтаж за один день.',
      promo_a: 'Проверь свой гараж', near_t: 'рядом: {t}', charger: 'Зарядка', schuko: 'Шуко', other: 'Другое',
      addr_none: 'Адрес неизвестен — используй координаты.', q_net: 'Точка — из списка сети.', q_osm: 'Точка — из OpenStreetMap.',
      q_ocm: 'Точка взята из Open Charge Map и может отклоняться на несколько десятков метров.', q_site: 'Примерная точка: парковка или здание, а не сама зарядка.', q_ulica: 'Приблизительная точка на улице: точный вход неизвестен, сверьтесь с адресом.',
      q_field: 'Точка проверена на месте.', mail_s: 'Ошибка на карте: {id}', mail_b: 'Что не так:', src_rm: 'роуминг Charge&GO',
      map_l: 'Карта публичных зарядок', updated: 'проверено {d}', base: 'база: {b}',
      nr_btn: 'Ближайшая зарядка', nr_title: 'Ближайшие зарядки', nr_sub: 'Подтверждённые и работающие · расстояние по прямой',
      nr_sub_all: 'Включая неподтверждённые · расстояние по прямой', nr_fast: 'Только быстрые (DC)', nr_nav_to: 'Маршрут до {t}, {d}',
      nr_opens: 'Откроется в: {a}', nr_change: 'Изменить', nr_nep: 'Показать и неподтверждённые', nr_unfilter: 'Убрать фильтр',
      nr_wait: 'Определяю, где ты…', nr_denied: 'У браузера нет доступа к геолокации. Разреши его для этого сайта в настройках браузера и попробуй ещё раз.',
      nr_unavail: 'Местоположение сейчас недоступно. Попробуй ещё раз через минуту.', nr_retry: 'Попробовать ещё раз', nr_privacy: 'Местоположение остаётся на твоём устройстве.',
      nr_far: 'На карте — зарядки в Сербии.', nr_find: 'Найти ближайшие',
      nr_ask: 'Чтобы найти ближайшие зарядки, нужна твоя геолокация. Браузер запросит её, только когда ты нажмёшь кнопку, и сайту её не передаст.',
      car_btn_l: 'Моя машина:', car_pick: 'выбери — цена за км', car_title: 'Моя машина',
      car_intro: 'Выбери машину, и карта покажет, сколько стоит километр на каждой зарядке. Выбор действует, пока страница открыта.',
      car_make: 'Марка', car_model: 'Модель', car_cons: 'Расход (кВт·ч на 100 км)', car_cons_ph: 'напр. {x}', car_cab: 'У меня есть свой кабель Type 2',
      car_opt: 'У машины опциональное бортовое зарядное устройство на {k} кВт', car_save: 'Применить', car_clear: 'Без машины', car_none: '— выбери —',
      car_load_err: 'Список машин сейчас не загружается. Попробуй ещё раз через минуту.', car_src: 'Данные о машинах: Open EV Data, Chargeprice, P3, ADAC и производители; расход — оценка.',
      per_km: 'RSD/км', cheap: 'Дешевле всего для моей машины', sorted_cheap: 'сначала самые дешёвые для твоей машины',
      cost_t: 'Для твоей машины {car}: ≈ {x} RSD/км', cost_100: '100 км ≈ {x} RSD', cost_kw: 'машина берёт здесь ≈ {w} кВт, ≈ {k} RSD за кВт·ч',
      cost_start: 'с платой за старт {s} RSD, распределённой на половину батареи', cost_winter: 'зимой расход выше ≈ на {p} %',
      cost_alt: 'Дешевле здесь: {c} — ≈ {x} RSD/км', cost_near: 'Дешевле рядом: {t}, {d} — ≈ {x} RSD/км',
      cost_near_free: 'Бесплатно рядом: {t}, {d}.', cost_cmp: 'Бензин ≈ {b} RSD/км · дома ночью ≈ {h} RSD/км',
      cost_na: 'Для машины {car} здесь нет цены за километр.', cost_no_dc: 'Машина {car} не может заряжаться от DC-разъёма этой зарядки.',
      cost_pick: 'Выбери машину — цена за километр', home_km: 'Дома ночью: ≈ {h} RSD/км для твоей машины',
      promo_km: 'Ночью ≈ {h} RSD/км для твоей машины, со всеми сборами. Зарядка в гараже твоего дома, монтаж за один день.',
      p_station: 'Цена этой зарядки в приложении сети · {d} · {s}',
      kako_t: 'Как здесь заряжаться — {n}', kako_pay: 'Оплата:', kako_guest: 'Без регистрации:', kako_after: 'После зарядки:',
      kako_refund: 'Возврат:', kako_apps: 'Приложение:', kako_checked: 'Проверено {d}',
      hw_t: 'Как здесь заряжаться', hw_general: 'Общая инструкция', hw_more: 'Подробно и источники', hw_gen: 'Точный порядок для этого места не опубликован.', hw_gen_unk: 'Сеть этой зарядки неизвестна.', hw_tell: 'Знаешь как? Напиши нам.', hw_sites: 'Сайт:', conn_mine: 'твоя машина', conn_no: 'не подходит', hw_g_desk: 'Возьми карту на стойке информации', hw_g_tap: 'Приложи карту к зарядке', hw_g_plug: 'Подключи кабель', hw_g_rfid: 'Приложи RFID-карту к зарядке', hw_g_start: 'Дождись начала зарядки', hw_g_park: 'Встань на место для зарядки', hw_g_staff: 'Обратись к персоналу', hw_g_ask: 'Обратись на ресепшен или к персоналу', hw_g_help: 'Если не запускается — спроси персонал', hw_g_look: 'Найди на зарядке название сети и QR-код', hw_g_qr: 'QR-код ведёт в приложение или к оплате', hw_g_plugstart: 'Подключи кабель и запусти зарядку', hw_g_cable: 'У AC-зарядок часто нет кабеля — возьми свой Type 2',
      oh_open: 'сейчас открыто до {t}', oh_closed: 'сейчас закрыто, откроется в {t}', closed_now: 'сейчас закрыто',
      cab_own: 'Возьми свой кабель Type 2', src_cga: 'приложение Charge&GO',
      rt_btn_l: 'Зарядки по пути:', rt_btn_v: 'введи, куда едешь, — быстрые от 50 кВт', rt_btn_set: 'до {t} · быстрых: {n}',
      rt_title: 'Быстрые зарядки по пути', rt_lead: 'Введи, куда едешь, — карта покажет быстрые зарядки (DC от 50 кВт) вдоль маршрута.',
      rt_from: 'Откуда', rt_to: 'Куда', rt_me: 'Моё местоположение', rt_to_ph: 'Город или адрес', rt_go: 'Показать зарядки', rt_wait: 'Рассчитываю маршрут…',
      rt_h: '{h} ч {m} мин', rt_m: '{m} мин', rt_map: 'Показать маршрут на карте',
      rt_sub: 'Подтверждённые быстрые зарядки не дальше {r} км от дороги, по порядку от старта.', rt_sub_all: 'Включая неподтверждённые · быстрые зарядки не дальше {r} км от дороги, по порядку от старта.',
      rt_car: 'Только те, где может заряжаться твоя машина {car}.', rt_r: 'до {r} км', rt_r_l: 'Расстояние от дороги',
      rt_at: '{km} км от старта', rt_off: '{d} от дороги', rt_on: 'у дороги',
      rt_none: 'На этом маршруте нет быстрых зарядок ближе {r} км от дороги.', rt_nep: 'Показать и неподтверждённые ({n})',
      rt_gap: 'Самый длинный участок без быстрой зарядки: {x}. Зарядись до него.', rt_area: 'На карте — зарядки в Сербии; за её пределами зарядки не показываются.',
      rt_dest: 'Маршрут до пункта назначения', rt_need: 'Введи, куда едешь.', rt_nf: 'Место «{q}» не найдено. Попробуй только название города.',
      rt_denied: 'У браузера нет доступа к геолокации. Введи, откуда едешь, или разреши геолокацию в настройках браузера.',
      rt_unavail: 'Местоположение сейчас недоступно. Введи, откуда едешь.', rt_noroute: 'Маршрут между этими местами не найден.',
      rt_same: 'Старт и пункт назначения в одном месте.', rt_err: 'Маршрут сейчас не удаётся рассчитать. Попробуй ещё раз через минуту.',
      rt_privacy: 'Введённые места и точку, выбранную долгим нажатием, браузер отправляет в сервис Photon (Komoot), а точки маршрута — в OSRM (FOSSGIS), только для поиска и маршрута. Evolako их не получает и не хранит.',
      rt_attr: 'Маршрут и адреса: © OpenStreetMap, OSRM · FOSSGIS, Photon', rt_fix: 'Исправить карту',
      rt_tip: 'Пункт назначения можно выбрать и на карте: нажми на название места или долго удерживай любую точку (на компьютере — правый клик).',
      rt_pop_go: 'Зарядки по пути сюда', rt_pop_go_l: 'Зарядки по пути до пункта {t}', rt_pop_from: 'Старт отсюда',
      rt_pop_wait: 'Ищу название места…', rt_pt: 'Выбранная точка'
    }
  };
  // notes that come with the price data (Serbian), translated once from the same source; newer ones stay Serbian
  var TX = window.EVM_TX || { en: {}, ru: {} };

  function lang() { var l = (d.documentElement.lang || 'sr').slice(0, 2); return S[l] ? l : 'sr'; }
  function T(k) { var l = lang(); return (S[l][k] != null ? S[l][k] : S.sr[k]) || ''; }
  // units inside data labels („101,67 RSD/min“, „DC 110–120 kW“) follow the page language, as the rest of the card
  function unit(s) { return lang() === 'ru' && s ? String(s).replace(/\bkWh\b/g, 'кВт·ч').replace(/\bkW\b/g, 'кВт').replace(/\bmin\b/g, 'мин') : s; }
  function tr(s) { if (!s) return s; var l = lang(); return (l !== 'sr' && TX[l] && TX[l][s]) || unit(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fold(s) { return (s || '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  var CYR = { 'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'ѓ': 'g', 'ђ': 'd', 'е': 'e', 'ж': 'z', 'з': 'z', 'ѕ': 'dz', 'и': 'i', 'ј': 'j', 'к': 'k', 'ќ': 'k',
    'л': 'l', 'љ': 'lj', 'м': 'm', 'н': 'n', 'њ': 'nj', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'ћ': 'c', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c', 'ч': 'c',
    'џ': 'dz', 'ш': 's', 'й': 'j', 'ы': 'y', 'э': 'e', 'ю': 'ju', 'я': 'ja', 'ё': 'e', 'щ': 's', 'ь': '', 'ъ': '' };
  // search folds Serbian Latin, Cyrillic and plain ASCII to the same key: „Niš“, „Ниш“ and „nis“ find the same chargers
  function sfold(s) {
    return fold(String(s || '').toLowerCase().replace(/[Ѐ-ӿ]/g, function (c) { return c in CYR ? CYR[c] : c; }))
      .replace(/([szc])h/g, '$1').replace(/([gk])j/g, '$1').replace(/dj/g, 'd');
  }
  // Serbian number format on every language, as the rest of the site: 59.000 · 0,35
  function fmt(n, dg) {
    dg = dg || 0;
    var x = Number(n), p = Math.abs(x).toFixed(dg).split('.');
    return (x < 0 && +p.join('.') > 0 ? '−' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + p[1] : '');
  }
  function fill(s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function kWu() { return lang() === 'ru' ? 'кВт' : 'kW'; }
  function kmU(m) { return lang() === 'ru' ? (m ? 'м' : 'км') : (m ? 'm' : 'km'); }
  function mobile() { return window.innerWidth <= MOB; }

  function svg(p) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; }
  var IC = {
    x: svg('<path d="M6 6l12 12M18 6 6 18"/>'), nav: svg('<path d="M3.5 11 20.5 3.5 13 20.5l-2-7.5-7.5-2Z"/>'),
    ext: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    flag: svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'), ok: svg('<path d="M20 6 9 17l-5-5"/>'),
    warn: svg('<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17.5v.01"/>'),
    share: svg('<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>'),
    copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
    clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    pin: svg('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>'),
    info: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>'),
    home: svg('<path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v9h11v-9"/><path d="M12.8 12.5 11 15.5h2l-1.8 3"/>'),
    loc: svg('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/><circle cx="12" cy="12" r="7"/>'),
    search: svg('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
    bolt: svg('<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6l1-8Z"/>'),
    full: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
    unfull: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
    car: svg('<path d="M5 16.5h14M6.5 16.5V19M17.5 16.5V19M4.5 16.5v-4l2-5.2A1.5 1.5 0 0 1 7.9 6.3h8.2a1.5 1.5 0 0 1 1.4 1l2 5.2v4"/><path d="M4.5 12.5h15"/><circle cx="8" cy="14.3" r=".6"/><circle cx="16" cy="14.3" r=".6"/>'),
    cable: svg('<path d="M7 3v4M11 3v4M5.5 7h7v3a3.5 3.5 0 0 1-7 0V7Z"/><path d="M9 13.5V16a4 4 0 0 0 4 4h1a4 4 0 0 0 4-4V8"/>'),
    park: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M10 16V8h3a2.5 2.5 0 0 1 0 5h-3"/>'),
    road: svg('<path d="M6 21 9 3M18 21 15 3M12 5v2.5M12 11v2.5M12 17v2.5"/>'),
    coins: svg('<ellipse cx="12" cy="6.5" rx="6.5" ry="2.5"/><path d="M5.5 6.5v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-5M5.5 11.5v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-5"/>')
  };
  var CONN = { ccs2: 'CCS2', ccs1: 'CCS1', chademo: 'CHAdeMO', type2: 'Type 2', type1: 'Type 1', tesla: 'Tesla', gbt: 'GB/T', cee: 'CEE' };
  // the face of each plug and the icons of „Kako se puni ovde“: the same drawings as static/assets/map.js (PLUG, HI) — change both
  function dot(x, y, r) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="currentColor" stroke="none"/>'; }
  var PLUG = {
    type2: svg('<path d="M6.52 6h10.96A8.5 8.5 0 1 1 6.52 6Z"/>' + dot(9.6, 8.7, .95) + dot(14.4, 8.7, .95) + dot(7.9, 12.3, 1.25) + dot(12, 12.3, 1.25) + dot(16.1, 12.3, 1.25) + dot(9.9, 16.2, 1.25) + dot(14.1, 16.2, 1.25)),
    ccs2: svg('<path d="M8.95 3.2h6.1a6.2 6.2 0 1 1-6.1 0Z"/><rect x="5.6" y="16.4" width="12.8" height="5.4" rx="2.7"/>' + dot(10.4, 5.5, .7) + dot(13.6, 5.5, .7) + dot(8.7, 8.7, .95) + dot(12, 8.7, .95) + dot(15.3, 8.7, .95) + dot(10.4, 11.9, .95) + dot(13.6, 11.9, .95) + dot(9, 19.1, 1.3) + dot(15, 19.1, 1.3)),
    chademo: svg('<circle cx="12" cy="12.5" r="8.5"/><path d="M10.6 4.1v-1.4h2.8v1.4"/><circle cx="8.4" cy="12.7" r="2.1"/><circle cx="15.6" cy="12.7" r="2.1"/>' + dot(12, 8.3, .9) + dot(12, 17, .9)),
    type1: svg('<circle cx="12" cy="12" r="8.5"/>' + dot(8.7, 10.2, 1.45) + dot(15.3, 10.2, 1.45) + dot(12, 16.2, 1.45) + dot(8.9, 14.7, .8) + dot(15.1, 14.7, .8)),
    tesla: svg('<path d="M12 3.5c4.4 0 7.5 3 7.5 7.3 0 5-3.6 9.7-7.5 9.7s-7.5-4.7-7.5-9.7C4.5 6.5 7.6 3.5 12 3.5Z"/>' + dot(9.2, 10.8, 1.6) + dot(14.8, 10.8, 1.6) + dot(12, 15.7, 1.2) + dot(10.6, 6.9, .7) + dot(13.4, 6.9, .7)),
    gbt: svg('<circle cx="12" cy="12" r="8.5"/>' + dot(9.6, 8.4, .95) + dot(14.4, 8.4, .95) + dot(7.8, 12, 1.25) + dot(12, 12, 1.25) + dot(16.2, 12, 1.25) + dot(9.9, 15.9, 1.25) + dot(14.1, 15.9, 1.25)),
    schuko: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v2.3M12 18.2v2.3"/>' + dot(8.6, 12, 1.35) + dot(15.4, 12, 1.35)),
    cee: svg('<circle cx="12" cy="12.5" r="8.5"/><path d="M10.8 4.1V2.8h2.4v1.3"/>' + dot(12, 8, 1) + dot(7.6, 11.4, 1) + dot(16.4, 11.4, 1) + dot(9.2, 16.6, 1) + dot(14.8, 16.6, 1) + dot(12, 12.6, 1.2))
  };
  PLUG.ccs1 = PLUG.ccs2;
  var HI = {
    app: svg('<rect x="7" y="2.8" width="10" height="18.4" rx="2.4"/><path d="M11 17.6h2"/>'),
    qr: svg('<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM20 14v1.5M14 20v-1"/>'),
    plug: svg('<path d="M9 2.8v4M15 2.8v4M6.8 6.8h10.4v3.7a5.2 5.2 0 0 1-10.4 0V6.8Z"/><path d="M12 15.7v5.5"/>'),
    stop: svg('<circle cx="12" cy="12" r="8.5"/><rect x="9.2" y="9.2" width="5.6" height="5.6" rx="1"/>'),
    play: svg('<circle cx="12" cy="12" r="8.5"/><path d="M10.4 8.7v6.6l5.2-3.3-5.2-3.3Z"/>'),
    card: svg('<rect x="3" y="5.5" width="18" height="13" rx="2.2"/><path d="M3 9.8h18M6.8 14.6h3.6"/>'),
    receipt: svg('<path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21V3Z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>'),
    noacc: svg('<circle cx="10" cy="8" r="3.6"/><path d="M3.5 20a6.5 6.5 0 0 1 10.6-5"/><path d="m16.3 15.3 4.2 4.2M20.5 15.3l-4.2 4.2"/>'),
    user: svg('<circle cx="12" cy="8" r="3.8"/><path d="M5 20.5a7 7 0 0 1 14 0"/>'),
    timer: svg('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.6v3.9l2.6 1.6M9.6 2.8h4.8"/>'),
    free: svg('<path d="M3.5 12.4V4.5h7.9l9.1 9.1-7.9 7.9-9.1-9.1Z"/><circle cx="7.9" cy="8.9" r="1.3"/>'),
    ok: svg('<circle cx="12" cy="12" r="8.5"/><path d="m8.3 12.3 2.5 2.5 5-5.2"/>'),
    eye: svg('<path d="M2.5 12s3.5-6.3 9.5-6.3 9.5 6.3 9.5 6.3-3.5 6.3-9.5 6.3S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>'),
    desk: svg('<path d="M3.5 19.5h17M5.5 16.5a6.5 6.5 0 0 1 13 0Z"/><path d="M12 10V8.2M10.6 8.2h2.8"/>'),
    rfid: svg('<rect x="3" y="7" width="11" height="10" rx="1.8"/><path d="M17.3 9a4.4 4.4 0 0 1 0 6M19.8 6.8a7.6 7.6 0 0 1 0 10.4"/>'),
    car: svg('<path d="M5 16.5h14M6.5 16.5V19M17.5 16.5V19M4.5 16.5v-4l2-5.2A1.5 1.5 0 0 1 7.9 6.3h8.2a1.5 1.5 0 0 1 1.4 1l2 5.2v4"/><path d="M4.5 12.5h15"/>'),
    list: svg('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),
    cable: svg('<path d="M7 3v4M11 3v4M5.5 7h7v3a3.5 3.5 0 0 1-7 0V7Z"/><path d="M9 13.5V16a4 4 0 0 0 4 4h1a4 4 0 0 0 4-4V8"/>'),
    park: IC.park, info: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>'),
    ext: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>')
  };
  // directions: Google Maps first everywhere (owner, 25.10.2026), Apple Maps second on Apple devices (dir_action=navigate: turn-by-turn at once in the Maps app on
  // a phone), Waze always; coordinates only, no API key. The app the visitor opens a route in comes first for the rest of the visit
  // (kept in memory only: the privacy policy of evolako.rs names no other browser storage)
  var IS_APPLE = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
  var NAV_NAME = { google: 'Google Maps', apple: 'Apple Maps', waze: 'Waze' }, NAV_PREF = '';
  function navApps() { return IS_APPLE ? ['google', 'apple', 'waze'] : ['google', 'waze']; }
  function navPref() { return navApps().indexOf(NAV_PREF) >= 0 ? NAV_PREF : navApps()[0]; }
  function navUrl(a, s) {
    var ll = s.lat + ',' + s.lon;
    if (a === 'apple') return 'https://maps.apple.com/?daddr=' + ll + '&dirflg=d';
    if (a === 'waze') return 'https://waze.com/ul?ll=' + ll + '&navigate=yes&utm_source=evolako';
    return 'https://www.google.com/maps/dir/?api=1&destination=' + ll + '&travelmode=driving&dir_action=navigate';
  }
  function navLinks(s) {
    var p = navPref();
    return [p].concat(navApps().filter(function (a) { return a !== p; })).map(function (a) { return [NAV_NAME[a], navUrl(a, s), a]; });
  }
  var MONTHS_SR = ['januar', 'februar', 'mart', 'april', 'maj', 'jun', 'jul', 'avgust', 'septembar', 'oktobar', 'novembar', 'decembar'];
  function ageDays(ds) {
    if (!ds) return Infinity;
    var t = 0, re = /(?:(\d{1,2})\.(\d{1,2})\.|([a-zčćšžđ]+)\s+)?(\d{4})/gi, m;
    while ((m = re.exec(ds))) {
      var y = +m[4], mi = m[2] ? +m[2] - 1 : m[3] ? MONTHS_SR.indexOf(m[3].toLowerCase()) : -1;
      var dt = m[1] ? new Date(y, mi, +m[1]) : mi >= 0 ? new Date(y, mi + 1, 0) : new Date(y, 11, 31);
      t = Math.max(t, dt.getTime());
    }
    return t > 0 ? (Date.now() - t) / 86400000 : Infinity;
  }
  function stale(ds) { var a = ageDays(ds); return a !== Infinity && a > 365; }
  var MONTHS = { en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    ru: ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'] };
  // dates in the data are Serbian („septembar 2026“, „22.09.2026“): month names follow the page language
  function dt(ds) {
    var l = lang(), s = String(ds || '').replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3.$2.$1');
    if (!s || !MONTHS[l]) return s;
    return s.replace(/\b(januar|februar|mart|april|maj|jun|jul|avgust|septembar|oktobar|novembar|decembar)\b/gi, function (m) { return MONTHS[l][MONTHS_SR.indexOf(m.toLowerCase())]; });
  }

  // ---------- data ----------
  var ST = [], BYID = {}, NETS = {}, CHECKED = '', map = null, mlReady = false, dataReady = false, dataErr = false, me = null, sel = null, userMove = false;
  // „Najbliži punjač“: the last search (point, rows) and whether its panel is open; cardNear — the open card came from that panel
  var NEAR = null, nearOpen = false, cardNear = false;
  var state = { q: '', f: 'all', ok: false, cheap: false, bounds: null, lim: 20 };
  function teslaOnly(s) { return !!(s.ax && s.ax.who === 'tesla'); }
  // a Tesla chosen in „Moj auto“ may use the Superchargers (on blokvolt.rs: „Imam Teslu“)
  function teslaCar() { var c = carSpec(); return !!(c && c.mk === 'Tesla'); }
  function isFree(s) {
    var f = s.fee && s.fee.free;
    if (f) return f === 'all' || f === 'limited' || (f === 'tesla' && teslaCar());
    var n = NETS[s.net];
    if (!n || !n.free) return false;
    if (!n.free_where) return true;
    var hay = fold([s.n, s.a, s.t].join(' '));
    return n.free_where.some(function (w) { return hay.indexOf(w) >= 0; });
  }
  function ver(s) { return (s.v && s.v.s) || 'nep'; }
  function isOff(s) { return (!!s.ps && !s.ps.l.some(function (l) { return l[2] === 1; })) || ver(s) === 'prob'; }
  // the pin colour, as in the Evolako app: DC dark, AC blue, grey when it does not work or is only for Tesla
  function kind(s) {
    if (isOff(s)) return 'off';
    if (teslaOnly(s) && !teslaCar()) return 'tesla';
    return (s.dc || 0) > 0 ? 'dc' : 'ac';
  }
  function netOf(s) { return NETS[s.net] || null; }
  function netName(s) { var n = netOf(s); return n ? n.name : (s.opn || ''); }
  function cleanName(n) { return (n || '').replace(/^charge\s*&\s*go\s*[-–:,]?\s*/i, '').replace(/^BS\s+(?=gazprom|nis|evoil)/i, '').trim(); }
  function title(s) { return cleanName(s.n) || netName(s) || (s.a ? s.a.split(',')[0] : T('charger')); }
  function hayOf(s) { return fold([s.n, s.a].concat(s.al || []).join(' ')); }
  function place(s) {
    var near = s.t ? fill(T('near_t'), { t: s.t }) : '';
    if (!s.n && !netName(s) && s.a) return s.a.split(',').slice(1).join(',').trim() || near;
    return s.a || near;
  }
  function power(s) { return s.dc || s.ac || 0; }
  // what a typical car really takes from a DC charger of a given power (kW); AC — the car's 11 kW on-board charger
  var REAL_KW = [[30, 30], [50, 45], [60, 50], [115, 90], [165, 100], [240, 130]];
  function realKw(P, cur) {
    if (!P) return null;
    if (cur !== 'dc') return Math.min(P, 11);
    if (P <= 30) return P;
    for (var i = 1; i < REAL_KW.length; i++) {
      var a = REAL_KW[i - 1], b = REAL_KW[i];
      if (P <= b[0]) return a[1] + (b[1] - a[1]) * (P - a[0]) / (b[0] - a[0]);
    }
    return 130;
  }
  function perKwh(v, s) { var k = realKw(power(s), s.dc ? 'dc' : 'ac'); return v && k ? v * 60 / k : null; }
  function kwhSpan(list, dash) {
    var v = list.map(function (t) { return t.v; }).filter(function (x) { return x != null; });
    if (!v.length) return '?';
    var lo = Math.min.apply(null, v), hi = Math.max.apply(null, v);
    return lo === hi ? fmt(lo, 2) : fmt(lo, 2) + dash + fmt(hi, 2);
  }
  function freshReceipts(p, dash) {
    var rc = (p.receipt || []).filter(function (r) { return ageDays(r.date) <= 90; });
    if (!rc.length) return '';
    var ks = rc.map(function (r) { return r.kwh; }), lo = Math.min.apply(null, ks), hi = Math.max.apply(null, ks);
    return lo === hi ? fmt(lo) : fmt(lo) + (dash || '–') + fmt(hi);
  }
  // one price line: v = RSD/min, k = RSD/kWh, h = RSD/hour, st = start or connection fee, ut + pm = Spectra "units" + RSD/min
  function stationLines(s) {
    var P = s.pr, unitT = P.u === 'kwh' ? T('per_kwh') : T('per_min');
    return P.l.map(function (l) {
      return { cur: l[0], kw: l[1], n: l[3], v: P.u === 'min' ? l[2] : null, k: P.u === 'kwh' ? l[2] : null, st: P.st || 0,
        label: fmt(l[2], 2) + ' ' + unitT, date: P.d, src: P.src, charger: String(l[0]).toUpperCase() + ' ' + fmt(l[1], l[1] % 1 ? 1 : 0) + ' ' + kWu() };
    });
  }
  // the price as blokvolt.rs/mapa shows it (the same data): the network's app per connector (s.pr), a price recorded at this
  // place, the network's tariff for the power, a range between two tariffs, or the prices seen in the network
  function price(s) {
    var fee = s.fee;
    if (fee && fee.free) {
      var lbl = { label: tr(fee.t), src: tr(fee.src), note: tr(fee.note) };
      if (isFree(s)) return Object.assign({ kind: 'free', date: '' }, lbl);
      if (fee.free === 'tesla') return Object.assign({ kind: 'tesla' }, lbl);
    }
    if (fee && fee.paid && fee.t) return { kind: 'venue', label: tr(fee.t), src: tr(fee.src), note: tr(fee.note) };
    var n = netOf(s);
    if (!n) return { kind: 'none', text: T('p_unknown') };
    if (n.via && NETS[n.via]) n = NETS[n.via];
    if (n.free && isFree(s)) return { kind: 'free', note: tr(n.free_note) || '', date: n.date || '' };
    var hay = hayOf(s);
    var receipt = (n.receipts || []).filter(function (r) { return (r.where || []).some(function (w) { return hay.indexOf(w) >= 0; }); });
    if (s.pr && s.pr.l && s.pr.l.length) { var ls = stationLines(s); return { kind: 'station', t: ls[0], lines: ls, receipt: receipt, note: tr(n.note) }; }
    if (n.free && !(n.tiers || []).length && !(n.places || []).length) return { kind: 'none', text: tr(n.note) || T('p_unknown') };
    var cur = s.dc ? 'dc' : 'ac', P = power(s);
    var fits = function (t) { return t.cur === cur && (t.lo == null || (P >= t.lo - 5 && P <= t.hi + 5)); };
    // 'guard' copies in cene.json keep older map code right; this one never takes a price of the other current
    var all = (n.tiers || []).concat(n.places || []).filter(function (t) { return !t.guard; });
    var exact = all.filter(function (t) { return (t.where || []).some(function (w) { return hay.indexOf(w) >= 0; }); });
    var ex = exact.filter(fits)[0] || (exact.length === 1 && exact[0].cur === cur ? exact[0] : null);
    if (ex) return { kind: 'exact', t: ex, receipt: receipt, note: tr(n.note) };
    if (n.kwh) {
      var fit = (n.tiers || []).filter(function (t) { return t.cur === cur && fits(t); });
      return fit.length ? { kind: 'kwh', list: fit, note: tr(n.note) } : { kind: 'none', text: tr(n.note) || T('p_unknown') };
    }
    var tiers = (n.tiers || []).filter(function (t) { return t.cur === cur; });
    var t1 = tiers.filter(fits)[0];
    if (t1) return { kind: 'tier', t: t1, receipt: receipt, note: tr(n.note) };
    if (cur === 'dc' && tiers.length && P && tiers.every(function (x) { return x.v != null; })) {
      var lower = tiers.filter(function (x) { return x.hi <= P; }).pop(), upper = tiers.filter(function (x) { return x.lo >= P; })[0];
      if (lower && upper) return { kind: 'range', lo: lower, hi: upper, note: tr(n.note) };
    }
    var same = all.filter(function (x) { return x.cur === cur; });
    if (same.length) return { kind: 'seen', list: same, note: tr(n.note) };
    return { kind: 'none', text: tr(n.note) || T('p_unknown') };
  }

  // ---------- cost per kWh and per km („Moj auto“) — the same engine as blokvolt.rs/mapa ----------
  // What a car really takes: AC — the car's on-board charger, the post's phases and current (22 kW = 3 × 32 A, 11 kW = 3 × 16 A,
  // 7,4 kW = 1 × 32 A); DC — the car's 10–80 % average, at most 88 % of the station's power. Without a car: a typical car
  // (REAL_KW, AC 11 kW). Losses from the charger to the battery: DC 4 %, AC 8–16 % by power (ADAC 08/2026). A start fee is
  // spread over half the battery (25 kWh without a car). Winter: the car's winter factor in December–February, half in
  // November and March. The car is chosen for this visit only: evolako.rs keeps nothing in the browser but the language.
  var CAR = null, CARS = null, CARS_P = null, COSTV = 0, CARS_URL = '', FUEL = null;
  var ETA_DC = 0.96;
  function etaAc(kw) { return kw >= 10 ? 0.92 : kw >= 6 ? 0.9 : kw >= 3.3 ? 0.88 : 0.84; }
  function acPost(kw) { return kw >= 21 ? [3, 32] : kw >= 10.5 ? [3, 16] : kw >= 7 ? [1, 32] : [1, 16]; }
  function winterShare() { var m = new Date().getMonth(); return m === 11 || m <= 1 ? 1 : m === 10 || m === 2 ? 0.5 : 0; }
  function loadCars() {
    if (CARS) return Promise.resolve(CARS);
    if (!CARS_P) {
      CARS_P = (CARS_URL ? fetch(FEED + CARS_URL).then(function (r) { if (!r.ok) throw new Error('cars'); return r.json(); }) : Promise.reject(new Error('cars')))
        .then(function (j) { CARS = j.cars || []; return CARS; }, function () { CARS_P = null; return null; });
    }
    return CARS_P;
  }
  function carSpec() {
    if (!CAR || !CARS) return null;
    var c = null;
    for (var i = 0; i < CARS.length; i++) if (CARS[i].id === CAR.id) { c = CARS[i]; break; }
    if (!c) return null;
    var o = CAR.opt && c.opt ? c.opt : c;
    return Object.assign({}, c, { ac: o.ac, ph: o.ph, a: o.a, cons: CAR.cons && CAR.cons >= 8 && CAR.cons <= 40 ? CAR.cons : c.cons, cab: CAR.cab });
  }
  function carName(c) { return c ? c.mk + ' ' + c.md.replace(/\s*\(.*?\)\s*/g, ' ').trim() : ''; }
  function carKw(car, cur, kw) {
    if (!kw) return null;
    if (cur === 'dc') return Math.min(car.dc, 0.88 * kw);
    var pa = acPost(kw);
    return Math.min(car.ac, kw, 0.23 * Math.min(pa[1], car.a) * Math.min(pa[0], car.ph));
  }
  // one tariff at one connector → {kw: what the car takes, kwh: RSD per kWh from the charger, km: RSD per km (with a car)}
  function lineCost(t, cur, kw) {
    var car = carSpec();
    var P = car ? carKw(car, cur, kw) : realKw(kw, cur);
    if (!P || t.ut || (t.v == null && t.k == null && t.h == null)) return null;   // Spectra "units" are not kWh
    var eta = cur === 'dc' ? ETA_DC : etaAc(P);
    var sess = car ? car.kwh * 0.5 / eta : 25;
    var kwh = (t.k || 0) + (t.v ? t.v * 60 / P : 0) + (t.h ? t.h / P : 0) + (t.pm ? t.pm * 60 / P : 0) + (t.st ? t.st / sess : 0);
    var cons = car ? car.cons * (1 + (car.wf - 1) * winterShare()) : null;
    return { kw: P, kwh: kwh, km: car ? kwh * cons / 100 / eta : null, eta: eta };
  }
  // a CHAdeMO car needs a CHAdeMO plug for DC, a CCS car a CCS one (Tesla stalls: Teslas only)
  function dcUsable(s, car) {
    if (!car || !s.c.length) return true;
    if (car.pl === 'chademo') return s.c.some(function (c) { return c[0] === 'chademo'; });
    return s.c.some(function (c) { return c[1] === 'dc' && c[0] !== 'chademo' && (c[0] !== 'tesla' || car.mk === 'Tesla'); });
  }
  function acUsable(s) { return !s.c.length || s.c.some(function (c) { return c[1] !== 'dc'; }) || (!s.dc && s.ac); }
  function costLines(s, p) {
    var car = carSpec(), ls = [];
    if (p.kind === 'station') ls = p.lines.map(function (t) { return { t: t, cur: t.cur, kw: t.kw }; });
    else if (p.kind === 'exact' || p.kind === 'tier') {
      ls = [{ t: p.t, cur: s.dc ? 'dc' : 'ac', kw: power(s) }];
      var n = netOf(s);
      if (s.dc && s.ac && n && p.kind === 'tier') {
        var at = (n.tiers || []).filter(function (x) { return x.cur === 'ac' && (x.lo == null || (s.ac >= x.lo - 5 && s.ac <= x.hi + 5)); })[0];
        if (at) ls.push({ t: at, cur: 'ac', kw: s.ac });
      }
    } else return [];
    return ls.filter(function (l) { return !car || (l.cur === 'dc' ? dcUsable(s, car) : acUsable(s)); })
      .map(function (l) { l.c = lineCost(l.t, l.cur, l.kw); return l; }).filter(function (l) { return l.c; });
  }
  // the line a driver most likely uses (the most powerful one the car can use) and a cheaper one at the same station
  function costOf(s) {
    if (s._cv === COSTV) return s._co;
    var out = null;
    if (!isOff(s)) {
      var p = price(s);
      var ls = p.kind === 'free' || p.kind === 'tesla' ? [] : costLines(s, p);
      if (ls.length) {
        var main = ls.slice().sort(function (a, b) { return b.c.kw - a.c.kw; })[0];
        var cheap = ls.slice().sort(function (a, b) { return a.c.kwh - b.c.kwh; })[0];
        out = { p: p, main: main, alt: cheap !== main && cheap.c.kwh < main.c.kwh * 0.8 ? cheap : null };
      }
    }
    s._cv = COSTV; s._co = out;
    return out;
  }
  function fmtKm(x) { return fmt(x, x < 10 ? 1 : 0); }
  function homeKm(car) { return HOME_KWH * car.cons / 100 / 0.92; }
  function fuelKm() { return FUEL && FUEL.b && FUEL.l ? FUEL.b * FUEL.l / 100 : null; }
  function priceShort(s) {
    if (isOff(s)) return { t: ver(s) === 'prob' ? T('v_prob_t') : T('off'), cls: 'off' };
    var p = price(s);
    if (p.kind === 'free') return { t: T('free'), cls: 'free' };
    if (p.kind === 'tesla') return { t: T('tesla_only'), cls: 'off' };
    if (carSpec()) { var c0 = costOf(s); if (c0 && c0.main.c.km != null) return { t: '≈ ' + fmtKm(c0.main.c.km) + ' ' + T('per_km'), cls: '' }; }
    var rc = freshReceipts(p);
    if (rc) return { t: rc + ' ' + T('per_kwh'), cls: '' };
    if (p.kind === 'station' || p.kind === 'exact' || p.kind === 'tier') {
      var co = costOf(s);
      if (co && (co.main.t.v || co.main.t.h || co.main.t.st)) return { t: '≈ ' + fmt(Math.round(co.main.c.kwh)) + ' ' + T('per_kwh'), cls: '' };
      return { t: unit(tr(p.t.label)), cls: '' };
    }
    if (p.kind === 'range') return { t: fmt(p.lo.v, 2) + '–' + fmt(p.hi.v, 2) + ' ' + T('per_min'), cls: '' };
    if (p.kind === 'kwh') return { t: kwhSpan(p.list, '–') + ' ' + T('per_kwh'), cls: '' };
    return { t: '', cls: '' };
  }
  // the label under a pin (zoom 12+): ASCII only, the map font has no other glyphs everywhere; no label when the price is unknown
  function pinPrice(s) {
    if (isOff(s)) return { t: '', c: '' };
    var p = price(s);
    if (p.kind === 'free') return { t: '0 RSD', c: 'free' };
    if (p.kind === 'tesla') return { t: '', c: '' };
    var old = function (dd) { return stale(dd) ? 'old' : ''; };
    if (carSpec()) { var c0 = costOf(s); if (c0 && c0.main.c.km != null) return { t: '~' + fmtKm(c0.main.c.km) + ' RSD/km', c: old(c0.main.t.date) }; }
    var rc = freshReceipts(p, '-');
    if (rc) return { t: rc + ' RSD/kWh', c: '' };
    if (p.kind === 'station' || p.kind === 'exact' || p.kind === 'tier') {
      var co = costOf(s);
      if (co) {
        var exact = co.main.t.k != null && !co.main.t.v && !co.main.t.h && !co.main.t.st;
        return { t: (exact ? '' : '~') + Math.round(co.main.c.kwh) + ' RSD/kWh', c: old(co.main.t.date) };
      }
    }
    if (p.kind === 'range') {
      var a = perKwh(p.lo.v, s), b = perKwh(p.hi.v, s);
      if (a && b) return { t: '~' + Math.round(Math.min(a, b)) + '-' + Math.round(Math.max(a, b)) + ' RSD/kWh', c: old(p.lo.date) };
    }
    if (p.kind === 'kwh') { var sp = kwhSpan(p.list, '-'); return sp === '?' ? { t: '', c: '' } : { t: sp + ' RSD/kWh', c: old(p.list[0].date) }; }
    return { t: '', c: '' };
  }

  // ---------- hours: „sada radi“ in Serbia's time, whatever the visitor's time zone (oh.w = open windows in minutes) ----------
  function nowMin() {
    try {
      var parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Belgrade', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
      var h = 0, mi = 0;
      parts.forEach(function (x) { if (x.type === 'hour') h = +x.value % 24; if (x.type === 'minute') mi = +x.value; });
      return h * 60 + mi;
    } catch (e) { var n = new Date(); return n.getHours() * 60 + n.getMinutes(); }
  }
  function hhmm(x) { return String(Math.floor(x / 60) % 24).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); }
  function openState(s, t) {
    var oh = s.oh;
    if (!oh) return null;
    if (oh.h24) return { open: true, h24: true };
    if (!oh.w || !oh.w.length) return null;
    var m = t == null ? nowMin() : t, i, next = null;
    for (i = 0; i < oh.w.length; i++) { var a = oh.w[i][0], b = oh.w[i][1]; if ((m >= a && m < b) || (m + 1440 >= a && m + 1440 < b)) return { open: true, until: b % 1440 }; }
    for (i = 0; i < oh.w.length; i++) { var dl = ((oh.w[i][0] - m) % 1440 + 1440) % 1440; if (!next || dl < next.d) next = { d: dl, at: oh.w[i][0] % 1440 }; }
    return { open: false, at: next ? next.at : null };
  }
  function closedNow(s) { var o = openState(s); return !!o && !o.open; }

  // ---------- filters ----------
  function matchChip(s, f) {
    if (f === 'fast' && !((s.dc || 0) >= 50)) return false;
    if (f === 'ac' && !(s.ac || s.c.some(function (c) { return c[1] !== 'dc'; }))) return false;
    if (f === 'free' && (isOff(s) || !isFree(s))) return false;
    if (f === 'chademo' && !s.c.some(function (c) { return c[0] === 'chademo'; })) return false;
    if (f.indexOf('net:') === 0 && s.net !== f.slice(4)) return false;
    return true;
  }
  function match(s) {
    if (!matchChip(s, state.f)) return false;
    if (state.ok && ver(s) !== 'ok') return false;
    if (state.q) {
      var hay = s._q || (s._q = sfold([s.n, s.a, s.t, netName(s), s.opn].concat(s.al || []).join(' ')));
      var ws = sfold(state.q).split(/\s+/).filter(Boolean);
      for (var i = 0; i < ws.length; i++) if (hay.indexOf(ws[i]) < 0) return false;
    }
    return true;
  }
  function visible() { return ST.filter(match); }
  function inView(s) { var b = state.bounds; return !b || (s.lat >= b.s && s.lat <= b.n && s.lon >= b.w && s.lon <= b.e); }
  function distKm(a, b) {
    var r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r;
    var h = Math.pow(Math.sin(dLa / 2), 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.pow(Math.sin(dLo / 2), 2);
    return 12742 * Math.asin(Math.sqrt(h));
  }

  // ---------- skeleton ----------
  function $(q) { return root.querySelector(q); }
  root.innerHTML = '<div class="evm-app">' +
    '<div class="evm-top"><div class="evm-srow"><div class="evm-search">' + IC.search +
    '<label class="evm-sr" for="evm-q"></label><input id="evm-q" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></div>' +
    '<button class="evm-me" type="button">' + IC.loc + '<span></span></button></div>' +
    '<button class="evm-car" type="button" aria-haspopup="dialog">' + IC.car + '<span class="evm-car-l"></span> <span class="evm-car-v"></span></button>' +
    '<button class="evm-car evm-rt" type="button" aria-haspopup="dialog">' + IC.road + '<span class="evm-car-l"></span> <span class="evm-car-v"></span></button>' +
    '<div class="evm-chips" role="group"></div></div>' +
    '<div class="evm-count" aria-live="polite"></div><div class="evm-list" role="region"></div>' +
    '<div class="evm-mapw"><div class="evm-mapbox"><div class="evm-map" role="region"></div>' +
    '<button class="evm-fs" type="button"></button><button class="evm-near" type="button">' + IC.nav + '<span></span></button></div>' +
    '<div class="evm-legend" aria-hidden="true"></div><div class="evm-attr"></div></div>' +
    '<div class="evm-card" hidden></div></div>';
  var $q = $('#evm-q'), $chips = $('.evm-chips'), $count = $('.evm-count'), $list = $('.evm-list'), $card = $('.evm-card'), $me = $('.evm-me'), $fs = $('.evm-fs');
  var $near = $('.evm-near'), $car = $('.evm-car');
  var CHIP_NETS = ['chargego', 'orion-emobility', 'putevi-srbije', 'tesla'];

  function count(net) { var n = 0; ST.forEach(function (s) { if (s.net === net) n++; }); return n; }
  function renderStatic() {
    $q.placeholder = T('search');
    $('label[for="evm-q"]').textContent = T('search_l');
    $me.querySelector('span').textContent = T('near');
    $me.setAttribute('aria-label', T('near'));
    $near.querySelector('span').textContent = T('nr_btn');
    $('.evm-map').setAttribute('aria-label', T('map_l'));
    $list.setAttribute('aria-label', T('list_l'));
    $chips.setAttribute('aria-label', T('filters'));
    paintFs();
    var chips = [['ok', IC.ok + esc(T('ok'))], ['all', esc(T('all'))], ['fast', IC.bolt + esc(T('fast'))], ['ac', 'AC'], ['free', esc(T('free_c'))], ['chademo', 'CHAdeMO']];
    if (carSpec()) chips.splice(2, 0, ['cheap', IC.coins + esc(T('cheap'))]);
    CHIP_NETS.forEach(function (k) { if (NETS[k] && count(k) >= 4) chips.push(['net:' + k, esc(NETS[k].name) + ' <span class="n">' + count(k) + '</span>']); });
    $chips.innerHTML = chips.map(function (c) { return '<button class="evm-chip" type="button" data-f="' + c[0] + '" aria-pressed="false">' + c[1] + '</button>'; }).join('');
    paintChips();
    paintCar();
    rtBtnPaint();
    $('.evm-legend').innerHTML = [['dc', 'l_dc'], ['ac', 'l_ac'], ['off', 'l_off'], ['nep', 'l_nep']]
      .map(function (x) { return '<span><i class="lg-' + x[0] + '"></i>' + esc(T(x[1])) + '</span>'; }).join('');
    $('.evm-attr').innerHTML = esc(T('map_w')) + ': <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> · ' +
      esc(T('data')) + ': © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, <a href="https://openchargemap.org" target="_blank" rel="noopener">Open Charge Map</a>, JP Putevi Srbije · ' +
      esc(fill(T('base'), { b: '' })) + '<a href="https://www.blokvolt.rs/mapa/" target="_blank" rel="noopener">blokvolt.rs</a>' +
      (CHECKED ? ' · ' + esc(fill(T('updated'), { d: CHECKED })) : '');
    var zi = root.querySelector('.maplibregl-ctrl-zoom-in'), zo = root.querySelector('.maplibregl-ctrl-zoom-out');
    if (zi) { zi.title = T('zin'); zi.setAttribute('aria-label', T('zin')); }
    if (zo) { zo.title = T('zout'); zo.setAttribute('aria-label', T('zout')); }
    var cm = root.querySelector('.maplibregl-desktop-message');
    if (cm) cm.textContent = T(/Mac/.test(navigator.platform) ? 'coop_m' : 'coop_w');
    var tm = root.querySelector('.maplibregl-mobile-message');
    if (tm) tm.textContent = T('coop_t');
    labelLang();
  }
  // place and street names in the page language: Serbian Latin on the Serbian page, English or Russian names where OSM has them
  var LBL = null;
  function labelLang() {
    if (!map || !map.isStyleLoaded || !LBL) return;
    var l = lang(), f = l === 'en' ? ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]
      : l === 'ru' ? ['coalesce', ['get', 'name:ru'], ['get', 'name:sr'], ['get', 'name:latin'], ['get', 'name']]
      : ['coalesce', ['get', 'name:sr-Latn'], ['get', 'name:latin'], ['get', 'name']];
    LBL.forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, 'text-field', f); });
  }
  function paintChips() {
    [].forEach.call($chips.querySelectorAll('.evm-chip'), function (c) {
      var f = c.getAttribute('data-f');
      c.setAttribute('aria-pressed', (f === 'ok' ? state.ok : f === 'cheap' ? state.cheap : f === state.f) ? 'true' : 'false');
    });
  }
  function paintFs() {
    var on = root.classList.contains('evm-full');
    $fs.innerHTML = on ? IC.unfull : IC.full;
    $fs.setAttribute('aria-label', T(on ? 'fs_off' : 'fs_on'));
    $fs.title = T(on ? 'fs_off' : 'fs_on');
  }

  // ---------- list ----------
  function promoHtml() {
    var car = carSpec();
    return '<a class="evm-promo" href="/proveri-svoju-garazu"><span class="evm-promo-ic">' + IC.home + '</span><span><b>' + esc(T('promo_t')) + '</b>' +
      '<small>' + esc(car ? fill(T('promo_km'), { h: fmt(homeKm(car), 1) }) : fill(T('promo_s'), { k: fmt(HOME_KWH) })) + '</small><em>' + esc(T('promo_a')) + ' →</em></span></a>';
  }
  function renderList() {
    if (!dataReady) return;
    var rows = visible().filter(inView), ref = me;
    if (ref) rows = rows.map(function (s) { s._d = distKm(ref, s); return s; }).sort(function (a, b) { return a._d - b._d; });
    var cheap = state.cheap && !!carSpec() && !ref;
    if (cheap) {
      var ck = function (s) { if (isOff(s)) return Infinity; if (isFree(s)) return 0; var co = costOf(s); return co && co.main.c.km != null ? co.main.c.km : Infinity; };
      rows = rows.map(function (s) { s._k = ck(s); return s; }).sort(function (a, b) { return a._k - b._k; });
    }
    var txt = state.bounds ? fill(T('in_view'), { n: rows.length }) : fill(rows.length === ST.length ? T('count_all') : T('count'), { n: rows.length, all: ST.length });
    $count.innerHTML = '<span>' + esc(txt + (ref ? ' · ' + T('sorted_near') : cheap ? ' · ' + T('sorted_cheap') : '')) + '</span>' +
      (state.bounds || ref ? '<button class="evm-lnk" type="button" data-all>' + esc(T('all_serbia')) + '</button>' : '');
    var lim = mobile() ? state.lim : Infinity, more = rows.length - lim;
    var html = rows.slice(0, lim).map(function (s) {
      var k = kind(s), ps = priceShort(s), pw = power(s), v = ver(s);
      var sub = [netName(s), place(s), closedNow(s) ? T('closed_now') : ''].filter(Boolean).join(' · ');
      var dist = ref ? '<span>' + fmt(s._d, s._d < 10 ? 1 : 0) + ' ' + kmU() + '</span>' : '';
      var q = v === 'nep' ? ' <i class="evm-q" title="' + esc(T('v_nep')) + '">?</i>' : v === 'prob' ? ' <i class="evm-q no" title="' + esc(T('v_prob_t')) + '">!</i>' : '';
      return '<button class="evm-st' + (sel === s ? ' is-on' : '') + (v === 'nep' ? ' is-nep' : '') + '" type="button" data-id="' + esc(s.id) + '">' +
        '<span class="evm-dot ' + k + '">' + (k === 'tesla' ? 'T' : pw ? Math.round(pw) : '') + '</span>' +
        '<span class="evm-nm"><b>' + esc(title(s)) + q + '</b><span>' + esc(sub) + '</span></span>' +
        '<span class="evm-pr ' + ps.cls + '">' + esc(ps.t) + dist + '</span></button>';
    }).join('');
    $list.innerHTML = promoHtml() + (html || '<p class="evm-empty">' + esc(T('none')) + '</p>') +
      (more > 0 ? '<div class="evm-more"><button class="evm-btn" type="button" data-more>' + esc(fill(T('more'), { n: more })) + '</button></div>' : '');
  }

  // ---------- card ----------
  // does this plug fit the visitor's car („Moj auto“)? 1 yes, 0 no, null = cannot tell; the same rule as map.js plugFit
  function plugFit(c, car) {
    if (!car) return null;
    var type = c[0], cur = c[1];
    if (cur === 'dc') {
      if (!car.dc) return 0;
      if (type === 'chademo') return car.pl === 'chademo' ? 1 : 0;
      if (type === 'ccs2') return car.pl === 'ccs2' ? 1 : 0;
      if (type === 'tesla') return car.mk === 'Tesla' ? 1 : 0;
      return 0;
    }
    if (type === 'type2') return 1;
    if (type === 'tesla') return car.mk === 'Tesla' ? 1 : 0;
    if (type === 'type1' || type === 'gbt') return 0;
    return null;
  }
  // the connectors as tiles, one per plug and current (owner, 26.10.2026) — as map.js connTiles
  function connTiles(s) {
    var g = [], by = {}, car = carSpec();
    s.c.forEach(function (c) {
      var k = c[0] + '|' + c[1];
      if (!by[k]) { by[k] = { c: c, lo: null, hi: null, n: 0 }; g.push(by[k]); }
      var x = by[k];
      if (c[2]) { x.lo = x.lo == null ? c[2] : Math.min(x.lo, c[2]); x.hi = x.hi == null ? c[2] : Math.max(x.hi, c[2]); }
      x.n += c[3] || 1;
    });
    return '<ul class="evm-cns">' + g.map(function (x) {
      var type = x.c[0], cur = String(x.c[1]), fit = plugFit(x.c, car);
      var kw = x.lo == null ? '' : (x.lo === x.hi ? fmt(x.lo, x.lo % 1 ? 1 : 0) : fmt(x.lo, 0) + '–' + fmt(x.hi, 0)) + ' ' + kWu();
      var nm = CONN[type] || (type === 'schuko' ? T('schuko') : T('other'));
      return '<li class="evm-cn' + (cur === 'dc' ? ' dc' : '') + (fit === 0 ? ' no' : fit === 1 ? ' yes' : '') + '"><i aria-hidden="true">' + (PLUG[type] || HI.cable) + '</i>' +
        '<b>' + esc(nm) + '</b><small>' + esc([cur.toUpperCase(), kw].filter(Boolean).join(' · ')) + '</small>' + (x.n > 1 ? '<em class="n">×' + x.n + '</em>' : '') +
        (fit === 1 ? '<em class="fit">' + esc(T('conn_mine')) + '</em>' : fit === 0 ? '<em class="fit">' + esc(T('conn_no')) + '</em>' : '') + '</li>';
    }).join('') + '</ul>';
  }
  function estHtml(v, s) {
    var e = perKwh(v, s);
    return e ? '<small class="evm-est">' + esc(fill(T('p_est'), { k: fmt(Math.round(e)), w: fmt(Math.round(realKw(power(s), s.dc ? 'dc' : 'ac'))) })) + '</small>' : '';
  }
  function homeHtml(s) {
    if (isOff(s) || isFree(s)) return '';
    var car = carSpec();
    return '<a class="evm-home" href="/paketi-i-cene">' + IC.home + '<span><b>' + esc(car ? fill(T('home_km'), { h: fmt(homeKm(car), 1) }) : fill(T('home_t'), { k: fmt(HOME_KWH) })) + '</b><small>' +
      esc(T('home_s')) + ' · <u>' + esc(T('home_a')) + ' →</u></small></span></a>';
  }
  var IDLE = { chargego: '5 RSD/min posle 15 min', 'orion-emobility': '5 RSD/min posle 15 min', 'emobility-spectra': '10,20 RSD/min posle 10 min (ECO)' };
  function priceHtml(s) {
    var p = price(s), h = '<div class="evm-box"><span class="evm-lbl">' + esc(T('price')) + '</span>', t, rc, tariff;
    if (p.kind === 'free') {
      h += '<div class="evm-price free">' + esc(p.label || T('p_free')) + '</div>' + (p.src ? '<small>' + esc(p.src) + '</small>' : '') + (p.note ? '<small>' + esc(p.note) + '</small>' : '');
    } else if (p.kind === 'tesla') {
      h += '<div class="evm-price">' + esc(T('p_tesla_only')) + '</div>' + (p.label ? '<small>' + esc(fill(T('p_tesla_fee'), { t: p.label, s: p.src || '' })) + '</small>' : '') + (p.note ? '<small>' + esc(p.note) + '</small>' : '');
    } else if (p.kind === 'venue') {
      h += '<div class="evm-price">' + esc(p.label) + '</div>' + (p.src ? '<small>' + esc(fill(T('p_venue'), { s: p.src })) + '</small>' : '') + (p.note ? '<small>' + esc(p.note) + '</small>' : '');
    } else if (p.kind === 'station') {
      // the network's app, connector by connector: the most powerful first
      t = p.t; rc = freshReceipts(p);
      if (rc) h += '<div class="evm-price">' + esc(rc + ' ' + T('per_kwh')) + '</div><small>' + esc(fill(T('p_by_receipt'), { d: p.receipt.map(function (r) { return dt(r.date); }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(', ') })) + '</small>';
      else h += '<div class="evm-price">' + esc(t.label) + (p.lines.length > 1 ? ' <span class="evm-pc">' + esc(t.charger) + '</span>' : '') + '</div>' +
        (carSpec() ? '' : estHtml(t.v, Object.assign({}, s, { dc: t.cur === 'dc' ? t.kw : null, ac: t.cur === 'ac' ? t.kw : null })));
      if (p.lines.length > 1 || rc) h += '<ul class="evm-plines">' + p.lines.map(function (l) { return '<li><span>' + esc(l.charger) + (l.n > 1 ? ' × ' + l.n : '') + '</span><b>' + esc(l.label) + '</b></li>'; }).join('') + '</ul>';
      h += '<small>' + esc(fill(T('p_station'), { d: dt(t.date), s: tr(t.src) })) + '</small>';
    } else if (p.kind === 'exact' || p.kind === 'tier') {
      t = p.t; rc = freshReceipts(p);
      tariff = (p.kind === 'exact' ? T('p_exact') : fill(T('p_tier'), { c: unit(t.charger) })) + ' · ' + dt(t.date) + (t.src ? ' · ' + tr(t.src) : '');
      if (rc) {
        h += '<div class="evm-price">' + esc(rc + ' ' + T('per_kwh')) + '</div><small>' + esc(fill(T('p_by_receipt'), { d: p.receipt.map(function (r) { return dt(r.date); }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(', ') })) + '</small>';
        h += '<small>' + esc(tariff + ': ' + tr(t.label)) + '</small>';
      } else {
        h += '<div class="evm-price">' + esc(unit(tr(t.label))) + '</div>' + (carSpec() ? '' : estHtml(t.v, s)) + '<small>' + esc(tariff) + '</small>';
      }
      if (t.extra) h += '<small>' + esc(tr(t.extra)) + '</small>';
    } else if (p.kind === 'range') {
      h += '<div class="evm-price">' + fmt(p.lo.v, 2) + '–' + fmt(p.hi.v, 2) + ' ' + esc(T('per_min')) + '</div>';
      var a = perKwh(p.lo.v, s), b = perKwh(p.hi.v, s);
      if (a && b) h += '<small class="evm-est">' + esc(fill(T('p_est'), { k: fmt(Math.round(Math.min(a, b))) + '–' + fmt(Math.round(Math.max(a, b))), w: fmt(Math.round(realKw(power(s), 'dc'))) })) + '</small>';
      h += '<small>' + esc(fill(T('p_range'), { a: unit(p.lo.charger), b: unit(p.hi.charger) })) + ' · ' + esc(dt(p.lo.date)) + '</small>';
    } else if (p.kind === 'kwh') {
      var t0 = p.list[0];
      h += '<div class="evm-price">' + esc(kwhSpan(p.list, '–') + ' ' + T('per_kwh')) + '</div>';
      if (p.list.length > 1 || t0.extra) h += '<ul>' + p.list.map(function (x) { return '<li><b>' + esc(tr(x.label)) + '</b>' + (x.extra ? ' — ' + esc(tr(x.extra)) : '') + '</li>'; }).join('') + '</ul>';
      h += '<small>' + esc(fill(T('p_list'), { d: dt(t0.date) })) + (t0.src ? ' · ' + esc(tr(t0.src)) : '') + '</small>';
    } else if (p.kind === 'seen') {
      h += '<div>' + esc(T('p_seen')) + '</div><ul>' + p.list.map(function (x) { return '<li><b>' + esc(tr(x.label)) + '</b> — ' + esc(unit(x.charger)) + (x.extra ? ', ' + esc(tr(x.extra)) : '') + '</li>'; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).slice(0, 3).join('') + '</ul>';
      h += '<small>' + esc(p.note || '') + ' · ' + esc(dt(p.list[0].date)) + '</small>';
    } else {
      h += '<div class="evm-pnone">' + esc(p.text) + '</div>';
    }
    if (p.note && (p.kind === 'exact' || p.kind === 'tier' || p.kind === 'range' || p.kind === 'kwh' || p.kind === 'station')) h += '<small>' + esc(p.note) + '</small>';
    var pd = p.kind === 'exact' || p.kind === 'tier' || p.kind === 'station' ? p.t.date : p.kind === 'range' ? p.lo.date : p.kind === 'seen' || p.kind === 'kwh' ? p.list[0].date : p.kind === 'free' ? p.date : '';
    if (stale(pd)) h += '<small class="evm-stale">' + esc(T('p_old')) + '</small>';
    var idle = IDLE[(netOf(s) && netOf(s).via) || s.net];
    if (idle && p.kind !== 'free' && p.kind !== 'none') h += '<small>' + esc(fill(T('idle'), { x: tr(idle) })) + '</small>';
    return h + costHtml(s, p) + homeHtml(s) + '</div>';
  }
  // „Za tvoj auto“: RSD/km for the chosen car, 100 km, what the car takes here; petrol and home at night beside it; a cheaper
  // connector here or a much cheaper charger within 10 km. Without a car: a link that opens the car picker.
  function costHtml(s, p) {
    if (p.kind === 'free' || p.kind === 'tesla' || p.kind === 'none' || isOff(s)) return '';
    var car = carSpec(), has = p.kind === 'station' || p.kind === 'exact' || p.kind === 'tier';
    if (!car) return has && CARS_URL ? '<p class="evm-cost-pick"><button class="evm-lnk" type="button" data-car-open>' + IC.car + '<span>' + esc(T('cost_pick')) + '</span></button></p>' : '';
    var co = costOf(s);
    if (!co) return has ? '<div class="evm-cost na">' + IC.car + '<div><small>' + esc(fill(car.pl === 'chademo' && !dcUsable(s, car) ? T('cost_no_dc') : T('cost_na'), { car: carName(car) })) + '</small></div></div>' : '';
    var m = co.main, km = m.c.km;
    var h = '<div class="evm-cost">' + IC.car + '<div><b>' + esc(fill(T('cost_t'), { car: carName(car), x: fmtKm(km) })) + '</b>' +
      '<small>' + esc(fill(T('cost_100'), { x: fmt(Math.round(km * 100)) })) + ' · ' + esc(fill(T('cost_kw'), { w: fmt(Math.round(m.c.kw)), k: fmt(Math.round(m.c.kwh)) })) +
      (co.p.kind === 'station' && co.p.lines.length > 1 ? ' (' + esc(m.t.charger) + ')' : '') + '</small>';
    if (m.t.st) h += '<small>' + esc(fill(T('cost_start'), { s: fmt(m.t.st) })) + '</small>';
    if (winterShare()) h += '<small>' + esc(fill(T('cost_winter'), { p: fmt(Math.round((car.wf - 1) * winterShare() * 100)) })) + '</small>';
    if (co.alt && co.alt.c.km != null) h += '<small class="evm-tip">' + esc(fill(T('cost_alt'), { c: co.alt.t.charger || (String(co.alt.cur).toUpperCase() + ' ' + fmt(co.alt.kw) + ' ' + kWu()), x: fmtKm(co.alt.c.km) })) + '</small>';
    var nb = nearCheaper(s, km);
    if (nb) {
      var what = title(nb.s) + ' (' + (nb.s.dc ? 'DC ' + Math.round(nb.s.dc) : 'AC ' + Math.round(nb.s.ac || 0)) + ' ' + kWu() + ')';
      h += '<small class="evm-tip">' + esc(fill(nb.km ? T('cost_near') : T('cost_near_free'), { t: what, d: fmtDist(nb.d), x: fmtKm(nb.km) })) + '</small>';
    }
    var fb = fuelKm();
    h += '<small class="evm-cmp">' + esc(fb ? fill(T('cost_cmp'), { b: fmtKm(fb), h: fmt(homeKm(car), 1) }) : fill(T('home_km'), { h: fmt(homeKm(car), 1) })) + '</small>';
    return h + '</div></div>';
  }
  // a charger within 10 km that costs at least 40 % less per km for the chosen car (confirmed, works, open now, usable by the car)
  function nearCheaper(s, km) {
    if (!km) return null;
    var best = null;
    ST.forEach(function (x) {
      if (x === s || ver(x) !== 'ok' || !nearUsable(x)) return;
      if (Math.abs(x.lat - s.lat) > 0.1 || Math.abs(x.lon - s.lon) > 0.14) return;
      var dkm = distKm(s, x);
      if (dkm > 10) return;
      var co = isFree(x) ? null : costOf(x), c = isFree(x) ? 0 : co && co.main.c.km;
      if (c == null || c === false || c > km * 0.6) return;
      if (!best || c < best.km || (c === best.km && dkm < best.d)) best = { s: x, km: c, d: dkm };
    });
    return best;
  }
  // „Kako se puni ovde“ as a scheme (owner, 25.10.2026): steps with icons, facts, the network's apps, the full text folded;
  // every station gets one — the network's (kako.steps) or a general one from what is known about the place. Same as map.js howOf.
  function howOf(s) {
    if (s.cc) return null;
    var n = netOf(s), k = (n && n.kako) || s.kako, ax = s.ax || {}, fee = (s.fee && s.fee.free) || '';
    var onlyAc = !s.dc && (s.c.length ? s.c.every(function (c) { return c[1] === 'ac'; }) : !!s.ac);
    var acCable = onlyAc && !(s.cab && s.cab.own) ? [['cable', T('hw_g_cable')]] : [];
    if (k && k.steps) {
      return { k: 'net', name: n && n.kako ? n.name : (s.opn || ''), steps: k.steps.map(function (x) { return [x.i, tr(x.t)]; }), facts: (k.facts || []).filter(function (x) { return !(x.i === 'cable' && s.cab && s.cab.own); }).map(function (x) { return [x.i, tr(x.t)]; }), kako: k };
    }
    var g = ax.how === 'card-desk' ? 'desk' : ax.how === 'rfid' ? 'rfid' : ax.how === 'staff' ? 'staff'
      : (ax.who === 'guests' || ax.who === 'customers' || s.acc === 'customers') ? 'guests' : fee ? 'free' : 'unk';
    var STEPS = {
      desk: [['desk', T('hw_g_desk')], ['rfid', T('hw_g_tap')], ['plug', T('hw_g_plug')]],
      rfid: [['rfid', T('hw_g_rfid')], ['plug', T('hw_g_plug')], ['ok', T('hw_g_start')]],
      staff: [['park', T('hw_g_park')], ['user', T('hw_g_staff')], ['plug', T('hw_g_plug')]],
      guests: [['desk', T('hw_g_ask')], ['park', T('hw_g_park')], ['plug', T('hw_g_plug')]],
      free: [['park', T('hw_g_park')], ['plug', T('hw_g_plug')], ['user', T('hw_g_help')]],
      unk: [['eye', T('hw_g_look')], ['qr', T('hw_g_qr')], ['plug', T('hw_g_plugstart')]]
    };
    return { k: g, gen: true, known: !!(n || s.opn), name: n ? n.name : '', steps: STEPS[g], facts: g === 'desk' || g === 'staff' || g === 'rfid' ? [] : acCable, kako: k || null };
  }
  function howHtml(s, mail) {
    var h = howOf(s);
    if (!h) return '';
    var steps = '<ol class="evm-hw-steps" style="--n:' + h.steps.length + '">' + h.steps.map(function (x, i) {
      return '<li><i aria-hidden="true">' + (HI[x[0]] || HI.info) + '<b>' + (i + 1) + '</b></i><span>' + esc(x[1]) + '</span></li>';
    }).join('') + '</ol>';
    var facts = h.facts.length ? '<ul class="evm-hw-facts">' + h.facts.map(function (x) { return '<li>' + (HI[x[0]] || HI.info) + '<span>' + esc(x[1]) + '</span></li>'; }).join('') + '</ul>' : '';
    var k = h.kako, more = '';
    // the app stores as buttons, this device's store first; the network's websites go under „Detaljno“
    var all = (k && k.apps) || [], isStore = function (a) { return /apps\.apple\.com|play\.google\.com/.test(a.u); };
    var own = function (a) { return (/apps\.apple\.com/.test(a.u) ? IS_APPLE : /Android/.test(navigator.userAgent)) ? 0 : 1; };
    var stores = all.filter(isStore).sort(function (a, b) { return own(a) - own(b); }), sites = all.filter(function (a) { return !isStore(a); });
    var apps = stores.length ? '<p class="evm-hw-apps">' + stores.map(function (a) {
      return '<a href="' + esc(a.u) + '" target="_blank" rel="noopener nofollow">' + HI.app + '<span>' + (/apps\.apple\.com/.test(a.u) ? 'App Store' : 'Google Play') + '</span></a>';
    }).join('') + '</p>' : '';
    if (k) {
      var row = function (lbl, x) { return x ? '<p><b>' + esc(lbl) + '</b> ' + esc(tr(x)) + '</p>' : ''; };
      var src = (k.src || []).map(function (a) { return '<a href="' + esc(a.u) + '" target="_blank" rel="noopener nofollow">' + esc(tr(a.l)) + '</a>'; }).join(' · ');
      more = '<details class="evm-hw-more"><summary>' + esc(T('hw_more')) + '</summary>' +
        (k.start && k.start.length ? '<ol>' + k.start.map(function (x) { return '<li>' + esc(tr(x)) + '</li>'; }).join('') + '</ol>' : '') +
        row(T('kako_pay'), k.pay) + row(T('kako_guest'), k.guest) + row(T('kako_after'), k.after) + row(T('kako_refund'), k.refund) +
        (sites.length ? '<p><b>' + esc(T('hw_sites')) + '</b> ' + sites.map(function (a) { return '<a href="' + esc(a.u) + '" target="_blank" rel="noopener nofollow">' + esc(tr(a.l)) + '</a>'; }).join(' · ') + '</p>' : '') +
        '<small>' + esc(fill(T('kako_checked'), { d: dt(k.checked || '') })) + (src ? ' · ' + src : '') + '</small></details>';
    }
    var gen = h.gen ? '<p class="evm-hw-gen">' + esc(h.k === 'unk' && !h.known ? T('hw_gen_unk') : T('hw_gen')) + ' <a href="' + mail + '">' + esc(T('hw_tell')) + '</a></p>' : '';
    return '<div class="evm-box evm-hw' + (h.gen ? ' is-gen' : '') + '"><div class="evm-hw-h"><span class="evm-lbl">' + esc(T('hw_t')) + '</span>' +
      (h.gen ? '<em>' + esc(T('hw_general')) + '</em>' : h.name ? '<em>' + esc(h.name) + '</em>' : '') + '</div>' + steps + facts + apps + gen + more + '</div>';
  }
  function statusHtml(s) {
    if (!s.ps) return '';
    var li = s.ps.l.map(function (l) {
      return '<li class="' + (l[2] === 1 ? 'ok' : 'no') + '"><i></i><span>' + esc(unit([l[0], l[1]].filter(Boolean).join(' · '))) + ' · <b>' + esc(l[2] === 1 ? T('st_ok') : T('st_off')) + '</b>' +
        (l[3] && T('st_' + l[3]) ? ' (' + esc(T('st_' + l[3])) + ')' : '') + '</span></li>';
    }).join('');
    return '<div class="evm-box"><span class="evm-lbl">' + esc(T('status')) + '</span><ul class="evm-stl">' + li + '</ul><small>' + esc(fill(T('st_src'), { d: dt(s.ps.d) })) + '</small></div>';
  }
  function tagsHtml(s) {
    var t = [];
    if (s.oh && s.oh.t) {
      var o = openState(s);
      var now = o && !o.h24 ? (o.open ? fill(T('oh_open'), { t: hhmm(o.until) }) : fill(T('oh_closed'), { t: o.at != null ? hhmm(o.at) : '?' })) : '';
      t.push('<span class="evm-tag' + (s.oh.h24 ? ' ok' : o && !o.open ? ' warn' : '') + '">' + IC.clock + esc(tr(s.oh.t)) + (now ? ' · ' + esc(now) : '') + '</span>');
    }
    if (s.cab && s.cab.own) { var car = carSpec(); t.push('<span class="evm-tag' + (car && !car.cab ? ' warn' : '') + '">' + IC.cable + esc(T('cab_own')) + '</span>'); }
    if (s.park && s.park.t) t.push('<span class="evm-tag">' + IC.park + esc(tr(s.park.t)) + '</span>');
    if (s.ax && s.ax.t) t.push('<span class="evm-tag' + (s.ax.who === 'tesla' ? ' warn' : '') + '">' + esc(tr(s.ax.t)) + '</span>');
    if (s.ax && s.ax.limit) t.push('<span class="evm-tag">' + esc(tr(s.ax.limit)) + '</span>');
    return t.length ? '<div class="evm-tags">' + t.join('') + '</div>' : '';
  }
  function verHtml(s) {
    var v = s.v || { s: 'nep', g: 'g_none' };
    if (v.s === 'ok') {
      var VBY = { cg: 'v_cg', rm: 'v_rm', te: 'v_te', ps: 'v_ps', g: 'v_g', own: 'v_own', sp: 'v_sp', ye: 'v_ye', bp: 'v_bp', to: 'v_to', mr: 'v_mr', op: 'v_op', vs: 'v_vs' };
      var by = (v.by || []).map(function (b) { return VBY[b] ? T(VBY[b]) : ''; }).filter(Boolean).join('; ');
      return '<p class="evm-vf">' + IC.ok + '<span><b>' + esc(T('v_ok')) + '</b> ' + esc(by) + (v.d ? ' · ' + esc(dt(v.d)) : '') + '</span></p>';
    }
    var why = v.s === 'prob' ? T('v_prob') : (v.g === 'tim' ? T('v_tim') : v.g === 'test' ? T('v_test') : v.g === 'g_old' ? T('v_old') : T('v_none'));
    return '<div class="evm-vw' + (v.s === 'prob' ? ' no' : '') + '"><b>' + IC.warn + esc(v.s === 'prob' ? T('v_prob_t') : T('v_nep')) + '</b><p>' + esc(why) + '</p>' +
      (v.d ? '<small>' + esc(fill(T(v.g === 'tim' ? 'v_tim_d' : 'v_checked'), { d: dt(v.d) })) + '</small>' : '') + '</div>';
  }
  function dms(v, pos, neg) {
    var a = Math.abs(v), dg = Math.floor(a), m = Math.floor((a - dg) * 60), sc = Math.round(((a - dg) * 60 - m) * 600) / 10;
    if (sc >= 60) { sc = 0; m += 1; }
    if (m >= 60) { m = 0; dg += 1; }
    return dg + '°' + String(m).padStart(2, '0') + '′' + sc.toFixed(1).padStart(4, '0') + '″' + (v >= 0 ? pos : neg);
  }
  var OLC = '23456789CFGHJMPQRVWX';
  function plusCode(lat, lon) {
    var la = Math.floor((Math.min(Math.max(lat, -90), 89.9999999) + 90) * 8000 + 1e-7), lo = Math.floor(((((lon + 180) % 360) + 360) % 360) * 8000 + 1e-7), c = '';
    for (var i = 0; i < 5; i++) { c = OLC[la % 20] + OLC[lo % 20] + c; la = Math.floor(la / 20); lo = Math.floor(lo / 20); }
    return c.slice(0, 8) + '+' + c.slice(8);
  }
  function pointQ(s) {
    if (s.loc && s.loc.q) return s.loc.q;
    return { cg: 'net', rm: 'net', te: 'net', ps: 'site', osm: 'osm', ocm: 'ocm', ye: 'net', bp: 'net', sp: 'site', own: 'site', tim: 'tim' }[s.id.split('-')[0]] || '';
  }
  function whereHtml(s) {
    var L0 = s.loc || {}, ll = (+s.lat).toFixed(5) + ', ' + (+s.lon).toFixed(5), q = pointQ(s);
    return '<div class="evm-box evm-where"><span class="evm-lbl">' + esc(T('where')) + '</span>' +
      '<p class="evm-adr">' + (s.a ? esc(s.a) : '<i>' + esc(T('addr_none')) + '</i>') + (L0.venue ? '<small>' + esc(tr(L0.venue)) + '</small>' : '') + '</p>' +
      (L0.find ? '<p class="evm-find">' + IC.pin + '<span>' + esc(tr(L0.find)) + '</span></p>' : '') +
      '<div class="evm-ll"><code translate="no">' + ll + '</code><button class="evm-btn sm" type="button" data-copy="' + ll + '">' + IC.copy + '<span>' + esc(T('copy')) + '</span></button></div>' +
      '<small translate="no">' + dms(+s.lat, 'N', 'S') + ' ' + dms(+s.lon, 'E', 'W') + ' · Plus Code ' + plusCode(+s.lat, +s.lon) + '</small>' +
      (q ? '<small>' + esc(T('q_' + q)) + '</small>' : '') + '</div>';
  }
  function lock(on) { d.documentElement.classList.toggle('evm-lock', !!on); }
  function openCard(s, fly, fromNear) {
    rtPopClose();
    var wasOpen = !!sel || nearOpen || carOpen || rtOpen;
    carOpen = false;
    sel = s;
    nearOpen = false;
    // fromNear = true: opened from „Najbliži punjač“; 'rt': from „Punjači na putu“ (or tapped on the map while the route is shown)
    cardRt = !!RT.route && (fromNear === 'rt' || (fromNear !== true && (rtOpen || RT.min || (cardRt && RT.shown))));
    rtOpen = false; RT.min = false;
    cardNear = !cardRt && !!(fromNear && NEAR);
    if (!cardRt && RT.shown) rtClear();
    var n = netOf(s), navs = navLinks(s);
    var logo = n && n.logo ? '<span class="evm-lg' + (n.logo_dark ? ' dark' : '') + '"><img src="' + esc(FEED + n.logo) + '" alt="" loading="lazy"></span>' : '<span class="evm-lg mono" aria-hidden="true">' + esc((netName(s) || '?').slice(0, 2).toUpperCase()) + '</span>';
    var netLine = netName(s) ? '<div class="evm-net">' + logo + '<div><b>' + esc(netName(s)) + '</b><span>' + esc(n ? T('net_known') : (s.opn ? T('operator') : T('net_unknown'))) + '</span></div></div>' : '';
    var conns = s.c.length ? '<div class="evm-box"><span class="evm-lbl">' + esc(T('conn')) + '</span>' + connTiles(s) + '</div>' : '';
    var acc = s.acc === 'customers' ? '<div class="evm-box"><span class="evm-lbl">' + esc(T('access')) + '</span><div>' + esc(T('customers')) + '</div></div>' : '';
    var site = n && n.site ? n.site : '';
    var mail = 'mailto:hello@evolako.com?subject=' + encodeURIComponent(fill(T('mail_s'), { id: s.id })) + '&body=' + encodeURIComponent(title(s) + ' — ' + location.origin + location.pathname + '#' + s.id + '\n\n' + T('mail_b') + '\n');
    var SRC = { ocm: 'Open Charge Map', osm: 'OpenStreetMap', ps: 'JP Putevi Srbije', cg: 'Charge&GO', rm: T('src_rm'), te: 'Tesla', cga: T('src_cga'),
      sp: T('src_sp'), ye: T('src_ye'), bp: 'Best in Parking', own: T('src_own'), tim: T('src_tim') };
    var srcs = s.src.filter(function (x) { return x.u; }).map(function (x) { return '<a href="' + esc(x.u.charAt(0) === '/' ? 'https://www.blokvolt.rs' + x.u : x.u) + '" target="_blank" rel="noopener nofollow">' + esc(tr(x.l) || SRC[x.d] || x.d) + '</a>' + (x.upd ? ' (' + esc(dt(x.upd)) + ')' : ''); }).join(' · ');
    $card.innerHTML = '<div class="evm-cc" role="dialog" aria-label="' + esc(title(s)) + '"><span class="evm-grab" aria-hidden="true"></span>' +
      '<button class="evm-x" type="button" aria-label="' + esc(T('close')) + '">' + IC.x + '</button>' +
      (cardNear ? '<button class="evm-lnk evm-nr-back" type="button" data-nr="back">← ' + esc(T('nr_title')) + '</button>' : cardRt ? '<button class="evm-lnk evm-nr-back" type="button" data-rt="back">← ' + esc(T('rt_title')) + '</button>' : '') +
      '<h2>' + esc(title(s)) + '</h2><p class="evm-addr">' + esc(place(s)) + '</p>' + verHtml(s) + tagsHtml(s) + netLine + conns + priceHtml(s) + howHtml(s, mail) +
      (s.note ? '<p class="evm-note">' + IC.info + '<span>' + esc(tr(s.note)) + '</span></p>' : '') + statusHtml(s) + acc + whereHtml(s) +
      '<div class="evm-acts"><a class="evm-btn pri full" href="' + navs[0][1] + '" target="_blank" rel="noopener" data-nav="' + navs[0][2] + '">' + IC.nav + '<span>' + esc(T('navigate')) + '</span></a>' +
      '<p class="evm-navalt">' + esc(T('nav_in')) + ' ' + navs.slice(1).map(function (x) { return '<a href="' + x[1] + '" target="_blank" rel="noopener" data-nav="' + x[2] + '">' + x[0] + '</a>'; }).join(' · ') + '</p>' +
      '<button class="evm-btn" type="button" data-share>' + IC.share + '<span>' + esc(T('share')) + '</span></button>' +
      '<a class="evm-btn" href="' + mail + '">' + IC.flag + '<span>' + esc(T('report')) + '</span></a>' +
      (site ? '<a class="evm-btn full" href="' + esc(site) + '" target="_blank" rel="noopener">' + IC.ext + '<span>' + esc(T('site')) + '</span></a>' : '') + '</div>' +
      (srcs ? '<p class="evm-src">' + esc(T('data')) + ': ' + srcs + '</p>' : '') + '</div>';
    $card.hidden = false;
    $card.scrollTop = 0;
    var cc = $card.querySelector('.evm-cc');
    if (cc) cc.scrollTop = 0;
    root.classList.add('evm-open');
    if (mobile()) lock(true);
    if (map && map.getSource('sel')) map.getSource('sel').setData({ type: 'FeatureCollection', features: [feat(s)] });
    if (fly && map) map.flyTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 13), speed: 1.4, padding: !mobile() ? { left: 400, top: 0, right: 0, bottom: 0 } : 0 });
    try { history.replaceState(null, '', location.pathname + location.search + '#' + s.id); } catch (e) { /* ignore */ }
    if (!wasOpen) { var x = $card.querySelector('.evm-x'); if (x && x.focus) x.focus({ preventScroll: true }); }
    renderList();
  }
  function closeCard() {
    if (carOpen) { closeCar(); return; }
    if (nearOpen && !sel) { closeNear(); return; }
    if (rtOpen && !sel) { rtClose(); return; }
    if (!sel) return;
    if (cardRt) rtClear();
    cardRt = false;
    var id = sel.id;
    sel = null;
    $card.hidden = true;
    $card.innerHTML = '';
    root.classList.remove('evm-open');
    if (!root.classList.contains('evm-full')) lock(false);
    if (map && map.getSource('sel')) map.getSource('sel').setData({ type: 'FeatureCollection', features: [] });
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    renderList();
    var b = $list.querySelector('[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    if (b && !mobile()) b.focus({ preventScroll: false });
  }
  function share(s, b) {
    var url = location.origin + location.pathname + '#' + encodeURIComponent(s.id);
    if (navigator.share) { navigator.share({ title: title(s), text: [title(s), place(s)].filter(Boolean).join(' — '), url: url }).catch(function () {}); return; }
    var ok = function () { var sp = b.querySelector('span'); sp.textContent = T('copied'); setTimeout(function () { if (b.isConnected) sp.textContent = T('share'); }, 2500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, function () { window.prompt(T('share'), url); });
    else window.prompt(T('share'), url);
  }

  // ---------- „Najbliži punjač“: the three nearest chargers a driver can really use, and a route in a navigation app ----------
  // The same rules as the Evolako and BlokVolt apps and blokvolt.rs/mapa: the chip filter counts, the search text and the visible
  // part of the map do not; never a charger that does not work or is only for Tesla vehicles; only confirmed ones unless the
  // visitor asks for the rest (or there is no confirmed one at all); the order is the straight-line distance and nothing else —
  // no network or firm is ever put first. The location stays in the browser: nothing is sent and nothing is stored.
  function nearUsable(s) { return !isOff(s) && (!teslaOnly(s) || teslaCar()) && !closedNow(s) && typeof s.lat === 'number' && typeof s.lon === 'number' && isFinite(s.lat) && isFinite(s.lon); }
  function nearestList(pt, withNep) {
    var all = ST.filter(function (s) { return nearUsable(s) && matchChip(s, state.f); })
      .map(function (s) { return { s: s, d: distKm(pt, s) }; })
      .sort(function (a, b) { return a.d - b.d || (((b.s.dc || 0) >= 50) - ((a.s.dc || 0) >= 50)) || fold(title(a.s)).localeCompare(fold(title(b.s))); });
    var ok = all.filter(function (x) { return ver(x.s) === 'ok'; });
    // „Potvrđeni“ switched on means confirmed only, even when none is left
    var every = !state.ok && (withNep || !ok.length);
    var rows = (every ? all : ok).slice(0, 3);
    var last = rows.length ? rows[rows.length - 1].d : Infinity;
    var more = !every && !state.ok && all.some(function (x) { return ver(x.s) !== 'ok' && (rows.length < 3 || x.d < last); });
    return { rows: rows, every: every, more: more };
  }
  // 230 m · 2,4 km · 17 km (metres rounded to ten)
  function fmtDist(km) { var m = Math.round(km * 100) * 10; return m < 1000 ? m + ' ' + kmU(1) : fmt(km, km < 10 ? 1 : 0) + ' ' + kmU(); }
  function chipLabel(f) {
    var el = $chips.querySelector('[data-f="' + (window.CSS && CSS.escape ? CSS.escape(f) : f) + '"]');
    if (!el) return f;
    var c = el.cloneNode(true);
    [].forEach.call(c.querySelectorAll('.n, svg'), function (x) { x.parentNode.removeChild(x); });
    return c.textContent.trim();
  }
  function setF(f) { state.f = f; paintChips(); refresh(); }
  function nearRow(x, i) {
    var s = x.s, k = kind(s), pw = power(s), ps = priceShort(s), a = navPref(), dist = fmtDist(x.d), tags = [];
    if (ver(s) !== 'ok') tags.push('<span class="evm-tag warn">' + IC.warn + esc(T('v_nep')) + '</span>');
    if (s.oh && s.oh.t && !s.oh.h24) tags.push('<span class="evm-tag">' + IC.clock + esc(tr(s.oh.t)) + '</span>');
    if (s.ax && s.ax.t) tags.push('<span class="evm-tag">' + esc(tr(s.ax.t)) + '</span>');
    else if (s.acc === 'customers') tags.push('<span class="evm-tag">' + esc(T('customers')) + '</span>');
    return '<li class="evm-nr' + (i ? '' : ' first') + '">' +
      '<button class="evm-nr-main" type="button" data-open="' + esc(s.id) + '"><span class="evm-dot ' + k + (ver(s) === 'nep' ? ' nep' : '') + '">' + (pw ? Math.round(pw) : '') + '</span>' +
      '<span class="evm-nr-nm"><b>' + esc(title(s)) + '</b><span class="evm-nr-sb">' + esc([netName(s), place(s)].filter(Boolean).join(' · ')) + '</span>' +
      '<span class="evm-nr-meta"><b>' + esc(dist) + '</b>' + (ps.t ? ' · ' + esc(ps.t) : '') + '</span></span></button>' +
      '<a class="evm-btn ' + (i ? 'sm' : 'pri') + ' evm-nr-go" href="' + esc(navUrl(a, s)) + '" target="_blank" rel="noopener" data-nav="' + a + '" aria-label="' +
      esc(fill(T('nr_nav_to'), { t: title(s), d: dist })) + '">' + IC.nav + '<span>' + esc(T('navigate')) + '</span></a>' +
      (tags.length ? '<div class="evm-tags evm-nr-tags">' + tags.slice(0, 2).join('') + '</div>' : '') + '</li>';
  }
  function nearChips() {
    var f = state.f, other = f !== 'all' && f !== 'fast';
    return '<div class="evm-nr-chips"><button class="evm-chip" type="button" data-nr="fast" aria-pressed="' + (f === 'fast') + '">' + IC.bolt + esc(T('nr_fast')) + '</button>' +
      (other ? '<button class="evm-chip" type="button" data-nr="all" aria-pressed="true">' + esc(chipLabel(f)) + ' <span aria-hidden="true">✕</span><span class="evm-sr">' + esc(T('nr_unfilter')) + '</span></button>' : '') + '</div>';
  }
  // the visitor and the chargers in the panel on one screen, clear of the button, the legend and the full-screen top bar
  function nearFit(pt, rows) {
    if (!map || !pt || !window.maplibregl) return;
    var b = new window.maplibregl.LngLatBounds([pt.lon, pt.lat], [pt.lon, pt.lat]);
    rows.forEach(function (x) { b.extend([x.s.lon, x.s.lat]); });
    var pad = !mobile() ? { top: 76, bottom: 76, left: 56, right: 64 } : root.classList.contains('evm-full') ? { top: 150, bottom: 140, left: 40, right: 40 } : { top: 60, bottom: 76, left: 40, right: 40 };
    map.fitBounds(b, { padding: pad, maxZoom: 15, duration: 900 });
  }
  function showMe() {
    if (!map || !map.getSource('me')) return;
    map.getSource('me').setData({ type: 'FeatureCollection', features: me ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [me.lon, me.lat] }, properties: {} }] : [] });
  }
  function nearPanel(o, fit) {
    var was = nearOpen || !!sel || carOpen || rtOpen, body;
    carOpen = false; rtOpen = false; cardRt = false;
    if (RT.shown) rtClear();
    if (sel) { sel = null; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } renderList(); }
    nearOpen = true;
    if (o.pt && !dataReady && dataErr) body = '<p class="evm-nr-msg" role="alert">' + esc(T('load_err')) + '</p>';
    else if (o.wait || (o.pt && !dataReady)) body = '<p class="evm-nr-wait" role="status"><span class="evm-nr-spin" aria-hidden="true"></span>' + esc(T(o.wait ? 'nr_wait' : 'loading')) + '</p>';
    else if (o.ask) body = '<p class="evm-nr-msg">' + esc(T('nr_ask')) + '</p><button class="evm-btn pri evm-nr-cta" type="button" data-nr="go">' + IC.nav + '<span>' + esc(T('nr_find')) + '</span></button>';
    else if (o.err) body = '<p class="evm-nr-msg" role="alert">' + esc(T(o.err === 'denied' ? 'nr_denied' : 'nr_unavail')) + '</p><button class="evm-btn evm-nr-cta" type="button" data-nr="go">' + esc(T('nr_retry')) + '</button>';
    else {
      var r = nearestList(o.pt, o.withNep), a = navPref(), apps = navApps();
      o.rows = r.rows;
      body = '<p class="evm-addr">' + esc(T(r.every ? 'nr_sub_all' : 'nr_sub')) + '</p>' + nearChips() +
        (r.rows.length
          ? '<ol class="evm-nrl">' + r.rows.map(nearRow).join('') + '</ol>' + (r.rows[0].d > 100 ? '<p class="evm-nr-msg">' + esc(T('nr_far')) + '</p>' : '')
          : '<p class="evm-nr-msg">' + esc(T('none')) + '</p>' + (state.f !== 'all' ? '<button class="evm-btn sm" type="button" data-nr="all">' + esc(T('nr_unfilter')) + '</button>' : '')) +
        (r.more ? '<p class="evm-nr-more"><button class="evm-lnk" type="button" data-nr="nep">' + esc(T('nr_nep')) + '</button></p>' : '') +
        (r.rows.length && apps.length > 1
          ? '<p class="evm-nr-app">' + esc(fill(T('nr_opens'), { a: NAV_NAME[a] })) + ' · <button class="evm-lnk" type="button" data-nr="apps" aria-expanded="false">' + esc(T('nr_change')) + '</button></p>' +
            '<div class="evm-nr-apps" hidden>' + apps.map(function (x) { return '<button class="evm-chip" type="button" data-app="' + x + '" aria-pressed="' + (x === a) + '">' + NAV_NAME[x] + '</button>'; }).join('') + '</div>'
          : '') +
        '<p class="evm-nr-note">' + esc(T('nr_privacy')) + '</p>';
      if (map && map.getSource('sel')) map.getSource('sel').setData({ type: 'FeatureCollection', features: r.rows.length ? [feat(r.rows[0].s)] : [] });
      if (fit) nearFit(o.pt, r.rows);
    }
    $card.innerHTML = '<div class="evm-cc evm-nrp" role="dialog" aria-label="' + esc(T('nr_title')) + '"><span class="evm-grab" aria-hidden="true"></span>' +
      '<button class="evm-x" type="button" aria-label="' + esc(T('close')) + '">' + IC.x + '</button><h2>' + esc(T('nr_title')) + '</h2>' + body + '</div>';
    $card.hidden = false;
    root.classList.add('evm-open');
    if (mobile()) lock(true);
    if (!was) {
      $card.scrollTop = 0;
      var x = $card.querySelector('.evm-x');
      if (x && x.focus) x.focus({ preventScroll: true });
    }
  }
  function nearGo(source) {
    var o = NEAR = { pt: null, withNep: false, source: source };
    if (!navigator.geolocation) { o.err = 'unavail'; nearPanel(o); return; }
    o.wait = true;
    nearPanel(o);
    $near.disabled = true;
    navigator.geolocation.getCurrentPosition(function (pos) {
      $near.disabled = false;
      if (NEAR !== o) return;
      o.wait = false;
      me = o.pt = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      state.bounds = null;
      state.lim = 20;
      showMe();
      renderList();
      if (nearOpen) nearPanel(o, true);   // not when the panel was closed while the browser was looking for the location
    }, function (err) {
      $near.disabled = false;
      if (NEAR !== o) return;
      o.wait = false;
      o.err = err && err.code === 1 ? 'denied' : 'unavail';
      if (nearOpen) nearPanel(o);
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
  }
  function closeNear() {
    nearOpen = false;
    $card.hidden = true;
    $card.innerHTML = '';
    root.classList.remove('evm-open');
    if (!root.classList.contains('evm-full')) lock(false);
    if (map && map.getSource('sel')) map.getSource('sel').setData({ type: 'FeatureCollection', features: [] });
    if (!mobile() && $near.focus) $near.focus({ preventScroll: true });
  }
  // clicks inside the panel (its HTML is rebuilt on every change) and the „back“ link of a card opened from it
  function nearClick(t) {
    if (!NEAR) return false;
    if (!nearOpen) {
      if (sel && t.closest('[data-nr="back"]')) { nearPanel(NEAR, false); return true; }
      return false;
    }
    var op = t.closest('[data-open]');
    if (op) { var s = BYID[op.getAttribute('data-open')]; if (s) openCard(s, true, true); return true; }
    var ap = t.closest('[data-app]');
    if (ap) { NAV_PREF = ap.getAttribute('data-app'); nearPanel(NEAR, false); return true; }
    var b = t.closest('[data-nr]');
    if (!b) return false;
    var k = b.getAttribute('data-nr');
    if (k === 'go') nearGo(NEAR.source || 'button');
    else if (k === 'fast') { setF(state.f === 'fast' ? 'all' : 'fast'); nearPanel(NEAR, true); }
    else if (k === 'all') { setF('all'); nearPanel(NEAR, true); }
    else if (k === 'nep') { NEAR.withNep = true; nearPanel(NEAR, true); }
    else if (k === 'apps') {
      var box = $card.querySelector('.evm-nr-apps');
      if (box) { box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden)); }
    }
    return true;
  }
  // ---------- „Punjači na putu“: fast chargers along a route the visitor enters (owner's decision 24.10.2026) ----------
  // The same rules as /mapa/ on blokvolt.rs (window.bvRouteLineQa there gives the same rows): DC ≥ 50 kW that work, never
  // „Ne radi“ or Tesla-only (unless the chosen car is a Tesla), usable by the chosen car; within R km of the route (straight
  // line), in order along the route; confirmed only unless the visitor asks for the rest (or none is confirmed). The chip
  // filter and the search text do not count; no network or firm is ever put first. Places are looked up in Photon
  // (photon.komoot.io) and the route in OSRM on the FOSSGIS server (routing.openstreetmap.de): the browser sends them only
  // the typed text, a point picked by a long press (below) and the two points of the route; evolako.rs gets and keeps nothing
  // (nothing is stored in the browser either).
  var RT_GEO = 'https://photon.komoot.io/api/', RT_OSRM = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/';
  var RT_RS = [2, 5, 10], RT_MAXR = 10, VIOLET = '#7C5CFF', FC0 = { type: 'FeatureCollection', features: [] };
  var RT = { r: 5, nep: false, from: null, to: null }, rtOpen = false, cardRt = false;
  var LATN = { 'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'ђ': 'đ', 'ѓ': 'gj', 'е': 'e', 'ж': 'ž', 'з': 'z', 'ѕ': 'dz', 'и': 'i', 'ј': 'j', 'к': 'k', 'ќ': 'kj',
    'л': 'l', 'љ': 'lj', 'м': 'm', 'н': 'n', 'њ': 'nj', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'ћ': 'ć', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c', 'ч': 'č', 'џ': 'dž', 'ш': 'š' };
  // Serbian Cyrillic place names from OpenStreetMap in Latin script on the Serbian and English page
  function latn(x) {
    x = String(x || '');
    if (lang() === 'ru') return x;
    return x.replace(/[Ѐ-ӿ]/g, function (c) { var l = c.toLowerCase(), t = LATN[l]; return t == null ? c : c === l ? t : t.charAt(0).toUpperCase() + t.slice(1); });
  }
  function rtErr(code, q) { var e = new Error(code); e.code = code; if (q) e.q = q; return e; }
  function geoLabel(f) {
    var a = f.properties || {}, out = [], street = a.street ? a.street + (a.housenumber ? ' ' + a.housenumber : '') : '';
    [a.name, street, a.city || a.town || a.village || a.district, a.country].forEach(function (x) { var v = latn(x).trim(); if (v && out.indexOf(v) < 0) out.push(v); });
    return out.join(', ');
  }
  var geoCtl = null;
  // own = the search on submit, which typing does not cancel; suggestions cancel each other
  function geoSearch(q, own) {
    var sig;
    if (!own && window.AbortController) { if (geoCtl) geoCtl.abort(); geoCtl = new AbortController(); sig = geoCtl.signal; }
    var u = RT_GEO + '?q=' + encodeURIComponent(q) + '&limit=6&lang=' + (lang() === 'ru' ? 'default' : 'en') + '&lat=44.1&lon=20.9';
    return fetch(u, { signal: sig, credentials: 'omit' }).then(function (r) { if (!r.ok) throw rtErr('net'); return r.json(); }).then(function (j) {
      var seen = {}, out = [];
      (j.features || []).forEach(function (f, i) {
        if (!f.geometry || !f.geometry.coordinates) return;
        var l = geoLabel(f);
        if (!l || seen[l]) return;
        seen[l] = 1;
        out.push({ label: l, pt: { lon: +f.geometry.coordinates[0], lat: +f.geometry.coordinates[1] }, rk: geoRank(f), i: i });
      });
      out.sort(function (a, b) { return a.rk - b.rk || a.i - b.i; });
      return geoTowns(q, out).slice(0, 5).map(function (x) { return { label: x.label, pt: x.pt }; });
    });
  }
  // Photon folds „Nis“ to Niš but may rank a railway station or a street above the town: places first (city > town >
  // village > the rest), then the rest in Photon's order; on top, the towns below whose folded name is the typed text or
  // starts with it, so „Nis“, „Cacak“, „Uzice“ or „Ниш“ offer Niš, Čačak, Užice first (owner's request 26.10.2026; the
  // same as map.js on blokvolt.rs). TOWNS = scripts/map_data.py TOWNS (evomap_route_test.py checks they are the same).
  var GEO_RK = { city: 0, town: 1, village: 2 };
  function geoRank(f) { var a = f.properties || {}; return a.osm_key === 'place' ? (a.osm_value in GEO_RK ? GEO_RK[a.osm_value] : 3) : 4; }
  var TOWNS = [['Beograd', 44.8125, 20.4612], ['Novi Sad', 45.2671, 19.8335], ['Niš', 43.3209, 21.8958], ['Kragujevac', 44.0128, 20.9114], ['Subotica', 46.1003, 19.6658], ['Zrenjanin', 45.3816, 20.3906], ['Pančevo', 44.8708, 20.6403], ['Čačak', 43.8914, 20.3497], ['Novi Pazar', 43.1367, 20.5122], ['Kraljevo', 43.7258, 20.6896], ['Smederevo', 44.6628, 20.93], ['Leskovac', 42.9981, 21.9461], ['Valjevo', 44.2751, 19.8982], ['Kruševac', 43.58, 21.3339], ['Vranje', 42.5514, 21.9003], ['Šabac', 44.7489, 19.6908], ['Užice', 43.8586, 19.8488], ['Sombor', 45.7742, 19.1122], ['Požarevac', 44.6194, 21.1869], ['Pirot', 43.1531, 22.5861], ['Zaječar', 43.9036, 22.2847], ['Kikinda', 45.8297, 20.4653], ['Sremska Mitrovica', 44.9764, 19.6122], ['Jagodina', 43.9771, 21.2612], ['Vršac', 45.1167, 21.3036], ['Bor', 44.0747, 22.0959], ['Ruma', 45.008, 19.8222], ['Inđija', 45.0482, 20.0816], ['Stara Pazova', 44.9853, 20.1608], ['Bačka Palanka', 45.2508, 19.3919], ['Vrbas', 45.5717, 19.6403], ['Paraćin', 43.86, 21.4078], ['Aleksinac', 43.5417, 21.7078], ['Prokuplje', 43.2342, 21.5881], ['Loznica', 44.5339, 19.2247], ['Obrenovac', 44.655, 20.2], ['Lazarevac', 44.38, 20.2567], ['Mladenovac', 44.4378, 20.6922], ['Gornji Milanovac', 44.0253, 20.4617], ['Aranđelovac', 44.3069, 20.56], ['Zlatibor', 43.7292, 19.7003], ['Kopaonik', 43.2856, 20.8111], ['Vrnjačka Banja', 43.6231, 20.8931], ['Šid', 45.1283, 19.2264], ['Bačka Topola', 45.815, 19.635], ['Senta', 45.9275, 20.0772], ['Bečej', 45.6164, 20.0489], ['Ćuprija', 43.9275, 21.37], ['Negotin', 44.2267, 22.5308], ['Knjaževac', 43.5667, 22.2567], ['Preševo', 42.3089, 21.65], ['Ivanjica', 43.5811, 20.2297], ['Prijepolje', 43.3897, 19.6489], ['Kovin', 44.7475, 20.9761], ['Velika Plana', 44.3336, 21.0756], ['Lapovo', 44.1842, 21.1033], ['Doljevac', 43.1967, 21.8322], ['Dimitrovgrad', 43.0161, 22.7753], ['Horgoš', 46.1564, 19.9725], ['Batrovci', 45.0517, 19.1047], ['Sokobanja', 43.6439, 21.8745]];
  var CYRL = { lj: 'љ', nj: 'њ', 'dž': 'џ', a: 'а', b: 'б', c: 'ц', 'č': 'ч', 'ć': 'ћ', d: 'д', 'đ': 'ђ', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'ј', k: 'к',
    l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', r: 'р', s: 'с', 'š': 'ш', t: 'т', u: 'у', v: 'в', z: 'з', 'ž': 'ж' };
  // a town of the list in Serbian Cyrillic on the Russian page (Photon's own names there are Serbian Cyrillic too)
  function townName(n) {
    if (lang() !== 'ru') return n;
    return n.replace(/lj|nj|dž|[a-zčćđšž]/gi, function (m) { var l = m.toLowerCase(), t = CYRL[l]; return t == null ? m : m.charAt(0) === m.charAt(0).toLowerCase() ? t : t.toUpperCase(); });
  }
  function townHits(q) {
    var k = sfold(q), ex = [], pre = [];
    if (k.length < 3) return [];
    TOWNS.forEach(function (t) { var n = sfold(t[0]); if (n === k) ex.push(t); else if (n.indexOf(k) === 0) pre.push(t); });
    return ex.concat(pre).slice(0, 3);
  }
  function geoTowns(q, list) {
    var top = [];
    townHits(q).forEach(function (t) {
      var pt = { lat: t[1], lon: t[2] }, n = sfold(t[0]), at = -1;
      for (var i = 0; i < list.length && at < 0; i++) {
        var x = list[i];
        if ((sfold(x.label.split(',')[0]) === n && distKm(x.pt, pt) < 15) || (x.rk <= 1 && distKm(x.pt, pt) < 4)) at = i;
      }
      top.push(at >= 0 ? list.splice(at, 1)[0] : { label: townName(t[0]), pt: pt });
    });
    return top.concat(list);
  }
  function rtResolve(q) { return geoSearch(q, true).then(function (r) { if (!r.length) throw rtErr('nf', q); return r[0]; }); }
  function rtMe() {
    return new Promise(function (ok, no) {
      if (!navigator.geolocation) { no(rtErr('unavail')); return; }
      navigator.geolocation.getCurrentPosition(function (p) { ok({ label: '', pt: { lat: p.coords.latitude, lon: p.coords.longitude } }); },
        function (e) { no(rtErr(e && e.code === 1 ? 'denied' : 'unavail')); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
    });
  }
  function rtFetch(a, b) {
    var ll = function (p) { return p.lon.toFixed(5) + ',' + p.lat.toFixed(5); };
    return fetch(RT_OSRM + ll(a) + ';' + ll(b) + '?overview=full&geometries=geojson&alternatives=false&steps=false', { credentials: 'omit' })
      .then(function (r) { return r.ok || r.status === 400 ? r.json() : null; }, function () { throw rtErr('net'); })
      .then(function (j) {
        if (!j) throw rtErr('net');
        if (j.code !== 'Ok' || !j.routes || !j.routes.length) throw rtErr('noroute');
        var x = j.routes[0];
        return { km: x.distance / 1000, min: x.duration / 60, line: x.geometry.coordinates };
      });
  }
  // the route on a flat plane in km; points closer than 150 m to the last kept one are skipped; a = along the route,
  // scaled to the router's own length (the same as rtGeom/rtDist in map.js on blokvolt.rs)
  function rtGeom(R) {
    var L = R.line, lat0 = L[Math.floor(L.length / 2)][1] * Math.PI / 180, kx = 111.32 * Math.cos(lat0), ky = 110.57;
    var P = [], bb = [Infinity, Infinity, -Infinity, -Infinity], acc = 0, prev = null;
    L.forEach(function (c, i) {
      var p = { x: c[0] * kx, y: c[1] * ky };
      if (prev) {
        var dd = Math.sqrt((p.x - prev.x) * (p.x - prev.x) + (p.y - prev.y) * (p.y - prev.y));
        if (dd < 0.15 && i < L.length - 1) return;
        acc += dd;
      }
      p.a = acc; P.push(p); prev = p;
      bb[0] = Math.min(bb[0], p.x); bb[1] = Math.min(bb[1], p.y); bb[2] = Math.max(bb[2], p.x); bb[3] = Math.max(bb[3], p.y);
    });
    return { P: P, kx: kx, ky: ky, bb: bb, k: acc > 0 ? R.km / acc : 1 };
  }
  function rtDist(G, s) {
    var x = s.lon * G.kx, y = s.lat * G.ky;
    if (x < G.bb[0] - RT_MAXR || x > G.bb[2] + RT_MAXR || y < G.bb[1] - RT_MAXR || y > G.bb[3] + RT_MAXR) return null;
    var P = G.P, best = Infinity, at = 0, i;
    if (P.length === 1) best = (x - P[0].x) * (x - P[0].x) + (y - P[0].y) * (y - P[0].y);
    for (i = 1; i < P.length; i++) {
      var a = P[i - 1], b = P[i], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      var t = l2 ? ((x - a.x) * dx + (y - a.y) * dy) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      var qx = a.x + t * dx - x, qy = a.y + t * dy - y, dd = qx * qx + qy * qy;
      if (dd < best) { best = dd; at = a.a + t * Math.sqrt(l2); }
    }
    var dk = Math.sqrt(best);
    return dk <= RT_MAXR ? { d: dk, at: at * G.k } : null;
  }
  function rtUsable(s) {
    if ((s.dc || 0) < 50 || isOff(s) || (teslaOnly(s) && !teslaCar()) || typeof s.lat !== 'number' || typeof s.lon !== 'number' || !isFinite(s.lat) || !isFinite(s.lon)) return false;
    var car = carSpec();
    return !car || dcUsable(s, car);
  }
  function rtList() {
    var all = (RT.cand || []).filter(function (x) { return x.d <= RT.r && rtUsable(x.s); }).sort(function (a, b) { return a.at - b.at || a.d - b.d; });
    var ok = all.filter(function (x) { return ver(x.s) === 'ok'; });
    var every = !state.ok && (RT.nep || !ok.length);
    return { rows: every ? all : ok, every: every, more: !every && !state.ok ? all.length - ok.length : 0 };
  }
  function rtDur(min) {
    var m = Math.max(1, Math.round(min / 5) * 5), h = Math.floor(m / 60);
    return h ? fill(T('rt_h'), { h: h, m: m % 60 }) : fill(T('rt_m'), { m: m });
  }
  function rtGap(rows) {
    if (!RT.route) return 0;
    var last = 0, g = 0;
    rows.forEach(function (x) { g = Math.max(g, x.at - last); last = x.at; });
    return Math.max(g, RT.route.km - last);
  }
  function rtRow(x) {
    var s = x.s, k = kind(s), pw = power(s), ps = priceShort(s), a = navPref(), tags = [];
    if (ver(s) !== 'ok') tags.push('<span class="evm-tag warn">' + IC.warn + esc(T('v_nep')) + '</span>');
    if (closedNow(s)) tags.push('<span class="evm-tag">' + IC.clock + esc(T('closed_now')) + '</span>');
    if (s.ax && s.ax.t) tags.push('<span class="evm-tag">' + esc(tr(s.ax.t)) + '</span>');
    else if (s.acc === 'customers') tags.push('<span class="evm-tag">' + esc(T('customers')) + '</span>');
    var off = x.d < 0.3 ? T('rt_on') : fill(T('rt_off'), { d: fmtDist(x.d) });
    return '<li class="evm-nr evm-rt-row">' +
      '<button class="evm-nr-main" type="button" data-rt-open="' + esc(s.id) + '"><span class="evm-dot ' + k + (ver(s) === 'nep' ? ' nep' : '') + '">' + (pw ? Math.round(pw) : '') + '</span>' +
      '<span class="evm-nr-nm"><b>' + esc(title(s)) + '</b><span class="evm-nr-sb">' + esc([netName(s), place(s)].filter(Boolean).join(' · ')) + '</span>' +
      '<span class="evm-nr-meta"><b>' + esc(fill(T('rt_at'), { km: fmt(x.at, 0) })) + '</b> · ' + esc(off) + (ps.t ? ' · ' + esc(ps.t) : '') + '</span></span></button>' +
      '<a class="evm-btn sm evm-nr-go" href="' + esc(navUrl(a, s)) + '" target="_blank" rel="noopener" data-nav="' + a + '" aria-label="' +
      esc(fill(T('nr_nav_to'), { t: title(s), d: fmt(x.at, 0) + ' ' + kmU() })) + '">' + IC.nav + '<span>' + esc(T('navigate')) + '</span></a>' +
      (tags.length ? '<div class="evm-tags evm-nr-tags">' + tags.slice(0, 2).join('') + '</div>' : '') + '</li>';
  }
  function rtDraw(rows) {
    if (!map || !map.getSource('rt')) return;
    var R = RT.route;
    map.getSource('rt').setData(R ? { type: 'Feature', geometry: { type: 'LineString', coordinates: R.line }, properties: {} } : FC0);
    map.getSource('rte').setData(R ? { type: 'FeatureCollection', features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: R.line[0] }, properties: { e: 'a' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: R.line[R.line.length - 1] }, properties: { e: 'b' } }] } : FC0);
    map.getSource('rts').setData(R && rows ? { type: 'FeatureCollection', features: rows.map(function (x) { return feat(x.s); }) } : FC0);
  }
  function rtClear() {
    RT.shown = false; RT.min = false;
    if (map && map.getSource('rt')) { map.getSource('rt').setData(FC0); map.getSource('rte').setData(FC0); map.getSource('rts').setData(FC0); }
  }
  function rtFit() {
    if (!map || !RT.route || !window.maplibregl) return;
    var L = RT.route.line, b = new window.maplibregl.LngLatBounds(L[0], L[0]);
    L.forEach(function (c) { b.extend(c); });
    var pad = !mobile() ? { top: 76, bottom: 60, left: 440, right: 64 } : root.classList.contains('evm-full') ? { top: 150, bottom: 140, left: 40, right: 40 } : { top: 50, bottom: 76, left: 30, right: 30 };
    map.fitBounds(b, { padding: pad, maxZoom: 13, duration: 900 });
  }
  function rtBtnPaint() {
    var b = root.querySelector('.evm-rt');
    if (!b) return;
    var on = !!(RT.route && RT.to);
    b.querySelector('.evm-car-l').textContent = T('rt_btn_l');
    b.querySelector('.evm-car-v').textContent = on ? fill(T('rt_btn_set'), { t: RT.to.label.split(',')[0], n: rtList().rows.length }) : T('rt_btn_v');
    b.classList.toggle('on', on);
  }
  var RT_ERR = { nf: 'rt_nf', denied: 'rt_denied', unavail: 'rt_unavail', noroute: 'rt_noroute', same: 'rt_same', need: 'rt_need', net: 'rt_err' };
  function rtBody(fit) {
    var box = $card.querySelector('.evm-rt-res');
    if (!box) return;
    var h = '';
    if (RT.wait) h = '<p class="evm-nr-wait" role="status"><span class="evm-nr-spin" aria-hidden="true"></span>' + esc(T('rt_wait')) + '</p>';
    else if (RT.err) h = '<p class="evm-nr-msg" role="alert">' + esc(fill(T(RT_ERR[RT.err] || 'rt_err'), { q: RT.errq || '' })) + '</p>';
    else if (RT.route) {
      var r = rtList(), R = RT.route, car = carSpec(), a = navPref(), gap = rtGap(r.rows);
      var out = R.line.some(function (c) { return c[0] < SRB[0][0] - 0.1 || c[0] > SRB[1][0] + 0.1 || c[1] < SRB[0][1] - 0.1 || c[1] > SRB[1][1] + 0.1; });
      h = '<p class="evm-rt-sum"><b>' + esc(fmt(R.km, 0) + ' ' + kmU()) + '</b> · ' + esc(rtDur(R.min)) + '</p>' +
        '<button class="evm-btn evm-rt-mapbtn" type="button" data-rt="map">' + IC.road + '<span>' + esc(T('rt_map')) + '</span></button>' +
        '<p class="evm-addr">' + esc(fill(T(r.every ? 'rt_sub_all' : 'rt_sub'), { r: RT.r })) + (car ? ' ' + esc(fill(T('rt_car'), { car: carName(car) })) : '') + '</p>' +
        '<div class="evm-nr-chips" role="group" aria-label="' + esc(T('rt_r_l')) + '">' + RT_RS.map(function (x) { return '<button class="evm-chip" type="button" data-rt-r="' + x + '" aria-pressed="' + (x === RT.r) + '">' + esc(fill(T('rt_r'), { r: x })) + '</button>'; }).join('') + '</div>' +
        (r.rows.length ? '<ol class="evm-nrl">' + r.rows.map(rtRow).join('') + '</ol>' : '<p class="evm-nr-msg">' + esc(fill(T('rt_none'), { r: RT.r })) + '</p>') +
        (r.more ? '<p class="evm-nr-more"><button class="evm-lnk" type="button" data-rt="nep">' + esc(fill(T('rt_nep'), { n: r.more })) + '</button></p>' : '') +
        (gap >= 100 ? '<p class="evm-nr-msg evm-rt-gap">' + IC.warn + '<span>' + esc(fill(T('rt_gap'), { x: fmt(gap, 0) + ' ' + kmU() })) + '</span></p>' : '') +
        (out ? '<p class="evm-nr-msg">' + esc(T('rt_area')) + '</p>' : '') +
        '<a class="evm-btn evm-rt-dest" href="' + esc(navUrl(a, RT.to.pt)) + '" target="_blank" rel="noopener" data-nav="' + a + '">' + IC.nav + '<span>' + esc(T('rt_dest')) + '</span></a>';
      rtDraw(r.rows);
      RT.shown = true;
      if (fit) rtFit();
    }
    box.innerHTML = h + '<p class="evm-nr-note">' + esc(T('rt_privacy')) + '</p>' +
      '<p class="evm-nr-note evm-rt-attr">' + esc(T('rt_attr')) + ' · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">' + esc(T('rt_fix')) + '</a></p>';
    rtBtnPaint();
  }
  function rtField(id, lab, ph, val) {
    return '<div class="evm-rt-f"><label for="' + id + '">' + esc(lab) + '</label><div class="evm-rt-in"><input id="' + id + '" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="' + esc(ph) + '" value="' + esc(val) + '"' +
      ' role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="' + id + '-l">' +
      (id === 'evm-rt-from' ? '<button class="evm-rt-loc" type="button" data-rt="me" title="' + esc(T('rt_me')) + '" aria-label="' + esc(T('rt_me')) + '">' + IC.loc + '</button>' : '') +
      '</div><ul class="evm-rt-sug" id="' + id + '-l" role="listbox" hidden></ul></div>';
  }
  function rtPanel() {
    rtPopClose();
    var was = !!sel || nearOpen || carOpen || rtOpen;
    carOpen = false;
    if (sel) { sel = null; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } renderList(); }
    nearOpen = false; cardNear = false; cardRt = false; rtOpen = true; RT.min = false;
    if (map && map.getSource('sel')) map.getSource('sel').setData(FC0);
    $card.innerHTML = '<div class="evm-cc evm-rtp" role="dialog" aria-label="' + esc(T('rt_title')) + '"><span class="evm-grab" aria-hidden="true"></span>' +
      '<button class="evm-x" type="button" aria-label="' + esc(T('close')) + '">' + IC.x + '</button><h2>' + esc(T('rt_title')) + '</h2>' +
      '<p class="evm-addr">' + esc(T('rt_lead')) + '</p><p class="evm-nr-note evm-rt-tip">' + esc(T('rt_tip')) + '</p><form class="evm-rt-form" novalidate>' +
      rtField('evm-rt-from', T('rt_from'), T('rt_me'), RT.from ? RT.from.label : '') + rtField('evm-rt-to', T('rt_to'), T('rt_to_ph'), RT.to ? RT.to.label : '') +
      '<button class="evm-btn pri evm-rt-go" type="submit">' + IC.road + '<span>' + esc(T('rt_go')) + '</span></button></form><div class="evm-rt-res" aria-live="polite"></div></div>';
    $card.hidden = false;
    root.classList.add('evm-open');
    if (mobile()) lock(true);
    rtBody(!!RT.route);
    if (!was) {
      $card.scrollTop = 0;
      var f = $card.querySelector(RT.to || mobile() ? '.evm-x' : '#evm-rt-to');
      if (f && f.focus) f.focus({ preventScroll: true });
    }
  }
  function rtClose() {
    rtOpen = false;
    RT.job = null;
    $card.hidden = true;
    $card.innerHTML = '';
    root.classList.remove('evm-open');
    if (!root.classList.contains('evm-full')) lock(false);
    rtClear();
    var b = root.querySelector('.evm-rt');
    if (b && !mobile() && b.focus) b.focus({ preventScroll: true });
  }
  function rtRun() {
    var fin = $card.querySelector('#evm-rt-from'), tin = $card.querySelector('#evm-rt-to');
    if (!fin || !tin) return;
    rtSugHide();
    var fq = fin.value.trim(), tq = tin.value.trim(), job = RT.job = {}, to, from;
    RT.err = ''; RT.errq = '';
    if (!tq) { RT.route = null; RT.err = 'need'; rtClear(); rtBody(); tin.focus(); return; }
    RT.wait = true; rtBody();
    (RT.to && RT.to.pt && RT.to.label === tq ? Promise.resolve(RT.to) : rtResolve(tq)).then(function (x) {
      to = x;
      return !fq ? rtMe() : RT.from && RT.from.pt && RT.from.label === fq ? RT.from : rtResolve(fq);
    }).then(function (x) {
      from = x;
      if (RT.job !== job) return null;
      if (distKm(from.pt, to.pt) < 0.3) throw rtErr('same');
      return rtFetch(from.pt, to.pt);
    }).then(function (R) {
      if (!R || RT.job !== job) return;
      var G = rtGeom(R), cand = [];
      ST.forEach(function (s) { if ((s.dc || 0) >= 50) { var x = rtDist(G, s); if (x) cand.push({ s: s, d: x.d, at: x.at }); } });
      RT.from = fq ? from : null; RT.to = to; RT.route = R; RT.cand = cand; RT.nep = false; RT.wait = false;
      if (!fq) { me = from.pt; showMe(); }
      if (tin.isConnected && tin.value.trim() === tq) tin.value = to.label;
      if (fq && fin.isConnected && fin.value.trim() === fq) fin.value = from.label;
      rtBody(true);
    }).catch(function (e) {
      if (RT.job !== job) return;
      RT.wait = false; RT.route = null; RT.err = (e && e.code) || 'net'; RT.errq = (e && e.q) || '';
      rtClear(); rtBody();
    });
  }
  var rtT = 0;
  function rtSugHide() {
    [].forEach.call($card.querySelectorAll('.evm-rt-sug'), function (u) { u.hidden = true; u.innerHTML = ''; });
    [].forEach.call($card.querySelectorAll('.evm-rt-in input'), function (i) { i.setAttribute('aria-expanded', 'false'); });
  }
  function rtSug(inp) {
    clearTimeout(rtT);
    var key = inp.id === 'evm-rt-from' ? 'from' : 'to', q = inp.value.trim(), ul = d.getElementById(inp.id + '-l');
    if (RT[key] && RT[key].label !== q) RT[key] = null;
    if (q.length < 3 || !ul) { if (ul) { ul.hidden = true; ul.innerHTML = ''; } return; }
    rtT = setTimeout(function () {
      geoSearch(q).then(function (list) {
        if (!inp.isConnected || inp.value.trim() !== q || d.activeElement !== inp) return;
        RT.sug = list;
        ul.innerHTML = list.map(function (x, i) { return '<li role="option"><button type="button" data-sug="' + i + '" data-for="' + key + '">' + IC.pin + '<span>' + esc(x.label) + '</span></button></li>'; }).join('');
        ul.hidden = !list.length;
        inp.setAttribute('aria-expanded', String(!!list.length));
      }, function () {});
    }, 300);
  }
  function rtClick(t) {
    if (!rtOpen) {
      if (sel && cardRt && t.closest('[data-rt="back"]')) { rtPanel(); return true; }
      return false;
    }
    var sg = t.closest('[data-sug]');
    if (sg) {
      var x = RT.sug && RT.sug[+sg.getAttribute('data-sug')], k0 = sg.getAttribute('data-for');
      if (x) {
        RT[k0] = x;
        var inp = $card.querySelector(k0 === 'from' ? '#evm-rt-from' : '#evm-rt-to');
        if (inp) inp.value = x.label;
        rtSugHide();
        var ti = $card.querySelector('#evm-rt-to');
        if (k0 === 'to' || (ti && ti.value.trim())) rtRun(); else if (ti) ti.focus();
      }
      return true;
    }
    var op = t.closest('[data-rt-open]');
    if (op) { var s = BYID[op.getAttribute('data-rt-open')]; if (s) openCard(s, true, 'rt'); return true; }
    var rr = t.closest('[data-rt-r]');
    if (rr) { RT.r = +rr.getAttribute('data-rt-r'); rtBody(false); return true; }
    var b = t.closest('[data-rt]');
    if (!b) { if (!t.closest('.evm-rt-f')) rtSugHide(); return false; }
    var k = b.getAttribute('data-rt');
    if (k === 'nep') { RT.nep = true; rtBody(false); }
    else if (k === 'me') { var fi = $card.querySelector('#evm-rt-from'), tt = $card.querySelector('#evm-rt-to'); if (fi) { fi.value = ''; RT.from = null; } if (tt && tt.value.trim()) rtRun(); else if (tt) tt.focus(); }
    else if (k === 'map') {
      // phone: the sheet covers the map — hide it and keep the route; a tap on a charger opens its card with „← back“
      rtOpen = false; RT.min = true;
      $card.hidden = true; $card.innerHTML = '';
      root.classList.remove('evm-open');
      if (!root.classList.contains('evm-full')) lock(false);
      var mb = $('.evm-mapbox');
      if (mb && mb.scrollIntoView) mb.scrollIntoView({ behavior: 'smooth', block: 'center' });
      rtFit();
    }
    return true;
  }
  $card.addEventListener('submit', function (e) { if (e.target.closest('.evm-rt-form')) { e.preventDefault(); rtRun(); } });
  $card.addEventListener('input', function (e) { if (e.target.closest && e.target.closest('.evm-rt-in')) rtSug(e.target); });
  $card.addEventListener('keydown', function (e) {
    var t = e.target;
    if (e.key === 'Escape' && t.closest('.evm-rt-f') && $card.querySelector('.evm-rt-sug:not([hidden])')) { rtSugHide(); e.stopPropagation(); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && t.closest('.evm-rt-f')) {
      var box = t.closest('.evm-rt-f'), bs = [].slice.call(box.querySelectorAll('.evm-rt-sug button'));
      if (!bs.length) return;
      e.preventDefault();
      var i = bs.indexOf(t), n = e.key === 'ArrowDown' ? i + 1 : i - 1;
      if (n < 0) box.querySelector('input').focus(); else bs[Math.min(n, bs.length - 1)].focus();
    }
  });

  $card.addEventListener('click', function (e) {
    var t = e.target;
    if (t === $card || t.closest('.evm-x')) { closeCard(); return; }
    var nv = t.closest('a[data-nav]');
    if (nv) { NAV_PREF = nv.getAttribute('data-nav'); return; }
    if (rtClick(t)) return;
    if (nearClick(t)) return;
    if (t.closest('[data-car-open]')) { openCar(); return; }
    var cb = t.closest('button[data-car]');
    if (cb && carOpen) {
      var k = cb.getAttribute('data-car');
      if (k === 'save') {
        var md = $card.querySelector('[data-car="md"]'), cons = $card.querySelector('[data-car="cons"]'), cab = $card.querySelector('[data-car="cab"]'), opt = $card.querySelector('[data-car="opt"]');
        if (!md || !md.value) return;
        var cv = parseFloat(String((cons && cons.value) || '').replace(',', '.'));
        CAR = { id: md.value, cons: cv >= 8 && cv <= 40 ? cv : null, cab: !!(cab && cab.checked), opt: !!(opt && opt.checked) };
        carChanged();
        closeCar();
      } else if (k === 'clear') { CAR = null; state.cheap = false; carChanged(); closeCar(); }
      return;
    }
    var b = t.closest('[data-copy]');
    if (b) {
      var txt = b.getAttribute('data-copy'), lbl = b.querySelector('span');
      var ok = function () { lbl.textContent = T('copied_ll'); setTimeout(function () { if (b.isConnected) lbl.textContent = T('copy'); }, 2500); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, function () { window.prompt(T('copy'), txt); }); else window.prompt(T('copy'), txt);
      return;
    }
    var sh = t.closest('[data-share]');
    if (sh && sel) share(sel, sh);
  });

  // ---------- the destination picked on the map (owner's request 26.10.2026; the same as map.js on blokvolt.rs) ----------
  // A tap on the name of a city, town or village of the base map, a long press (touch, ~550 ms without moving) or a right
  // click anywhere opens a small popup at that place: its name, „Punjači na putu dovde“ (the route from the visitor's
  // location or the start already set) and „Polazak odavde“. A tapped name comes from the map tiles (nothing is sent); a
  // pressed point is named by Photon's reverse lookup (the browser sends Photon that point), or „Izabrana tačka“ when that
  // fails. A long press on a charger opens the charger, as a tap does.
  var RT_REV = 'https://photon.komoot.io/reverse', PLACE_CLS = { city: 1, town: 1, village: 1, hamlet: 1, suburb: 1 }, CYR_RE = /[Ѐ-ӿ]/;
  var rtPop = null, lpAt = 0;
  function coarse() { return !!(window.matchMedia && matchMedia('(pointer: coarse)').matches); }
  // the label's name in the page language, as labelLang() draws it: Latin script on the Serbian and English page
  function placeName(p) {
    if (lang() === 'ru') return String(p['name:ru'] || p['name:sr'] || p.name || p['name:latin'] || '').trim();
    var n = (lang() === 'en' && (p['name:en'] || p.name_en)) || p['name:sr-Latn'] || latn(p.name || '');
    if (!n || CYR_RE.test(n)) n = p['name:latin'] || p.name_int || n;
    return String(n || '').trim();
  }
  function placeAt(p) {
    var r = coarse() ? 10 : 4, fs = [], f = null;
    try { fs = map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]]); } catch (e) { return null; }
    for (var i = 0; i < fs.length && !f; i++) {
      var x = fs[i];
      if (x.sourceLayer === 'place' && x.properties && PLACE_CLS[x.properties['class']] && x.geometry && x.geometry.type === 'Point') f = x;
    }
    var name = f && placeName(f.properties);
    return name ? { label: name, pt: { lon: +f.geometry.coordinates[0], lat: +f.geometry.coordinates[1] } } : null;
  }
  function ptLabel(pt) { return T('rt_pt') + ' ' + pt.lat.toFixed(4) + ' / ' + pt.lon.toFixed(4); }
  function geoRev(pt) {
    var u = RT_REV + '?lat=' + pt.lat.toFixed(5) + '&lon=' + pt.lon.toFixed(5) + '&limit=1&lang=' + (lang() === 'ru' ? 'default' : 'en');
    var ctl = window.AbortController ? new AbortController() : null, tm = setTimeout(function () { if (ctl) ctl.abort(); }, 6000);
    return fetch(u, { signal: ctl ? ctl.signal : undefined, credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var f = j && (j.features || [])[0]; return (f && geoLabel(f)) || ptLabel(pt); }, function () { return ptLabel(pt); })
      .then(function (l) { clearTimeout(tm); return l; });
  }
  function rtPopClose() { if (rtPop) { var P = rtPop; rtPop = null; P.pop.remove(); } }
  function rtPopPaint() {
    var P = rtPop;
    if (!P) return;
    var t = P.el.querySelector('.evm-pop-t'), go = P.el.querySelector('[data-pop="to"]'), c = P.label ? P.label.indexOf(',') : -1;
    t.innerHTML = P.label ? '<b>' + esc(c > 0 ? P.label.slice(0, c) : P.label) + '</b>' + (c > 0 ? '<span>' + esc(P.label.slice(c + 1).trim()) + '</span>' : '')
      : '<span class="evm-nr-spin" aria-hidden="true"></span><span>' + esc(T('rt_pop_wait')) + '</span>';
    t.className = 'evm-pop-t' + (P.label ? '' : ' is-wait');
    P.el.setAttribute('aria-label', P.label || T('rt_pop_wait'));
    go.setAttribute('aria-label', P.label ? fill(T('rt_pop_go_l'), { t: P.label.split(',')[0] }) : T('rt_pop_go'));
  }
  // how: 'label' (a name tapped), 'press' (long press), 'right' (right click)
  function rtPopOpen(pt, label, how) {
    rtPopClose();
    var el = d.createElement('div');
    el.className = 'evm-pop';
    el.setAttribute('role', 'dialog');
    el.innerHTML = '<button class="evm-pop-x" type="button" data-pop="x" aria-label="' + esc(T('close')) + '">' + IC.x + '</button><p class="evm-pop-t" aria-live="polite"></p>' +
      '<button class="evm-btn pri sm" type="button" data-pop="to">' + IC.road + '<span>' + esc(T('rt_pop_go')) + '</span></button>' +
      '<button class="evm-btn sm" type="button" data-pop="from">' + IC.pin + '<span>' + esc(T('rt_pop_from')) + '</span></button>';
    var pop = new window.maplibregl.Popup({ closeButton: false, closeOnClick: false, closeOnMove: false, focusAfterOpen: false, maxWidth: '280px', offset: 12, className: 'evm-popup' })
      .setLngLat([pt.lon, pt.lat]).setDOMContent(el).addTo(map);
    var P = rtPop = { pt: pt, label: label, how: how, el: el, pop: pop };
    pop.on('close', function () { if (rtPop === P) rtPop = null; });
    P.wait = label ? Promise.resolve(label) : geoRev(pt).then(function (l) { P.label = l; if (rtPop === P) rtPopPaint(); return l; });
    rtPopPaint();
    el.addEventListener('click', function (e) { var b = e.target.closest('[data-pop]'); if (b) rtPopPick(b.getAttribute('data-pop')); });
    el.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); rtPopClose(); map.getCanvas().focus(); } });
    // the keyboard reaches the buttons at once (a tap on a phone does not move the focus, so no keyboard pops up)
    if (!coarse()) el.querySelector('[data-pop="to"]').focus({ preventScroll: true });
  }
  function rtPopPick(k) {
    var P = rtPop;
    if (!P || k === 'x') { rtPopClose(); return; }
    P.wait.then(function (label) {
      if (rtPop !== P) return;
      rtPopClose();
      var x = { label: label, pt: P.pt };
      // a start typed in the open panel but not yet looked up is kept
      var fin = rtOpen && $card.querySelector('#evm-rt-from'), keep = fin && !RT.from ? fin.value.trim() : '';
      if (k === 'to') RT.to = x; else RT.from = x;
      rtPanel();
      var fi = $card.querySelector('#evm-rt-from'), ti = $card.querySelector('#evm-rt-to');
      if (keep && fi && k === 'to') fi.value = keep;
      if (k === 'to' || (ti && ti.value.trim())) rtRun();
      else if (ti && !mobile()) ti.focus({ preventScroll: true });
    });
  }
  // a tap that hit no charger: the name of a place under it, if any (the popup closes otherwise)
  function rtTapPlace(p) {
    var pl = placeAt(p);
    if (pl) rtPopOpen(pl.pt, pl.label, 'label'); else rtPopClose();
    return !!pl;
  }
  // long press (touch) and right click: a charger under it opens as with a tap; else the popup at the pressed point
  function rtPress(cx, cy, how) {
    if (!map || Date.now() - lpAt < 800) return;   // Android sends both the long press and a contextmenu
    lpAt = Date.now();
    var b = map.getCanvas().getBoundingClientRect(), p = new window.maplibregl.Point(cx - b.left, cy - b.top);
    if (mapTap(p)) return;
    var pl = placeAt(p);
    if (pl) { rtPopOpen(pl.pt, pl.label, how); return; }
    var ll = map.unproject(p);
    rtPopOpen({ lon: ll.lng, lat: ll.lat }, null, how);
  }
  // One-finger zoom (a tap, then the finger down again and dragged) is MapLibre's own tapDragZoom: finger up = zoom out,
  // finger down = zoom in, as in Google Maps (owner's wish 27.10.2026; MapLibre 5.24.0 already does this — checked in its
  // source and by scripts/qa/map_gesture_test.py). Such a second touch is never a long press: a touch within 500 ms and
  // 30 px of a short tap starts no timer and its contextmenu is ignored (the same as map.js on blokvolt.rs).
  function pressInit() {
    var box = map.getCanvasContainer(), tm = 0, sx = 0, sy = 0, tAt = 0, fired = false, upAt = 0, ux = 0, uy = 0, dbl = false, pas = { passive: true };
    function stop() { clearTimeout(tm); tm = 0; }
    box.addEventListener('touchstart', function (e) {
      var short = tm !== 0;
      stop();
      tAt = Date.now(); fired = false;
      if (e.touches.length !== 1) { dbl = false; return; }   // a pinch never opens it
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      dbl = !short && tAt - upAt < 500 && Math.abs(sx - ux) + Math.abs(sy - uy) < 30;
      upAt = 0;
      if (dbl) return;   // the second touch of a double tap or of the one-finger zoom
      tm = setTimeout(function () { tm = 0; fired = true; rtPress(sx, sy, 'press'); }, 550);
    }, pas);
    box.addEventListener('touchmove', function (e) {
      if (tm && (e.touches.length !== 1 || Math.abs(e.touches[0].clientX - sx) + Math.abs(e.touches[0].clientY - sy) > 10)) stop();
    }, pas);
    // a finger lifted after a long press may still send a click: it must not close the popup that just opened
    // a short tap that did not move (its timer still running) is remembered for the double-tap check above
    box.addEventListener('touchend', function (e) {
      if (tm && !e.touches.length && Date.now() - tAt < 500) { upAt = Date.now(); ux = sx; uy = sy; }
      stop(); if (fired) lpAt = Date.now();
    }, pas);
    box.addEventListener('touchcancel', function () { stop(); upAt = 0; }, pas);
    // the browser's own menu never opens over the map (right click, and the long press of Android)
    box.addEventListener('contextmenu', function (e) {
      e.preventDefault(); stop();
      var touch = Date.now() - tAt < 1500;
      if (touch && dbl) return;
      rtPress(e.clientX, e.clientY, touch ? 'press' : 'right');
    });
    map.on('dragstart', stop);
    map.on('zoomstart', stop);
  }
  // a tap looks at a small box around the finger (larger on touch screens): one charger opens its card, several zoom
  // in on them (at least two steps, at most zoom 14); from zoom 13 the dot nearest to the tap opens. true = a charger hit.
  function mapTap(p) {
    var r = coarse() ? 14 : 8;
    var hit = map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: ['pt'] });
    if (!hit.length) return false;
    rtPopClose();
    var ids = {}, n = 0, z0 = map.getZoom();
    hit.forEach(function (x) { if (!ids[x.properties.id]) { ids[x.properties.id] = 1; n++; } });
    if (n > 1 && z0 < 13) {
      var b = new window.maplibregl.LngLatBounds();
      hit.forEach(function (x) { b.extend(x.geometry.coordinates); });
      var cam = map.cameraForBounds(b, { padding: 60 });
      userMove = true;
      map.easeTo({ center: b.getCenter(), zoom: Math.min(14, Math.max(z0 + 2, cam && isFinite(cam.zoom) ? cam.zoom : 0)) });
      return true;
    }
    var f = hit[0], bd = Infinity;
    hit.forEach(function (x) {
      var q = map.project(x.geometry.coordinates), dd = (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y);
      if (dd < bd) { bd = dd; f = x; }
    });
    var s = BYID[f.properties.id];
    if (s) openCard(s, false);
    return true;
  }

  // ---------- map ----------
  function feat(s) {
    var v = ver(s), k = kind(s), p = k === 'tesla' ? 'T' : (Math.round(power(s)) || ''), pp = pinPrice(s);
    // s._p: the pin moved apart from another one (spread)
    return { type: 'Feature', geometry: { type: 'Point', coordinates: s._p || [s.lon, s.lat] },
      properties: { id: s.id, k: k, v: v, p: String(p), pl: pp.t, pc: pp.c, cl: closedNow(s) ? 1 : 0 } };
  }
  // Pins that would overlap at street zoom (two chargers at one car park, one place in two lists) are drawn a little apart,
  // each with a thin line to its real place (layer pt-leg), so that every pin, its power and its price can be seen and tapped
  // (28.10.2026, as on blokvolt.rs/mapa). Two pins end up at least SEP pixels apart, centre to centre, at zoom 16 (the pin is
  // 32 px across there): about 30 m at Serbia's latitude, less than a pixel on the country view. Only the drawing moves (s._p);
  // distances, the card, navigation and the list use the real place.
  var SEP = 35, M_PX16 = 40075016.7 / (512 * 65536), LAT_M = 110574, LON_M = 111320;   // M_PX16: metres per pixel, zoom 16, equator
  function spread(list) {
    ST.forEach(function (s) { s._p = null; });
    var pts = list.map(function (s) { return { s: s, lon: s.lon, lat: s.lat }; });
    // a pair's distance in metres in its own local frame (the scale of a degree of longitude changes with the latitude)
    var vec = function (a, b) { var c = Math.cos((a.lat + b.lat) * Math.PI / 360); return [(b.lon - a.lon) * LON_M * c, (b.lat - a.lat) * LAT_M, c]; };
    var G = {}, CELL = 0.001, pairs = [], it, moved;   // cells of about 80 × 110 m: a pair that could touch is in neighbouring cells
    pts.forEach(function (p, i) { var k = Math.floor(p.lon / CELL) + ',' + Math.floor(p.lat / CELL); (G[k] = G[k] || []).push(i); });
    pts.forEach(function (p, i) {
      var gx = Math.floor(p.lon / CELL), gy = Math.floor(p.lat / CELL), a, b;
      for (a = gx - 1; a <= gx + 1; a++) for (b = gy - 1; b <= gy + 1; b++) (G[a + ',' + b] || []).forEach(function (j) {
        if (j <= i) return;
        var v = vec(p, pts[j]);
        if (Math.sqrt(v[0] * v[0] + v[1] * v[1]) < 2 * SEP * M_PX16 * v[2]) pairs.push([i, j]);
      });
    });
    if (!pairs.length) return;
    // push the pairs that are too close apart until none is (always in the same order, so the drawing never jumps)
    for (it = 0; it < 200; it++) {
      moved = false;
      pairs.forEach(function (q, n) {
        var a = pts[q[0]], b = pts[q[1]], v = vec(a, b), D = SEP * M_PX16 * v[2], ux = v[0], uy = v[1], dd = Math.sqrt(ux * ux + uy * uy), t, m;
        if (dd >= D - 0.01) return;
        if (dd < 0.01) { t = (n * 2.39996 + 0.7) % (2 * Math.PI); ux = Math.cos(t); uy = Math.sin(t); } else { ux /= dd; uy /= dd; }   // one place: any direction
        m = (D - dd) / 2 + 0.01;
        a.lon -= ux * m / (LON_M * v[2]); a.lat -= uy * m / LAT_M; b.lon += ux * m / (LON_M * v[2]); b.lat += uy * m / LAT_M;
        moved = true;
      });
      if (!moved) break;
    }
    pts.forEach(function (p) { var v = vec(p.s, p); if (Math.sqrt(v[0] * v[0] + v[1] * v[1]) > 0.3) p.s._p = [p.lon, p.lat]; });
  }
  // the thin lines from a moved pin to its real place
  function legs() {
    return { type: 'FeatureCollection', features: ST.filter(function (s) { return s._p; }).map(function (s) {
      return { type: 'Feature', geometry: { type: 'LineString', coordinates: [[s.lon, s.lat], s._p] }, properties: {} }; }) };
  }
  function data() { return { type: 'FeatureCollection', features: visible().map(feat) }; }
  function setSt() {
    spread(visible());
    if (map && map.getSource('st')) map.getSource('st').setData(data());
    if (map && map.getSource('leg')) map.getSource('leg').setData(legs());
  }
  function refresh() {
    state.lim = 20; setSt(); renderList();
    if (rtOpen && RT.route) rtBody(false); else if (RT.shown) rtDraw(rtList().rows);
    rtBtnPaint();
  }
  // the price capsule under a pin, as in the app: a rounded box that stretches around the text
  function capsule(color) {
    var r = 2, w = 32 * r, c = d.createElement('canvas'), x;
    c.width = w; c.height = w;
    x = c.getContext('2d');
    x.fillStyle = color;
    x.beginPath();
    if (x.roundRect) x.roundRect(0, 0, w, w, 8 * r); else x.rect(0, 0, w, w);
    x.fill();
    return { img: x.getImageData(0, 0, w, w), opt: { pixelRatio: r, stretchX: [[8 * r, 24 * r]], stretchY: [[8 * r, 24 * r]] } };
  }
  // the capsule reaches beyond its text 3 px up, 7 px to each side and 2 px down (icon-text-fit-padding: top, right, bottom, left)
  var CAP = [3, 7, 2, 7];
  // The places a capsule may take around its pin (text-variable-anchor-offset, in ems of the px-sized text), each 0.3 px clear
  // of the pin's cross (layers pt-box-h/-v, L as there): under, right, left, lower right, lower left, above, upper right, upper
  // left. An offset reaches the edge of the text's padded box; with text-padding = icon-padding = 1 px the capsule's box is
  // that box + CAP. MapLibre moves a 'top…' label up and a 'bottom…' label down by 7/24 em (its baseline correction); the
  // vertical offsets give that back. MapLibre lays a tile of zoom z out with the offsets of z and the pins' boxes of z + 1,
  // so the offsets of zoom z are made for L at z + 1 (L grows linearly from zoom 12 to 16).
  function capPlaces(L, px) {
    var S = 0.725 * L, b = 7 / 24, e = function (v) { return Math.round(v / px * 1000) / 1000; };
    var x = e(L + 0.3 + CAP[1]), ys = e(L + 0.3 + CAP[0]) + b, yn = e(L + 0.3 + CAP[2]) + b;
    var dx = e(S + 0.3 + CAP[1]), dys = e(S + 0.3 + CAP[0]) + b, dyn = e(S + 0.3 + CAP[2]) + b;
    return ['top', [0, ys], 'left', [x, 0], 'right', [-x, 0], 'top-left', [dx, dys], 'top-right', [-dx, dys], 'bottom', [0, -yn], 'bottom-left', [dx, -dyn], 'bottom-right', [-dx, -dyn]];
  }
  function srbBounds() { return new window.maplibregl.LngLatBounds(SRB[0], SRB[1]); }
  function initMap() {
    var ml = window.maplibregl;
    if (!ml || (ml.supported && ml.supported() === false)) throw new Error('no webgl');
    // on a computer the page scrolls over the map and Ctrl/⌘ + wheel (or a trackpad pinch) zooms; on a phone one finger moves the map
    map = new ml.Map({ container: $('.evm-map'), style: STYLE, bounds: SRB, fitBoundsOptions: { padding: 16 }, minZoom: 5, maxZoom: 18, attributionControl: false,
      dragRotate: false, pitchWithRotate: false, touchPitch: false, cooperativeGestures: !mobile() && !('ontouchstart' in window),
      locale: { 'NavigationControl.ZoomIn': T('zin'), 'NavigationControl.ZoomOut': T('zout'), 'CooperativeGesturesHandler.WindowsHelpText': T('coop_w'),
        'CooperativeGesturesHandler.MacHelpText': T('coop_m'), 'CooperativeGesturesHandler.MobileHelpText': T('coop_t') } });
    if (/[?&]qa=1\b/.test(location.search)) window.evmMap = map;
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
    renderStatic();
    map.on('load', function () {
      LBL = map.getStyle().layers.filter(function (y) {
        var tf = y.type === 'symbol' && y.layout && y.layout['text-field'];
        return tf && /name/.test(JSON.stringify(tf)) && !/"ref"|\{ref\}|housenumber/.test(JSON.stringify(tf));
      }).map(function (y) { return y.id; });
      labelLang();
      var ck = capsule(INK), cb = capsule(DEEP);
      if (!map.hasImage('evm-cap-k')) map.addImage('evm-cap-k', ck.img, ck.opt);
      if (!map.hasImage('evm-cap-b')) map.addImage('evm-cap-b', cb.img, cb.opt);
      // every charger at every zoom, no number clusters (owner's decision 20.10.2026, same as /mapa/ on blokvolt.rs):
      // small dots on the country view that grow with the zoom; working and confirmed above the faded ones, DC above AC
      spread(visible());
      map.addSource('st', { type: 'geojson', data: data() });
      map.addSource('leg', { type: 'geojson', data: legs() });
      map.addSource('sel', { type: 'geojson', data: { type: 'FeatureCollection', features: sel ? [feat(sel)] : [] } });
      map.addSource('me', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      var nep = ['==', ['get', 'v'], 'nep'], faded = ['any', nep, ['==', ['get', 'cl'], 1]];
      var zr = function (a, b, c, e, f) { return ['interpolate', ['linear'], ['zoom'], 5, a, 8, b, 11, c, 12, e, 16, f]; };
      // „Punjači na putu“: the route (violet, so it never reads as an AC charger) under everything, a halo under its fast chargers
      map.addSource('rt', { type: 'geojson', data: FC0 });
      map.addSource('rts', { type: 'geojson', data: FC0 });
      map.addSource('rte', { type: 'geojson', data: FC0 });
      map.addLayer({ id: 'rt-case', type: 'line', source: 'rt', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 5, 12, 10] } });
      map.addLayer({ id: 'rt-line', type: 'line', source: 'rt', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': VIOLET, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3, 12, 6], 'line-opacity': 0.9 } });
      map.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 24, 'circle-color': 'rgba(46,107,255,.16)' } });
      map.addLayer({ id: 'rts', type: 'circle', source: 'rts',
        paint: { 'circle-radius': zr(6.5, 8.5, 14, 16, 18), 'circle-color': 'rgba(124,92,255,.2)', 'circle-stroke-width': 2.2, 'circle-stroke-color': VIOLET } });
      map.addLayer({ id: 'sel', type: 'circle', source: 'sel', paint: { 'circle-radius': zr(10, 13, 19, 21, 21), 'circle-color': 'rgba(46,107,255,.22)', 'circle-stroke-width': 2.5, 'circle-stroke-color': BLUE } });
      // a pin moved apart from another one (spread): a thin line to its real place, under the pins
      map.addLayer({ id: 'pt-leg', type: 'line', source: 'leg', minzoom: 14, layout: { 'line-cap': 'round' },
        paint: { 'line-color': SLATE, 'line-width': 1.5, 'line-opacity': 0.8 } });
      map.addLayer({ id: 'pt', type: 'circle', source: 'st',
        layout: { 'circle-sort-key': ['+', ['case', faded, 0, 10], ['match', ['get', 'k'], 'dc', 2, 'ac', 1, 0]] },
        paint: {
          'circle-radius': zr(3, 4.5, 9, 11.5, 13.5),
          'circle-color': ['match', ['get', 'k'], 'dc', INK, 'ac', BLUE, SLATE],
          'circle-opacity': ['case', ['==', ['get', 'cl'], 1], 0.45, nep, 0.5, 1],
          'circle-stroke-width': zr(1, 1.3, 2.2, 2.5, 2.5),
          'circle-stroke-color': '#FFFFFF', 'circle-stroke-opacity': ['case', nep, 0.8, 1]
        } });
      map.addLayer({ id: 'pt-kw', type: 'symbol', source: 'st', minzoom: 11,
        layout: { 'text-field': ['get', 'p'], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 9, 16, 11], 'text-allow-overlap': true, 'text-ignore-placement': true },
        paint: { 'text-color': '#FFFFFF' } });
      // The price capsule never covers a pin or another capsule (28.10.2026, as on blokvolt.rs/mapa): it takes the first free
      // place around its own pin — under it (as before), right, left, lower right, lower left, above, upper right, upper left —
      // and when none is free it waits for the next zoom step (the pin and its power stay). Free places are MapLibre's
      // collision index: capsules avoid each other (icon-padding) and the pins' shapes (layers pt-box-h, pt-box-v below). The
      // first capsules to take a place: working and confirmed chargers, fast DC first.
      map.addLayer({ id: 'pt-pr', type: 'symbol', source: 'st', filter: ['!=', ['get', 'pl'], ''], minzoom: 12,
        layout: { 'text-field': ['get', 'pl'], 'text-font': FONT, 'text-size': 11, 'text-padding': 1,
          'text-variable-anchor-offset': ['interpolate', ['linear'], ['zoom'], 12, ['literal', capPlaces(15, 11)], 15, ['literal', capPlaces(16.5, 11)]],
          'symbol-sort-key': ['+', ['case', faded, 10, 0], ['match', ['get', 'pc'], 'old', 5, 0], ['match', ['get', 'k'], 'dc', 0, 'ac', 1, 2]],
          'icon-image': ['match', ['get', 'pc'], 'free', 'evm-cap-b', 'evm-cap-k'], 'icon-text-fit': 'both', 'icon-text-fit-padding': CAP, 'icon-padding': 1 },
        paint: { 'text-color': ['match', ['get', 'pc'], 'old', 'rgba(255,255,255,0.62)', '#FFFFFF'] } });
      // Every pin's shape in the collision index from zoom 12: two invisible bars, a wide and a tall one, a cross that holds
      // the round pin with its white ring (L = radius + ring + 0.5 px: 14.5 px at zoom 12, 16.5 px from zoom 16; the short
      // side 0.725 L) and leaves its corners free for a capsule. These layers are on top, so MapLibre places them first and
      // the capsules go around the pins; the map's own street and place names avoid the pins too.
      if (!map.hasImage('evm-pin-h')) map.addImage('evm-pin-h', { width: 40, height: 29, data: new Uint8Array(40 * 29 * 4) });
      if (!map.hasImage('evm-pin-v')) map.addImage('evm-pin-v', { width: 29, height: 40, data: new Uint8Array(29 * 40 * 4) });
      ['h', 'v'].forEach(function (k) {
        map.addLayer({ id: 'pt-box-' + k, type: 'symbol', source: 'st', minzoom: 12,
          layout: { 'icon-image': 'evm-pin-' + k, 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 14.5 / 20, 16, 16.5 / 20], 'icon-allow-overlap': true, 'icon-padding': 0 },
          paint: { 'icon-opacity': 0 } });
      });
      map.addLayer({ id: 'me-dot', type: 'circle', source: 'me', paint: { 'circle-radius': 7, 'circle-color': '#FFFFFF', 'circle-stroke-width': 4, 'circle-stroke-color': BLUE } });
      map.addLayer({ id: 'rte', type: 'circle', source: 'rte',
        paint: { 'circle-radius': 7, 'circle-color': ['match', ['get', 'e'], 'a', '#FFFFFF', INK], 'circle-stroke-width': 3, 'circle-stroke-color': ['match', ['get', 'e'], 'a', VIOLET, '#FFFFFF'] } });
      map.on('movestart', function (e) { if (e.originalEvent) userMove = true; });
      map.on('moveend', function () {
        if (!userMove) return;
        userMove = false;
        if (map.getZoom() >= 8) { var b = map.getBounds(); state.bounds = { s: b.getSouth(), n: b.getNorth(), w: b.getWest(), e: b.getEast() }; } else state.bounds = null;
        state.lim = 20;
        renderList();
      });
      // a tap looks at a small box around the finger (larger on touch screens): one charger opens its card, several zoom
      // in on them (at least two steps, at most zoom 14); from zoom 13 the dot nearest to the tap opens
      map.on('click', function (e) {
        if (Date.now() - lpAt < 800) return;   // the click some browsers send after a long press
        if (mapTap(e.point)) return;
        if (!rtTapPlace(e.point) && sel && !mobile()) closeCard();
      });
      pressInit();
      // a pointer over a place name on a computer: it can be clicked (the route popup)
      var hov = 0;
      map.on('mousemove', function (e) {
        if (hov) return;
        hov = requestAnimationFrame(function () {
          hov = 0;
          var c = map.getCanvas();
          if (c.style.cursor && c.style.cursor !== 'pointer') return;
          c.style.cursor = placeAt(e.point) || map.queryRenderedFeatures(e.point, { layers: ['pt'] }).length ? 'pointer' : '';
        });
      });
      ['pt'].forEach(function (l) {
        map.on('mouseenter', l, function () { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', l, function () { map.getCanvas().style.cursor = ''; });
      });
      if (sel) map.jumpTo({ center: [sel.lon, sel.lat], zoom: 13 });
      showMe();
      if (RT.route && (rtOpen || cardRt || RT.min)) { rtDraw(rtList().rows); RT.shown = true; if (rtOpen) rtFit(); }
      if (nearOpen && NEAR && NEAR.rows) {
        map.getSource('sel').setData({ type: 'FeatureCollection', features: NEAR.rows.length ? [feat(NEAR.rows[0].s)] : [] });
        nearFit(NEAR.pt, NEAR.rows);
      }
    });
  }
  function startMap() {
    if (map || !mlReady || !dataReady) return;
    try { initMap(); } catch (e) { noMap(); }
  }
  function noMap() {
    root.classList.add('evm-nomap');
    $('.evm-map').innerHTML = '<p class="evm-nomap-t">' + esc(T('no_map')) + '</p>';
  }
  function loadMaplibre() {
    if (window.maplibregl) { mlReady = true; return; }
    var l = d.createElement('link');
    l.rel = 'stylesheet'; l.href = ML + '.css'; l.integrity = ML_CSS; l.crossOrigin = 'anonymous';
    d.head.appendChild(l);
    var sc = d.createElement('script');
    sc.src = ML + '.js'; sc.integrity = ML_JS; sc.crossOrigin = 'anonymous'; sc.async = true;
    sc.onload = function () { mlReady = true; startMap(); };
    sc.onerror = function () { if (dataReady) noMap(); else mlReady = 'err'; };
    d.head.appendChild(sc);
  }
  function fitTo(rows) {
    if (!map || !rows.length || rows.length > 60) return;
    if (rows.length === 1) { map.flyTo({ center: [rows[0].lon, rows[0].lat], zoom: 13 }); return; }
    var b = new window.maplibregl.LngLatBounds();
    rows.forEach(function (s) { b.extend([s.lon, s.lat]); });
    map.fitBounds(b, { padding: 48, maxZoom: 13, duration: 700 });
  }
  function setFull(on) {
    root.classList.toggle('evm-full', on);
    lock(on || ((!!sel || nearOpen || rtOpen || carOpen) && mobile()));
    paintFs();
    if (map) setTimeout(function () { map.resize(); }, 30);
  }

  // ---------- „Moj auto“: the car for this visit only (evolako.rs keeps nothing in the browser but the language) ----------
  var carOpen = false, carBack = null;
  function paintCar() {
    var c = carSpec();
    $car.querySelector('.evm-car-l').textContent = T('car_btn_l');
    $car.querySelector('.evm-car-v').textContent = c ? carName(c) : T('car_pick');
    $car.classList.toggle('on', !!c);
    $car.hidden = !CARS_URL && dataReady;
  }
  function modelOpts(list, mk, id) {
    return list.filter(function (c) { return c.mk === mk; }).map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === id ? ' selected' : '') + '>' + esc(c.md + ' (' + c.y + ')') + '</option>';
    }).join('');
  }
  function openCar() {
    if (!carOpen) carBack = sel ? { s: sel, near: cardRt ? 'rt' : cardNear } : nearOpen ? { near: true } : rtOpen ? { rt: true } : null;
    var was = !!sel || nearOpen || carOpen || rtOpen;
    rtOpen = false;
    if (sel) { sel = null; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } renderList(); }
    nearOpen = false;
    carOpen = true;
    $card.innerHTML = '<div class="evm-cc evm-carp" role="dialog" aria-label="' + esc(T('car_title')) + '"><span class="evm-grab" aria-hidden="true"></span>' +
      '<button class="evm-x" type="button" aria-label="' + esc(T('close')) + '">' + IC.x + '</button><h2>' + esc(T('car_title')) + '</h2>' +
      '<p class="evm-addr">' + esc(T('car_intro')) + '</p><div class="evm-carf"><p class="evm-nr-wait" role="status"><span class="evm-nr-spin" aria-hidden="true"></span>' +
      esc(T('loading')) + '</p></div></div>';
    $card.hidden = false;
    root.classList.add('evm-open');
    if (mobile()) lock(true);
    if (!was) { var x = $card.querySelector('.evm-x'); if (x && x.focus) x.focus({ preventScroll: true }); }
    loadCars().then(function (list) { if (carOpen) carForm(list); });
  }
  function carForm(list) {
    var box = $card.querySelector('.evm-carf');
    if (!box) return;
    if (!list || !list.length) { box.innerHTML = '<p class="evm-nr-msg" role="alert">' + esc(T('car_load_err')) + '</p>'; return; }
    var cur = CAR ? list.filter(function (c) { return c.id === CAR.id; })[0] : null, mk = cur ? cur.mk : '', makes = [];
    list.forEach(function (c) { if (makes.indexOf(c.mk) < 0) makes.push(c.mk); });
    box.innerHTML = '<label class="evm-fl"><span>' + esc(T('car_make')) + '</span><select data-car="mk"><option value="">' + esc(T('car_none')) + '</option>' +
      makes.map(function (m) { return '<option' + (m === mk ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') + '</select></label>' +
      '<label class="evm-fl"><span>' + esc(T('car_model')) + '</span><select data-car="md"' + (mk ? '' : ' disabled') + '>' +
      (mk ? modelOpts(list, mk, cur && cur.id) : '<option value="">' + esc(T('car_none')) + '</option>') + '</select></label>' +
      '<label class="evm-fl"><span>' + esc(T('car_cons')) + '</span><input data-car="cons" type="number" inputmode="decimal" min="8" max="40" step="0.1" value="' +
      (CAR && CAR.cons ? CAR.cons : '') + '"></label><div data-car="optw"></div>' +
      '<label class="evm-fc"><input data-car="cab" type="checkbox"' + (CAR && CAR.cab ? ' checked' : '') + '> <span>' + esc(T('car_cab')) + '</span></label>' +
      '<div class="evm-fbtn"><button class="evm-btn pri" type="button" data-car="save">' + esc(T('car_save')) + '</button>' +
      (CAR ? '<button class="evm-btn" type="button" data-car="clear">' + esc(T('car_clear')) + '</button>' : '') + '</div>' +
      '<p class="evm-nr-note">' + esc(T('car_src')) + '</p>';
    carOpt(list);
  }
  // the selected model: its consumption as the placeholder, and its optional on-board charger
  function carOpt(list) {
    var md = $card.querySelector('[data-car="md"]'), c = md ? list.filter(function (x) { return x.id === md.value; })[0] : null;
    var cons = $card.querySelector('[data-car="cons"]'), w = $card.querySelector('[data-car="optw"]');
    if (cons) cons.placeholder = c ? fill(T('car_cons_ph'), { x: fmt(c.cons, 1) }) : '';
    if (w) w.innerHTML = c && c.opt ? '<label class="evm-fc"><input data-car="opt" type="checkbox"' + (CAR && CAR.id === c.id && CAR.opt ? ' checked' : '') + '> <span>' +
      esc(fill(T('car_opt'), { k: fmt(c.opt.ac, c.opt.ac % 1 ? 1 : 0) })) + '</span></label>' : '';
  }
  function closeCar() {
    carOpen = false;
    var back = carBack;
    carBack = null;
    if (back && back.s) { openCard(back.s, false, back.near); return; }
    if (back && back.near && NEAR) { nearPanel(NEAR, false); return; }
    if (back && back.rt) { rtPanel(); return; }
    $card.hidden = true;
    $card.innerHTML = '';
    root.classList.remove('evm-open');
    if (!root.classList.contains('evm-full')) lock(false);
    if (!mobile() && $car.focus) $car.focus({ preventScroll: true });
  }
  function carChanged() {
    COSTV++;
    if (!carSpec()) state.cheap = false;
    renderStatic();
    setSt();
    renderList();
    if (RT.shown) rtDraw(rtList().rows);
  }
  $car.addEventListener('click', function () { openCar(); });
  root.querySelector('.evm-rt').addEventListener('click', function () { if (rtOpen) rtClose(); else rtPanel(); });
  $card.addEventListener('change', function (e) {
    var t = e.target, k = t.getAttribute ? t.getAttribute('data-car') : null;
    if (!carOpen || !k || !CARS) return;
    if (k === 'mk') {
      var md = $card.querySelector('[data-car="md"]');
      md.innerHTML = t.value ? modelOpts(CARS, t.value, '') : '<option value="">' + esc(T('car_none')) + '</option>';
      md.disabled = !t.value;
      carOpt(CARS);
    } else if (k === 'md') carOpt(CARS);
  });

  // ---------- controls ----------
  $chips.addEventListener('click', function (e) {
    var c = e.target.closest('.evm-chip');
    if (!c) return;
    var f = c.getAttribute('data-f');
    if (f === 'cheap') { state.cheap = !state.cheap; paintChips(); renderList(); return; }
    if (f === 'ok') state.ok = !state.ok; else state.f = f;
    paintChips();
    refresh();
  });
  $count.addEventListener('click', function (e) {
    if (!e.target.closest('[data-all]')) return;
    state.bounds = null; me = null;
    if (map) { map.getSource('me').setData({ type: 'FeatureCollection', features: [] }); map.fitBounds(SRB, { padding: 16 }); }
    renderList();
  });
  var qt, qf;
  $q.addEventListener('input', function () {
    clearTimeout(qt); clearTimeout(qf);
    qt = setTimeout(function () {
      state.q = $q.value.trim(); state.bounds = null;
      refresh();
      if (state.q) qf = setTimeout(function () { fitTo(visible()); }, 500);
    }, 140);
  });
  $q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $q.blur(); fitTo(visible()); } });
  $list.addEventListener('click', function (e) {
    if (e.target.closest('[data-more]')) { state.lim += 30; renderList(); return; }
    var b = e.target.closest('.evm-st');
    if (b) { var s = BYID[b.getAttribute('data-id')]; if (s) openCard(s, true); }
  });
  $fs.addEventListener('click', function () { setFull(!root.classList.contains('evm-full')); });
  $near.addEventListener('click', function () { nearGo('button'); });
  d.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (rtPop) { rtPopClose(); return; }
    if (carOpen) closeCar(); else if (sel || nearOpen || rtOpen) closeCard(); else if (root.classList.contains('evm-full')) setFull(false);
  });
  $me.addEventListener('click', function () {
    if (!navigator.geolocation) { $count.textContent = T('no_location'); return; }
    $me.disabled = true;
    navigator.geolocation.getCurrentPosition(function (pos) {
      me = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      state.bounds = null; state.lim = 20; $me.disabled = false;
      if (map) {
        map.getSource('me').setData({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [me.lon, me.lat] }, properties: {} }] });
        map.flyTo({ center: [me.lon, me.lat], zoom: 11 });
      }
      renderList();
      if (mobile()) $count.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, function () { $me.disabled = false; $count.textContent = T('no_location'); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });
  var rt;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () { if (!mobile() && root.classList.contains('evm-full')) setFull(false); lock(root.classList.contains('evm-full') || ((!!sel || nearOpen || rtOpen || carOpen) && mobile())); renderList(); }, 150);
  });
  // the site's language switch changes <html lang>: redraw everything in the new language
  new MutationObserver(function () {
    renderStatic(); renderList();
    if (carOpen) { var b = carBack; openCar(); carBack = b; } else if (sel) openCard(sel, false, cardRt ? 'rt' : cardNear); else if (nearOpen && NEAR) nearPanel(NEAR, false); else if (rtOpen) rtPanel();
  }).observe(d.documentElement, { attributes: true, attributeFilter: ['lang'] });

  // ---------- start ----------
  renderStatic();
  $count.textContent = T('loading');
  loadMaplibre();
  function getJson(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); }
  getJson(FEED + '/app/v1/manifest.json').then(function (man) {
    var f = man.files.map;
    CARS_URL = f.auta || '';
    if (man.files.data) getJson(FEED + man.files.data).then(function (dj) {
      var c = dj.calculator || {};
      if (c.fuel && c.fuel.benzin && c.defaults && c.defaults.l100_benzin) { FUEL = { b: c.fuel.benzin, l: c.defaults.l100_benzin }; if (sel && !carOpen) openCard(sel, false, cardRt ? 'rt' : cardNear); }
    }, function () { /* without it the per-km block compares with home only */ });
    return Promise.all([getJson(FEED + f.punjaci), f.mreze ? getJson(FEED + f.mreze).catch(function () { return { upd: {}, add: [] }; }) : { upd: {}, add: [] },
      getJson(FEED + f.cene), f.dopune ? getJson(FEED + f.dopune).catch(function () { return { upd: {} }; }) : { upd: {} },
      f.tx ? getJson(FEED + f.tx).catch(function () { return null; }) : null]);
  }).then(function (r) {
    var a = r[0], m = r[1], b = r[2], x = r[3];
    if (r[4] && r[4].en) TX = r[4];
    ST = a.stations;
    CHECKED = a.checked || '';
    var join = function (layer, list) {
      list.forEach(function (s) {
        var u = layer.upd && layer.upd[s.id];
        if (!u) return;
        Object.keys(u).forEach(function (k) { if (k !== 'src') s[k] = u[k]; });
        s.src = (s.src || []).concat(u.src || []);
      });
    };
    // the networks' own lists first (their names and connectors, and the stations the open data lacks), then the checked facts
    join(m, ST);
    ST = ST.concat(m.add || []);
    join(x, ST);
    ST.forEach(function (s) { s.c = s.c || []; s.src = s.src || []; BYID[s.id] = s; });
    // confirmed and network stations first, the ones that are only in the open databases after them; then by name
    ST.sort(function (p, q) { return ((ver(p) === 'nep') - (ver(q) === 'nep')) || (!p.n - !q.n) || fold(p.n).localeCompare(fold(q.n)) || (p.id < q.id ? -1 : 1); });
    NETS = b.nets || {};
    dataReady = true;
    var qs = new URLSearchParams(location.search), q0 = qs.get('q');
    if (q0) { $q.value = q0; state.q = q0; }
    var id = decodeURIComponent(location.hash.slice(1));
    renderStatic();
    renderList();
    if (id && BYID[id]) openCard(BYID[id], false);
    if (nearOpen && NEAR && NEAR.pt) nearPanel(NEAR, true);
    // ?najblizi=1 (=brzi: fast only) opens „Najbliži punjač“: at once when the browser already allows the location, otherwise
    // the panel asks first — the page never asks for the location by itself
    var nz = qs.get('najblizi');
    if (nz && !sel && !NEAR) {
      if (nz === 'brzi') setF('fast');
      var ask = function () { NEAR = { pt: null, withNep: false, source: 'link', ask: true }; nearPanel(NEAR); };
      if (navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'geolocation' }).then(function (p) { if (p.state === 'granted') nearGo('link'); else ask(); }, ask);
      else ask();
    }
    // „Najbliži punjač“ for a given point, as the panel would list it (only with ?qa=1: the apps and blokvolt.rs are compared with it)
    if (/[?&]qa=1\b/.test(location.search)) {
      window.evmKakoQa = function () { return ST.map(function (s) { var h = howOf(s); return { id: s.id, how: h && { k: h.k, steps: h.steps, facts: h.facts } }; }); };
      window.evmNearQa = function (lat, lon, nep) { return nearestList({ lat: lat, lon: lon }, !!nep).rows.map(function (x) { return { id: x.s.id, t: title(x.s), m: Math.round(x.d * 1000) }; }); };
      // the cost engine for one station (blokvolt.rs has the same: window.bvCostQa)
      // „Punjači na putu“ for any line [[lon, lat], …] (blokvolt.rs: window.bvRouteLineQa) and the rows shown now
      window.evmRouteLineQa = function (line, km, r, nep) {
        var G = rtGeom({ km: km, line: line }), out = [];
        ST.forEach(function (s0) { if (rtUsable(s0)) { var x = rtDist(G, s0); if (x && x.d <= r && (nep || ver(s0) === 'ok')) out.push({ id: s0.id, at: x.at, d: x.d }); } });
        return out.sort(function (a, b) { return a.at - b.at || a.d - b.d; }).map(function (x) { return { id: x.id, at: Math.round(x.at * 10) / 10, d: Math.round(x.d * 100) / 100 }; });
      };
      window.evmRouteQa = function () {
        return { shown: !!RT.shown, open: rtOpen, r: RT.r, km: RT.route ? RT.route.km : null,
          rows: RT.route ? rtList().rows.map(function (x) { return { id: x.s.id, dc: x.s.dc, v: ver(x.s), at: Math.round(x.at * 10) / 10, d: Math.round(x.d * 100) / 100 }; }) : [] };
      };
      window.evmTownsQa = function () { return TOWNS; };
      window.evmCostQa = function (id) { var s0 = BYID[id], co = s0 && costOf(s0); return co ? { kw: co.main.c.kw, kwh: co.main.c.kwh, km: co.main.c.km } : null; };
    }
    if (mlReady === 'err') noMap(); else startMap();
  }).catch(function () { dataErr = true; $count.textContent = T('load_err'); if (nearOpen && NEAR && NEAR.pt) nearPanel(NEAR); });
})();
