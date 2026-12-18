# Ofertare la cererile de pe pieseauto.ro — planul și Etapa 0

Cerința completă: `docs/PROMPT_PIESEAUTO_OFERTARE.md`. Ramura: `pieseauto-ofertare` (nu `main`).
**Starea (18 decembrie 2026): planul e APROBAT. Migrarea 68 e scrisă și testată local, NErulată. Urmează paginile salvate.**

Decizii (proprietarul, 18 decembrie 2026): VIN-ul și localitatea se șterg după 90 de zile; ignorarea automată a mărcilor
lipsă rămâne OPRITĂ implicit; alertele merg pe o adresă Gmail — adresa NU a fost dată încă (`pa_setari.email_alerte` gol).

De făcut înainte ca extensia să citească cereri reale: politica de confidențialitate (regula din CLAUDE.md) — seria de șasiu
și localitatea din cererile pieseauto.ro, păstrate 90 de zile.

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
| 3 | `lista-nl4.html` | „Am ofertat deja” |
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
