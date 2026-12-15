# Structura actuală a panoului de administrare

Fotografie a panoului `/admin` la 15 decembrie 2026 (commit `de42e9a`), făcută doar prin citirea codului.
Documentul descrie ce există; nu propune nimic.

**Cum se citește starea paginilor:**
- **Funcțional**: codul e complet (citește și scrie date reale, are mesaje de eroare), iar migrarea de care depinde e trecută ca rulată în `CLAUDE.md`.
- **Parțial**: o bucată din pagină depinde de ceva nerulat, neconfigurat sau oprit intenționat.
- Paginile **nu au fost deschise în browser** și baza de producție nu a fost citită. Unde starea depinde de setările salvate (chei, conturi), e scris „depinde de configurare”.

**Cifre:** 35 de pagini (`page.tsx`) în `app/admin/`: 23 în meniu, 12 fără intrare în meniu.

---

## 1. Arborele meniului

Sursa: constanta `MENIU` din `app/admin/layout.tsx`. Meniul e o **listă plată de 23 de intrări: fără grupuri, fără sub-meniuri**. Iconițele sunt caractere text.

| # | Iconiță | Denumire | Rută | Admin | Operator | Contabil | Badge (apare doar dacă e peste 0) |
|---|---|---|---|---|---|---|---|
| 1 | ▦ | Dashboard | `/admin` | da | da | – | – |
| 2 | ⬚ | Comenzi | `/admin/comenzi` | da | da | da | comenzi cu starea „Nouă” |
| 3 | ✉ | Cereri (Inbox) | `/admin/cereri` | da | da | – | cereri noi, toate cele 4 tipuri adunate |
| 4 | ⚙ | Produse / Inventar | `/admin/produse` | da | da | – | – |
| 5 | ✚ | Piese noi din CSV | `/admin/piese-noi` | da | da | – | ciorne din CSV care așteaptă poze și descriere |
| 6 | ◪ | Piese de completat | `/admin/piese-de-completat` | da | da | – | piese importate fără poză, fără categorie sau cu greutate estimată |
| 7 | ⇩ | Import pieseauto.ro | `/admin/import` | da | da | – | – |
| 8 | ⇧ | Anunțuri dez.ro | `/admin/dezro` | da | da | – | – |
| 9 | ⇧ | Anunțuri OLX | `/admin/olx` | da | da | – | – |
| 10 | ☰ | Categorii | `/admin/categorii` | da | – | – | – |
| 11 | ✧ | Mărci și modele | `/admin/marci` | da | – | – | – |
| 12 | ⛭ | Mașini la dezmembrat | `/admin/masini` | da | da | – | – |
| 13 | ⚡ | Expediere rapidă | `/admin/expediere-rapida` | da | da | – | – |
| 14 | ⇥ | Expedieri (AWB) | `/admin/expedieri` | da | da | – | – |
| 15 | ☺ | Clienți | `/admin/clienti` | da | da | – | – |
| 16 | ▤ | Facturi | `/admin/facturi` | da | – | da | – |
| 17 | ⇄ | Decontări FAN | `/admin/decontari-fan` | da | – | da | – |
| 18 | ▧ | NIR-uri | `/admin/nir` | da | – | – | – |
| 19 | ◫ | Rapoarte | `/admin/rapoarte` | da | – | – | – |
| 20 | ⇪ | Feed și export | `/admin/feed` | da | da | – | – |
| 21 | ✦ | Marketing | `/admin/marketing` | da | – | – | – |
| 22 | ⚙ | Setări | `/admin/setari` | da | – | – | – |
| 23 | ⊞ | Integrări | `/admin/integrari` | da | – | – | – |

Total vizibil: **admin 23, operator 15, contabil 3**.

Pe calculator, meniul stă în stânga, cu logo sus și cu e-mailul, rolul, „← Site” și „Ieșire” jos. Pe telefon devine o bandă care se derulează orizontal; logo-ul, rolul, „← Site” și „Ieșire” nu apar.

### Elemente prezente pe toate paginile

| Element | Ce face |
|---|---|
| Căutare | Comenzi (număr, nume, telefon, e-mail), maximum 5, deschide comanda. Piese, maximum 5, deschide **pagina publică** a piesei, nu editorul. |
| Clopoțel 🔔 „Cer acțiunea ta” | Comenzi noi, cereri pe fiecare tip, piese noi din CSV, AWB-uri din afara site-ului. Fiecare rând duce la lista lui. |
| „+ Adaugă piesă” | Duce la `/admin/produse/nou`. Ascuns pentru contabil. |
| Banda „MOD VACANȚĂ ACTIV” | Doar cât e pornit; duce la Setări. |
| Banda „AWB-uri făcute în afara site-ului” | Doar cât există comenzi de completat; duce la Expedieri, tabul „De completat”. |
| Popup „comandă nouă” | Verifică la 30 de secunde; are „Deschide comanda”, sunet cu pornit/oprit și semnalare în titlul tabului (`components/admin/NewOrderAlert.tsx`). |

---

## 2. Paginile, una câte una

### 2.1 Vânzări și expediere

#### Dashboard: `/admin`
- **Scop:** situația zilei dintr-o privire.
- **Conținut:** descris separat, în secțiunea 5.
- **Acțiuni:** niciuna; doar linkuri.
- **Date:** citește `orders`, `order_items`, `products`, `categories`. Nu scrie.
- **Integrări:** niciuna.
- **Legături:** din meniu, logo și butonul „Panou” din site. Trimite la Expediere rapidă, Comenzi și comanda aleasă.
- **Stare:** funcțional (toate cifrele vin din bază).

#### Comenzi: `/admin/comenzi`
- **Scop:** lista comenzilor, pentru a vedea ce e de confirmat, expediat sau facturat.
- **Ce se vede:** filtre Toate / Noi / Confirmate / Expediate / Livrate / Anulate, cu numărători; căutare; tabel cu comandă, client (și „are observații”), poze cu piese, plată, total, status, factură, AWB. Lista arată maximum 200 de comenzi.
- **Acțiuni:**
  - „Export Saga (CSV)”: descarcă rândurile încărcate pe ecran, fără anulate.
  - „Deschide →”: deschide comanda.
- **Date:** citește `orders`, `order_items`, `products`. Nu scrie.
- **Integrări:** SAGA doar ca fișier CSV descărcat.
- **Legături:** din meniu, Dashboard, clopoțel și e-mailul de comandă nouă. Trimite la detaliul comenzii.
- **Stare:** funcțional, cu două abateri descrise în secțiunea 7 (TVA de 19% în export; lipsește filtrul „De completat”).

