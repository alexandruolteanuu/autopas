# NIR (Notă de recepție și constatare de diferențe) + trimiterea în SAGA

Planul aprobat de proprietar la 11 decembrie 2026, întrebările pentru contabilă și jurnalul pașilor.
Se lucrează pe ramura `nir-saga`, **un pas o dată** (după fiecare pas: oprire, verificare, confirmare).

## Starea pe scurt

| Pas | Ce | Stare |
|---|---|---|
| 1 | Migrarea 61 (`supabase/nir.sql`) + seed nomenclator + teste | **GATA — rulată pe producție la 11.12.2026** |
| 2 | Paginile NIR în admin (fără SAGA) | **GATA în cod** (ramura `nir-saga`), de verificat în preview |
| 3 | Pagina de tipărire | de făcut |
| 4 | Maparea NIR → SAGA, previzualizarea XML, cardul „Saga — NIR”, migrarea 62 | de făcut (cere răspunsurile contabilei) |
| 5 | Coada, reîncercările, idempotența, migrarea 63, proba cu contabila | de făcut |
| 6 | Documentația de folosire | de făcut |

# Planul

## Context
Acum NIR-urile (nota de recepție a pieselor dintr-o mașină dezmembrată) se scriu de mână, apoi contabila
le reintroduce în SAGA. Vrem ca adminul să facă NIR-ul în aplicație, iar NIR-ul validat să plece singur în
SAGA, peste integrarea de facturare care merge deja (cheie, lacăt, rotire, jurnal).
Deciziile tale de azi: **NIR-urile le face doar adminul**; **fără export XLS** — NIR-ul trebuie să ajungă
automat în SAGA.

## Ce am găsit (pasul 0)

**Proiectul**
- Next.js 14 + Supabase + Vercel — confirmat. Adminul e în `app/admin/`, meniul în `MENIU`
  (`app/admin/layout.tsx:20-42`, fiecare intrare are `roluri`). Roluri: client, operator, contabil, admin.
  Protecția reală e RLS în bază (`is_admin()`, `is_staff()`, `is_facturare()`); rutele API verifică token-ul
  cu `esteAdmin` / `esteFacturare` (`lib/supabase.ts:196-228`).
- Migrațiile: **ultima e 60** (`saga-emitere-un-buton.sql`), nu ~52 → NIR începe de la **61**. Se rulează
  de mână de tine în Supabase SQL Editor; fiecare vine cu `scripts/pre-verifica-*.sql` (doar citire),
  `scripts/verifica-*.sql` (în tranzacție anulată, se termină cu „REZULTAT OK”) și `scripts/anuleaza-*.sql`.
- Integrarea SAGA e **deja unită în `main`** (11.11.2026). Ramura `nir-saga` pornește deci din `main`.
- Nu există: tabel de furnizori, VIN complet / nr. de înmatriculare la mașini (`vehicles` are doar
  `vin_masca` public și `cost_achizitie`), librărie PDF, librărie Excel, tabel general de audit.
- `docs/nir-samples/nir_manual.jpg` **lipsește** (am doar cele două XLS identice și CSV-ul). XLS-ul are
  foile 889/890/891, toate goale, cu cele 31 de categorii + rândurile TOTAL și „Total preț achiziție”.

**Clientul SAGA existent** (`lib/saga-api.mjs`, `lib/saga.ts`) — îl refolosim, nu facem altul:
- cheia: tabela `saga_cheie` (doar service role); lacătul: `saga_ia_blocarea`/`saga_elibereaza` (un singur
  apel simultan); rotirea: `saga_roteste_cheia` la antetul `X-Saga-Refresh-Token`; jurnalul: `saga_trimiteri`.
- coada: pg_cron `saga-coada` → `saga_ceas()` → `/api/saga-coada` (secret în `saga_trezire`), motorul
  `lib/saga-emitere.mjs`, încercări scrise ÎNAINTE de trimitere în `facturi_incercari`.
- „Testează conexiunea” = doar `GetArticol` (citire). Rămâne așa.

