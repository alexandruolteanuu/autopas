// ============================================================
// DECONTĂRI FAN — motorul (migrarea 66). Fără acces la rețea sau la bază: primește
// text / date și întoarce structuri. Îl folosesc ruta /api/decontari-fan și testul
// scripts/verifica-fan-decont.mjs. Banii (potrivit vs diferență de sumă) NU se decid
// aici, ci în bază (`ramburs_asteptat`, `decont_leaga_linie`).
//
// FIȘIERUL DE PE E-MAIL (decont_fan_2026-12-14.xls, primit la 15 decembrie 2026):
//   · deși are extensia .xls, e TEXT separat prin TAB, cu CRLF;
//   · antet: OrasDestinatar | Data AWB | SumaDeIncasat | Nr AWB | Expeditor | Destinatar |
//            Continut | PersD | Centru_cost;
//   · AWB-ul începe cu apostrof („'7000190322729”, ca Excel să nu-l facă număr) → se scoate;
//   · data dd.mm.yyyy; suma cu punct zecimal;
//   · numele: „EmailCC” + IBAN + „26121401” = data viramentului (aa ll zz) + nr. de ordine.
// API-UL (`GET /reports/bank-transfers`, documentația EN_FANCourier_API_130825): pe rând
//   info.{awbNumber, awbDate dd.mm.yyyy, amountCollected, content, transferDate,
//   transactionDate, returnAwbNumber, reimbursementAwbNumber}, recipient.{name, address.locality}.
// ============================================================

/** „AP-2026-02127” dintr-un text oarecare (conținut, centru de cost). */
export const RE_COMANDA = /AP-\d{4}-\d{5}/;
export const numarComandaDin = (...texte) => {
  for (const t of texte) { const m = String(t ?? "").toUpperCase().match(RE_COMANDA); if (m) return m[0]; }
  return null;
};

