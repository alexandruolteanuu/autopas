"use client";
// ============================================================
// NIR — tipărirea, previzualizarea XML-ului și panoul SAGA (docs/nir-saga.md).
//
// · `tiparesteNir`  — fereastră de tipărit, cât mai aproape de tipizatul NIR (A4 culcat);
//                     PDF-ul = „Salvează ca PDF” din dialogul de tipărire (ca borderoul AWB).
// · `descarcaXmlNir` — construiește în browser EXACT XML-ul care ar pleca (lib/saga-nir.mjs,
//                     aceeași funcție ca serverul) și îl descarcă. Nu trimite nimic.
// · `PanouSagaNir`  — starea în SAGA, „Trimite în SAGA” / „Retrimite” (prin /api/saga, doar adminul),
//                     și încercările din `nir_incercari` (migrarea 62).
// ============================================================
import { useCallback, useEffect, useState } from "react";
import { sbBrowser } from "@/lib/supabase";
import { construiesteXmlNir, numeFisierNir, optiuniNir } from "@/lib/saga-nir.mjs";
import { TIPURI_DOCUMENT } from "@/lib/nir-calcul.mjs";

export type NirComplet = Record<string, any> & { id: number; numar: number | null; status: string; linii: Record<string, any>[] };

const h = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const lei = (v: unknown) => (v === null || v === undefined || v === "" ? "" : Number(v).toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const zec = (v: unknown) => (v === null || v === undefined || v === "" ? "" : String(v).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "").replace(".", ","));
const dataRo = (v: unknown) => (v ? String(v).slice(0, 10).split("-").reverse().join(".") : "");

async function citesteFirma() {
  const sb = sbBrowser(); if (!sb) return {} as Record<string, any>;
  const { data } = await sb.from("settings").select("valoare").eq("cheie", "firma").maybeSingle();
  return (data?.valoare ?? {}) as Record<string, any>;
}

