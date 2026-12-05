---
title: Prvo punjenje na javnom punjaču: korak po korak
h1: Prvo punjenje na javnom punjaču
description: Kako pokrenuti punjenje aplikacijom, QR kodom ili RFID karticom, koji priključak izabrati, kako zaustaviti punjenje i gde stiže račun.
lead: Potrebni su aplikacija ili platna kartica, pravi priključak i pravi redosled: kod Charge&GO prvo potvrda, kod Oriona prvo kabl.
kicker: Vodič
updated: 13.10.2026
next_check: 12.11.2026
path: /javno-punjenje/prvo-punjenje-na-javnom-punjacu/
published: 2026-10-13
modified: 2026-12-05
priority: 0.7
image: dc-punjac-ccs2-prikljucivanje
image_alt: Ruka priključuje CCS2 kabl sa brzog DC punjača u električni auto na punionici pored autoputa
sources: Charge&GO — česta pitanja (redosled, zaustavljanje, RFID nije obavezna, podrška), izmenjeno 22.11.2024 :: https://chargego.rs/podrska-cesta-pitanja/ | Charge&GO — opšti uslovi od 26.06.2024 (QR kod i ID punjača, 1 minut za početak, fiskalni račun na e-adresu, zauzeće posle 15 minuta) :: https://chargego.rs/opsti-uslovi/ | Charge&GO — aplikacija (niža cena za registrovane, istorija punjenja, tip priključka na mapi) :: https://chargego.rs/en/chargegoapp/ | Orion eMobility — korisničko uputstvo (prvo kabl, „Započni punjenje“, rezervacija 2.000/4.000 RSD, račun na e-adresu) :: https://oriontelekom.rs/emobility/korisnicko-uputstvo/ | Orion eMobility — platforma za naplatu (platne kartice, RFID) :: https://oriontelekom.rs/emobility/platforma-za-naplatu/ | Orion eMobility — opšti uslovi (RFID kod partnera, istorija transakcija, najduže 120 minuta) :: https://oriontelekom.rs/emobility/opsti-uslovi-koriscenja/ | Orion eMobility — aplikacija (zauzeće 5 RSD/min posle 15 minuta), 04.12.2026 :: https://oriontelekom.rs/emobility/aplikacija/ | EV fix — tipovi konektora :: https://evfix.rs/opste-informacije/tipovi-punjaca-i-konektora-za-elektricna-vozila/ | EV Expert — CCS i CHAdeMO nisu kompatibilni :: https://www.evexpert.eu/eshop1/knowledge-center/connector-types-for-ev-charging-around-the-world | Postani vozač (HR) — kablovi na AC i DC punjačima :: https://postanivozac.com/blog/punjenje-i-punjaci-za-elektricna-vozila | Petrol (HR) — kabl ostao zaključan :: https://www.petrol.hr/mobilnost/upute-za-punjenje
---
<div class="sum" markdown="1">
- Za prvo punjenje **RFID kartica nije potrebna**: dovoljni su aplikacija ili QR kod na punjaču
- Redosled nije svuda isti: kod **Charge&GO** kabl priključujete **posle potvrde**, kod **Oriona prvo kabl**, pa „Započni punjenje“
- Brzi DC punjači imaju **svoj kabl**; za mnoge javne AC punjače ponesite **sopstveni Type 2 kabl**
- Orion na platnoj kartici rezerviše **2.000 RSD** (AC) ili **4.000 RSD** (DC)
- Posle punjenja Charge&GO daje **15 minuta**, a zatim naplaćuje **5 RSD** po započetom minutu
</div>

## Aplikacija, QR kod ili kartica

- **Charge&GO bez naloga:** skenirate QR kod iznad priključka i unesete e-adresu i platnu karticu.
- **Charge&GO sa nalogom:** punjenje pokrećete u aplikaciji ili RFID karticom. Registrovani korisnici plaćaju nižu cenu.
- **Orion eMobility:** QR kod na punjaču vodi do aplikacije. Potreban je nalog sa platnom karticom.

Nalog otvorite kod kuće, pre prvog dolaska na punjač. Koja mreža vodi koji punjač: [aplikacije i kartice](/javno-punjenje/aplikacije-i-kartice/).

<details markdown="1">
<summary>Detalji: RFID kartica, plaćanje i rezervacija iznosa</summary>

