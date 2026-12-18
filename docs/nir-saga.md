# NIR (Notă de recepție și constatare de diferențe) + trimiterea în SAGA

Planul aprobat de proprietar la 11 decembrie 2026, întrebările pentru contabilă și jurnalul pașilor.
Pașii 1–2 s-au făcut pe ramura `nir-saga`, un pas o dată. Din 11.12.2026 (decizia proprietarului): **tot restul
direct pe `main`, cap-coadă, cu un singur push, și verificarea completă la final** (secțiunea „Verificarea finală”).

## Starea pe scurt

| Pas | Ce | Stare |
|---|---|---|
| 1 | Migrarea 61 (`supabase/nir.sql`) + seed nomenclator + teste | **GATA — rulată pe producție la 11.12.2026** |
| 2 | Paginile NIR în admin (fără SAGA) | **GATA** (pe `main`) |
| 3 | Tipărirea | **GATA** (pe `main`) |
| 4–5 | Maparea NIR → SAGA, previzualizarea XML, cardul „Saga — NIR”, coada, reîncercările, idempotența — **o singură migrare, 62** (în plan erau 62 + 63) | **GATA în cod** (pe `main`); **migrarea 62 rulată** (confirmat 11 dec. 2026) |
| — | Proba reală cu contabila (`importAutomat=false`) | după răspunsurile ei (întrebările de mai jos) |
| 6 | Documentația de folosire | **GATA** (secțiunile de mai jos) |
| — | Nomenclatorul la lista finală de 44 de articole — **migrarea 63** | **scrisă, NErulată** (ramura `nir-saga`) |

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
- ✅ **MOTOR**: era `6K08` pe NIR și `1457070037` la facturi — **decis de proprietar (11 dec. 2026): `1457070037` peste tot** (migrarea 63).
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
6. ~~MOTOR~~ (decis: 1457070037). **UȘĂ: 1457070039 sau 1457070151?** Trebuie același cod la intrare și la ieșire.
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


## Pașii 3–6 — tipărirea, SAGA, jurnalul (11 decembrie 2026, direct pe `main`)

**Migrarea 62 (`supabase/nir-saga.sql`) — rulată** (confirmat la 11 dec. 2026: `nir_incercari` există). Una singură (în plan erau 62 + 63). Nu rescrie nicio
funcție existentă: adaugă coloana `saga_trimiteri.nir_ids` (jurnalul comun SAGA), tabela `nir_incercari` (fiecare
încercare, scrisă ÎNAINTE de apel), triggerul `nir_coada` (la validare, dacă „Saga — NIR” e Activă, NIR-ul intră în
coadă), `nir_porneste_trimiterea` (butonul, doar admin), `nir_saga_ia` (lacătul, doar serverul), `nir_trezire` +
`saga_ceas_nir()` + programul pg_cron `saga-coada-nir` (la minut, DOAR când un NIR e scadent; aceeași rută
`/api/saga-coada` și același secret ca facturile). Codul merge și ÎNAINTE de 62: paginile spun „rulați migrarea 62”,
iar ceasul facturilor nu e atins.

**Codul:**
- `lib/saga-nir.mjs` — **singurul loc al mapării** NIR → document de intrare SAGA (câmp cu câmp, în comentariu).
  Alegerile nelămurite de documentație sunt setări, fără valoare ghicită: fără ele, NIR-ul nu pleacă (mesaj clar).
- `lib/saga-api.mjs` — `importaNir`: același `POST /Import` ca facturile (o singură funcție internă `posteazaImport`),
  deci aceeași cheie, același lacăt, aceeași rotire, același jurnal.
- `lib/saga-nir-trimitere.mjs` — motorul `trimiteNir` (lacăt → verificări → încercarea scrisă → `/Import` → decizia).
  `lib/saga.ts` → `depozitNir()` (scrie starea DOAR cât lacătul e al nostru) și `nirScadente()`.
- `app/api/saga` → acțiunea `nir-trimite` (admin). `app/api/saga-coada` duce și NIR-urile, DUPĂ facturi, într-un
  `try` separat (o problemă la NIR-uri nu oprește facturile).
- Admin → Integrări → **„Saga — NIR”** (`settings.integrari.nir`): numărul trimis, unde merge codul, gestiunea, contul,
  CNP-ul, tipul, cota TVA, importul automat. „Activă” = trimiterea automată la validare (OPRITĂ implicit; nu se
  poate bifa fără cele două alegeri obligatorii).
- Pagina NIR: **Tipărește** (tipizatul, A4 culcat, „Salvează ca PDF” din dialog), **Previzualizează XML-ul**
  (descarcă exact fișierul care ar pleca; nu trimite nimic), panoul **SAGA** (stare, „Trimite în SAGA” / „Retrimite”,
  încercările), reîmprospătare la 15 s cât e în coadă. `components/admin/NirSaga.tsx`.