const curataAwb = (v) => String(v ?? "").replace(/^'+/, "").replace(/\D/g, "");
/** dd.mm.yyyy → yyyy-mm-dd (sau null). */
export const dataIso = (v) => {
  const m = String(v ?? "").trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
};
const suma = (v) => {
  const t = String(v ?? "").trim().replace(/\s/g, "");
  // „1.234,50” (românesc) sau „1234.50” (fișierul FAN).
  const n = /,\d{1,2}$/.test(t) ? Number(t.replace(/\./g, "").replace(",", ".")) : Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};
const rotunjit = (n) => Math.round(n * 100) / 100;

/** Data viramentului din numele fișierului: ultimele 8 cifre = aa ll zz nn. */
export function dataDinNumeFisier(nume) {
  const m = String(nume ?? "").replace(/\.[a-z0-9]+$/i, "").match(/(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [, aa, ll, zz, nn] = m;
  if (Number(ll) < 1 || Number(ll) > 12 || Number(zz) < 1 || Number(zz) > 31) return null;
  return { data: `20${aa}-${ll}-${zz}`, nr: Number(nn) };
}

const cheieAntet = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const COLOANE = {
  localitate: ["orasdestinatar", "localitate", "oras"], data_awb: ["dataawb"], suma: ["sumadeincasat", "suma", "ramburs"],
  awb: ["nrawb", "awb"], destinatar: ["destinatar"], continut: ["continut"], pers_d: ["persd"], centru_cost: ["centrucost"],
};

/**
 * Fișierul de decont (text cu TAB). Întoarce `{ linii, total, nr_colete, data_virament, nr_virament, erori }`.
 * `erori` = rânduri care n-au putut fi citite (fără AWB sau fără sumă) — importul le refuză.
 */
export function parseazaFisierDecont(text, numeFisier = "") {
  const randuri = String(text ?? "").replace(/^﻿/, "").split(/\r?\n/).filter((r) => r.trim() !== "");
  if (!randuri.length) return { linii: [], total: 0, nr_colete: 0, data_virament: null, nr_virament: null, erori: ["Fișierul e gol."] };
  const antet = randuri[0].split("\t").map(cheieAntet);
  const idx = {};
  for (const [camp, nume] of Object.entries(COLOANE)) idx[camp] = antet.findIndex((a) => nume.includes(a));
  const erori = [];
  if (idx.awb < 0 || idx.suma < 0) erori.push("Antetul nu are coloanele „Nr AWB” și „SumaDeIncasat”. E chiar decontul FAN?");
  const linii = [];
  if (!erori.length) {
    randuri.slice(1).forEach((r, i) => {
      const c = r.split("\t");
      const v = (camp) => (idx[camp] >= 0 ? String(c[idx[camp]] ?? "").trim() : "");
      const awb = curataAwb(v("awb")), s = suma(v("suma"));
      if (!awb || !Number.isFinite(s)) { erori.push(`Rândul ${i + 2}: ${!awb ? "fără AWB" : "suma nu se poate citi"}.`); return; }
      linii.push({
        awb, suma: s, destinatar: v("destinatar"), localitate: v("localitate"), data_awb: dataIso(v("data_awb")),
        continut: v("continut"), centru_cost: v("centru_cost"), pers_d: v("pers_d"),
      });
    });
  }
  const dn = dataDinNumeFisier(numeFisier);
  return {
    linii, total: rotunjit(linii.reduce((a, l) => a + l.suma, 0)), nr_colete: linii.length,
    data_virament: dn?.data ?? null, nr_virament: dn?.nr ?? null, erori,
  };
}

/**
 * Răspunsul `/reports/bank-transfers` (toate paginile, `data` concatenat) → deconturi,
 * câte unul pe dată de virament (`transferDate`).
 */
export function decontariDinApi(randuri) {
  const pe = new Map();
  for (const x of randuri ?? []) {
    const i = x?.info ?? {}, r = x?.recipient ?? {};
    const awb = curataAwb(i.awbNumber), s = suma(i.amountCollected);
    const zi = dataIso(i.transferDate);
    if (!awb || !Number.isFinite(s) || !zi) continue;
    if (!pe.has(zi)) pe.set(zi, []);
    pe.get(zi).push({
      awb, suma: s, destinatar: String(r.name ?? r.contactPerson ?? ""), localitate: String(r.address?.locality ?? ""),
      data_awb: dataIso(i.awbDate), continut: String(i.content ?? ""), centru_cost: "",
    });
  }
  return [...pe.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([data_virament, linii]) => ({
    data_virament, linii, total: rotunjit(linii.reduce((a, l) => a + l.suma, 0)), nr_colete: linii.length,
  }));
}

/**
 * Potrivirea sigură, în ordine: (1) AWB identic pe comandă; (2) număr de comandă în
 * conținut / centru de cost. `comenzi` = [{ id, numar, awb }] (doar comenzile neșterse).
 * Întoarce `{ comanda_id, metoda }` sau `{ comanda_id: null, metoda: null }`.
 */
export function identificaComanda(linie, comenzi) {
  const peAwb = comenzi.find((o) => o.awb && String(o.awb) === linie.awb);
  if (peAwb) return { comanda_id: peAwb.id, metoda: "awb" };
  const nr = numarComandaDin(linie.continut, linie.centru_cost);
  const peNr = nr ? comenzi.find((o) => o.numar === nr) : null;
  if (peNr) return { comanda_id: peNr.id, metoda: "referinta" };
  return { comanda_id: null, metoda: null };
}

/** Cuvintele unui nume: fără diacritice, fără SRL/PFA, fără ordinea lor. */
const cuvinte = (t) => new Set(String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !["srl", "pfa", "sa", "ii", "if"].includes(w)));
/** Cât de asemănătoare sunt două nume (0–1): cuvinte comune / cuvintele numelui mai scurt. */
export function asemanareNume(a, b) {
  const x = cuvinte(a), y = cuvinte(b);
  if (!x.size || !y.size) return 0;
  let comune = 0; for (const w of x) if (y.has(w)) comune++;
  return comune / Math.min(x.size, y.size);
}
const zileIntre = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / 86_400_000);

/**
 * Propunerile pentru o linie neasociată. `comenzi` = comenzile FĂRĂ ramburs încasat:
 * [{ id, numar, nume, firma, ramburs (așteptat), data (ISO: AWB-ul sau comanda) }].
 * O comandă intră dacă numele seamănă (≥ 50% din cuvinte) SAU suma e aceeași și data e la
 * ±3 zile de data AWB-ului. Ordinea: scorul (nume + sumă + dată), cele mai bune primele.
 */
export function propuneComenzi(linie, comenzi, max = 5) {
  const rez = [];
  for (const o of comenzi) {
    const nume = Math.max(asemanareNume(linie.destinatar, o.nume), asemanareNume(linie.destinatar, o.firma));
    const aceeasiSuma = Number.isFinite(Number(o.ramburs)) && Math.abs(Number(o.ramburs) - linie.suma) <= 0.009;
    const aproape = linie.data_awb && o.data ? zileIntre(linie.data_awb, String(o.data).slice(0, 10)) <= 3 : false;
    if (nume < 0.5 && !(aceeasiSuma && aproape)) continue;
    rez.push({ ...o, scor: rotunjit(nume * 2 + (aceeasiSuma ? 1 : 0) + (aproape ? 0.5 : 0)), nume_asemanator: nume >= 0.5, aceeasiSuma, aproape });
  }
  return rez.sort((a, b) => b.scor - a.scor).slice(0, max);
}