#### Detaliu comandă: `/admin/comenzi/[id]` (nu e în meniu)
- **Scop:** tot ce ține de o comandă: confirmare, transport, AWB, factură.
- **Ce se vede:** pașii de status, produsele cu totaluri, jurnalul, datele clientului, cardul Livrare FAN, cardul Factură SAGA, nota internă. La comenzile „de completat” apare și alegerea pieselor.

| Zonă | Butoane |
|---|---|
| Comanda | pașii Nouă → Confirmată → Expediată → Livrată (apăsabili); „Anulează” (piesele revin pe stoc); „Șterge” (doar administratorul; o comandă facturată e doar ascunsă) |
| Client | WhatsApp de confirmare, WhatsApp cu totalul, WhatsApp, E-mail, Sună |
| Livrare FAN (`components/admin/LivrareFan.tsx`) | „Calculează transportul”, „Sună”, „Clientul a acceptat”, „Recalculează transportul”, „Generează AWB”, „Salvează” un AWB făcut în selfAWB, „Printează eticheta”, „Urmărește coletul”, „Șterge AWB-ul (greșit)”, „Scoate AWB-ul doar din admin” |
| Factură (`components/admin/FacturaSaga.tsx`) | „Emite factura” (emite și trimite în SAGA), „Emite factura nouă” (după storno), „Retrage”, „Deschide factura”, notarea seriei scrise direct în SAGA |
| Altele | „Salvează nota”; „Salvează piesele” (comenzi de completat) |

- **Date:** citește `orders`, `order_items`, `products`, `order_events`, `facturi`, `settings`. Scrie `orders`, `order_events` și, prin funcții din bază, stocul și facturile.
- **Integrări:** FAN Courier (`/api/awb`) și SAGA (`/api/saga`), active; WhatsApp și e-mail prin linkuri precompletate.
- **Legături:** din Comenzi, Dashboard, Expediere rapidă, Expedieri, Clienți, Facturi, Decontări, căutare, popup. Trimite la factură.
- **Stare:** funcțional (rutele și migrările sunt în uz).

#### Cereri (Inbox): `/admin/cereri`
- **Scop:** mesajele și cererile venite din formularele site-ului.

| Tab | Ce conține | Tabel |
|---|---|---|
| Caut o piesă | cereri de piese negăsite | `part_requests` |
| Predare / Rabla | mașini oferite pentru dezmembrare | `car_intake_requests` |
| Retururi | cereri de retur, cu panoul AWB de retur | `return_requests` |
| Mesaje contact | formularul de contact | `contact_messages` |

- **Ce se vede:** câte sunt noi pe fiecare tab, bifa „doar cele noi”, maximum 100 de rânduri.
- **Acțiuni comune:** WhatsApp, Sună, E-mail, „Preiau”, „Rezolvată ✓”, „Respinge” (nu la mesajele de contact), notă internă salvată la ieșirea din câmp.
- **Acțiuni la Retururi** (`components/admin/AwbReturFan.tsx`): „Cât costă returul”, cine plătește (clientul sau noi), „Generează AWB de retur + comandă curierul”, „Generează manual”, „Vezi AWB-ul (PDF)”, „Urmărește”, „Modifică AWB-ul”, „Șterge AWB-ul”, „Salvează adresa”, scoatere doar din admin.
- **Date:** citește și scrie cele 4 tabele.
- **Integrări:** FAN Courier pe un cont separat, de retururi (`/api/awb-retur`); WhatsApp și e-mail prin linkuri; e-mail către client la modificarea AWB-ului de retur.
- **Legături:** din meniu și din clopoțel, direct pe tab.
- **Stare:** taburile funcționale. **Retururile FAN, parțial:** migrarea 46 e trecută ca nerulată, iar contul de retururi e trecut ca fiind de pus în Integrări (`CLAUDE.md`).

#### Expediere rapidă: `/admin/expediere-rapida`
- **Scop:** comandă și AWB dintr-un singur formular, pentru vânzările de pe OLX, telefon sau Facebook.
- **Ce se vede:** sursa (OLX / Telefon / Facebook / Altele), câmp pentru lipit mesajul clientului, date client și adresă, piesele, transportul informativ, rambursul, greutatea și coletele.
- **Acțiuni:**
  - „Generează AWB și printează” (Ctrl+Enter): creează comanda, AWB-ul și eticheta.
  - „Reîncearcă AWB” și „Deschide comanda”: după un eșec la FAN.
  - „Completează din nou din mesaj”, „Folosește” (client cunoscut după telefon), „recalculează” rambursul, „Golește formularul”.
- **Date:** citește `products`, `orders`, nomenclatorul FAN. Scrie `orders` și `order_items` prin funcția `creeaza_comanda_rapida`.
- **Integrări:** FAN Courier, activă.
- **Legături:** din meniu și Dashboard. Trimite la comanda creată.
- **Stare:** funcțional (migrarea 64 rulată).

#### Expedieri (AWB): `/admin/expedieri`
- **Scop:** coletele de predat curierului și cele aflate pe drum.
- **Taburi:** De predat (comenzi confirmate), În tranzit, Livrate, De completat (AWB-uri făcute direct în selfAWB, fără piese).
- **Ce se vede:** cardul „De predat azi”, câte un card pe curier, tabel cu AWB, comandă, destinatar, curier, greutate, ramburs.
- **Acțiuni:** „Verifică AWB-urile de azi” (aduce AWB-urile din borderoul FAN), „Calculator transport FAN (fără comandă)”, „Printează borderoul”, „Marchează expediate”.
- **Date:** citește `orders` și `settings`. Scrie `orders`.
- **Integrări:** FAN Courier (`/api/awb-externe`), activă; rulează și singură, în fiecare seară (`vercel.json`).
- **Legături:** din meniu, clopoțel și banda galbenă. Trimite la comandă.
- **Stare:** funcțional (migrarea 65 rulată).

#### Clienți: `/admin/clienti`
- **Scop:** cine a cumpărat, de câte ori și cât.
- **Ce se vede:** Toți / Persoane fizice / Firme (B2B), căutare, etichetele „client fidel” și „inactiv”; la desfășurare, comenzile clientului.
- **Acțiuni:** WhatsApp și E-mail (linkuri). Nu se poate adăuga sau modifica un client.
- **Date:** citește doar `orders`; clienții sunt grupați după e-mail, nu există o tabelă a lor.
- **Integrări:** WhatsApp și e-mail, doar linkuri.
- **Legături:** din meniu. Trimite la comenzi.
- **Stare:** funcțional, doar de citit.

### 2.2 Produse și catalog

