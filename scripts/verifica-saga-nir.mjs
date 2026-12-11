// ============================================================
// VERIFICĂRILE NIR → SAGA (lib/saga-nir.mjs, lib/saga-nir-trimitere.mjs, importaNir din lib/saga-api.mjs)
//
// Fără rețea și fără bază: clientul SAGA ADEVĂRAT cu un `fetch` simulat, plus depozitul NIR imitat
// în memorie (aceleași reguli ca migrarea 62: lacătul, coada, încercările scrise înainte).
//   1. maparea: document de INTRARE (FurnizorCIF ≠ firma), câmpurile din setări, escape XML,
//      refuzurile (setări lipsă, CIF-ul firmei la furnizor, total greșit);
//   2. trimiterea: acceptat → trimis_saga; „importat deja” fără / cu încercare fără răspuns;
//      timeout → în coadă cu pauză; 429 de 5 ori → eroare; cheie lipsă → eroare fără reîncercare;
//      NIR anulat între timp → nimic nu pleacă; respins → eroare cu mesajul SAGA;
//   3. clientul comun: aceeași cheie, rotirea ei și jurnalul (cu nir_ids) — ca la facturi.
//
// Folosire: node scripts/verifica-saga-nir.mjs   (iese cu cod 1 la prima picată)
// ============================================================
import { creeazaClientSaga } from "../lib/saga-api.mjs";
import { construiesteXmlNir, optiuniNir, numeFisierNir, cifFurnizor, problemeNir } from "../lib/saga-nir.mjs";
import { trimiteNir, PAUZE_MINUTE } from "../lib/saga-nir-trimitere.mjs";

let n = 0;
function ok(cond, ce) { if (!cond) { console.error(`PICAT: ${ce}`); process.exit(1); } n++; console.log(`ok   ${ce}`); }
function arunca(fn, potrivire, ce) {
  try { fn(); } catch (e) { ok(potrivire.test(String(e?.message ?? e)), `${ce} — „${e?.message}”`); return; }
  ok(false, `${ce} (nu a refuzat)`);
}

const FIRMA = { denumire: "PIESE AUTO PAS SRL", cui: "RO 36608590", reg_com: "J27/1/2016", adresa: "Str. Petru Rares nr. 181" };
const SETARI_NIR = { numar_document: "nir", cod_articol: "furnizor", cif_furnizor_pf: "cnp", gestiune: "DEPOZIT", cont: "371", proc_tva: "" };
const SETARI_SAGA = { format_data: "zi.luna.an" };
const nirProba = () => ({
  id: 41, numar: 897, data: "2026-12-11", status: "validat", total: 3700,
  furnizor_nume: "Popescu Ion & <Fiul>", furnizor_cod: "1800101270011", furnizor_adresa: "Bicaz",
  doc_tip: "contract", doc_numar: "12", doc_data: "2026-12-10", vehicul_descriere: "Ford Mondeo 2012", vin: "WF0XXXGBBXXX00001",
  saga_reincercari: 0, saga_eroare: null,
  linii: [
    { nr_crt: 1, denumire: "MOTOR", cod_saga: "6K08", um: "BUC", cant_receptionata: "1", pret: "2500.0000", valoare: "2500.00", observatii: "motor 2.0 TDCi" },
    { nr_crt: 2, denumire: "FAR", cod_saga: "1457070031", um: "BUC", cant_receptionata: "2", pret: "600.0000", valoare: "1200.00", observatii: "" },
  ],
});

