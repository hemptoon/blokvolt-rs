---
key: prices
slug: cene/
order: 3
nav: Cene
icon: coins
priority: 0.7
title: Cene polnjenja električnih avtomobilov v Sloveniji | BlokVolt
description: Ceniki javnih polnilnic v Sloveniji: Gremo na elektriko, Petrol, IONITY, Tesla Supercharger, MOONcharge in GEN-I Charge — cena kWh, pristojbine in načini plačila.
h1: Cene polnjenja v Sloveniji
lead: Kaj mreže objavljajo o cenah in načinih plačila, z virom in datumom preverjanja.
card: Ceniki Gremo na elektriko, Petrol, MOONcharge in IONITY; kaj objavlja Tesla.
related: map, home, road
---
Cenik s ceno kWh objavljajo Gremo na elektriko (v 1. coni AC 0,35 €, DC do 40 kW 0,45 €, nad 40 kW 0,55 € za registrirane uporabnike), Petrol (AC 0,37 €, DC do 50 kW 0,47 €, nad 50 kW 0,66 € za registrirane uporabnike), MOONcharge (v aplikaciji AC 0,35 €, DC do 50 kW 0,45 €, nad 50 kW 0,65 €) in IONITY (brez naročnine od 0,73 €, s paketom od 0,41 €). Tesla cene kWh na preverjeni strani ne prikazuje, zato jo preverite v aplikaciji ali na polnilnici. Stanje {{ C.checked }}.

{{ w.price_table() }}

## Mreže

{{ w.net_cards() }}

## Druge polnilnice

{{ w.pairs(C.other_sites, 'Kdo', 'Kaj je znano') }}

## Pred polnjenjem

- Gremo na elektriko ima od 1. 12. 2026 tri cenovne cone. Cono svoje polnilnice preverite na [seznamih operaterja](https://www.gremonaelektriko.si/vozniki).
- Pri Gremo na elektriko in v aplikaciji MOONcharge se poleg kWh plača pristojbina za polnjenje, pri dolgem polnjenju pa še časovni dodatek: na AC po 180 minutah, na DC po 60 minutah (Gremo na elektriko do 40 kW po 90 minutah).
- Na Teslinih polnilnicah se, ko je polnilnica zasedena, plača pristojbina za zasedenost (do 0,50 € na minuto), če avto po koncu polnjenja ali nad 80 % ostane priključen več kot 5 minut.
- Polnilnice v hotelih in podjetjih so pogosto samo za goste ali stranke.
- Za pot po regiji: [Hrvaška](/hr/aplikacije-i-kartice/){% if 'ba' in LOCALS_ALL|map(attribute='key')|list %}, [BiH](/ba/cijene/){% endif %}, [Srbija](https://www.blokvolt.rs/javno-punjenje/aplikacije-i-kartice/).

Imate posnetek cene s polnilnice ali računa, z datumom in lokacijo? Pošljite ga na [hello@blokvolt.com](mailto:hello@blokvolt.com?subject=Cena%20polnjenja%20SI) — cena bo objavljena z datumom.
