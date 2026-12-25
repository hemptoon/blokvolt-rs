---
key: hub
slug:
template: hub
order: 1
priority: 0.9
title: Punjači za električne automobile u BiH: mapa i cijene | BlokVolt
description: Mapa javnih punjača u Bosni i Hercegovini, cijene punjenja, trošak punjenja kod kuće (EPBiH, ERS, EP HZ HB), poticaji FBiH i koridor Vc.
kicker: Vodič · Bosna i Hercegovina
h1: Punjenje električnih automobila u Bosni i Hercegovini
lead: Gdje napuniti auto, koliko košta punjenje na javnim punjačima i kod kuće u oba entiteta, koji poticaji postoje i gdje se puni na putu — na jednom mjestu, s izvorom i datumom provjere.
card: Mapa punjača, cijene, kalkulator s tarifama EPBiH, ERS i EP HZ HB, poticaji FBiH i koridor Vc.
---
{{ w.stats([(num(C.fleet.series[-1][1]), pl(C.fleet.series[-1][1], 'električni putnički automobil', 'električna putnička automobila', 'električnih putničkih automobila') ~ ' krajem 2025. — 38 % više nego godinu prije (Eurostat)'),
            (num(M.n), pl(M.n, 'javni punjač', 'javna punjača', 'javnih punjača') ~ ' na mapi, od toga ' ~ num(M.dc50) ~ ' s brzim DC punjenjem od 50 kW naviše'),
            ('0 %', 'carina na nova električna vozila do 31.12.2026.')]) }}

## Koliko košta 100 km

Električni automobil troši oko 17 kWh na 100 km. Uz cijene struje od 01.01.2027. i cijene punjača objavljene do 27.10.2026.:

| Gdje punite | Cijena kWh | 100 km |
|---|---|---|
| Kod kuće noću, EPBiH (plavi blok) | {{ money(C.power.tariffs[0].allin, 3) }} | oko {{ money(C.power.tariffs[0].allin * 17 * 1.1) }} |
| Kod kuće noću, Elektroprivreda RS (bijela zona) | {{ money(C.power.tariffs[3].allin, 3) }} | oko {{ money(C.power.tariffs[3].allin * 17 * 1.1) }} |
| Kod kuće, EPBiH jednotarifno | {{ money(C.power.tariffs[2].allin, 3) }} | oko {{ money(C.power.tariffs[2].allin * 17 * 1.1) }} |
| Javni DC punjač, MOON 150 kW (2024.) | 0,80 KM | 13,60 KM |
| Benzin BMB 95, 6,5 l po {{ money(C.fuel.petrol) }} | — | {{ money(6.5 * C.fuel.petrol) }} |

Kod kuće noću 100 km košta oko 2 KM — otprilike deset puta manje nego benzinom. Na javnim punjačima cijene su vrlo različite: od besplatnih u promotivnoj fazi do 1,50 KM po kWh. Svoj izračun napravite u [kalkulatoru]({{ PAGES.home.path }}), a kilovat-sat kod svakog snabdjevača i sate jeftinije struje vidite na stranici [Cijena struje]({{ PAGES.electricity.path }}).

## Šta ovdje nalazite

{{ w.tiles(['map', 'prices', 'home', 'electricity', 'subsidies', 'road', 'stats']) }}

**[Punjači po gradovima](/ba/gradovi/)**: spisak gradova s brojem punjača i linkom na mapu.

## Ukratko, oktobar 2026.

- **Poticaj FBiH.** Poziv JP EV 2026 Fonda za zaštitu okoliša FBiH (do 12.000 KM po električnom vozilu) ponovo je privremeno zatvoren 01.12.2026., jer su raspoloživa sredstva rezervisana u vrlo kratkom roku; datum novog otvaranja nije objavljen. [Poticaji]({{ PAGES.subsidies.path }})
- **Carina.** Nova električna vozila do kraja 2026. uvoze se bez carine.
- **Koridor Vc.** Na A1 su brzi punjači EPBiH na odmorištu Lepenica (samo prema Sarajevu) i MOON kod Počitelja. [Na putu]({{ PAGES.road.path }})
- **Cijene.** Elektroprivreda BiH i MOON nemaju javne cjenovnike; na mnogim punjačima punjenje je još besplatno. [Cijene]({{ PAGES.prices.path }})

<p class="note disc">Sve mreže prikazane su po istim pravilima, a mjesto na ovim stranicama niko ne plaća. Ko stoji iza BlokVolta i odakle su podaci, piše u <a href="{{ PAGES.method.path }}">metodologiji</a>.</p>
