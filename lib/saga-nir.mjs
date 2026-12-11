// ============================================================
// NIR → SAGA: SINGURUL LOC AL MAPĂRII (docs/nir-saga.md, „Integrarea SAGA”)
//
// API-ul SAGA WEB (v20260225, https://web.sagasoft.ro/DocumentatieAPI) NU are un document
// „NIR”. Are importul de FACTURI, iar o factură e de INTRARE când `FurnizorCIF` ≠ codul fiscal
// al firmei: intră în ecranul „Intrări”, din care SAGA face recepția (NIR-ul). Deci NIR-ul
// nostru pleacă în SAGA ca DOCUMENT DE INTRARE, prin același endpoint `/Import`.
//
// Folosim DOAR câmpuri din documentația oficială. Alegerile pe care documentația nu le
// lămurește (le confirmă contabila — întrebările din docs/nir-saga.md) sunt SETĂRI din
// Admin → Integrări → „Saga — NIR” (`settings.integrari.nir`), fără valoare ghicită:
//   · `numar_document`  — ce merge la `FacturaNumar`: „nir” (numărul NIR) / „document”
//                         (numărul contractului / procesului-verbal);                 [OBLIGATORIU]
//   · `cod_articol`     — unde merge codul articolului din gestiune: „furnizor”
//                         (`CodArticolFurnizor`, „codul de produs pentru facturile de intrare”)
//                         / „client” (`CodArticolClient`);                           [OBLIGATORIU]
//   · `cif_furnizor_pf` — ce merge la `FurnizorCIF` pentru o persoană fizică: „cnp” (CNP-ul
//                         scris pe NIR) / „gol” / „treisprezece_zerouri” (implicit: cnp);
//   · `tip_document`    — `FacturaTip`: gol (factură) / „A” (aviz) — singurele potrivite din listă;
//   · `gestiune`, `cont` — `Gestiune` și `Cont` pe fiecare linie (gol = nu se trimit);
//   · `proc_tva`        — `ProcTVA` pe linii (gol = 0: achiziție de la persoană fizică).
// Data se scrie în formatul ales deja pentru facturi (`saga.format_data`).
//
// Funcții PURE: fără bază de date, fără rețea. Folosite în browser („Previzualizează XML”),
// pe server (motorul, lib/saga-nir-trimitere.mjs) și în scripts/verifica-saga-nir.mjs.
// ============================================================
import { esc, suma, cantitate, cifCurat, dataPentruSaga } from "./saga-xml.mjs";

export const NUMAR_DOCUMENT = ["nir", "document"];
export const COD_ARTICOL = ["furnizor", "client"];
export const CIF_FURNIZOR_PF = ["cnp", "gol", "treisprezece_zerouri"];
export const TIP_DOCUMENT = ["", "A"];

const el = (nume, val) => `<${nume}>${esc(val)}</${nume}>`;
// Un câmp opțional se scrie doar dacă are valoare (nu trimitem elemente goale inventate).
const opt = (nume, val) => (String(val ?? "").trim() === "" ? "" : el(nume, String(val).trim()));

