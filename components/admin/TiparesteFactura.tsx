"use client";
// ============================================================
// TIPĂRIREA FACTURII (21 decembrie 2026) — butonul „Tipărește”, peste tot unde se emit facturi.
//
// API-ul SAGA nu dă PDF, deci foaia (A4) se face aici, DOAR din copia păstrată la emitere
// (`facturi` + `facturi_linii`): aceleași date care au plecat în SAGA, fără niciun calcul.
// PDF-ul = „Salvează ca PDF” din dialogul de tipărire (ca la NIR).
// Se tipăresc doar documentele ajunse în SAGA (`SE_TIPARESTE`): până atunci factura se mai
// poate modifica sau retrage, iar numărul ei poate trece la altă comandă.
// ============================================================
import { useState } from "react";
import { sbBrowser } from "@/lib/supabase";
import type { Factura, FacturaLinie, SagaStatus } from "@/lib/types";

export const SE_TIPARESTE: SagaStatus[] = ["trimisa", "confirmata"];

const h = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const bani = (v: unknown, maxZec = 2) => Number(v).toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: maxZec });
const cant = (v: unknown) => Number(v).toLocaleString("ro-RO", { maximumFractionDigits: 3 });
const dataRo = (v: unknown) => (v ? String(v).slice(0, 10).split("-").reverse().join(".") : "");

/** Pagina de tipărit, ca text HTML. La storno, factura stornată vine în `observatii` (o scrie `storneaza_factura`). */
export function htmlFactura(f: Factura, linii: FacturaLinie[], tvaLaIncasare: boolean): string {
  const fu = f.furnizor ?? {}, c = f.client ?? {};
  const eFirma = c.tip === "firma";
  const rand = (eticheta: string, v: unknown) => (String(v ?? "").trim() ? `<br>${eticheta}${h(v)}` : "");
  // Localitatea și județul se adaugă doar dacă adresa nu le conține deja.
  const adresa = (p: Record<string, string | null>) => {
    const a = String(p.adresa ?? "").trim(), l = String(p.localitate ?? "").trim(), j = String(p.judet || p.cod_judet || "").trim();
    return [a, l && !a.toLowerCase().includes(l.toLowerCase()) ? l : "", j && !/\bjud/i.test(a) ? `jud. ${j}` : ""]
      .filter(Boolean).join(", ");
  };
  const titlu = `${f.tip === "storno" ? "Factură storno" : "Factură"} ${f.serie} ${f.numar}`;
  const randuri = linii.map((l) => `<tr><td class="c">${h(l.nr_crt)}</td>
      <td>${h(l.descriere)}${l.denumire_site && l.denumire_site !== l.descriere ? `<br><small>${h(l.denumire_site)}</small>` : ""}</td>
      <td class="c">${h(l.um)}</td><td class="n">${cant(l.cantitate)}</td><td class="n">${bani(l.pret_fara_tva, 4)}</td>
      <td class="n">${bani(l.valoare)}</td><td class="c">${cant(l.cota_tva)}%</td><td class="n">${bani(l.tva)}</td><td class="n">${bani(l.total)}</td></tr>`).join("");

  return `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><title>${h(titlu)}</title>
    <style>@page{size:A4;margin:12mm}body{font-family:Arial,sans-serif;font-size:12px;line-height:1.45;color:#000;margin:0}
    .cap{display:flex;justify-content:space-between;align-items:flex-start;gap:20px}.cap img{height:56px;width:auto}
    .doc{text-align:right}h1{font-size:20px;margin:0 0 4px}
    .parti{display:flex;gap:16px;margin-top:16px}.parti div{flex:1;border:1px solid #999;padding:8px 10px;overflow-wrap:anywhere}
    .et{font-size:10px;text-transform:uppercase;color:#444}
    table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #999;padding:5px 6px;vertical-align:top}
    th{font-size:10.5px;background:#eee}tr{break-inside:avoid}.c{text-align:center}.n{text-align:right;white-space:nowrap}
    small{color:#333}.tot td{font-weight:bold}.plata{text-align:right;font-size:16px;margin-top:12px;font-weight:bold}.note{margin-top:12px}
    /* Pe ecran: o foaie A4 pe fundal gri, nu întinsă pe toată fereastra. La tipărire contează doar @page. */
    @media screen{html{background:#ddd}body{box-sizing:border-box;width:210mm;min-height:297mm;margin:20px auto;padding:12mm;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.25)}}</style></head>
    <body onload="window.print()">
    <div class="cap"><img src="/logo.png" alt="" width="600" height="276">
      <div class="doc"><h1>${f.tip === "storno" ? "FACTURĂ STORNO" : "FACTURĂ"}</h1>
        Seria <b>${h(f.serie)}</b> nr. <b>${h(f.numar)}</b><br>Data: <b>${dataRo(f.data)}</b>${f.scadenta ? `<br>Scadența: ${dataRo(f.scadenta)}` : ""}</div></div>
    <div class="parti">
      <div><span class="et">Furnizor</span><br><b>${h(fu.denumire)}</b>${rand("CIF: ", fu.cui)}${rand("Reg. Com.: ", fu.reg_com)}${rand("Capital social: ", fu.capital)}
        ${rand("", adresa(fu))}${rand("Banca: ", fu.banca)}${rand("IBAN: ", fu.iban)}${rand("Tel.: ", fu.telefon)}${rand("E-mail: ", fu.email)}</div>
      <div><span class="et">Client</span><br><b>${h(eFirma ? c.firma || c.nume : c.nume)}</b>${eFirma ? rand("CIF: ", c.cui) + rand("Reg. Com.: ", c.nr_reg_com) : ""}
        ${rand("", adresa(c))}${eFirma && c.firma ? rand("Persoană de contact: ", c.nume) : ""}${rand("Tel.: ", c.telefon)}</div></div>
    <table><thead><tr><th>Nr. crt.</th><th>Denumirea produselor</th><th>U.M.</th><th>Cant.</th><th>Preț unitar fără TVA (lei)</th>
      <th>Valoare (lei)</th><th>Cota TVA</th><th>TVA (lei)</th><th>Total (lei)</th></tr></thead>
    <tbody>${randuri}
      <tr class="tot"><td colspan="5" class="n">TOTAL</td><td class="n">${bani(f.total_fara_tva)}</td><td></td><td class="n">${bani(f.total_tva)}</td><td class="n">${bani(f.total)}</td></tr>
    </tbody></table>
    <div class="plata">Total de plată: ${bani(f.total)} lei</div>
    <div class="note">${[tvaLaIncasare ? "<b>TVA la încasare</b>" : "", f.mentiune_plata ? `Plata: ${h(f.mentiune_plata)}` : "", h(f.observatii)].filter(Boolean).join("<br>")}</div>
    </body></html>`;
}

