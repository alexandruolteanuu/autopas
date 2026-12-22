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

/** Codul fiscal, art. 319 alin. (29): semnarea și ștampilarea nu sunt elemente obligatorii ale facturii. */
const LEGE = "Factura circulă fără semnătură și ștampilă, conform art. 319 alin. (29) din Legea nr. 227/2015 privind Codul fiscal.";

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
      <td class="n">${bani(l.valoare)}</td><td class="c">${cant(l.cota_tva)}%</td><td class="n">${bani(l.tva)}</td></tr>`).join("");
  const mentiuni = [tvaLaIncasare ? "<b>TVA la încasare</b>" : "", f.mentiune_plata ? `Plata: ${h(f.mentiune_plata)}` : "", h(f.observatii)].filter(Boolean).join("<br>");

  // Un exemplar al facturii. Rândul gol („.gol”) ține rubrica de produse înaltă, ca pe formular;
  // înălțimea lui o potrivește scriptul `aseaza`, după ce se vede cât loc rămâne.
  const exemplar = (eticheta: string) => `<div class="ex"><div class="in">
    <div class="et">${eticheta}</div>
    <div class="cap">
      <div>Furnizor: <b>${h(fu.denumire)}</b>${rand("Reg. Com.: ", fu.reg_com)}${rand("CIF: ", fu.cui)}${rand("Adresa: ", adresa(fu))}${rand("IBAN: ", fu.iban)}${rand("Banca: ", fu.banca)}${rand("Capital social: ", fu.capital)}${rand("Tel.: ", fu.telefon)}${rand("E-mail: ", fu.email)}</div>
      <div class="mij"><img src="/logo.png" alt="" width="600" height="276"><h1>FACTURA${f.tip === "storno" ? " STORNO" : ""}</h1>
        <div class="nr">Seria <b>${h(f.serie)}</b> nr. <b>${h(f.numar)}</b><br>Data: <b>${dataRo(f.data)}</b>${f.scadenta ? `<br>Scadența: <b>${dataRo(f.scadenta)}</b>` : ""}</div></div>
      <div>Cumpărător: <b>${h(eFirma ? c.firma || c.nume : c.nume)}</b>${eFirma ? rand("Reg. Com.: ", c.nr_reg_com) + rand("CIF: ", c.cui) : ""}${rand("Adresa: ", adresa(c))}${eFirma && c.firma ? rand("Persoană de contact: ", c.nume) : ""}${rand("Tel.: ", c.telefon)}</div></div>
    <table class="lin"><thead><tr><th>Nr.<br>crt.</th><th style="width:38%">Denumirea produselor sau a serviciilor</th><th>U.M.</th><th>Cantitatea</th>
      <th>Preț unitar<br>(fără TVA)<br>- lei -</th><th>Valoarea<br>- lei -</th><th>Cota<br>TVA</th><th>Valoarea<br>TVA<br>- lei -</th></tr>
      <tr class="ord"><th>0</th><th>1</th><th>2</th><th>3</th><th>4</th><th>5 (3 x 4)</th><th>6</th><th>7</th></tr></thead>
    <tbody>${randuri}<tr class="gol">${"<td></td>".repeat(8)}</tr></tbody></table>
    <table class="jos"><tr><td class="sus" rowspan="2" style="width:42%"><b>Date privind expediția</b><br>Numele delegatului: ....................................<br>Act de identitate: .........................................<br>Mijloc de transport: .....................................<br>Data și ora: ..................................................<br>Semnătura: .................................................</td>
        <td class="sus">Total</td><td class="sus n"><b>${bani(f.total_fara_tva)}</b></td><td class="sus n"><b>${bani(f.total_tva)}</b></td></tr>
      <tr><td style="height:12mm">Semnătura de primire</td><td colspan="2" class="n">Total de plată (cu TVA)<br><span class="mare">${bani(f.total)} lei</span></td></tr>
      ${mentiuni ? `<tr><td colspan="4">${mentiuni}</td></tr>` : ""}</table>
    <div class="lege">${LEGE}</div>
    </div></div>`;

  // DOUĂ EXEMPLARE PE O FOAIE A4 (22 decembrie 2026): sus pentru client, jos pentru contabilitate;
  // foaia se rupe pe linia punctată din mijloc. Fiecare jumătate are înălțime fixă (`.ex`).
  // `aseaza` (la încărcare, după logo): rândul gol primește exact locul rămas; dacă factura are prea
  // multe linii ca să încapă pe o jumătate, se trece pe „lung”: câte un exemplar pe pagină, nimic tăiat.
  return `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><title>${h(titlu)}</title>
    <style>@page{size:A4;margin:8mm}*{box-sizing:border-box}
    body{font-family:Arial,sans-serif;font-size:9.5px;line-height:1.3;color:#000;margin:0}
    .ex{height:140mm;overflow:hidden}.ex+.ex{border-top:1px dashed #000;padding-top:4mm}.ex:first-child{padding-bottom:4mm}
    .et{font-size:8.5px;text-align:right;margin-bottom:1mm}
    .cap{display:grid;grid-template-columns:1fr 150px 1fr;gap:10px;align-items:start}.cap>div{overflow-wrap:anywhere}
    .mij{text-align:center}.mij img{height:34px;width:auto}h1{font-size:16px;letter-spacing:1px;margin:2px 0 3px}
    .nr{border:1px solid #000;padding:3px 6px;text-align:left}
    table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:2px 5px;vertical-align:top}
    .lin{margin-top:6px}.lin th{font-size:8.5px;vertical-align:middle}.lin .ord th{font-weight:normal;font-size:7.5px;padding:0}
    .lin tbody td{border-top:0;border-bottom:0}.lin tr,.jos{break-inside:avoid}.c{text-align:center}.n{text-align:right;white-space:nowrap}
    small{color:#222}.jos td{padding:3px 6px}.jos .sus{border-top:1px solid #000}.mare{font-size:12.5px;font-weight:bold}
    .lege{font-size:8px;text-align:center;margin-top:3px}
    body.lung .ex{height:auto;overflow:visible}body.lung .ex+.ex{break-before:page;border-top:0;padding-top:0}
    /* Pe ecran: o foaie A4 pe fundal gri, cu aceeași lățime utilă ca la tipărire (textul se rupe la fel). */
    @media screen{html{background:#ddd}body{width:210mm;min-height:297mm;margin:20px auto;padding:8mm;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.25)}}</style>
    <script>function aseaza(){
      var ex=document.querySelectorAll(".ex"),g=document.querySelectorAll(".gol");
      var loc=ex[0].clientHeight-ex[0].querySelector(".in").offsetHeight-parseFloat(getComputedStyle(ex[0]).paddingBottom)-4;
      if(loc<0)document.body.classList.add("lung");
      else for(var i=0;i<g.length;i++)g[i].style.height=loc+"px";
      window.print();
    }</script></head>
    <body onload="aseaza()">${exemplar("Exemplarul 1 — client")}${exemplar("Exemplarul 2 — contabilitate")}</body></html>`;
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
