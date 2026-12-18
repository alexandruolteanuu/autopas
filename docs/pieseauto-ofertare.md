# Ofertare la cererile de pe pieseauto.ro — planul și Etapa 0

Cerința completă: `docs/PROMPT_PIESEAUTO_OFERTARE.md`. Ramura: `pieseauto-ofertare` (nu `main`).
**Starea (18 decembrie 2026): migrarea 68 RULATĂ, Etapele 1 și 2 PUBLICATE. Formularul lor a fost
citit de extensie. Etapa 3 („Ofertează” cu un click, extensia 1.2.0): gata pe ramură; nicio ofertă reală trimisă încă.**

Decizii (proprietarul, 18 decembrie 2026): VIN-ul și localitatea se șterg după 90 de zile; ignorarea automată a mărcilor
lipsă rămâne OPRITĂ implicit; adresa pentru alerte a fost dată și se pune în
`pa_setari.email_alerte`, nu în cod (repo-ul nu ține adrese personale).

Politica de confidențialitate (`lib/legal.ts`): textul despre cererile pieseauto.ro e scris pe ramură; se publică odată cu Etapa 1.

## Etapa 0.1 — legătura piesă ↔ anunț pieseauto.ro

Măsurat pe fișierul public `/feed/pieseauto.csv`, 18 decembrie 2026 (ciornele nu sunt în el):

| | Toate | În stoc |
|---|---|---|
| Piese în fișier | 10.596 | 8.732 |
| Cu ID-ul anunțului lor (`products.sursa_id`) | 8.840 | 7.444 (85%) |
| Create pe site (ID = 1.000.000.000.000 + id) | 1.756 | 1.288 (15%) |

- Adresa anunțului stă în `products.sursa_url`; fișierul n-o conține, deci câte piese o au nu s-a măsurat.
- Piesele create pe site ajung la ei prin importul de noapte. Nu știm ce număr primește anunțul lor: al nostru sau
  unul nou. Se află din paginile 10–11 de mai jos.
- Completarea, după răspuns: (a) anunțul păstrează ID-ul nostru → se calculează, nu completăm nimic;
  (b) primește număr nou → extensia citește lista „anunțurile mele” și leagă după „Cod piesă: AP-…”, scris de noi în
  fiecare descriere; titlul singur nu ajunge. `/api/preia-anunt` nu ajută: lucrează doar cu ciorne care au deja ID.
- `sursa_id` / `sursa_url` NU se modifică pentru piesele create pe site (ar schimba ID-ul din fișier = anunț nou la ei).
  Legătura nouă stă separat.

Ce limitează ofertarea automată (piese în stoc):
- 820 de piese au același titlu cu altă piesă (355 de titluri): anunțul se alege după ID, niciodată după titlu.
- Din 2.261 de piese „pe parte” (far, stop, oglindă, ușă…, căutate după titlu), circa 250 nu spun în titlu stânga / dreapta
  → revizuire.
- 206 piese nu au mașini compatibile, 86 nu au ani → revizuire.

## Planul

| Etapa | Ce iese | Ce trebuie de la proprietar |
|---|---|---|
| 0 | Migrarea 68 (tabelele `pa_*`, RLS) cu pre-verificare, test, anulare | OK pe plan, paginile salvate, SQL-ul |
| 1 | `extensie-ofertare/` care doar citește; API cu token; „Cereri pieseauto” în Vânzări | instalarea extensiei |
| 2 | Motorul de potrivire `lib/pa-potrivire.mjs`, sinonime și mapări editabile; tot nu trimite nimic | verificarea potrivirilor câteva zile |
| 3 | „Ofertează” cu un click | prima ofertă reală, urmărită |
| 4 | Automat + alerte + oprire | OK explicit înainte de pornire |
| 5 | Oferta acceptată → comandă, statistici | capturi cu o ofertă acceptată |

Alegeri tehnice, pe ce există deja:
- **Nu există stare „rezervată”** pe piese: o comandă scade stocul. „Disponibilă” = `publicat AND stoc > 0`, reverificat
  chiar înainte de trimitere. Vacanța activă oprește ofertarea.
- **Alarma de 15 minute**: cu pg_cron + pg_net (ca la SAGA), nu cu cron Vercel, unde azi avem doar programe zilnice.
- **Limitele** (45 s, 20/oră, 200/zi, o ofertă pe cerere) le aplică serverul când dă sarcina, nu doar extensia.
  Fiindcă e o singură ofertă pe cerere, unicitatea se pune și pe cerere, nu doar pe cerere + piesă; piesele în plus
  sunt linii ale aceleiași oferte.
- **Trimitere fără confirmare văzută** = „de verificat”, nu se reîncearcă singură (altfel s-ar putea oferta de două ori).
- **Alertele** folosesc trimiterea din `lib/email.ts`, cu limita de una pe tip la 30 de minute scrisă în bază. Cât timp
  anunțurile pe Yahoo nu ajung, alertele cer altă adresă.