#### Produse / Inventar: `/admin/produse`
- **Scop:** lista tuturor pieselor, cu stoc, preț și vizibilitate.
- **Ce se vede:** filtre pe categorie și stare (publicate, ascunse, stoc epuizat), căutare, 50 de piese pe pagină.
- **Acțiuni:** „+ Adaugă piesă”, „Import CSV” (piesele intră ascunse), în masă Publică / Ascunde / Șterge, pe rând comutatorul publicată/ascunsă, „Editează”, „Duplică”, „Șterge” (o piesă aflată în comenzi e doar ascunsă).
- **Date:** citește `products`, `categories`. Scrie `products`.
- **Integrări:** niciuna direct; schimbările de piese intră în cozile dez.ro și OLX.
- **Legături:** din meniu și din Piese de completat. Numele piesei duce la pagina publică, „Editează” la editor.
- **Stare:** funcțional. Parametrii din adresă nu sunt folosiți (secțiunea 3).

#### Adaugă piesă `/admin/produse/nou` și editare `/admin/produse/[id]` (nu sunt în meniu)
- **Scop:** fișa completă a unei piese (`components/admin/ProductForm.tsx`).
- **Ce se vede:** informații de bază, fotografii, ilustrație de rezervă, modele și ani compatibili, categorie, mașina-sursă, stoc, greutate, stare. La editare, și caseta OLX.
- **Acțiuni:** „Publică piesa” / „Salvează modificările”, „Completează din titlu”, adaugă / șterge / reordonează poze, „Renunț”.
- **Caseta OLX** (`components/admin/OlxPiesa.tsx`): Previzualizează, Publică pe OLX, Actualizează, Reîmprospătează starea, Dezactivează, „Dezactivează — vândută”, Activează. Previzualizarea e pentru toată echipa; restul, doar pentru admin.
- **Date:** citește `products`, `brands`, `models`, `categories`, `vehicles`, `olx_anunturi`. Scrie `products` și pozele din Storage.
- **Integrări:** OLX (`/api/olx`); depinde de contul conectat.
- **Legături:** din antet, Produse, Piese noi, dez.ro, OLX. Trimite la Mărci, Categorii, Mașini.
- **Stare:** funcțional.

#### Piese noi din CSV: `/admin/piese-noi`
- **Scop:** piesele apărute în fișierul pieseauto.ro care nu au încă poze și descriere, deci nu sunt pe site.
- **Ce se vede:** tabel cu piesă, preț, ce lipsește; căutare; instrucțiuni pentru butonul de browser.
- **Acțiuni:** „Preia în Autopas” (buton de tras în bara browserului), „Vezi pe pieseauto.ro”, „Completează”, „Sincronizare CSV”.
- **Date:** citește `products`.
- **Integrări:** pieseauto.ro, prin browserul operatorului (`/api/preia-anunt`).
- **Legături:** din meniu și clopoțel. Trimite la editor și la Import.
- **Stare:** funcțional. Importul care aduce ciorne noi e descris de aplicație ca nemaifiind necesar.

#### Preia anunț: `/admin/preia-anunt` (nu e în meniu)
- **Scop:** fereastra deschisă de butonul de browser de pe pagina unui anunț pieseauto.ro.
- **Acțiuni:** „Preia și publică”, „Preia fără poze”, „Renunță”, „Deschide piesa în editor”, „Vezi pe site”, „Următorul anunț”, „Închide tabul”.
- **Date:** scrie `products` și pozele, prin `/api/preia-anunt`.
- **Integrări:** pieseauto.ro.
- **Legături:** doar din butonul de browser.
- **Stare:** funcțional.

#### Piese de completat: `/admin/piese-de-completat`
- **Scop:** piesele importate cărora le lipsește poza, categoria sau greutatea cântărită.
- **Ce se vede:** 4 carduri (De completat, Fără poze, Fără categorie, Greutate estimată), căutare, filtru după ce lipsește, listă de maximum 500.
- **Acțiuni:** „Completează greutățile” (mod rapid, din tastatură), „Adu pozele pentru selecție”, „Reia pozele eșuate”, „Completează”, „Vezi în Produse”.
- **Date:** citește și scrie `products`; pozele prin `/api/publica-piesa`.
- **Integrări:** pieseauto.ro, pentru poze.
- **Legături:** din meniu și Feed. Trimite la Produse și Import.
- **Stare:** parțial: „Completează” și „Vezi în Produse” ajung doar la lista generală (secțiunea 3).

#### Import pieseauto.ro: `/admin/import`
- **Scop:** încărcarea fișierului CSV primit de la pieseauto.ro.
- **Ce se vede:** avertismentul „Nu mai e nevoie de importul din pieseauto.ro”, cu formularul ascuns sub „Știu, vreau totuși să încarc un CSV”; progresul; ultimele 10 importuri.
- **Acțiuni:** alegerea modului (Sincronizare / Import complet cu poze), Previzualizează, Pornește, Oprește, Continuă, Anulează, Renunță, Închide, „Reia eșuările”, confirmarea depublicărilor.
- **Date:** `import_jobs`, `products`.
- **Integrări:** pieseauto.ro, prin fișier (`/api/import`).
- **Legături:** din meniu, Piese noi, Piese de completat.
- **Stare:** funcțional, dar pagina însăși spune că nu mai e necesară (fluxul e inversat din 15 septembrie 2026).

#### Categorii: `/admin/categorii`
- **Scop:** arborele de categorii și subcategorii, cu numărul de piese.
- **Acțiuni:** adaugă, „+ subcategorie”, Editează, Șterge.
- **Date:** `categories`, `products`, view `categorii_cu_numar`.
- **Integrări:** niciuna.
- **Legături:** din meniu și din fișa piesei.
- **Stare:** funcțional.

#### Mărci și modele: `/admin/marci`
- **Scop:** mărcile și generațiile de modele, cu anii lor.
- **Acțiuni:** adaugă / editează / șterge marcă și model; un model folosit de piese nu se șterge.
- **Ce se vede:** modelele și semnul „⚠ fără ani”.
- **Date:** `brands`, `models`, view `numar_piese_pe_model`.
- **Integrări:** niciuna.
- **Legături:** din meniu și din fișa piesei.
- **Stare:** funcțional.

#### Mașini la dezmembrat: `/admin/masini`
- **Scop:** mașinile cumpărate, cât au costat și cât s-a încasat din ele, plus pagina lor publică.
- **Ce se vede:** 4 carduri (Vehicule, Investit, Încasat, Rezultat) și tabel cu cost, încasat, profit, amortizare.
- **Acțiuni:** „+ Înregistrează vehicul”, Editează, Șterge; în formular, poze, descriere și „publicată”.
- **Date:** `vehicles`, `products`, `order_items`, `brands`, `models`.
- **Integrări:** niciuna.
- **Legături:** din meniu și din fișa piesei. Trimite la pagina publică a mașinii.
- **Stare:** funcțional.