/** Setările NIR, citite și verificate. Aruncă cu mesaj clar dacă lipsește o alegere obligatorie. */
export function optiuniNir(nir, saga) {
  const n = nir ?? {};
  const v = (k) => String(n[k] ?? "").trim();
  const numar_document = v("numar_document");
  const cod_articol = v("cod_articol");
  const cif_furnizor_pf = v("cif_furnizor_pf") || "cnp";
  const tip_document = v("tip_document").toUpperCase();
  const proc = v("proc_tva").replace(",", ".").replace("%", "");
  const lipsa = [];
  if (!NUMAR_DOCUMENT.includes(numar_document)) lipsa.push("„Numărul trimis în SAGA” (nir / document)");
  if (!COD_ARTICOL.includes(cod_articol)) lipsa.push("„Unde merge codul articolului” (furnizor / client)");
  if (lipsa.length) throw new Error(`Setările „Saga — NIR” nu sunt complete: ${lipsa.join(", ")}. Le completați în Admin → Integrări → Saga — NIR, după răspunsul contabilei.`);
  if (!CIF_FURNIZOR_PF.includes(cif_furnizor_pf)) throw new Error(`„${cif_furnizor_pf}” nu e o variantă permisă pentru CNP-ul furnizorului (${CIF_FURNIZOR_PF.join(" / ")}).`);
  if (!TIP_DOCUMENT.includes(tip_document)) throw new Error(`Tipul documentului „${tip_document}” nu e permis (gol sau A).`);
  if (proc !== "" && !(/^\d{1,2}(\.\d+)?$/.test(proc))) throw new Error(`Cota TVA pentru NIR („${n.proc_tva}”) nu e validă.`);
  const format_data = String(saga?.format_data ?? "").trim();
  if (!format_data) throw new Error("Formatul datei pentru SAGA nu e ales (Integrări → Saga — facturare → Setări avansate → format_data).");
  return {
    numar_document, cod_articol, cif_furnizor_pf, tip_document, format_data,
    gestiune: v("gestiune"), cont: v("cont"), proc_tva: proc === "" ? 0 : Number(proc),
    import_automat: v("import_automat") === "da",
  };
}

/** Numărul documentului, cum îl vede SAGA (`FacturaNumar`) — și cum apare în raportul lui (`NR_DOC`). */
export function numarNirPentruSaga(nir, o) {
  if (o.numar_document === "document") {
    const d = String(nir.doc_numar ?? "").trim();
    if (!d) throw new Error(`NIR-ul nr. ${nir.numar} nu are numărul documentului însoțitor, iar setarea cere să se trimită acela.`);
    return d;
  }
  if (!nir.numar) throw new Error("NIR-ul nu are număr (e încă ciornă).");
  return String(nir.numar);
}

/** `FurnizorCIF` pentru furnizorul NIR-ului. Refuză CIF-ul firmei (ar trimite documentul la Ieșiri). */
export function cifFurnizor(nir, o, cifFirma) {
  const cod = cifCurat(nir.furnizor_cod);
  const ePF = /^\d{13}$/.test(cod);                       // CNP = 13 cifre
  let cif = cod;
  if (ePF || cod === "") {
    if (o.cif_furnizor_pf === "gol") cif = "";
    else if (o.cif_furnizor_pf === "treisprezece_zerouri") cif = "0000000000000";
    else cif = cod;                                      // „cnp”: cum e scris pe NIR (poate fi gol)
  }
  const firma = cifCurat(cifFirma);
  if (cif && firma && cif.replace(/^RO/, "") === firma.replace(/^RO/, ""))
    throw new Error("Codul fiscal al furnizorului e chiar al firmei: SAGA ar pune documentul la Ieșiri, nu la Intrări.");
  return cif;
}

/**
 * Verificările de dinainte de trimitere (aceleași reguli ca baza la validare, plus SAGA).
 * Întoarce lista problemelor (goală = se poate trimite).
 */
export function problemeNir(nir) {
  const p = [];
  if (!nir) return ["NIR-ul lipsește."];
  if (!["validat", "eroare_saga", "trimis_saga"].includes(nir.status)) p.push(`NIR-ul nu e validat (stare: ${nir.status}).`);
  if (!String(nir.furnizor_nume ?? "").trim()) p.push("Lipsește furnizorul.");
  const linii = nir.linii ?? [];
  if (linii.length === 0) p.push("NIR-ul nu are linii.");
  let totalBani = 0;
  linii.forEach((l) => {
    const c = Number(l.cant_receptionata), pr = Number(l.pret), v = Number(l.valoare);
    if (!String(l.cod_saga ?? "").trim()) p.push(`Linia ${l.nr_crt}: lipsește codul SAGA.`);
    if (!(c > 0)) p.push(`Linia ${l.nr_crt}: cantitatea trebuie să fie > 0.`);
    if (!(pr >= 0)) p.push(`Linia ${l.nr_crt}: prețul trebuie să fie ≥ 0.`);
    if (Math.round(v * 100) !== Math.round(Math.round(c * pr * 1e6) / 1e4)) p.push(`Linia ${l.nr_crt}: valoarea nu e cantitate × preț.`);
    totalBani += Math.round(v * 100);
  });
  if (linii.length && totalBani !== Math.round(Number(nir.total) * 100)) p.push("Totalul NIR-ului nu e suma liniilor.");
  return p;
}