- `/admin/nir/jurnal` — NIR-urile cu eroare („Retrimite”) și din coadă + ultimele 100 de încercări.
- Nomenclator: **„Verifică”** pe rând și **„Verifică toate în SAGA”** (GetArticol, doar citire, 3 s între apeluri;
  rezultatul se notează în `verificat_la` / `verificat_raspuns`).

## Nomenclatorul la 44 de articole — migrarea 63 (11 decembrie 2026, ramura `nir-saga`)

**Prima rulare pe producție s-a oprit (corect, nimic schimbat)** la conflictele cu facturile (`saga_articole`):
MOTOR = 1457070037 la facturi vs. 6K08 pe NIR, iar pe același cod denumirile SENZOR / FURTUN AUTO / ARMATURA (la
19 + 2 + 2 categorii) vs. SENZORI / FURTUNE AUTO / ARMATURA BARA. **Deciziile proprietarului (11 dec. 2026):**
variantele de denumire pe același cod se acceptă (facturile rămân neatinse, NIR-ul folosește denumirile din listă);
**MOTOR = 1457070037 peste tot** — migrarea 63 schimbă codul rândului MOTOR (golește verificarea SAGA a lui), iar
seed-ul migrării 61 din git are acum tot 1457070037 (re-rularea ei nu mai readuce un MOTOR 6K08). NIR-urile validate
își păstrează codul copiat; ciornele iau codul nou la salvare. Rămâne deschisă UȘA (NIR USA AUTO 1457070039, facturi
USA 1457070151) — garda n-o vede (denumiri și coduri diferite); întrebarea 6 pentru contabilă.

Lista finală de la proprietar: cele 31 din migrarea 61 + **13 noi** — ARMATURA BARA 1457070034, BAIE ULEI 1457070115,
CARENAJE ROTI CR0921, CHIULOASA 1457070087, CONTACT 1457070323, FURTUNE AUTO 1457070368, FUZETA AUTO 1457070324,
JUG MOTOR 1457070112, PLANSA BORD 1457070064, PUNTE SPATE 1457070343, RACITOR GAZE 1457070168, RADIATOARE 1457070116,
VOLANTA 1457070135 (VOLANTA nu era marcată „nou” în cerere, dar nu era nici în cele 31). Toate BUC, active.
`docs/nir-samples/nomenclator_categorii_saga.csv` are acum aceleași 44 de rânduri.

**Migrarea 63 (`supabase/nir-nomenclator-44.sql`) — scrisă, NErulată.** A doua încercare a căzut cu „nom44 does not exist” (tabela temporară nu supraviețuiește în SQL Editor); acum e UN singur bloc `do`, cu lista în el, și nu mai verifică facturile (deciziile de mai sus le-au lămurit). Migrarea 61 rulase deja, deci seed-ul ei
NU s-a schimbat (re-rularea ar lăsa tot 31); cele noi intră cu `INSERT … ON CONFLICT (cod_saga) DO NOTHING`.
Se oprește fără să schimbe nimic dacă un cod din listă e folosit de alt articol sau o denumire are alt cod — în
`saga_nomenclator` SAU în `saga_articole` (facturi). Pune toate cele 44 active, BUC, `ordine` = ordinea alfabetică
(10…440); unique pe `cod_saga` există din 61 (se adaugă doar dacă lipsește). Nu atinge funcții, triggere sau linii NIR.
- Pre-verificare (doar citire): `scripts/pre-verifica-nir-nomenclator-44.sql` — un tabel cu fiecare articol în
  nomenclator și la facturi: ok / lipsă / inactiv / **COD DIFERIT** / **DENUMIRE DIFERITĂ** (problemele sus).
  Așteptat: în „nomenclator NIR” 30 ok + 13 lipsă + MOTOR „se schimbă 6K08 → 1457070037”; la facturi „ok”,
  „ok (variantă acceptată)” sau „lipsă”; nicio linie cu MAJUSCULE.
- Rezultatul migrării: `44 | 44 | 0` (categorii total | active | coduri duplicate).
- Verificare (tranzacție anulată): `scripts/verifica-nir-nomenclator-44.sql` → „REZULTAT OK: 44 categorii total |
  44 active | 0 coduri duplicate…” (în căsuța roșie, intenționat).
- Anulare: `scripts/anuleaza-nir-nomenclator-44.sql` (șterge cele 13; refuză dacă vreunul e deja pe un NIR).
- Testat în Docker (Postgres 17, imitația Supabase, migrările 47–50, 52, 61, cu starea de pe producție: MOTOR 6K08,
  facturile cu variantele și un NIR validat pe MOTOR): 31 → 44, MOTOR → 1457070037 (NIR-ul validat rămâne 6K08),
  re-rulare fără dubluri, verificarea OK, 61 re-rulată după 63 nu dublează MOTOR, `verifica-nir.sql` OK, un cod cu
  denumire cu totul alta și MOTOR cu alt cod la facturi opresc în continuare, anularea → 31; `verifica-nir-local.sh` OK.