- **VIN-ul și localitatea** din cereri: vizibile doar echipei; propunere: șterse după 90 de zile.

## Etapa 0.2 — paginile de salvat în `docs/pieseauto-samples/`

Chrome → Ctrl+S → **„Pagină web, completă”**. Nu „doar HTML”: aceea poate salva pagina cum a venit de la server, fără
formularul sau fereastra deschise după click. Se urcă doar fișierele `.html`; dosarele `_files` nu trebuie.
Dosarul e în `.gitignore`: paginile rămân doar local.

| # | Fișier | Ce e pe ecran |
|---|---|---|
| 1 | `lista-nl3.html` | „Nu am ofertat încă”, cu cel puțin o cerere cu mai multe piese |
| 2 | `lista-nl3-pagina2.html` | aceeași listă, pagina 2 |
| 3 | `lista-nl4.html` | „Am ofertat deja”, cu cel puțin o ofertă (cea primită e goală) |
| 4 | `cerere-cu-vin.html` | o cerere cu serie de șasiu |
| 5 | `cerere-fara-vin.html` | o cerere fără serie de șasiu |
| 6 | `cerere-formular.html` | după „Propune ofertă”, cu formularul deschis |
| 7 | `cerere-alege-anunt.html` | fereastra „Oferează cu un anunț”, cu anunțurile vizibile |
| 8 | `cerere-anunt-ales.html` | formularul după alegerea anunțului, înainte de „Adaugă oferta” |
| 9 | `dupa-oferta.html` | după „Adaugă oferta”, la o ofertă reală pe care o dădeați oricum |
| 10 | `anunturile-mele.html` | lista anunțurilor din cont, căutând „Far stanga LED Skoda Octavia 4 Facelift” (creată pe site) |
| 11 | `anunt-nou.html` | pagina publică a anunțului de la 10 |
| 12 | `cerere-doar-noi.html` | o cerere „doar piese noi” (dacă există) |
| 13 | `lista-goala.html` | o listă cu „Nu sunt rezultate” (dacă există) |
| 14 | `delogat.html` | pagina de cereri deschisă într-o fereastră incognito |

## Ce am aflat din paginile salvate (18 decembrie 2026)

Primite: lista `nl=3` paginile 1 și 2, `nl=4`, o cerere cu serie de șasiu, una fără. Fără pagini de verificare sau parolă.

- **Fiecare piesă e o cerere cu numărul ei.** Un grup (aceeași mașină) are mai multe cereri cu același `data-group-id`:
  5 grupuri din 86 pe cele două pagini. O cerere poate conține însă mai multe piese scrise într-un singur text (cea cu
  serie de șasiu are 12). Migrarea 68 corectată: `grup_id`, `titlu`, `descriere`, `masina_text`, categoria pe cerere.
- Lista: `.cr-listing-group` → `__car`, `.cr-item[data-cerere-id]`, `.cr-item-title`, `.cr-item-nroffers` (lipsește = 0
  oferte), `__date`. `data-group_id` de pe grup e stricat la ei („6”); cel bun e `data-group-id` de pe `.cr-item`.
- Titlul din listă e tăiat la 100 de caractere → textul întreg se ia din pagina cererii (`h1 .cr-title`).
- Cererea: `.cr-car` (mașina, „an 2015, motor 2000motorină, varianta Dubă”), `.cr-others` („Serie şasiu: …”),
  `.cr-description`, `.cr-misc li` (tipul dorit, apoi localitatea), `.cr-status` (activă), linkul de categorie din
  `.bottom-item`. Tipuri văzute: „Caut piese noi sau second”, „Caut doar piese din dezmembrari auto”.
- O cerere are O categorie, chiar când textul cere 12 piese → categoria piesei se decide din text.
- Câmpurile mașinii sunt text liber („2.0D tip : CAY , EURO 5 !!!”); seria de șasiu poate avea greșeli (litera O în loc de 0).
- Volumul: 100 de cereri în 2 h 20 (12:44–15:04), circa 43 pe oră; 50 pe pagină, 125 de pagini. Deci la 2 minute ajunge
  prima pagină. **Prima pornire citește doar primele 2 pagini**, altfel ar parcurge toate cele 125.
- O cerere pusă la „Ofertez mai târziu” rămâne și în `nl=3` (`.action-offer-later.is-selected`).
- „Nu sunt rezultate pentru căutarea efectuată.” = listă goală în regulă (văzută pe `nl=4`).
- **Neclar:** `nl=4` era goală, deci nu știm cum arată o cerere la care am ofertat deja.

## Etapa 1 — extensia citește, site-ul salvează