/** Deschide foaia de tipărit. Întoarce motivul dacă nu s-a putut, altfel null. */
async function tipareste(id: number): Promise<string | null> {
  // Fereastra se deschide direct din click, înainte de citire: altfel browserul o blochează.
  const w = window.open("", "_blank");
  if (!w) return "Browserul a blocat fereastra de tipărire. Permite ferestrele noi pentru acest site.";
  try {
    const sb = sbBrowser(); if (!sb) throw new Error("fără legătură cu baza.");
    const [fa, li, s] = await Promise.all([
      sb.from("facturi").select("*").eq("id", id).maybeSingle(),
      sb.from("facturi_linii").select("*").eq("factura_id", id).order("nr_crt"),
      sb.from("settings").select("valoare").eq("cheie", "integrari").maybeSingle(),
    ]);
    const eroare = fa.error ?? li.error ?? s.error; if (eroare) throw new Error(eroare.message);
    const f = fa.data as Factura | null, linii = (li.data ?? []) as FacturaLinie[];
    if (!f || !linii.length) throw new Error("factura nu există sau nu ai acces la ea.");
    if (!SE_TIPARESTE.includes(f.saga_status)) throw new Error("factura n-a ajuns încă în SAGA.");
    // Mențiunea „TVA la încasare” e obligatorie când se aplică: fără setare nu se ghicește.
    const tva = String((s.data?.valoare as any)?.saga?.tva_la_incasare ?? "").trim();
    if (tva !== "da" && tva !== "nu") throw new Error("„TVA la încasare” nu e ales în Integrări → Saga.");
    w.document.write(htmlFactura(f, linii, tva === "da"));
    w.document.close();   // tipărirea o pornește `onload`, după ce s-a încărcat logo-ul
    return null;
  } catch (e: any) {
    w.close();
    return `Factura nu s-a putut tipări: ${e?.message ?? e}`;
  }
}

export default function TiparesteFactura({ facturaId, text = "Tipărește", className = "text-[12px] text-acc font-semibold" }: {
  facturaId: number; text?: string; className?: string;
}) {
  const [lucru, setLucru] = useState(false);
  async function apasa() {
    setLucru(true);
    const e = await tipareste(facturaId);
    setLucru(false);
    if (e) alert(e);
  }
  return <button type="button" onClick={apasa} disabled={lucru} className={`${className} whitespace-nowrap disabled:opacity-40`}>{text}</button>;
}