**Formularul NIR:** piesele apar în ordine alfabetică (sortare în pagină, `localeCompare` ro — valabilă și pentru
articolele adăugate ulterior din nomenclator), cu căutarea existentă (denumire sau cod). Lista e pe ecran întreagă,
nu un dropdown (așa e formularul simplificat).

## Cum se folosește

1. **O singură dată:** Admin → NIR-uri → „Numărul următor” (ex. 897). Admin → Integrări → „Saga — NIR”: câmpurile
   confirmate de contabilă, salvare FĂRĂ „Activă”.
2. **Un NIR** („+ NIR nou”, 4 pași pe o singură pagină):
   1. *De la cine*: numele (singurul obligatoriu), CNP, nr. contractului, adresa. Data, tipul documentului, gestiunea,
      auto nr. și delegatul stau sub „Alte date” și vin completate (data = azi, contract, gestiunea din „Saga — NIR”).
   2. *Mașina*: aleasă din „Mașini la dezmembrat” (descrierea și prețul vin singure) sau scrisă de mână.
   3. *Piesele*: toate articolele active sunt deja în listă — doar cantitatea, cu + / −. Prețul mașinii se împarte
      SINGUR, egal pe bucăți; un preț scris de mână trece pe „Prețuri de mână” (cu „Potrivește totalul la prețul
      mașinii”). „Doar ce am pus” ascunde restul.
   4. *Semnăturile*: comisia și „primit în gestiune” se preiau de la NIR-ul anterior.
   Bara de jos (totalul, mesajele, „Salvează ciorna”, „Validează NIR-ul”) stă mereu la vedere.
3. **Tipărire:** „Tipărește” → semnături pe hârtie (sau „Salvează ca PDF”).
4. **SAGA:** cu „Activă” bifată, NIR-ul pleacă singur în cel mult un minut; altfel „Trimite în SAGA”. Cu importul
   nevalidat (implicit), contabila îl găsește în SAGA → Diverse → Import date și îl validează ea.
5. **Corectură:** după validare, doar „Anulează NIR-ul…” cu motiv; dacă era deja în SAGA, contabila îl șterge și acolo.

**Stările:** *ciornă* (se modifică, fără număr) → *validat* (are număr; netrimis sau în coadă) → *trimis în SAGA*
(nu mai pleacă niciodată din aplicație) · *eroare SAGA* (mesajul SAGA pe pagină; după verificare → „Retrimite”) ·
*anulat* (cu motiv; numărul rămâne folosit). **Reîncercări:** fără răspuns / 429 / 5xx / SAGA ocupat → după 1, 2, 5,
10, 30 de minute; apoi eroare. Cheie lipsă / respinsă → eroare imediat („Legătura cu SAGA…”). **Idempotență:** numărul
NIR e unic; `GUID_factura = NIR-<id>`; un „importat deja” de la SAGA după o încercare FĂRĂ răspuns = era al nostru
(trimis); fără o asemenea încercare = eroare de verificat de om (**un NIR nu se renumerotează niciodată**).

## Verificarea finală (proprietarul, după push)

1. **SQL Editor:** `scripts/pre-verifica-nir-saga.sql` → 5 × true. Apoi `supabase/nir-saga.sql` → true | true | true | true.
   Apoi `scripts/verifica-nir-saga.sql` → „REZULTAT OK: toate cele 19 verificări…” (apare ca eroare intenționat).
2. **Admin → Integrări → Saga — NIR:** se vede lângă „Saga — facturare”; salvarea cu „Activă” fără alegeri → refuz.
3. **Nomenclator → „Verifică” pe 1–2 rânduri** → „există: …” sau „NU există în SAGA” (doar citire).
4. **Un NIR de probă**, doar după ce contabila a răspuns și știe de probă: validat → „Previzualizează XML-ul” (ea se uită
   la fișier) → „Trimite în SAGA” (import NEVALIDAT) → starea „trimis în SAGA” → ea îl vede în Diverse → Import date și
   îl șterge; în aplicație NIR-ul de probă se anulează cu motivul „probă SAGA”.
5. **Abia apoi** bifa „Activă” în „Saga — NIR”.

Teste fără bază / în Docker (rulate la scriere, toate OK): `node scripts/verifica-saga-nir.mjs` (36),
`node scripts/verifica-saga-api.mjs` (109, neschimbat), `node scripts/verifica-saga-emitere-un-buton.mjs` (9),
`node scripts/verifica-nir-calcul.mjs` (28), `scripts/verifica-nir-local.sh` (61 + 62, concurență, ceas, anulări).

## Acordul contabilei (18 decembrie 2026)

Proprietarul: „la NIR-uri avem ok-ul contabilei pe tot”. Ramura `nir-saga` (lista de 44 de articole) e unită în `main`;
migrarea 63 rămâne de rulat. Valorile alese pentru cardul „Saga — NIR” (numărul, codul articolului, gestiunea, contul,
CNP-ul, TVA, importul automat) NU sunt notate încă. Proba cu un NIR real și bifa „Activă” rămân de făcut.