/** Numele fișierului: F_<CIF firmă>_NIR<număr>_<zi>_<lună>_<an>.xml (formatul F_… cerut de SAGA). */
export function numeFisierNir(nir, cifFirma) {
  const cif = cifCurat(cifFirma).replace(/[^A-Z0-9]/g, "");
  const [a, l, z] = String(nir.data).slice(0, 10).split("-");
  return `F_${cif}_NIR${nir.numar}_${z}_${l}_${a}.xml`;
}

const TIPURI_DOC = { contract: "Contract vanzare-cumparare", proces_verbal: "Proces-verbal dezmembrare",
  factura: "Factura", aviz: "Aviz", altul: "Document" };

/**
 * XML-ul unui NIR ca document de intrare.
 * `nir`: rândul din `nir` + `linii` (rândurile din `nir_linii`, cu valorile calculate de bază).
 * `firma`: settings.firma (denumire, cui, reg_com, adresa…) — firma noastră e CLIENTUL.
 * `o`: rezultatul `optiuniNir`.
 */
export function construiesteXmlNir(nir, firma, o) {
  const probleme = problemeNir(nir);
  if (probleme.length) throw new Error(probleme.join(" "));
  const nr = numarNirPentruSaga(nir, o);
  const data = dataPentruSaga(nir.data, o.format_data);
  const f = firma ?? {};
  const info = [`NIR nr. ${nir.numar}`,
    nir.doc_tip || nir.doc_numar ? `${TIPURI_DOC[nir.doc_tip] ?? "Document"} ${nir.doc_numar ?? ""}${nir.doc_data ? ` din ${dataPentruSaga(nir.doc_data, o.format_data)}` : ""}`.trim() : "",
    nir.vehicul_descriere ? `Autovehicul: ${nir.vehicul_descriere}${nir.vin ? `, VIN ${nir.vin}` : ""}` : ""]
    .filter(Boolean).join("; ");

  const antet = [
    el("FurnizorNume", nir.furnizor_nume),
    el("FurnizorCIF", cifFurnizor(nir, o, f.cui)),
    opt("FurnizorAdresa", nir.furnizor_adresa),
    el("ClientNume", f.denumire ?? ""),
    el("ClientCIF", cifCurat(f.cui)),
    opt("ClientNrRegCom", f.reg_com),
    opt("ClientAdresa", f.adresa),
    el("FacturaNumar", nr),
    el("FacturaData", data),
    el("FacturaScadenta", data),
    el("FacturaTaxareInversa", "Nu"),
    el("FacturaTVAIncasare", "Nu"),
    o.tip_document ? el("FacturaTip", o.tip_document) : "",
    el("FacturaInformatiiSuplimentare", info),
    el("FacturaMoneda", "RON"),
  ].join("");

  const linii = nir.linii.map((l) => {
    const valoare = Number(l.valoare);
    const tva = Math.round(valoare * o.proc_tva) / 100;
    return "<Linie>" + [
      el("LinieNrCrt", l.nr_crt),
      opt("Gestiune", o.gestiune),
      el("Descriere", l.denumire),
      el(o.cod_articol === "client" ? "CodArticolClient" : "CodArticolFurnizor", l.cod_saga),
      opt("InformatiiSuplimentare", l.observatii),
      el("UM", l.um || "BUC"),
      el("Cantitate", cantitate(l.cant_receptionata)),
      el("Pret", suma(l.pret, 4)),
      el("Valoare", suma(valoare)),
      el("ProcTVA", String(o.proc_tva)),
      el("TVA", suma(tva)),
      opt("Cont", o.cont),
    ].join("") + "</Linie>";
  }).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<Facturi><Factura><Antet>${antet}</Antet>` +
    `<Detalii><Continut>${linii}</Continut></Detalii>${el("GUID_factura", `NIR-${nir.id}`)}</Factura></Facturi>`;
}