/** Tipizatul NIR: antetul firmei, documentul, tabelul, totalurile, comisia, semnăturile. */
export async function tiparesteNir(n: NirComplet) {
  const w = window.open("", "_blank"); if (!w) { alert("Browserul a blocat fereastra de tipărire. Permiteți ferestrele noi pentru acest site."); return; }
  const f = await citesteFirma();
  const tipDoc = (TIPURI_DOCUMENT as [string, string][]).find(([v]) => v === n.doc_tip)?.[1] ?? "";
  const comisie: string[] = Array.isArray(n.comisie) ? n.comisie : [];
  const randuri = n.linii.map((l) => {
    const dif = l.cant_document !== null && l.cant_document !== undefined && l.cant_document !== ""
      ? zec((Math.round((Number(l.cant_document) - Number(l.cant_receptionata)) * 1000) / 1000).toString()) : "";
    return `<tr><td class="c">${h(l.nr_crt)}</td><td>${h(l.denumire)}${l.observatii ? `<br><small>${h(l.observatii)}</small>` : ""}</td>
      <td class="c">${h(l.cod_saga)}</td><td class="c">${h(l.um)}</td><td class="n">${zec(l.cant_document)}</td>
      <td class="n">${zec(l.cant_receptionata)}</td><td class="n">${dif}</td><td class="n">${lei(l.pret)}</td><td class="n">${lei(l.valoare)}</td>
      <td class="n">${lei(l.adaos_total ?? "")}</td><td class="n">${lei(l.tva_total ?? "")}</td><td class="n">${lei(l.pret_vanzare_total ?? "")}</td></tr>`;
  }).join("");
  const titlu = n.numar ? `NIR nr. ${n.numar}` : `Ciornă NIR #${n.id}`;
  w.document.write(`<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"><title>${h(titlu)} din ${dataRo(n.data)}</title>
    <style>@page{size:A4 landscape;margin:10mm}body{font-family:Arial,sans-serif;font-size:11px;color:#000;margin:0}
    .cap{display:flex;justify-content:space-between;gap:20px}.cap div{line-height:1.45}
    h1{text-align:center;font-size:15px;margin:10px 0 2px}.sub{text-align:center;margin-bottom:8px}
    table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #000;padding:3px 4px;vertical-align:top}
    th{font-size:10px;font-weight:bold;text-align:center;background:#eee}.c{text-align:center}.n{text-align:right;white-space:nowrap}
    small{color:#333}.tot td{font-weight:bold}.jos{display:flex;justify-content:space-between;gap:24px;margin-top:22px}
    .jos div{flex:1}.linie{border-bottom:1px solid #000;height:18px;margin-top:6px}.ciorna{color:#b00;font-weight:bold;text-align:center}
    .anulat{color:#b00;font-weight:bold;text-align:center;font-size:14px}</style></head>
    <body onload="window.print()">
    <div class="cap"><div><b>${h(f.denumire)}</b><br>CIF: ${h(f.cui)}<br>Reg. Com.: ${h(f.reg_com)}<br>${h(f.adresa)}</div>
      <div style="text-align:right">Gestiunea: <b>${h(n.gestiune)}</b><br>Furnizor: <b>${h(n.furnizor_nume)}</b>${n.furnizor_cod ? `<br>CNP/CIF: ${h(n.furnizor_cod)}` : ""}${n.furnizor_adresa ? `<br>${h(n.furnizor_adresa)}` : ""}</div></div>
    <h1>NOTĂ DE RECEPȚIE ȘI CONSTATARE DE DIFERENȚE</h1>
    <div class="sub">Nr. <b>${h(n.numar ?? "—")}</b> din <b>${dataRo(n.data)}</b></div>
    ${!n.numar ? '<div class="ciorna">CIORNĂ — nevalidat, fără valoare de document</div>' : ""}
    ${n.status === "anulat" ? `<div class="anulat">ANULAT — ${h(n.motiv_anulare)}</div>` : ""}
    <div>Subsemnații, membri ai comisiei de recepție, am procedat la recepționarea bunurilor furnizate de <b>${h(n.furnizor_nume)}</b>,
      ${tipDoc ? `cu ${h(tipDoc.toLowerCase())} nr. <b>${h(n.doc_numar)}</b>${n.doc_data ? ` din ${dataRo(n.doc_data)}` : ""}` : ""}${n.auto_nr ? `, auto nr. ${h(n.auto_nr)}` : ""}${n.delegat ? `, delegat ${h(n.delegat)}` : ""}.
      ${n.vehicul_descriere ? `<br>Bunuri provenite din dezmembrarea autovehiculului: <b>${h(n.vehicul_descriere)}</b>${n.vin ? `, VIN ${h(n.vin)}` : ""}${n.nr_inmatriculare ? `, nr. înmatriculare ${h(n.nr_inmatriculare)}` : ""}.` : ""}</div>
    <table><thead><tr><th rowspan="2">Nr. crt.</th><th rowspan="2">Denumirea bunurilor recepționate</th><th rowspan="2">Cod</th><th rowspan="2">U/M</th>
      <th colspan="2">Cantitatea</th><th rowspan="2">Dif.</th><th rowspan="2">Preț unitar</th><th rowspan="2">Valoare</th>
      <th rowspan="2">Adaos</th><th rowspan="2">TVA</th><th rowspan="2">Preț vânzare</th></tr>
      <tr><th>cf. document</th><th>recepționată</th></tr></thead>
    <tbody>${randuri}
      <tr class="tot"><td colspan="8" class="n">TOTAL</td><td class="n">${lei(n.total)}</td><td></td><td></td><td></td></tr>
      ${n.pret_achizitie !== null && n.pret_achizitie !== undefined && n.pret_achizitie !== "" ? `<tr class="tot"><td colspan="8" class="n">Total preț achiziție</td><td class="n">${lei(n.pret_achizitie)}</td><td></td><td></td><td></td></tr>` : ""}
    </tbody></table>
    ${n.observatii ? `<div style="margin-top:8px">Constatări: ${h(n.observatii)}</div>` : ""}
    <div class="jos"><div><b>Comisia de recepție</b>${[0, 1, 2].map((i) => `<div style="margin-top:8px">${h(comisie[i] ?? "")}<div class="linie"></div></div>`).join("")}</div>
      <div><b>Primit în gestiune</b><div style="margin-top:8px">${h(n.primit_gestiune_nume)}<div class="linie"></div></div><div style="margin-top:8px">Data: ${dataRo(n.data)}</div></div></div>
    </body></html>`);
  w.document.close();
}