**Documentația oficială SAGA WEB API** (https://web.sagasoft.ro/DocumentatieAPI, versiunea `v20260225`,
recitită azi; și https://www.sagasoftware.ro/saga-web-api-uri-pentru-dezvoltatori/):
- **Nu există document „NIR” / „recepție” în API.** Se pot importa doar: Facturi (intrări ȘI ieșiri),
  Comenzi, Articole, Clienți, Furnizori, Încasări, Plăți, Articole contabile (NC).
- O factură e de **intrare** când `FurnizorCIF` ≠ CIF-ul firmei → intră în ecranul **Intrări**. În SAGA,
  NIR-ul se generează din documentul de intrare. Deci calea propusă: **NIR-ul nostru pleacă în SAGA ca
  document de intrare** (fișier `F_<cif>_<nr>_<data>.xml`, același endpoint `/Import`).
- Câmpuri doar pentru intrări: `CodArticolFurnizor`, `TipDeducere`, `PretVanzare`. Pe linie mai sunt
  `Gestiune` și `Cont` (opționale). `FacturaTip` acceptă doar: factură, A (aviz), B, T, C — **nu** contract
  de vânzare-cumpărare, proces-verbal sau borderou de achiziție. **Nu există câmp pentru CNP.**
- Duplicatul („Factura a fost importata sau operata manual deja”) e documentat, dar nu scrie dacă se aplică
  și la intrări. Limită: 60 de apeluri/minut.
- ⚠ Nu sunt sigur că o intrare de la o persoană fizică, fără factură, se importă corect pe această cale.
  De aceea **prima trimitere reală e o probă cu contabila**, cu `importAutomat=false` (doar se încarcă în
  Diverse → Import date; ea vede și șterge). Alternativa, dacă SAGA refuză: aplicația generează același XML
  pentru descărcare, iar contabila îl încarcă manual din Diverse → Import date (tot fără reintroducere).

**Codurile din `nomenclator_categorii_saga.csv` vs. articolele folosite deja la facturi** (`saga_articole`,
gestiunea „DEPOZIT PIESE VADURI”):
- ACCESORII AUTO = 1457070043 — **se potrivește** (e articolul implicit al facturilor).
- ⚠ **MOTOR**: NIR-ul folosește `6K08`, facturile vând pe `1457070037`.
- ⚠ **UȘĂ**: NIR-ul folosește USA AUTO `1457070039`, facturile vând pe USA `1457070151`.
  Dacă intrăm pe un cod și ieșim pe altul, stocul din SAGA se strică (unul crește, celălalt scade sub zero).
  **Întrebare urgentă pentru contabilă.**
- SENZORI / SENZOR — același cod, nume diferit. 7 articole sunt doar în CSV (ștergătoare, ceasuri bord,
  clapetă, EGR, galerie, planetare, scut).
- `saga_articole` NU poate fi folosită ca nomenclator: e o potrivire „categorie de pe site → cod SAGA”
  (`categorie_id` obligatoriu, unic). NIR-ul are nevoie de lista articolelor din gestiune → tabelă nouă,
  mică, cu codul unic; butonul existent „Verifică în SAGA” (`GetArticol`) o verifică.

## Viziune
Adminul deschide „NIR-uri”, alege mașina (sau scrie furnizorul), apasă „Adaugă setul standard de
dezmembrare”, completează cantitățile, împarte prețul mașinii pe piese, salvează, validează. NIR-ul
primește numărul următor, devine needitabil, se poate tipări pentru semnături și pleacă singur în SAGA
(în fundal, cu reîncercări). În listă se vede starea: ciornă / validat / trimis în SAGA / eroare / anulat.

## Arhitectura
- **Baza de date** ține regulile (numerotare, blocarea editării, calculul totalului) — ca la facturi.
  Scrierile trec prin funcții `security definer` cu `is_admin()`; browserul nu scrie direct în tabele.
- **`lib/saga-nir.mjs`** — funcții pure: validările dinainte de trimitere și `nirInXml(nir, firma, setari)`
  = **singurul loc al maparii NIR → SAGA**, documentat câmp cu câmp. Folosit de pagină (previzualizare),
  de motor și de teste.
- **`lib/saga-nir-trimitere.mjs`** — motorul `trimiteNir(...)`, pe același model ca `lib/saga-emitere.mjs`.
- **`lib/saga-api.mjs`** — o singură funcție nouă, `importaNir`, care trece prin același `cere()` (aceeași
  cheie, același lacăt, aceeași rotire, același jurnal `saga_trimiteri`).
- **Coada**: același mecanism (pg_cron + pg_net → `/api/saga-coada`, același secret din `saga_trezire`).
  Ruta existentă procesează și NIR-urile scadente. Un singur lucrător pentru SAGA = niciodată două apeluri
  în paralel.

## Modelul de date (migrațiile 61–63)
Sumele: `numeric(12,2)` în bază (zecimal exact, nu „float”), iar în TypeScript calculez în **bani întregi**
(1 leu = 100 bani), rotunjit la 2 zecimale.

**61 `nir.sql`**
- `saga_nomenclator` (numele cerut era `categorii_saga`; îl numesc așa ca să fie clar că sunt articole SAGA):
  `id, denumire, cod_saga text unique, um default 'BUC', activ, ordine, verificat_la, verificat_raspuns`.
  Seed: cele 31 de rânduri din CSV, codurile ca **text** (fără `.0`). RLS: citire `is_staff`, scriere `is_admin`.
- `nir_serie` (un rând): `urmator int` — numărul următor; setat din admin (ex. 897), refuză un număr
  ≤ cel mai mare folosit (ca `seteaza_serie_factura`). Numerotarea fără găuri: `select … for update` în
  aceeași tranzacție cu validarea.
- `nir`: `id`, `numar int unique` (null cât e ciornă — numărul se dă la VALIDARE, ca să nu rămână găuri din
  ciorne abandonate), `data`, furnizor (`furnizor_nume`, `furnizor_cod` = CNP/CIF, `furnizor_adresa`),
  document însoțitor (`doc_tip`: contract / proces-verbal / factură / aviz, `doc_numar`, `doc_data`),
  `auto_nr`, `delegat`, `vehicul_id` → `vehicles` (opțional) + `vin`, `nr_inmatriculare`,
  `pret_achizitie`, `comisie` (nume), `primit_gestiune_nume`, `gestiune`, `observatii`,
  `status` (`draft` → `validat` → `trimis_saga` / `eroare_saga`; `anulat` cu `motiv_anulare`),
  `saga_eroare`, `saga_trimis_la`, `lacat_pana`, `reincercari`, `reincearca_la`,
  `creat_de/la`, `validat_de/la`, `anulat_de/la`. VIN-ul complet stă doar aici (protejat), nu în `vehicles`
  (care e public).
- `nir_linii`: `nr_crt`, `nomenclator_id` → `saga_nomenclator`, `denumire` și `cod_saga` **copiate** la
  salvare, `um`, `cant_document`, `cant_receptionata`, `pret`, `valoare`, `adaos_*`, `tva_*`,
  `pret_vanzare_*` (toate opționale), `observatii` („far stânga Ford Mondeo 2012”).
  Diferența = `cant_document − cant_receptionata`, afișată (constatarea de diferențe).
- `nir_istoric` (audit): `nir_id, actiune, de, la, inainte jsonb, dupa jsonb`, scris de trigger.
- Paznic (trigger): după validare nu se mai modifică nimic în `nir`/`nir_linii`, în afară de câmpurile de
  stare SAGA scrise de motor (ca `facturi_pazeste`).
- Funcții: `nir_salveaza(jsonb)`, `nir_valideaza(id)`, `nir_anuleaza(id, motiv)`, `nir_seteaza_serie(int)`
  — toate `is_admin()`, `revoke … from public, anon`.

**62 `nir-saga.sql`** — `saga_trimiteri`: tipul nou `import_nir` + coloana `nir_ids bigint[]`
(rescrierea constrângerii, idempotentă); `nir_incercari` (fiecare încercare: trimisă la, fișier/XML,
status HTTP, răspuns, eroare — scrisă ÎNAINTE de apel).

**63 `nir-coada.sql`** — `nir_ia(id)` (lacăt pe NIR), funcția de ceas `saga_ceas_nir()` + programul pg_cron
`saga-coada-nir` (la minut, doar când există un NIR scadent), fără să rescrie `saga_ceas()` existentă.

Fiecare: pre-verificare, verificare în tranzacție anulată, anulare fără `cascade`, test local în Docker
(inclusiv 20 de validări simultane → 20 de numere consecutive, fără dubluri).

## Paginile din admin (doar rolul `admin`, intrare nouă „NIR-uri” în `MENIU`)
1. **`/admin/nir`** — lista: filtre (perioadă, stare, furnizor, număr), căutare, starea SAGA cu culori,
   „Nu există NIR-uri încă” când e goală.
2. **`/admin/nir/nou`** și **`/admin/nir/[id]`** — antetul + tabelul de linii:
   - adăugare linie din nomenclator (listă cu căutare) + „Adaugă setul standard de dezmembrare” (toate
     articolele active, cu cantitatea goală; liniile goale nu se salvează);
   - valoare = cantitate × preț și totalul, calculate pe loc;
   - **repartizarea prețului mașinii**: „manual” sau „proporțional” (pe cantități / pe ponderi); dacă totalul
     pieselor ≠ prețul mașinii apare un **avertisment galben, nu o blocare** (regula se confirmă cu contabila);
   - butoane: Salvează ciorna / Validează (cu confirmare) / Anulează (cu motiv) / Retrimite în SAGA
     (doar din eroare) / Previzualizează XML-ul pentru SAGA (nu trimite nimic);
   - jurnalul încercărilor SAGA sub NIR; mobil/tabletă: liniile devin carduri.
3. **`/admin/nir/[id]/tipar`** — pagina de tipărit, cât mai aproape de tipizat (antet, tabel, total,
   comisia de recepție, „primit în gestiune”, locuri goale pentru semnături). PDF-ul = „Salvează ca PDF”
   din fereastra de tipărire (fără librărie nouă, ca la borderoul AWB).
4. **`/admin/nir/nomenclator`** — CRUD pe articolele SAGA + „Verifică în SAGA” (refolosește
   `verifica-articol` din `/api/saga`).
5. **Card nou „Saga — NIR”** în `/admin/integrari`, lângă „Saga — facturare”: gestiunea, contul contabil,
   tipul documentului, numărul NIR următor, comutatorul „Trimite automat la validare” (**OPRIT** până la
   proba cu contabila), „Import automat în SAGA” (**OPRIT** = contabila validează în SAGA). Salvarea atinge
   doar acest card. Cheia rămâne cea de acum; nicio setare nouă de conexiune.

**Fără export XLS** (decizia ta). Rămâne doar „Previzualizează XML-ul” — util la probă și ca rezervă.

## Integrarea SAGA (pașii 4–5)
- Validarea (în bază): verifică furnizorul, cel puțin o linie, toate liniile au cod SAGA, cantități > 0,
  prețuri ≥ 0, totalul = suma liniilor. Dacă trimiterea automată e pornită, marchează NIR-ul „de trimis”
  și trezește coada (pg_net, în blocul lui separat — o eroare de rețea nu anulează validarea).
- Motorul ia NIR-ul cu lacăt, scrie încercarea, construiește XML-ul (`nirInXml`), îl trimite prin
  `importaNir`, citește răspunsul (200 / 207 / 422 / 400 / 429 / 5xx) cu `parseazaRaport` existent.
- Reîncercări cu pauze 1, 2, 5, 10, 30 minute pentru 429 / 5xx / timeout / lacăt ocupat; după 5 → eroare
  vizibilă și „Retrimite”.
- **Idempotență**: numărul NIR e unic; `GUID_factura = "NIR-<id>"`; fiecare încercare e scrisă înainte de
  trimitere. Un răspuns „importat deja” după o încercare fără răspuns = „e al nostru, deja în SAGA”;
  „importat deja” fără o asemenea încercare = eroare, de verificat de om. **Nu renumerotăm niciodată
  automat** un NIR (spre deosebire de facturi).
- Maparea propusă (de confirmat la probă; nimic inventat, doar câmpuri din documentație):
  `FurnizorNume/CIF/Adresa` = furnizorul NIR-ului · `Client*` = PIESE AUTO PAS (din Date firmă) ·
  `FacturaNumar`/`FacturaData` = de confirmat (numărul documentului furnizorului sau numărul NIR) ·
  `Linie`: `Descriere` = articolul, cod = `CodArticolFurnizor` sau `CodArticolClient` (de confirmat),
  `Gestiune`, `Cont` din cardul NIR, `UM`, `Cantitate` (recepționată), `Pret`, `Valoare`, `ProcTVA`/`TVA`
  după răspunsul contabilei; `InformatiiSuplimentare` = observațiile liniei.

## Ordinea de lucru (un pas, apoi mă opresc și aștept confirmarea)
1. Ramura `nir-saga` din `main`; migrarea 61 + seed + scripturile de verificare + test Docker.
2. Paginile NIR (listă, formular, validare, anulare, nomenclator), fără SAGA.
3. Pagina de tipărire.
4. `lib/saga-nir.mjs` (mapare + validări) + „Previzualizează XML” + cardul „Saga — NIR” + migrarea 62.
5. Motorul, coada (migrarea 63), reîncercări, idempotență; **proba reală cu contabila** (`importAutomat=false`,
   ea șterge importul de probă).
6. `docs/nir-saga.md` (folosire, configurare, ce înseamnă fiecare stare), `CLAUDE.md`, `docs/migrari.md`.

La fiecare pas: `npm run build`, commit pe `nir-saga`, push pe ramură → **preview Vercel** (adresa apare în
Vercel → Deployments), îți spun ce pagină să deschizi și ce trebuie să vezi.
⚠ Preview-ul folosește **aceeași bază de producție** (nu avem bază de test): migrarea pasului trebuie rulată
înainte, iar NIR-urile create în preview sunt reale. De aceea la probe validăm puțin și cu trimiterea oprită.

## Verificare
- `node scripts/verifica-nir-calcul.mjs` — totaluri, bani, repartizare.
- `scripts/verifica-nir.sql` (producție, tranzacție anulată) — permisiuni (operator/contabil nu pot scrie),
  paznicul după validare, validările.
- `scripts/verifica-nir-local.sh` (Docker) — idempotența migrațiilor, numerotarea simultană.
- `node scripts/verifica-saga-nir.mjs` — SAGA falsă pe 127.0.0.1: mapare, 200/207/422/429, dublură,
  rotirea cheii, aceeași cheie și același lacăt (ca `verifica-saga-emitere-un-buton.mjs`).
- `npm run build` înainte de fiecare commit.

## Riscuri
1. API-ul nu are NIR — intrarea ca „factură de intrare” s-ar putea să nu fie ce vrea contabila (mai ales de
   la persoană fizică, fără factură). Atenuare: probă cu `importAutomat=false` înainte de orice automat.
2. Coduri diferite intrare/ieșire (MOTOR, UȘĂ) → stoc greșit în SAGA. Nu pornim trimiterea până nu se lămurește.
3. Numărul NIR: dacă contabila mai face NIR-uri și în SAGA pe aceeași serie, apar dubluri → setarea
   numărului următor din admin + regula „după pornire, NIR-urile doar din aplicație”.
4. Limita de 60 de apeluri/minut — un singur lucrător, cu pauze.

## Întrebări pentru contabilă
1. Cum înregistrați acum în SAGA intrarea pieselor din dezmembrare: ce document (factură de intrare,
   borderou de achiziție, bon de consum + NIR de producție?), ce gestiune („DEPOZIT PIESE VADURI”?), ce cont
   (371 sau altul)? Cum apare furnizorul persoană fizică (CNP în câmpul CIF, gol, sau furnizor generic)?
2. Mașina se înregistrează separat (achiziție, apoi dezmembrare) sau direct piesele rezultate?
3. Prețul mașinii se repartizează pe piese? Totalul NIR-ului trebuie să fie egal cu prețul de achiziție?
   După ce criteriu (cantități, ponderi pe categorii, valoare estimată)?
4. Adaosul, TVA-ul și prețul de vânzare de pe NIR rămân goale? Ce cotă TVA pe linii (0 de la persoană fizică)?
5. Numerotarea: continuăm seria actuală (următorul după 896)? Se resetează anual? Serii diferite pe gestiuni?
6. **MOTOR: 6K08 sau 1457070037? UȘĂ: 1457070039 sau 1457070151?** Trebuie același cod la intrare și la ieșire.
   Și cele 7 articole care nu apar la facturi — să le adăugăm și la potrivirile facturilor?
7. În XML-ul de intrare, codul articolului nostru merge în `CodArticolFurnizor` sau `CodArticolClient`?
8. Ce pun la `FacturaNumar`: numărul contractului/procesului-verbal sau numărul NIR? Ce `FacturaTip`?
9. Versiunea SAGA și firma/baza în care importă; vrea să valideze ea fiecare import (import nevalidat) sau,
   după probe, import automat?
10. E nevoie de VIN și nr. de înmatriculare pe NIR (sunt pe contract)? Le tipărim?

## Pentru tine
- Pune poza `nir_manual.jpg` în `docs/nir-samples/` (lipsește) — o folosesc la pagina de tipărire.

# Jurnalul pașilor

## Pasul 1 — migrarea 61 (11 decembrie 2026)

**Ce s-a făcut**
- `supabase/nir.sql` (migrarea 61): `saga_nomenclator` (31 de articole din CSV, codurile ca text — EGR `1457070118`,
  MOTOR `6K08`), `nir_serie`, `nir`, `nir_linii`, `nir_istoric`, paznicii și funcțiile `nir_salveaza`, `nir_valideaza`,
  `nir_anuleaza`, `nir_sterge_ciorna`, `nir_seteaza_serie`. Detaliile: comentariile din fișier și `docs/migrari.md`.
- Abateri mici de la plan, cu motiv:
  - `pret` pe linie are 4 zecimale (valoarea rămâne cu 2): la repartizarea prețului mașinii pe o linie cu cantitatea 3,
    prețul unitar nu iese mereu rotund, iar suma valorilor trebuie să dea exact prețul mașinii;
  - ciornele NU se anulează, se ȘTERG (nu au număr, deci nu lasă gol); doar NIR-urile validate se anulează, cu motiv;
  - un NIR validat nu mai redevine ciornă (are număr); corectura = anulare + NIR nou.
- Scripturi: `scripts/pre-verifica-nir.sql`, `scripts/verifica-nir.sql`, `scripts/anuleaza-nir.sql`,
  `scripts/verifica-nir-local.sh`.

**Verificat local (Docker)**: `scripts/verifica-nir-local.sh` — toate cele 8 verificări au trecut: migrarea rulată de două ori,
`verifica-nir.sql` REZULTAT OK (32 de verificări), 20 de validări simultane → 897–916 fără goluri, același NIR validat
simultan → un singur număr, garda anulării, anularea + re-rularea. Pre-verificarea: 6 × true.

**Ce rulează proprietarul pe producție (Supabase → SQL Editor), în ordine**
1. `scripts/pre-verifica-nir.sql` → trebuie 6 × true;
2. `supabase/nir.sql` → la final: `31 | 6K08 | 1457070118 | true | true`;
3. `scripts/verifica-nir.sql` → căsuța roșie „REZULTAT OK: toate cele 32 verificări…” (31 dacă nu există niciun cont contabil).

**Rulat de proprietar pe producție la 11 decembrie 2026**: pre-verificarea 6 × true, verificarea finală
`31 | 6K08 | 1457070118 | true | true`, `verifica-nir.sql` „REZULTAT OK: toate cele 31 verificări” (31, nu 32: nu există
niciun profil cu rolul contabil, deci proba contabilului s-a sărit). Numărul de probă 1000000 = nu exista niciun NIR.

Pasul 1 nu schimbă nimic vizibil în site sau în admin (doar tabele noi). Paginile vin la pasul 2.

## Pasul 2 — paginile NIR în admin (11 decembrie 2026)

**Ce s-a făcut** (nicio migrare nouă — folosește doar ce a adus 61):
- Meniu: „NIR-uri” (doar rolul admin), în `app/admin/layout.tsx`.
- `/admin/nir` (`app/admin/nir/page.tsx`): lista cu filtre (perioadă, stare, căutare după număr / furnizor / mașină),
  starea colorată, „Nu există NIR-uri încă”, și caseta **„Numărul următor”** (`nir_seteaza_serie`) — fără el
  validarea se oprește cu mesaj. (În plan numărul stătea în cardul din Integrări; l-am pus aici, lângă NIR-uri,
  fiindcă e nevoie de el de la primul NIR validat, înaintea pasului 4.)
- `/admin/nir/nou` și `/admin/nir/<id>` (`app/admin/nir/[id]/page.tsx`): antetul, mașina (aleasă din „Mașini la
  dezmembrat” → descrierea și prețul se completează singure), liniile (căutare în nomenclator + „Setul standard de
  dezmembrare”), diferențele de cantitate, valoarea și totalul pe loc, **împărțirea prețului mașinii** „pe bucăți” sau
  „după valorile scrise” (avertisment galben dacă totalul ≠ prețul, fără blocare), comisia, „primit în gestiune”.
  Butoane: Salvează ciorna / Validează (cu confirmare) / Șterge ciorna / Anulează (cu motiv). Istoricul jos.
  Liniile fără cantitate nu se salvează (mesaj). Avertizare la închiderea paginii cu modificări nesalvate.
- `/admin/nir/nomenclator` (`app/admin/nir/nomenclator/page.tsx`): adăugare / modificare / ștergere (refuzată cu
  mesaj dacă articolul e pe un NIR → se dezactivează). Coloana **„La facturi”** arată dacă același cod e folosit și la
  vânzare (Facturi → Articole SAGA sau articolul implicit) — așa se văd pe ecran MOTOR / USA AUTO (întrebarea 6).
- `lib/nir-calcul.mjs`: calculele în bani întregi (BigInt), aceeași rotunjire ca baza; testat cu
  `node scripts/verifica-nir-calcul.mjs` (28 de verificări, REZULTAT OK). `components/admin/NirStare.tsx`: eticheta stării.

**Cum se verifică în preview** (atenție: preview-ul lucrează pe baza de PRODUCȚIE):
1. Admin → NIR-uri: lista goală („Nu există NIR-uri încă”) și caseta galbenă „Numărul NIR de start nu e setat”.
2. „+ NIR nou” → furnizor, „+ Setul standard de dezmembrare”, cantități pe 2–3 linii, preț mașină 3700 → „pe bucăți”
   → totalul devine 3.700,00 lei → „Salvează ciorna” → adresa devine /admin/nir/<id>; apare în listă ca „ciornă #id”.
3. „Validează” FĂRĂ număr setat → refuz clar („Numărul NIR de start nu e setat”). **Nu setați numărul și nu validați
   NIR-uri de probă**: un NIR validat își păstrează numărul pentru totdeauna (se poate doar anula).
4. „Șterge ciorna” → dispare din listă.
5. Nomenclator: 31 de articole; coloana „La facturi” arată pe galben codurile nefolosite la facturi (MOTOR, USA AUTO…).