- `extensie-ofertare/`: `fundal.js` (turul la 2 minute, tabul de lucru, oprirea), `parser.js` (singurul loc cu selectorii lor),
  popup și opțiuni. Arhiva: `npm run extensie:zip`. La orice schimbare se crește `version` din `manifest.json`.
- Turul: puls la site → lista `nl=3` (2 pagini la prima pornire, apoi până la cereri știute, cel mult 4) → cel mult 8 pagini
  de cerere, la 6 secunde una de alta, alese de site (cele mai noi fără detalii, din ultima zi).
- Se oprește singură la CAPTCHA, delogare, 403 / 429 și la 3 pagini de neînțeles la rând; repornirea o face omul, din extensie.
  Oprită, nu mai deschide pieseauto.ro, dar spune site-ului că e oprită.
- `/api/pa-extensie` (token `pa_…`, în bază doar SHA-256): `puls`, `lista`, `detalii`, `eroare`; frână de 60 de cereri pe minut
  pe instanță. `/api/pa-dispozitive` (admin): token nou, revocare. Verificarea datelor: `lib/pa-date.mjs`.
- Vânzări → „Cereri pieseauto”: lista, filtrele, comutatorul, dispozitivele, pașii de instalare.
- Nu se preia nimic despre cumpărător, nici codul lui din linkuri.

## Etapa 2 — potrivirea cu stocul

- Cerința proprietarului (18 decembrie 2026): totul automat, fără pagini salvate de mână.
- Regulile: `lib/pa-potrivire.mjs` (pure; test `scripts/verifica-pa-potrivire.mjs`). Partea cu baza: `lib/pa-motor.ts`, chemată
  din `/api/pa-extensie` după fiecare citire și din panou („Caută din nou în stoc”, `/api/pa-potriviri`). Fără migrare: o cerere
  e „potrivită” când are rânduri în `pa_cereri_piese`. Starea `de_revizuit` se afișează „Avem piese”. Doar ultimele 48 de ore.
- Cad de tot: altă piesă, altă parte, alți ani (peste un an), alt motor sau combustibil, altă caroserie la haion / stopuri /
  spate, piesa fără preț. Orice lucru NESPUS scade scorul și înseamnă „revizuire”. „auto” = nicio îndoială.
- Motor, cutie, turbină, injector, calculator, senzor etc. nu ajung la „auto” fără un cod identic. Două piese la fel = alege omul.
- Măsurat: 100 de cereri reale → la 12 avem ceva, una sigură; restul sunt piese pe care nu le avem (verificate una câte una).
  Pe titlurile proprii: 3.963 de probe cu partea inversată, nicio potrivire greșită.
- Sinonimele stau în cod (`PIESE`), nu încă într-un tabel editabil din admin.

## Formularul de ofertă, citit de extensie (versiunea 1.1.0)

- pieseauto.ro încarcă formularul abia la click pe „Propune ofertă” (`cereri.php?action=process_messages`, `show_form_no_validation`),
  de aceea nu era în paginile salvate. Extensia îl deschide pe O cerere, îl citește împreună cu fereastra „Oferează cu un anunț” și
  pleacă de pe pagină. Nu completează, nu apasă „Adaugă oferta” și nu apasă niciun buton care ar putea trimite formularul.
- Ajunge în `pa_jurnal` (`formular_oferta`), o singură dată, cel mult 3 încercări; fără chei, telefoane, e-mailuri. Se descarcă din panou.

## Etapa 3 — „Ofertează” cu un click (extensia 1.2.0)

- Panou → „Ofertează X lei” → confirmare → coadă (`/api/pa-oferte`, `lib/pa-oferte.ts`) → extensia o ia la puls, cel mult una pe tur.
- Serverul ține limitele (45 s, 20 pe oră, 200 pe zi, una odată) și recitește piesa de trei ori: la click, la preluare, la apăsare.
- Formularul lor: `form.cr-msg-form.make_offer`; moneda 41 = lei; U.M. 1 = buc, 2 = set; `new_sh` 2 = second hand; `availability` 1 = în stoc;
  „Observații private” (le vedem doar noi) = codul AP-…. Anunțul: după `sursa_id`; piesele făcute pe site, după titlul exact, dacă
  e unul singur; altfel oferta pleacă fără poze, cu mențiune.
- `MSG_CREDITS_COST` din formular trebuie să fie 0. Alt cost sau lipsa lui = nu se trimite (bani).
- Confirmarea = oferta se vede la cerere sau cererea apare la „Am ofertat deja”. Altfel „de verificat”, hotărăște omul.
  Cum arată pagina după trimitere NU știm încă: fragmentul ei se păstrează în `pa_jurnal` (`oferta_*`), de citit după prima ofertă.
- O cerere cu mai multe piese: deocamdată o singură piesă pe ofertă („Adaugă încă o piesă” nefolosit).