/** Construiește XML-ul NIR-ului (aceeași funcție ca serverul) și îl descarcă. Nu trimite nimic. */
export async function descarcaXmlNir(n: NirComplet): Promise<string | null> {
  const sb = sbBrowser(); if (!sb) return "Fără conexiune la bază.";
  const { data } = await sb.from("settings").select("valoare").eq("cheie", "integrari").maybeSingle();
  const integrari = (data?.valoare ?? {}) as Record<string, any>;
  const firma = await citesteFirma();
  try {
    const o = optiuniNir(integrari.nir, integrari.saga);
    const xml = construiesteXmlNir(n, firma, o);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
    a.download = numeFisierNir(n, firma.cui);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

type Incercare = { id: number; trimisa_la: string; stare: string; http_status: number | null; raspuns: string | null; eroare: string | null; fisier: string | null };
const ETICHETE_INCERCARE: Record<string, string> = { in_curs: "în curs / fără rezultat", raspuns: "răspuns primit", fara_raspuns: "fără răspuns", netrimisa: "netrimisă" };

/** Panoul SAGA al unui NIR validat: starea, butonul, încercările. */
export function PanouSagaNir({ n, laSchimbare }: { n: NirComplet; laSchimbare: () => void }) {
  const [incercari, setIncercari] = useState<Incercare[] | null>(null);
  const [lucru, setLucru] = useState(false);
  const [rez, setRez] = useState<{ bun: boolean; text: string } | null>(null);

  const citeste = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    const { data, error } = await sb.from("nir_incercari").select("id,trimisa_la,stare,http_status,raspuns,eroare,fisier")
      .eq("nir_id", n.id).order("id", { ascending: false }).limit(20);
    setIncercari(error ? null : ((data ?? []) as Incercare[]));
  }, [n.id]);
  useEffect(() => { citeste(); }, [citeste, n.status, n.saga_reincercari]);

  async function trimite() {
    const retrimitere = n.status === "eroare_saga";
    if (!confirm(retrimitere
      ? `Retrimiteți NIR-ul nr. ${n.numar} în SAGA? Verificați întâi în SAGA (Diverse → Import date) că nu e deja acolo.`
      : `Trimiteți NIR-ul nr. ${n.numar} în SAGA?`)) return;
    setLucru(true); setRez(null);
    try {
      const sb = sbBrowser();
      const token = sb ? (await sb.auth.getSession()).data.session?.access_token : null;
      const r = await fetch("/api/saga", { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify({ actiune: "nir-trimite", nir_id: n.id }) });
      const j = await r.json().catch(() => ({ ok: false, eroare: `Răspuns neașteptat (HTTP ${r.status}).` }));
      if (!j.ok) setRez({ bun: false, text: j.eroare });
      else if (j.stare === "trimis_saga") setRez({ bun: true, text: "NIR-ul a ajuns în SAGA. Contabila îl găsește în Diverse → Import date (dacă importul e nevalidat)." });
      else if (j.stare === "validat") setRez({ bun: true, text: "SAGA nu a răspuns încă; NIR-ul rămâne în coadă și se reîncearcă singur în câteva minute." });
      else setRez({ bun: false, text: j.mesaj ?? `Stare: ${j.stare}` });
    } catch (e) {
      setRez({ bun: false, text: `Cererea n-a ajuns la server: ${(e as Error).message}` });
    }
    setLucru(false);
    laSchimbare(); citeste();
  }

  const inCoada = n.status === "validat" && n.saga_reincearca_la;
  return (
    <div className="card p-4 text-sm space-y-2">
      <b className="font-disp font-semibold text-[13px]">SAGA</b>
      {n.status === "trimis_saga" && <p>Trimis în SAGA{n.saga_trimis_la ? ` la ${new Date(n.saga_trimis_la).toLocaleString("ro-RO")}` : ""}. Nu se mai trimite din aplicație; corecturile se fac în SAGA (sau anulați NIR-ul și anunțați contabila).</p>}
      {n.status === "validat" && !inCoada && <p className="text-mut">Netrimis. Trimiterea automată la validare e oprită (Integrări → Saga — NIR → „Activă”), deci se trimite cu butonul.</p>}
      {inCoada && <p>În coadă: pleacă în SAGA în fundal{Number(n.saga_reincercari) > 0 ? ` (încercarea ${Number(n.saga_reincercari) + 1}, programată la ${new Date(n.saga_reincearca_la).toLocaleTimeString("ro-RO")})` : " (în cel mult un minut)"}.
        {n.saga_eroare && <span className="block text-xs text-mut">Ultima problemă: {n.saga_eroare}</span>}</p>}
      {n.status === "eroare_saga" && <p className="rounded-lg border-2 border-red-300 bg-red-50 text-red-800 p-2.5">Eroare SAGA: {n.saga_eroare}</p>}
      {(n.status === "validat" || n.status === "eroare_saga") && (
        <button onClick={trimite} disabled={lucru || Boolean(n.saga_lacat_pana && Date.parse(n.saga_lacat_pana) > Date.now())}
          className="btn-acc !py-2 !px-4 text-sm disabled:opacity-50">
          {lucru ? "Se trimite…" : n.status === "eroare_saga" ? "Retrimite în SAGA" : "Trimite în SAGA"}</button>
      )}
      {rez && <p role="status" className={rez.bun ? "text-ok" : "text-red-800"}>{rez.text}</p>}
      {incercari === null ? (
        <p className="text-xs text-mut">Jurnalul încercărilor apare după migrarea 62 (supabase/nir-saga.sql).</p>
      ) : incercari.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-mut">Încercări de trimitere ({incercari.length})</summary>
          <ul className="mt-1 divide-y divide-line text-xs">
            {incercari.map((i) => (
              <li key={i.id} className="py-1.5">
                <span className="text-mut">{new Date(i.trimisa_la).toLocaleString("ro-RO")}</span> · <b>{ETICHETE_INCERCARE[i.stare] ?? i.stare}</b>
                {i.http_status ? ` · HTTP ${i.http_status}` : ""}
                {(i.eroare || i.raspuns) && <pre className="whitespace-pre-wrap break-words text-mut mt-0.5 max-h-40 overflow-auto">{(i.eroare ?? i.raspuns ?? "").slice(0, 1500)}</pre>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