// ---------- 1. MAPAREA ----------
const o = optiuniNir(SETARI_NIR, SETARI_SAGA);
const xml = construiesteXmlNir(nirProba(), FIRMA, o);
ok(xml.includes("<FurnizorNume>Popescu Ion &amp; &lt;Fiul&gt;</FurnizorNume>"), "furnizorul, cu caracterele speciale scăpate");
ok(xml.includes("<FurnizorCIF>1800101270011</FurnizorCIF>"), "FurnizorCIF = CNP-ul de pe NIR (varianta „cnp”)");
ok(xml.includes("<ClientCIF>RO36608590</ClientCIF>"), "firma noastră e CLIENTUL (deci documentul intră la Intrări)");
ok(xml.includes("<FacturaNumar>897</FacturaNumar>") && xml.includes("<FacturaData>11.12.2026</FacturaData>"), "numărul NIR și data în formatul ales");
ok(xml.includes("<CodArticolFurnizor>6K08</CodArticolFurnizor>") && !xml.includes("CodArticolClient"), "codul merge în CodArticolFurnizor (setarea „furnizor”)");
ok(xml.includes("<Gestiune>DEPOZIT</Gestiune>") && xml.includes("<Cont>371</Cont>"), "gestiunea și contul din setări, pe linii");
ok(xml.includes("<Cantitate>2</Cantitate><Pret>600.0000</Pret><Valoare>1200.00</Valoare><ProcTVA>0</ProcTVA><TVA>0.00</TVA>"), "linia: cantitate, preț, valoare, TVA 0");
ok(xml.includes("<GUID_factura>NIR-41</GUID_factura>"), "GUID_factura = NIR-<id> (identificare sigură)");
ok(!xml.includes("<InformatiiSuplimentare></InformatiiSuplimentare>"), "câmpurile opționale goale nu se trimit");
ok(xml.includes("Contract vanzare-cumparare 12 din 10.12.2026"), "documentul însoțitor în informațiile suplimentare");
ok(numeFisierNir(nirProba(), FIRMA.cui) === "F_RO36608590_NIR897_11_12_2026.xml", "numele fișierului F_<CIF>_NIR<nr>_<zi>_<lună>_<an>.xml");
{
  const x2 = construiesteXmlNir(nirProba(), FIRMA, optiuniNir({ ...SETARI_NIR, cod_articol: "client", numar_document: "document", tip_document: "a", gestiune: "", cont: "" }, SETARI_SAGA));
  ok(x2.includes("<CodArticolClient>6K08</CodArticolClient>") && x2.includes("<FacturaNumar>12</FacturaNumar>") && x2.includes("<FacturaTip>A</FacturaTip>")
     && !x2.includes("<Gestiune>") && !x2.includes("<Cont>"), "variantele: CodArticolClient, numărul documentului, tipul A, fără gestiune/cont");
}
ok(cifFurnizor(nirProba(), { ...o, cif_furnizor_pf: "treisprezece_zerouri" }, FIRMA.cui) === "0000000000000", "CNP → 13 zerouri, dacă așa se setează");
ok(cifFurnizor({ furnizor_cod: "RO 123" }, { ...o, cif_furnizor_pf: "gol" }, FIRMA.cui) === "RO123", "un CIF de firmă se trimite oricum (varianta PF nu-l atinge)");
arunca(() => cifFurnizor({ furnizor_cod: "36608590" }, o, FIRMA.cui), /Ieșiri/, "CIF-ul firmei la furnizor → refuz (ar ajunge la Ieșiri)");
arunca(() => optiuniNir({}, SETARI_SAGA), /nu sunt complete/, "setările NIR necompletate → refuz, fără ghicit");
arunca(() => optiuniNir(SETARI_NIR, {}), /Formatul datei/, "formatul datei lipsă → refuz");
arunca(() => construiesteXmlNir({ ...nirProba(), total: 3699 }, FIRMA, o), /Totalul/, "totalul ≠ suma liniilor → refuz");
ok(problemeNir({ ...nirProba(), status: "draft" }).some((p) => /nu e validat/.test(p)), "o ciornă nu se trimite");

// ---------- 2. TRIMITEREA ----------
const raportDeja = (nr) => `Raport Import F_RO36608590_NIR${nr}_11_12_2026.xml\n\nFactura 1.\n     NR_DOC: ${nr}\n     Eroare antet: Factura a fost importata sau operata manual deja.`;