- **Charge&GO bez naloga:** umesto QR koda možete upisati ID punjača na portalu client.chargego.rs. Kartica se zadužuje posle punjenja.
- **Charge&GO RFID:** samo uz nalog. Poručuje se pri registraciji ili kasnije, u „Informacije o nalogu“, a stiže za 2–3 radna dana. Do tada punite preko aplikacije.
- **Orion RFID:** kartica se preuzima kod partnera Orion eMobility i dodaje na nalog.
- **Platne kartice kod Oriona:** MasterCard, Visa, DinaCard, American Express i Diners.
- **Rezervacija:** Orion pri punjenju rezerviše 2.000 RSD za AC ili 4.000 RSD za DC punjač.

</details>

## Koji priključak

[[fig:javni-ac-punjac-sopstveni-kabl|Sopstveni Type 2 kabl iz prtljažnika povezuje javni AC punjač i električni auto na parkingu]]

| Priključak | Punjenje | Napomena |
|---|---|---|
| Type 2 | AC | Standard u Evropi |
| CCS (CCS2) | DC, brzo | Type 2 sa dodatnim DC kontaktima |
| CHAdeMO | DC | Japanski standard, poseban DC priključak |

Brzi DC punjači imaju fiksni kabl, birate samo priključak. Mnogi javni AC punjači nemaju kabl, pa sopstveni Type 2 kabl držite u prtljažniku.

<details markdown="1">
<summary>Detalji: CHAdeMO i adapteri</summary>

- Auto sa CCS priključkom ne puni se na CHAdeMO stubu. Adapteri postoje, ali se teško nalaze.
- CHAdeMO ima, na primer, Nissan Leaf. Na [mapi punjača](/mapa/) postoji filter CHAdeMO.
- Charge&GO aplikacija na mapi prikazuje tip priključka i da li je slobodan.

</details>

## Pokretanje punjenja

**Charge&GO:**

1. Potvrdite punjenje u aplikaciji, RFID karticom ili jednokratnim plaćanjem.
2. Kabl priključite kad aplikacija to zatraži.

Ako kabl priključite pre potvrde, postupak morate da ponovite.

**Orion eMobility:**

1. Priključite auto na punjač.
2. Kad se auto poveže sa punjačem, u aplikaciji pritisnite „Započni punjenje“.

<details markdown="1">
<summary>Detalji: kad punjenje ne počne</summary>

- Kod Charge&GO posle potvrde imate 1 minut da pokrenete punjenje. Posle toga potvrdu treba ponoviti.
- Charge&GO podrška: radnim danima 08–16 h, 011 715 85 99. Pomoć na punjaču u svako doba: 066 803 17 00.
- Orion eMobility podrška: support.emobility@oriontelekom.rs.
- Taster za hitno isključenje služi samo kod opasnosti, ne za običan kraj punjenja.
- Kome se javiti kad punjač ne radi: [punjač ne radi](/pomoc/punjac-ne-radi/).

</details>

## Kraj punjenja i račun

- **Charge&GO:** punjenje zaustavljate na isti način na koji ste ga pokrenuli. Fiskalni račun stiže na e-adresu, a u aplikaciji je istorija punjenja.
- **Orion:** u aplikaciji pritisnete „Zaustavi punjenje“, u bilo kom trenutku. Račun stiže na e-adresu sa naloga.

Zatim otključajte auto, izvadite kabl i oslobodite mesto. Charge&GO posle kraja punjenja daje 15 minuta, a zatim naplaćuje 5 RSD po započetom minutu.

<details markdown="1">
<summary>Detalji: kabl ne izlazi, Orion i istorija</summary>

- **Kabl zaključan u autu:** otključajte auto, po potrebi ga zaključajte i ponovo otključajte. Proverite da je punjenje zaustavljeno. Ako kabl i dalje ne izlazi, javite se podršci mreže.
- **Orion:** jedno punjenje traje najduže 120 minuta, a posle punjenja mesto treba osloboditi. Posle 15 minuta Orion naplaćuje zauzeće 5 RSD po minutu. Ime i adresu za račun unosite pri registraciji, ako želite. Istorija transakcija je u aplikaciji.
- Kako da platite manje: [jeftinije javno punjenje](/javno-punjenje/kako-jeftinije-puniti/).

</details>