### 2.3 Anunțuri și feed-uri

#### Anunțuri dez.ro: `/admin/dezro`
- **Scop:** publicarea pieselor ca anunțuri pe dez.ro.

| Secțiune | Butoane |
|---|---|
| 1. Conexiunea | „Testează conexiunea” |
| 2. Catalogul dez.ro | „Adu / Reîmprospătează catalogul” |
| 3. Potrivirile (taburi Categorii / Modele / Mărci) | „Potrivește automat”, „Salvează” pe rând, „Arată-le pe toate” |
| 4. Ce se poate publica | „Actualizează starea anunțurilor” |
| 4b. Sincronizarea automată | „Sincronizează acum”, „Am verificat, retrage anunțurile” |
| 5. Publicarea | „Publică o piesă de probă”, pornește, „Continuă”, „Oprește”, „Anulează jobul”, confirmarea retragerilor |

- **Ce se mai vede:** ultimele anunțuri trimise și istoricul publicărilor.
- **Date:** `dezro_catalog`, `dezro_mapari`, `dezro_anunturi`, `dezro_jobs`, `dezro_coada`, `products`, `settings`.
- **Integrări:** dez.ro (`/api/dezro`, `/api/dezro-coada`).
- **Legături:** din meniu și Integrări. Trimite la editorul piesei și Integrări.
- **Stare:** funcțional în cod (migrările 37 și 39 rulate); depinde de cheia și contul din Integrări.

#### Anunțuri OLX: `/admin/olx`
- **Scop:** ce piese au anunț pe OLX și dacă sincronizarea automată merge.
- **Ce se vede:** sincronizarea (pornită/oprită, în coadă, blocate, de retras, erori), ultimele 100 de anunțuri cu starea lor, raportul pe catalog.
- **Acțiuni:**
  - Sincronizare: „Pornește” / „Oprește”, „Adu OLX la zi cu site-ul”, „Trimite acum ce e în coadă”, „Reîncearcă blocatele”, „Confirm retragerea” (peste pragul de 20%).
  - Anunțuri: „Actualizează stările de la OLX”, „Reîncarcă”.
  - Raport: „Raport pe tot catalogul” (nu trimite nimic la OLX).
- **Date:** `olx_anunturi`, `olx_coada`, `olx_trezire`, `products`.
- **Integrări:** OLX (`/api/olx`, `/api/olx-coada`).
- **Legături:** din meniu. Trimite la editorul piesei, Integrări și Categoriile OLX.
- **Stare:** parțial: funcțional, cu sincronizarea pornită pe 16 noiembrie 2026 (`docs/olx-plan.md`), dar ceasul automat al cozii (migrarea 59) e trecut ca nerulat.

#### Categoriile OLX: `/admin/olx/categorii` (nu e în meniu)
- **Scop:** în ce categorie OLX intră piesele din fiecare categorie a site-ului.
- **Acțiuni:** „Adu / Reîmprospătează categoriile OLX”, „Alege categoria OLX” / „Modifică”, „Propune (OLX)”, „Salvează”, „Scoate”.
- **Date:** `olx_categorii`, `olx_mapari`, view `categorii_cu_numar`.
- **Integrări:** OLX.
- **Legături:** din Anunțuri OLX și Integrări. Doar adminul poate scrie.
- **Stare:** funcțional.

#### Feed și export: `/admin/feed`
- **Scop:** adresele de unde alte site-uri își iau catalogul și descărcarea lui manuală.
- **Ce se vede:** 4 carduri, ce lipsește pieselor, cardul pieseauto.ro, 4 adrese de feed (Google XML, Meta CSV, produse CSV, produse XML), export cu filtre.
- **Acțiuni:** „Recitește catalogul”, „Copiază” / „Deschide” pe fiecare adresă, raportul pieseauto.ro, descărcare CSV, XML, format Google și format Meta.
- **Date:** citește `products`, `brands`, `models`, `categories`. Nu scrie.
- **Integrări:** pieseauto.ro, Google Merchant, Meta (ei preiau adresele).
- **Legături:** din meniu. Trimite la Piese de completat.
- **Stare:** funcțional. Codul nu arată dacă Google și Meta preiau efectiv feed-urile.

### 2.4 Facturare și contabilitate

#### Facturi: `/admin/facturi`
- **Scop:** facturile emise din aplicație și registrul comenzilor facturate direct în SAGA.
- **Ce se vede:** două liste. Sus, facturile din aplicație, cu filtru pe starea SAGA (Toate, Se trimite, De verificat, Eroare, Trimisă, Confirmată, De trimis) și bifă pentru probele ascunse. Jos, toate comenzile dintr-un interval, cu 3 carduri și filtrele Toate / De emis / Emise.
- **Acțiuni:** „Export Saga (CSV)”, scrierea de mână a seriei (salvată la ieșirea din câmp), linkurile „Setări serie” și „Articole SAGA”.
- **Date:** citește `facturi`, `facturi_ascunse`, `orders`. Scrie `orders` (seria).
- **Integrări:** SAGA, starea facturilor și CSV.
- **Legături:** din meniu. Trimite la factură, comandă, Setări serie, Articole SAGA.
- **Stare:** funcțional (facturare reală din 11 noiembrie 2026).

#### Detaliu factură: `/admin/facturi/[id]` (nu e în meniu)
- **Scop:** documentul așa cum a fost emis și starea lui în SAGA.
- **Acțiuni:** „Emite factura” (reia trimiterea), „Marchează confirmată”, „Modifică” + „Salvează corecturile” (doar înainte de trimitere), „Retrage”, „Stornează”, „Ascunde din listă (probă)” și, sub „Setări avansate”, „Descarcă fișierul” și istoricul trimiterilor.
- **Date:** `facturi`, `facturi_linii`, `facturi_ascunse`, `saga_trimiteri`, `orders`, `settings`.
- **Integrări:** SAGA, activă.
- **Legături:** din Facturi și din comandă. Trimite la comandă și la factura / stornoul pereche.
- **Stare:** funcțional.

#### Seria facturilor: `/admin/facturi/setari` (nu e în meniu)
- **Scop:** seria și numărul următoarei facturi.
- **Ce se vede:** seria activă, regula pentru facturile făcute manual în SAGA, formularul cu bifă de confirmare, istoricul.
- **Acțiuni:** „Salvează seria”, „Oprește emiterea (nicio serie activă)”.
- **Date:** `facturi_serii`, `facturi_serii_istoric`, `facturi`.
- **Integrări:** niciun apel; influențează numerotarea trimisă în SAGA.
- **Legături:** doar din Facturi.
- **Stare:** funcțional.

