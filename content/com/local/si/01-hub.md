---
key: hub
slug:
template: hub
order: 1
priority: 0.9
title: Polnilnice za električne avtomobile v Sloveniji | BlokVolt
description: Zemljevid javnih polnilnic v Sloveniji, cene polnjenja (Gremo na elektriko, Petrol, IONITY, Tesla), strošek polnjenja doma, Borzenove subvencije in hitre polnilnice ob avtocestah.
kicker: Vodnik · Slovenija
h1: Polnjenje električnih avtomobilov v Sloveniji
lead: Kje napolniti avto, koliko stane polnjenje na javnih polnilnicah in doma, katere subvencije veljajo in kje so hitre polnilnice na poti — na enem mestu, z virom in datumom preverjanja.
card: Zemljevid polnilnic, ceniki mrež, kalkulator za polnjenje doma, Borzenove subvencije in hitre polnilnice ob avtocestah.
---
{{ w.stats([(num(C.acea.y2026_9m), pl(C.acea.y2026_9m, 'nov baterijski električni avto', 'nova baterijska električna avtomobila', 'novi baterijski električni avtomobili', 'novih baterijskih električnih avtomobilov') ~ ' od januarja do septembra 2026 — ' ~ C.acea.share ~ ' vseh novih (ACEA)'),
            (num(M.n), pl(M.n, 'javna polnilnica', 'javni polnilnici', 'javne polnilnice', 'javnih polnilnic') ~ ' na zemljevidu, od tega ' ~ num(M.dc50) ~ ' s hitrim DC-polnjenjem od 50 kW naprej'),
            ('do 7.800 €', 'Borzenova subvencija za nov električni avto v letu 2026 — poziv je zaključen 5. 11. 2026')]) }}

## Koliko stane 100 km

Električni avto porabi okoli 17 kWh na 100 km. Po cenah, objavljenih do {{ C.checked }}:

| Kje polnite | Cena kWh | 100 km |
|---|---|---|
| Doma, groba ocena z omrežnino in dajatvami | {{ money(C.power.tariffs[0].allin, 2) }} | okoli {{ money(C.power.tariffs[0].allin * 17 * 1.1) }} |
| Gremo na elektriko, AC do 22 kW (1. cona, registrirani) | 0,35 € | 5,95 € + pristojbina 0,50 € |
| Gremo na elektriko, DC do 40 kW (1. cona, registrirani) | 0,45 € | 7,65 € + pristojbina 1,00 € |
| Gremo na elektriko, DC nad 40 kW (1. cona, registrirani) | 0,55 € | 9,35 € + pristojbina 1,00 € |
| IONITY brez naročnine | 0,73 € | 12,41 € |
| Bencin 95, 6,5 l po {{ money(C.fuel.petrol, 3) }} | — | {{ money(6.5 * C.fuel.petrol) }} |

Doma stane 100 km približno trikrat manj kot z bencinom, vendar ima ocena cene elektrike doma nizko zanesljivost: račun je odvisen od dobavitelja, tarife in dogovorjene moči. Svoj izračun naredite v [kalkulatorju]({{ PAGES.home.path }}), cene energije pri dobaviteljih pa so na strani [Cena elektrike]({{ PAGES.electricity.path }}).

## Kaj najdete tukaj

{{ w.tiles(['map', 'prices', 'home', 'electricity', 'subsidies', 'road', 'stats']) }}

**[Polnilnice po krajih](/si/kraji/)**: seznam krajev s številom polnilnic in povezavo na zemljevid.

## Na kratko, december 2026

- **Subvencija za avto.** Borzen je poziv JP SUB-EV26 (do 7.800 €) zaključil 5. 11. 2026, nove vloge niso več mogoče. Nadaljnji pozivi so odvisni od nove uredbe o Podnebnem skladu. [Subvencije]({{ PAGES.subsidies.path }})
- **Subvencija za domačo polnilnico.** 55 % stroškov, do 1.000 € na polnilno mesto; poziv je odprt do porabe sredstev, stanje preverite pri Borzenu.
- **Prodaja.** Od januarja do septembra 2026 je bil skoraj vsak peti nov avto baterijski električni. [Statistika]({{ PAGES.stats.path }})
- **Cene.** Gremo na elektriko, Petrol, MOONcharge in IONITY objavljajo cenik; Tesla cene kWh na preverjeni strani ne prikazuje. Gremo na elektriko ima od 1. 12. 2026 tri cenovne cone. [Cene]({{ PAGES.prices.path }})

<p class="note disc">Vse mreže so prikazane po enakih pravilih, za uvrstitev na teh straneh nihče ne plačuje. Kdo stoji za BlokVoltom in od kod so podatki, piše v <a href="{{ PAGES.method.path }}">metodologiji</a>.</p>