function depozitCheie(randuri = []) {
  let pana = -Infinity, cheie = "CHEIE-SIMULATA";
  return {
    randuri, cheie: () => cheie,
    iaBlocarea: async (_id, sec) => { if (pana >= Date.now()) return false; pana = Date.now() + sec * 1000; return true; },
    elibereaza: async () => { pana = -Infinity; },
    citesteCheia: async () => cheie, rotesteCheia: async (v, nou) => { if (v !== cheie) return false; cheie = nou; return true; },
    marcheazaFolosita: async () => {}, marcheazaBlocata: async () => {}, jurnal: async (r) => { randuri.push(r); },
  };
}
function sagaSimulat(raspunsuri, dc = depozitCheie()) {
  const apeluri = [];
  const fetch = async (_url, init) => {
    apeluri.push({ fisier: init.body.get("file").name, automat: init.body.get("importAutomat"), auth: init.headers.Authorization });
    const r = raspunsuri.shift();
    if (r === "timeout") return new Promise((_, nu) => init.signal.addEventListener("abort", () => nu(new Error("aborted"))));
    return new Response(r.corp, { status: r.status, headers: r.antete ?? {} });
  };
  return { apeluri, dc, client: creeazaClientSaga({ depozit: dc, url: "http://127.0.0.1/api/v1", cif: "RO36608590", fetch, timeoutMs: 50 }) };
}
// Depozitul NIR imitat — regulile din migrarea 62 (lacătul, coada) și 61 (stările).
function depozitNir(nir = nirProba(), setariNir = SETARI_NIR) {
  const db = { nir: { ...nir, saga_lacat_de: null, saga_lacat_pana: null, saga_reincearca_la: new Date(0).toISOString() }, incercari: [] };
  return {
    db,
    async ia(id, token) {
      const x = db.nir;
      if (x.status !== "validat") return null;
      const liber = (!x.saga_lacat_pana || x.saga_lacat_pana < Date.now()) && x.saga_reincearca_la && Date.parse(x.saga_reincearca_la) <= Date.now();
      if ((token && x.saga_lacat_de === token) || liber) { x.saga_lacat_de = token ?? "TOKEN-CEAS"; x.saga_lacat_pana = Date.now() + 120_000; return x.saga_lacat_de; }
      return null;
    },
    async citesteNir() { return JSON.parse(JSON.stringify(db.nir)); },
    async setari() { return { nir: setariNir, saga: SETARI_SAGA, firma: FIRMA }; },
    async incepeIncercare(r) { db.incercari.push({ ...r, id: db.incercari.length + 1, stare: "in_curs" }); return db.incercari.length; },
    async terminaIncercare(id, c) { Object.assign(db.incercari[id - 1], c); },
    async areFaraRaspuns(nirId, exceptId) {
      return db.incercari.some((i) => i.nir_id === nirId && ["in_curs", "fara_raspuns"].includes(i.stare) && i.id !== exceptId);
    },
    async seteaza(_id, token, campuri) {
      if (db.nir.saga_lacat_de !== token) throw new Error("lacătul nu mai e al nostru");
      Object.assign(db.nir, campuri);
    },
  };
}
const fugi = (p) => trimiteNir({ pana: Date.now() + 40_000, dorm: async () => {}, ...p });