#### Articole SAGA: `/admin/facturi/articole` (nu e în meniu)
- **Scop:** ce articol din SAGA apare pe factură pentru fiecare categorie de piese.
- **Acțiuni:** „Verifică în SAGA”, „Verifică toate în SAGA”, „Articol propriu” / „Modifică” cu „Salvează”, „Scoate”, „Verifică codul în SAGA”, „Preia denumirea și UM din SAGA”.
- **Date:** `saga_articole`, `categorii_cu_numar`, `settings` (articolul implicit, setat în Integrări).
- **Integrări:** SAGA, doar citire.
- **Legături:** doar din Facturi.
- **Stare:** funcțional.

#### Decontări FAN: `/admin/decontari-fan`
- **Scop:** rambursul virat de FAN în bancă, potrivit cu comenzile și facturile.
- **Ce se vede:** lista viramentelor, cu total, colete, potrivite, de lămurit, sursă.
- **Acțiuni:** încărcarea fișierului de pe e-mail (cu „Importă” când lipsește data), „Sincronizează acum” pentru o zi, „Export Excel pentru contabilă”.
- **Date:** `fan_decontari`, `fan_decont_linii`, view `fan_decontari_rezumat`.
- **Integrări:** FAN Courier (`/api/decontari-fan`); rulează și singură, în fiecare dimineață (`vercel.json`).
- **Legături:** din meniu. Trimite la detaliul viramentului.
- **Stare:** funcțional (migrarea 66 rulată).

#### Detaliu virament: `/admin/decontari-fan/[id]` (nu e în meniu)
- **Scop:** coletele dintr-un virament, fiecare cu comanda și factura lui.
- **Ce se vede:** 4 carduri, filtre Potrivit / Diferență de sumă / Neasociat / Ignorat, tabelul coletelor.
- **Acțiuni:** „Asociază…” (propuneri sau căutare), „Ignoră” cu motiv, „Reia”, „Export Excel pentru contabilă”.
- **Date:** `fan_decont_linii`, `orders`, `facturi`.
- **Integrări:** niciun apel nou către FAN; lucrează pe datele aduse.
- **Legături:** din Decontări. Trimite la comandă.
- **Stare:** funcțional.

#### NIR-uri: `/admin/nir`
- **Scop:** notele de recepție pentru piesele intrate din mașinile cumpărate.
- **Ce se vede:** numărul următor, interval de date, căutare, filtre Toate / Ciornă / Validat / Trimis în SAGA / Eroare SAGA / Anulat, tabel.
- **Acțiuni:** „Setează” numărul următor; linkurile „+ NIR nou”, „Jurnal SAGA”, „Nomenclator SAGA”.
- **Date:** `nir`, `nir_serie`.
- **Integrări:** SAGA, doar starea.
- **Legături:** din meniu. Trimite la cele 3 pagini de mai jos.
- **Stare:** funcțional (migrările 61 și 62 rulate).

#### NIR nou și detaliu NIR: `/admin/nir/nou`, `/admin/nir/[id]` (nu sunt în meniu; același fișier)
- **Scop:** completarea unui NIR în 4 pași: furnizorul, mașina, piesele, semnăturile.
- **Acțiuni:** „Salvează ciorna”, „Validează NIR-ul”, „Șterge” (ciornă), „Tipărește”, „XML pentru SAGA”, „Anulează…” cu motiv, „Trimite / Retrimite în SAGA”, „Potrivește totalul la prețul mașinii”, alegerea împărțirii prețului.
- **Date:** citește `nir`, `nir_linii`, `nir_istoric`, `nir_incercari`, `saga_nomenclator`, `vehicles`, `settings`. Scrie prin funcțiile `nir_*`.
- **Integrări:** SAGA; trimiterea automată la validare e oprită până la proba cu contabila (`CLAUDE.md`), cea din buton există.
- **Legături:** din NIR-uri și Jurnal.
- **Stare:** parțial: formularul e complet, trimiterea automată e oprită intenționat.

#### Jurnal NIR → SAGA: `/admin/nir/jurnal` (nu e în meniu)
- **Scop:** ce NIR-uri așteaptă, au plecat sau au dat eroare.
- **Acțiuni:** „Retrimite”. Pagina se reîmprospătează singură.
- **Date:** `nir`, `nir_incercari`.
- **Integrări:** SAGA.
- **Legături:** din NIR-uri. Trimite la NIR.
- **Stare:** funcțional.

#### Nomenclator SAGA pentru NIR: `/admin/nir/nomenclator` (nu e în meniu)
- **Scop:** articolele din gestiunea SAGA folosite la recepții.
- **Acțiuni:** „+ Adaugă”, „Modifică”, „Șterge”, „Verifică”, „Verifică toate în SAGA”.
- **Ce se vede:** și coloana „La facturi”, care arată codurile nefolosite la facturare.
- **Date:** `saga_nomenclator`, `saga_articole`, `settings`.
- **Integrări:** SAGA, doar citire.
- **Legături:** din NIR-uri.
- **Stare:** funcțional.

### 2.5 Analiză și configurare

#### Rapoarte: `/admin/rapoarte`
- **Scop:** trei rapoarte pe o singură pagină, fără taburi: Vânzări pe categorii, Profit pe mașină, Stocuri vechi (90+ / 180+ / 365+ zile).
- **Acțiuni:** „Export CSV” la fiecare raport.
- **Date:** citește `order_items`, `orders`, `products`, `categories`, `vehicles`.
- **Integrări:** niciuna.
- **Legături:** din meniu. Trimite la pagini publice (mașini și piese).
- **Stare:** funcțional.

#### Marketing: `/admin/marketing`
- **Scop:** codurile de reducere folosite în coș.
- **Acțiuni:** „Creează codul”, comutatorul activ/oprit, „Șterge”.
- **Ce se vede:** codurile, de câte ori au fost folosite și cardul „În pregătire”, o listă de 3 idei, fără butoane.
- **Date:** `discount_codes`.
- **Integrări:** niciuna.
- **Legături:** din meniu.
- **Stare:** codurile funcționale; „În pregătire” e doar text (placeholder).

#### Setări: `/admin/setari`
- **Scop:** datele firmei, modul vacanță, curierii și rolurile echipei.
- **Acțiuni:** „Activează / Dezactivează modul vacanță”, „Salvează doar mesajul”, „Salvează datele firmei”, „Salvează curierii”, schimbarea rolului unui cont.
- **Date:** `settings` (rândurile `firma`, `curieri`, `vacanta`), `profiles`.
- **Integrări:** niciuna.
- **Legături:** din meniu și banda de vacanță.
- **Stare:** funcțional.

