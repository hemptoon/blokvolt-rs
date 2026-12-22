---
key: prices
slug: cijene/
order: 3
nav: Cijene
icon: coins
priority: 0.9
title: Cijene punjenja električnih automobila u Hrvatskoj 2026. | BlokVolt
description: Cijene punjenja na ELEN, Petrol, MOL, HT, IONITY, Tesla, Lidl i Kaufland punionicama: po kWh s PDV-om, naknade za zauzeće i datum cjenika.
h1: Cijene punjenja u Hrvatskoj
lead: Cijena kilovatsata na svakoj mreži, kako je mreža objavljuje — s PDV-om, s registracijom i bez nje, na autocesti i izvan nje — uz datum cjenika i izvor.
card: Cijene po kWh svih mreža u jednoj tablici, naknade za zauzeće i kako platiti bez aplikacije.
schema: Article
related: apps, home, map
---
Sve mreže u Hrvatskoj naplaćuju po kilovatsatu (kWh). Cijene su s PDV-om, osim gdje je naznačeno drukčije. Kod mnogih mreža cijena ovisi o tome jeste li registrirani u njihovoj aplikaciji; ELEN ima posebne, više cijene na autocestama i zaseban cjenik za plaćanje karticom bez registracije. Tablica je provjerena {{ C.checked }}

{{ w.price_table() }}

## Ukratko

- **Najniža objavljena cijena na AC punionici** je 0,33 € (Qelo bez mjesečne naknade), a zatim 0,35 € — ELEN izvan autocesta (u aplikaciji) i Lidl s aplikacijom Lidl Plus.
- **Brzo DC punjenje do 50 kW** stoji 0,45–0,51 € kod ELEN-a izvan autocesta, Petrola i Kauflanda te 0,45 € kod Lidla s aplikacijom (0,60 € bez nje). Na autocestama ELEN naplaćuje 0,57 € u aplikaciji i 0,60 € bez registracije.
- **Brzo punjenje** (od 50 kW) stoji 0,62 € (Electrip), 0,66–0,73 € (Petrol) i 0,78–0,82 € (ELEN na autocestama). IONITY bez pretplate naplaćuje 0,74 €, a s pretplatom Power od 11,99 € mjesečno 0,42 €.
- **Registracija se isplati**: kod ELEN-a štedi 2–4 centa po kWh, kod Petrola 4–7, kod Lidla 5–15, kod MOL-a 10, a kod Qela 7–19 centi.
- **Naknada za zauzeće**: ELEN i Petrol naplaćuju svaku minutu nakon isteka slobodnog vremena (40–180 minuta, ovisno o snazi). Auto maknite čim se napuni.

## Mreže jedna po jedna

{{ w.net_cards() }}

{{ C.other_operators }} Na stranicama tih operatera cijene nisu pronađene.

## Zašto se ista punionica plaća različito

- **Registracija ili ad hoc.** Bez registracije (terminal za kartice, QR kod, web) mreže naplaćuju više. ELEN od 30. 11. 2026. ima [cjenik za direktno plaćanje](https://elen.hep.hr/UserDocsImages/docs/elen_Cjenik_usluge_punjenja_Direktno_placanje.pdf): karticom, bez korisničkog računa. Od 2024. propisi EU traže da se na svakoj javnoj punionici može platiti bez ugovora — vidi [Aplikacije i kartice]({{ PAGES.apps.path }}).
- **Autocesta.** ELEN na odmorištima naplaćuje 0,07–0,12 € više po kWh nego u gradu.
- **Tuđa aplikacija (roaming).** Ista punionica preko aplikacije druge mreže obično je skuplja: ELEN preko Petrolove aplikacije OneCharge stoji 0,56–1,06 €, preko HT-ove espoTs 0,74–1,29 € po kWh.
- **Snaga.** Brzo punjenje (od 50 kW) je najskuplje. Ako ne žurite, AC punjenje je upola jeftinije, a DC do 50 kW za trećinu.

## Koliko je to za 100 km

Uz potrošnju od 17 kWh na 100 km: AC po 0,35 € stoji 5,95 €, DC po 0,47 € 7,99 €, ultrabrzo po 0,74 € 12,58 €. Isto kod kuće noću stoji oko 1,90 €. Za svoj auto i kilometražu: [kalkulator]({{ PAGES.home.path }}).

Imate snimku cijene iz aplikacije s datumom i lokacijom ili je cijena promijenjena? Pošaljite je na [hello@blokvolt.com](mailto:hello@blokvolt.com?subject=Cijena%20punjenja%20HR).