{ // (a) acceptat
  const s = sagaSimulat([{ status: 200, corp: '{"success":true,"message":"Import realizat cu succes."}' }]);
  const d = depozitNir();
  const r = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r.stare === "trimis_saga" && d.db.nir.status === "trimis_saga" && d.db.nir.saga_trimis_la, "(a) acceptat → trimis_saga");
  ok(s.apeluri.length === 1 && s.apeluri[0].automat === "false" && s.apeluri[0].fisier === "F_RO36608590_NIR897_11_12_2026.xml",
    "(a) un singur apel, import NEVALIDAT (importAutomat=false), fișierul NIR");
  ok(d.db.incercari.length === 1 && d.db.incercari[0].stare === "raspuns" && d.db.nir.saga_lacat_de === null, "(a) încercarea scrisă, lacătul eliberat");
  ok(s.dc.randuri.length === 1 && s.dc.randuri[0].tip === "import" && s.dc.randuri[0].nir_ids?.[0] === 41 && s.dc.randuri[0].factura_ids?.length === 0,
    "(a) jurnalul comun SAGA: tipul import, nir_ids = [41]");
  // un NIR trimis nu mai pleacă: coada nu-l mai ia
  const r2 = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r2.stare === "trimis_saga" && s.apeluri.length === 1, "(a) a doua oară: niciun apel nou (idempotență)");
}
{ // (b) „importat deja”, fără încercare anterioară → eroare, fără renumerotare
  const s = sagaSimulat([{ status: 422, corp: raportDeja("897") }]);
  const d = depozitNir();
  const r = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r.stare === "eroare_saga" && /are deja un document cu numărul 897/.test(d.db.nir.saga_eroare) && d.db.nir.numar === 897,
    "(b) „importat deja” fără încercare fără răspuns → eroare_saga, numărul NIR neschimbat");
}
{ // (c) timeout, apoi „importat deja” → e al nostru
  const s = sagaSimulat(["timeout", { status: 422, corp: raportDeja("897") }]);
  const d = depozitNir();
  let r = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r.stare === "validat" && d.db.nir.saga_reincercari === 1 && Date.parse(d.db.nir.saga_reincearca_la) > Date.now() + 50_000,
    `(c) timeout → rămâne în coadă, reîncercare peste ${PAUZE_MINUTE[0]} min`);
  ok(d.db.incercari[0].stare === "fara_raspuns", "(c) încercarea notată „fără răspuns”");
  d.db.nir.saga_reincearca_la = new Date(Date.now() - 1).toISOString();          // a venit vremea
  r = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r.stare === "trimis_saga" && /încercare fără răspuns/.test(d.db.nir.saga_eroare), "(c) apoi „importat deja” → trimis_saga (era al nostru)");
}
{ // (d) 429 de 5 ori → eroare după ultima pauză
  const s = sagaSimulat(Array.from({ length: 6 }, () => ({ status: 429, corp: "Too Many Requests" })));
  const d = depozitNir();
  for (let i = 0; i < PAUZE_MINUTE.length; i++) {
    await fugi({ id: 41, client: s.client, depozit: d });
    d.db.nir.saga_reincearca_la = new Date(Date.now() - 1).toISOString();
  }
  ok(d.db.nir.status === "validat" && d.db.nir.saga_reincercari === PAUZE_MINUTE.length, `(d) ${PAUZE_MINUTE.length} × 429 → încă în coadă`);
  const r = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r.stare === "eroare_saga" && /după 5 încercări/.test(d.db.nir.saga_eroare), "(d) a 6-a oară → eroare_saga, cu „Retrimite”");
}
{ // (e) respins pentru date
  const s = sagaSimulat([{ status: 422, corp: "Raport Import x\n\nFactura 1.\n     NR_DOC: 897\n     Eroare: Articolul 6K08 nu exista." }]);
  const d = depozitNir();
  const r = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r.stare === "eroare_saga" && /6K08 nu exista/.test(d.db.nir.saga_eroare), "(e) respins → eroare_saga cu mesajul SAGA");
}
{ // (f) cheie blocată (401) → eroare, fără reîncercare
  const s = sagaSimulat([{ status: 401, corp: "" }]);
  const d = depozitNir();
  const r = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r.stare === "eroare_saga" && /Legătura cu SAGA/.test(d.db.nir.saga_eroare) && d.db.nir.saga_reincearca_la === null, "(f) cheie respinsă → eroare_saga, scos din coadă");
}
{ // (g) anulat între timp → nimic nu pleacă
  const s = sagaSimulat([{ status: 200, corp: '{"success":true}' }]);
  const d = depozitNir({ ...nirProba(), status: "anulat" });
  const r = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r.stare === "anulat" && s.apeluri.length === 0, "(g) NIR anulat → niciun apel spre SAGA");
}
{ // (h) setări necompletate → eroare clară, niciun apel
  const s = sagaSimulat([]);
  const d = depozitNir(nirProba(), {});
  const r = await fugi({ id: 41, client: s.client, depozit: d });
  ok(r.stare === "eroare_saga" && /nu sunt complete/.test(d.db.nir.saga_eroare) && s.apeluri.length === 0, "(h) setări lipsă → eroare_saga, niciun apel");
}
{ // (i) rotirea cheii: răspunsul aduce o cheie nouă → salvată, folosită la apelul următor
  const s = sagaSimulat([{ status: 200, corp: '{"success":true}', antete: { "X-Saga-Refresh-Token": "CHEIE-NOUA-123" } }]);
  const d = depozitNir();
  await fugi({ id: 41, client: s.client, depozit: d });
  ok(s.dc.cheie() === "CHEIE-NOUA-123" && s.dc.randuri[0].cheie_rotita === true && !JSON.stringify(s.dc.randuri).includes("CHEIE-NOUA-123"),
    "(i) cheia rotită e salvată (ca la facturi) și nu apare în jurnal");
}
{ // (j) setarea „import automat: da” → importAutomat=true
  const s = sagaSimulat([{ status: 200, corp: '{"success":true}' }]);
  const d = depozitNir(nirProba(), { ...SETARI_NIR, import_automat: "da" });
  await fugi({ id: 41, client: s.client, depozit: d });
  ok(s.apeluri[0].automat === "true", "(j) „Import automat în SAGA: da” → importAutomat=true");
}

console.log(`REZULTAT OK: toate cele ${n} verificări NIR → SAGA au trecut.`);