#### Integrări: `/admin/integrari`
- **Scop:** conectarea și configurarea serviciilor externe.
- **Ce se vede:** 14 rânduri în 6 grupuri. Fiecare se deschide cu pași, câmpuri, bifa „Activă” și „Salvează configurarea”. Secțiunea 4 le enumeră.
- **Acțiuni speciale:**
  - E-mail: „Trimite un test”, „Trimite ce a rămas în coadă”.
  - FAN: „Verifică conexiunea”; FAN retururi: „Verifică retururile”.
  - SAGA: „Salvează cheia”, „Testează conexiunea”.
  - OLX: „Salvează aplicația”, „Conectează OLX”, „Testează conexiunea”, „Deconectează”, „Caută pe OLX”, „Salvează setările”.
- **Date:** `settings` (rândul `integrari`), `email_coada`; cheia SAGA și conexiunea OLX stau în tabele separate, pe care browserul nu le poate citi.
- **Legături:** din meniu, dez.ro, OLX. Trimite la Categoriile OLX.
- **Stare:** funcțional ca pagină; starea fiecărei integrări depinde de configurare.

---

## 3. Pagini ascunse și intrări goale

### Rute fără intrare în meniu (12)

| Rută | Cum se ajunge la ea |
|---|---|
| `/admin/comenzi/[id]` | din liste, căutare, popup |
| `/admin/produse/nou` | butonul „+ Adaugă piesă” |
| `/admin/produse/[id]` | „Editează” și alte liste de piese |
| `/admin/preia-anunt` | doar din butonul de browser instalat din Piese noi |
| `/admin/facturi/[id]` | din Facturi sau comandă |
| `/admin/facturi/setari` | butonul „Setări serie” din Facturi |
| `/admin/facturi/articole` | butonul „Articole SAGA” din Facturi |
| `/admin/decontari-fan/[id]` | „Deschide →” din Decontări |
| `/admin/nir/[id]` (și `/nou`) | din NIR-uri și Jurnal |
| `/admin/nir/jurnal` | butonul „Jurnal SAGA” din NIR-uri |
| `/admin/nir/nomenclator` | butonul „Nomenclator SAGA” din NIR-uri |
| `/admin/olx/categorii` | linkul din josul paginii OLX și din Integrări |

### Intrări de meniu goale
Niciuna: toate cele 23 de intrări au o pagină cu conținut.

### Linkuri care nu fac ce promit

| Unde | Link | Ce se întâmplă |
|---|---|---|
| Piese de completat → „Completează” | `/admin/produse?editeaza=…` | se deschide lista generală, nu piesa; parametrul nu e citit |
| Piese de completat → „Vezi în Produse” | `/admin/produse?f=nepublicate` | lista se deschide nefiltrată |
| Comenzi, butonul „Vezi toate comenzile” (când lista e goală) | `/admin/comenzi` | filtrul din adresă se citește doar la prima deschidere; un filtru deja ales rămâne |

Nu am găsit linkuri interne din admin către rute inexistente.

---

## 4. Setări și configurări

| Ce se setează | Unde | Cine poate salva |
|---|---|---|
| Datele firmei, IBAN, telefon, e-mail, WhatsApp | Setări | admin |
| Modul vacanță | Setări | admin |
| Curieri: text și preț | Setări | admin |
| Rolurile echipei | Setări | admin |
| Conturi și chei pentru servicii externe | Integrări | admin |
| Mențiunea de plată, articolul implicit, TVA, formate SAGA | Integrări → Saga — facturare | admin |
| Alegerile pentru NIR și trimiterea automată | Integrări → Saga — NIR | admin |
| Seria și numărul facturilor | Facturi → Setări serie | admin, contabil |
| Articole SAGA pe categorii, pentru facturi | Facturi → Articole SAGA | admin, contabil |
| Numărul următorului NIR | NIR-uri | admin |
| Articolele SAGA pentru NIR | NIR-uri → Nomenclator SAGA | admin |
| Potrivirile cu dez.ro | Anunțuri dez.ro | toată echipa |
| Pornirea sincronizării OLX | Anunțuri OLX | admin |
| Potrivirea categoriilor OLX | Anunțuri OLX → Categorii | admin |
| Orașul și contactul de pe anunțurile OLX | Integrări → OLX | admin |
| Categorii, mărci, modele | Categorii; Mărci și modele | după meniu admin; după regulile bazei, toată echipa |
| Coduri de reducere | Marketing | admin |
| Sunetul la comandă nouă | popup-ul de comandă nouă | fiecare, pe calculatorul lui |
| Secretul sarcinilor automate, adresa site-ului, numărul WhatsApp de rezervă | variabilele din Vercel | în afara panoului |

### Cele 14 integrări din pagina Integrări
„Etichetă implicită” e cea scrisă în cod. Pe ecran devine „Activ” dacă bifa salvată, datele FAN sau conexiunea OLX o confirmă.

| Grup | Integrare | Etichetă implicită | Observație din cod |
|---|---|---|---|
| Comunicare | WhatsApp Business | Activ | funcționează prin linkuri; numărul folosit e cel din Setări |
| Comunicare | E-mail automat (Brevo) | De configurat | coadă de e-mailuri, test și golire manuală |
| Facturare | Saga — facturare | Activ | în uz, facturi reale |
| Facturare | Saga — NIR | De configurat | trimiterea automată oprită |
| Facturare | e-Factura ANAF (SPV) | Activ | doar informativ: se trimite din SAGA |
| Curieri | FAN Courier (SelfAWB) | De configurat | în uz când datele contului sunt salvate |
| Curieri | FAN Courier — retururi | Fază următoare | cod scris; cont și migrare în așteptare |
| Plăți | Plată cu cardul (Netopia / Stripe) | Fază următoare | **schelet**: are câmpuri, dar nimic nu le folosește |
| Anunțuri și reclame | dez.ro | De configurat | cod complet |
| Anunțuri și reclame | OLX | De configurat | cod complet |
| Anunțuri și reclame | Google Merchant Center | Activ | feed public; ID-ul e doar pentru evidență |
| Anunțuri și reclame | Google Ads | De configurat | conversia pleacă doar cu acord pentru cookies |
| Anunțuri și reclame | Meta | De configurat | pixel și feed; ID-ul catalogului e doar pentru evidență |
| Analiză | Google Analytics 4 | De configurat | pornește când există ID-ul |

**Sameday** (sau alt curier în afară de FAN) nu apare nicăieri în cod.

### Configurări împrăștiate în mai multe locuri

| Subiect | Locuri |
|---|---|
| SAGA | Integrări (două carduri), Facturi → Setări serie, Facturi → Articole SAGA, NIR-uri (numărul), NIR-uri → Nomenclator |
| OLX | Integrări (cont, oraș, contact), Anunțuri OLX (pornit/oprit), Categoriile OLX |
| dez.ro | Integrări (cont, sincronizare automată), Anunțuri dez.ro (potriviri) |
| WhatsApp | Setări (numărul folosit), Integrări (câmp propriu), Vercel (rezervă) |
| FAN Courier | Setări (denumire, preț), Integrări (cont livrare), Integrări (cont retururi și adresa depozitului) |
| E-mailul firmei | Setări (e-mail comenzi), Integrări (expeditor și adresa de notificări) |

---

## 5. Dashboard-ul actual

| Element | Ce arată | Se poate apăsa |
|---|---|---|
| „⚡ Expediere rapidă” | scurtătură | da |
| Card „Vânzări azi” | suma comenzilor de azi | nu |
| Card „Vânzări luna aceasta” | suma lunii | nu |
| Card „Comenzi noi” | de confirmat | nu |
| Card „De expediat” | comenzi confirmate | nu |
| „Vânzări — ultimele 7 zile” | grafic pe zile | nu |
| „Top categorii — luna curentă” | maximum 6 | nu |
| „Comenzi recente” | ultimele 6 | da, deschide comanda |
| „Toate comenzile →” | lista completă | da |

- Vânzările exclud comenzile anulate și includ comenzile facturate care au fost șterse din admin.
- Dashboard-ul **nu are alerte proprii**. Alertele vin din elementele comune: clopoțelul, benzile galbene și popup-ul de comandă nouă.
- Nu apar pe Dashboard: cererile, facturile cu eroare, erorile din cozile dez.ro, OLX și e-mail, decontările de lămurit.

---

## 6. Roluri

Rolul stă în `profiles.role` și se schimbă din Setări. Conturile se creează prin înregistrare pe site.

| Rol | Descrierea din Setări | Intrări de meniu |
|---|---|---|
| Client | doar contul lui de pe site | nu intră în panou |
| Operator depozit | comenzi, produse, cereri, expedieri | 15 |
| Contabil | doar comenzi și facturi | 3: Comenzi, Facturi, Decontări FAN |
| Administrator | acces complet, inclusiv setări | 23 |

### Cine poate face acțiunile (regulile din bază și din server)

| Acțiune | Admin | Operator | Contabil |
|---|---|---|---|
| Status, notă, anulare comandă, AWB, transport | da | da | da* |
| Ștergerea unei comenzi | da | – | – |
| Expediere rapidă, AWB-uri din afara site-ului | da | da | da* |
| Cereri și AWB de retur | da | da | da* |
| Produse, poze, mașini, import, dez.ro | da | da | da* |
| Categorii, mărci, modele | da | da* | da* |
| Emitere, stornare, retragere facturi; serie; articole SAGA | da | – | da |
| Decontări FAN | da | – | da |
| Citirea NIR-urilor | da | – | da* |
| Crearea, validarea, trimiterea NIR-urilor | da | – | – |
| OLX: previzualizare, raport, starea sincronizării | da | da | da* |
| OLX: publicare, sincronizare, conectare | da | – | – |
| Coduri de reducere, Setări, Integrări, cheia SAGA, roluri | da | – | – |

\* Permis de bază sau de server, deși meniul rolului nu arată pagina respectivă (la contabil, comenzile sunt în meniu).

### Cum se aplică drepturile
- Meniul **ascunde** intrările, dar layout-ul verifică doar dacă persoana e din echipă, nu și rolul pe fiecare pagină. O adresă scrisă direct deschide pagina; protecția rămâne la baza de date și la rutele de server.
- Contabilul nu are Dashboard în meniu, dar ajunge pe el prin logo și prin butonul „Panou” din site.
- Operatorul vede pe paginile OLX butoane pe care serverul i le refuză (doar pentru admin).
- Regula de citire a tabelei `settings` include toată echipa, deci și rândul `integrari`, în care stau conturile și cheile FAN, dez.ro și Brevo (`supabase/admin-fix.sql`).

---

## 7. Observații (doar fapte)

### Suprapuneri și funcții duplicate
1. **Două exporturi „Export Saga (CSV)”** cu același nume și calcule diferite. Cel din Comenzi împarte la 1,19 și scrie „TVA 19%”. Cel din Facturi ia calculul din bază, cu cota din Integrări (implicit 21%).
2. **Trei liste despre piese incomplete sau nou venite**: Piese noi din CSV, Piese de completat, Import pieseauto.ro. Plus cardul „Ce lipsește pieselor” din Feed.
3. **Două importuri CSV de piese**: cel din Produse și cel din Import pieseauto.ro, cu formate diferite.
4. **Două liste de articole SAGA**: Articole SAGA (facturi) și Nomenclator SAGA (NIR), în tabele separate, ambele cu „Verifică toate în SAGA”.
5. **Două liste de comenzi cu starea facturii**: Comenzi și jumătatea de jos a paginii Facturi. Seria manuală se poate scrie și în comandă, și în Facturi.
6. **Profitul pe mașină** apare în Mașini la dezmembrat și în Rapoarte.
7. **Vânzările pe categorii** apar pe Dashboard (luna curentă) și în Rapoarte (interval ales).
8. **Două moduri de a crea un AWB** pentru o comandă: din comandă și din Expediere rapidă. Calculatorul de transport FAN apare în comandă și în Expedieri; în Expediere rapidă transportul e doar un câmp scris de mână.
9. **Starea livrării se schimbă din două locuri**: „Expediată” din comandă și din Expedieri; „Livrată” doar din comandă.
10. **Alerta de AWB-uri de completat** apare simultan în clopoțel și în banda galbenă.

### Pagini cu una-două acțiuni
- Fără acțiuni de scriere: Dashboard, Clienți.
- Una-două: Comenzi (export), Piese noi din CSV (butonul de browser), NIR-uri (numărul următor), Jurnal NIR (retrimite), Setări serie (salvează, oprește).
- Rapoarte are doar exporturi; Marketing conține o singură funcție reală, codurile de reducere.

### Texte sau câmpuri care nu mai corespund cu aplicația
1. **Setări → Curieri** spune că prețurile „se folosesc la checkout”. Checkout-ul afișează doar numele curierului, iar comanda pornește cu transport 0; costul îl dă FAN după comandă.
2. **Integrări → WhatsApp** are un câmp pentru număr pe care nu l-am găsit folosit nicăieri. Pasul afișat trimite la Vercel, deși numărul activ e cel din Setări.
3. **Integrări → Plata cu cardul**: câmpurile și bifa „Activă” nu sunt folosite de niciun cod.
4. **Bifa „Activă” de la FAN și de la „Saga — facturare”** schimbă eticheta, dar nu am găsit cod care să oprească integrarea după ea.
5. **Integrări → Saga**, pașii vorbesc de butonul „Trimite în SAGA” din factură; acum „Emite factura” emite și trimite. La NIR, pașii spun „Previzualizează XML”, iar butonul se numește „XML pentru SAGA”.
6. **Integrări → FAN retururi** spune că se așteaptă contul ocazional; `CLAUDE.md` îl dă ca fiind creat.
7. **Marketing → „În pregătire”** enumeră feed-ul Google / Meta și nevoia unui serviciu de e-mail, deși feed-urile și integrarea Brevo există.
8. **Import pieseauto.ro** își afișează singur mesajul că nu mai e necesar, dar rămâne intrare principală în meniu.
9. **Cardul „De predat azi” din Expedieri** arată „—” pe alte taburi, iar cardurile pe curier numără doar tabul deschis.

### Numărători care pot diferi
- Badge-ul „Piese de completat” și cifra din pagină folosesc condiții diferite (pagina include și piese fără model și nepublicate). Trei dintre cele patru carduri numără doar în primele 500 de piese încărcate.
- Starea „De completat” există la comenzi, dar nu are filtru în Comenzi; se găsește doar în Expedieri sau sub „Toate”.

### Date de test
- Nu am găsit taburi cu date demo în cod.
- Facturile de probă (serii care încep cu PROBA sau TEST) pot exista în bază; Facturi le ascunde pe cele marcate și are bifă pentru a le arăta.

### Altele
- Iconițe repetate în meniu: ⚙ (Produse și Setări), ⇧ (dez.ro și OLX).
- Căutarea globală duce la pagina publică a piesei, nu la editor. Nu caută facturi, NIR-uri, AWB-uri sau mașini.
- Paginile din Rapoarte și numele pieselor din Produse trimit tot spre site-ul public.

---

## 8. Tabel-rezumat

„Nr. acțiuni” = butoane distincte care salvează, trimit, verifică, descarcă sau contactează un client. Nu sunt numărate filtrele, căutările și linkurile simple. La paginile mari numărul e aproximativ (≈), fiindcă butoanele apar în funcție de starea comenzii sau a documentului.

### În meniu (23)

| Meniu | Rută | Scop scurt | Nr. acțiuni | Stare |
|---|---|---|---|---|
| Dashboard | `/admin` | situația zilei | 0 | Funcțional |
| Comenzi | `/admin/comenzi` | lista comenzilor | 1 | Funcțional (export cu TVA 19%) |
| Cereri (Inbox) | `/admin/cereri` | cereri și mesaje din site | ≈16 | Parțial (returul FAN) |
| Produse / Inventar | `/admin/produse` | lista pieselor | ≈8 | Funcțional |
| Piese noi din CSV | `/admin/piese-noi` | ciorne fără poze | 1 | Funcțional |
| Piese de completat | `/admin/piese-de-completat` | piese cu date lipsă | 3 | Parțial (linkuri fără efect) |
| Import pieseauto.ro | `/admin/import` | încărcare CSV | ≈10 | Funcțional, declarat nenecesar |
| Anunțuri dez.ro | `/admin/dezro` | publicare pe dez.ro | ≈13 | Funcțional, depinde de configurare |
| Anunțuri OLX | `/admin/olx` | anunțuri și sincronizare OLX | ≈8 | Parțial (migrarea 59 nerulată) |
| Categorii | `/admin/categorii` | arborele de categorii | 3 | Funcțional |
| Mărci și modele | `/admin/marci` | mărci, modele, ani | 6 | Funcțional |
| Mașini la dezmembrat | `/admin/masini` | mașini, cost și profit | 3 | Funcțional |
| Expediere rapidă | `/admin/expediere-rapida` | comandă + AWB | 6 | Funcțional |
| Expedieri (AWB) | `/admin/expedieri` | colete de predat | 4 | Funcțional |
| Clienți | `/admin/clienti` | istoricul clienților | 2 | Funcțional, doar citire |
| Facturi | `/admin/facturi` | facturi și registru | 2 | Funcțional |
| Decontări FAN | `/admin/decontari-fan` | ramburs virat de FAN | 3 | Funcțional |
| NIR-uri | `/admin/nir` | note de recepție | 1 | Funcțional |
| Rapoarte | `/admin/rapoarte` | 3 rapoarte | 3 | Funcțional |
| Feed și export | `/admin/feed` | feed-uri și descărcări | ≈7 | Funcțional |
| Marketing | `/admin/marketing` | coduri de reducere | 3 | Funcțional + text „În pregătire” |
| Setări | `/admin/setari` | firmă, vacanță, curieri, roluri | 5 | Funcțional |
| Integrări | `/admin/integrari` | servicii externe | ≈13 | Funcțional; cardul de plată e schelet |

### Fără intrare în meniu (12)

| Pagină | Rută | Scop scurt | Nr. acțiuni | Stare |
|---|---|---|---|---|
| Detaliu comandă | `/admin/comenzi/[id]` | tot ce ține de o comandă | ≈24 | Funcțional |
| Adaugă piesă | `/admin/produse/nou` | piesă nouă | ≈5 | Funcțional |
| Editare piesă | `/admin/produse/[id]` | fișa piesei + OLX | ≈12 | Funcțional |
| Preia anunț | `/admin/preia-anunt` | preluare din pieseauto.ro | 2 | Funcțional |
| Detaliu factură | `/admin/facturi/[id]` | document și stare SAGA | 7 | Funcțional |
| Seria facturilor | `/admin/facturi/setari` | serie și număr | 2 | Funcțional |
| Articole SAGA | `/admin/facturi/articole` | articol pe categorie | 6 | Funcțional |
| Detaliu virament | `/admin/decontari-fan/[id]` | coletele unui virament | 4 | Funcțional |
| NIR nou / detaliu | `/admin/nir/[id]` | completarea unui NIR | ≈8 | Parțial (trimiterea automată oprită) |
| Jurnal NIR | `/admin/nir/jurnal` | trimiteri spre SAGA | 1 | Funcțional |
| Nomenclator NIR | `/admin/nir/nomenclator` | articole pentru recepții | 5 | Funcțional |
| Categoriile OLX | `/admin/olx/categorii` | potrivire categorii | 4 | Funcțional |
