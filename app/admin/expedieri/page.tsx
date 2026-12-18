"use client";
// LIVRĂRI (AWB), fosta „Expedieri” — ecranul de depozit: ce colete predau azi curierului + borderoul printabil.
import { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { sbBrowser, scrieVerificat, citesteTot } from "@/lib/supabase";
import { lei } from "@/lib/format";
import { getSetariBrowser, type Curier } from "@/lib/settings";
import type { OrderFull } from "@/lib/types";
import { CalculatorTransport } from "@/components/admin/LivrareFan";
import StergeAwb from "@/components/admin/StergeAwb";
import PieseComanda, { citestePiesele, type LiniePiesa } from "@/components/admin/PieseComanda";

const TABURI = [["de_predat", "De predat (confirmate)"], ["in_tranzit", "În tranzit"], ["livrate", "Livrate"],
  ["de_completat", "De completat (AWB din afara site-ului)"], ["calculator", "Calculator transport"]] as const;
type Tab = (typeof TABURI)[number][0];

function ExpedieriInner() {
  const [orders, setOrders] = useState<OrderFull[]>([]);
  const [curieri, setCurieri] = useState<Curier[]>([]);
  const [sel, setSel] = useState<number[]>([]);
  const [lucru, setLucru] = useState(false);
  const [msg, setMsg] = useState("");
  const [piese, setPiese] = useState<Record<number, LiniePiesa[]>>({});
  // Tabul stă în adresă (?tab=…): îl folosesc banda din panou, clopoțelul și butonul Înapoi.
  const router = useRouter();
  const cerut = useSearchParams().get("tab");
  const tab: Tab = TABURI.find(([id]) => id === cerut)?.[0] ?? "de_predat";
  const setTab = (t: Tab) => router.push(`/admin/expedieri?tab=${t}`, { scroll: false });
  const [verific, setVerific] = useState(false);

  const incarca = useCallback(async () => {
    const sb = sbBrowser(); if (!sb || tab === "calculator") return;
    const stat = tab === "de_predat" ? "confirmata" : tab === "in_tranzit" ? "expediata" : tab === "de_completat" ? "de_completat" : "livrata";
    const list = await citesteTot<OrderFull>(
      () => sb.from("orders").select("*", { count: "exact" }).eq("status", stat).is("sters_la", null).order("id"),
      { eticheta: "comenzile de expediat" });
    setOrders(list); setSel([]);
    // Se adaugă peste cele citite: un răspuns întârziat, de la alt tab, nu le șterge.
    const p = await citestePiesele(list.map((o) => o.id));
    setPiese((v) => ({ ...v, ...p }));
  }, [tab]);
  useEffect(() => { incarca(); }, [incarca]);
  useEffect(() => { getSetariBrowser().then((s) => setCurieri(s.curieri)); }, []);

  const numeCurier = (id: string) => curieri.find((c) => c.id === id)?.nume ?? id;
  // Greutatea e cea DECLARATĂ la FAN la generarea AWB-ului (sau, până atunci, cea
  // scrisă la „Cost livrare"). Nu se mai estimează din piese: acolo stă 1 kg pus
  // automat la import, iar estimarea veche punea 5 kg oricărei piese fără greutate.
  const greutate = (o: OrderFull) => {
    const kg = Number(o.awb_date?.greutate ?? o.livrare_greutate_kg);
    return kg > 0 ? `${kg} kg` : "—";
  };
  // Rambursul = ce încasează curierul PENTRU NOI: cel declarat pe AWB, altfel valoarea
  // pieselor. NU `total`: transportul îl încasează FAN direct (15 septembrie 2026), iar
  // comenzile mai vechi au transportul inclus în total.
  const ramburs = (o: OrderFull) => o.awb_date ? Number(o.awb_date.ramburs)
    : Math.round((Number(o.subtotal) - Number(o.discount_valoare || 0)) * 100) / 100;

  function borderou() {
    const alese = orders.filter((o) => sel.includes(o.id));
    if (alese.length === 0) { alert("Bifează întâi coletele pe care le predai."); return; }
    const w = window.open("", "_blank"); if (!w) return;
    w.document.write(`<html><head><title>Borderou predare ${new Date().toLocaleDateString("ro-RO")}</title>
      <style>body{font-family:system-ui;padding:24px;color:#15181C}h1{font-size:18px;margin:0 0 4px}
      table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13px}
      th,td{border:1px solid #ddd;padding:7px;text-align:left}th{background:#f5f4f1}
      .semn{margin-top:40px;display:flex;justify-content:space-between;font-size:13px}
      .cap{display:flex;align-items:center;gap:14px}.cap img{height:52px;width:auto}</style></head>
      <body onload="window.print()">
      <div class="cap"><img src="/logo.png" alt="Autopas Dezmembrări" width="600" height="276">
      <h1>Borderou de predare colete</h1></div>
      <div>Data: ${new Date().toLocaleDateString("ro-RO")} · Colete: ${alese.length}</div>
      <table><tr><th>#</th><th>AWB</th><th>Comandă</th><th>Destinatar</th><th>Localitate</th><th>Curier</th><th>Greutate</th><th>Ramburs</th></tr>
      ${alese.map((o, i) => `<tr><td>${i + 1}</td><td>${o.awb ?? "—"}</td><td>${o.numar}</td>
        <td>${o.firma ?? o.nume}<br><small>${o.telefon}</small></td><td>${o.oras}, ${o.judet}</td>
        <td>${numeCurier(o.curier)}</td><td>${greutate(o)}</td>
        <td>${o.plata === "ramburs" ? ramburs(o).toFixed(2) + " lei" : "—"}</td></tr>`).join("")}</table>
      <div class="semn"><span>Predat (Autopas): ______________________</span><span>Primit (curier): ______________________</span></div>
      </body></html>`);
    // Tipărirea o pornește `onload` din pagina scrisă mai sus, nu o chemăm aici:
    // altfel dialogul s-ar deschide înainte ca logo-ul să apuce să se încarce.
    w.document.close();
  }

  async function marcheazaExpediat() {
    if (sel.length === 0 || lucru) return;
    const sb = sbBrowser()!; setLucru(true); setMsg("");
    // Fiecare comandă separat, cu rezultatul citit: până acum, dacă RLS oprea
    // operațiunea, coletele rămâneau „de expediat" fără ca nimeni să afle, iar
    // borderoul se tipărea a doua zi cu aceleași comenzi.
    let ok = 0; const picate: string[] = [];
    for (const id of sel) {
      const r = await scrieVerificat(sb.from("orders").update({ status: "expediata" }).eq("id", id));
      if (r.ok) ok++; else picate.push(r.eroare!);
    }
    setLucru(false);
    setMsg(`✓ ${ok} ${ok === 1 ? "comandă marcată expediată" : "comenzi marcate expediate"}.` +
      (picate.length ? ` ${picate.length} nu s-au putut marca: ${picate[0]}` : ""));
    incarca();
  }

  // AWB-urile făcute în afara site-ului (selfAWB), din borderoul FAN pe azi și ieri — migrarea 65.
  // Rulează și singur, seara (Vercel Cron); butonul e pentru „acum”.
  async function verificaAwbExterne() {
    const sb = sbBrowser(); if (!sb) return;
    setVerific(true); setMsg("");
    const token = (await sb.auth.getSession()).data.session?.access_token;
    const r = token ? await fetch("/api/awb-externe", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: "{}" }) : null;
    const j = r ? await r.json().catch(() => null) : null;
    setVerific(false);
    if (!j?.raport) { setMsg(j?.eroare ?? "Verificarea n-a mers. Încearcă din nou."); return; }
    const x = j.raport;
    setMsg(`Borderoul FAN (${x.zile.join(", ")}): ${x.citite} AWB-uri, ${x.exista} știute deja, ${x.legate} legate de comenzi, ${x.neasociate.length} fără comandă în site (nu s-a creat nimic pentru ele).`
      + (x.neasociate.length ? ` Fără comandă: ${x.neasociate.map((a: { awb: string; nume: string; localitate: string }) => `${a.awb} (${a.nume}, ${a.localitate})`).join(" · ")}.` : "")
      + (x.erori.length ? ` Erori: ${x.erori.join(" · ")}` : ""));
    incarca();
  }

  const perCurier = curieri.map((c) => ({ ...c, n: orders.filter((o) => o.curier === c.id).length }));

  return (
    <div className="space-y-4">
      <div><div className="dim">Administrare</div><h1 className="font-disp font-bold text-2xl mt-1">Livrări (AWB)</h1>
        <p className="text-sm text-mut mt-1">AWB-ul se generează din pagina fiecărei comenzi sau din <Link href="/admin/expediere-rapida" className="underline">Comandă rapidă</Link>. Aici: bifează coletele predate azi → printează borderoul → marchează-le expediate dintr-o mișcare.</p></div>

      <button onClick={verificaAwbExterne} disabled={verific} className="rounded-xl border-2 border-line px-4 py-1.5 text-sm font-semibold hover:border-acc disabled:opacity-40">
        {verific ? "Se citește borderoul FAN…" : "Verifică AWB-urile de azi"}</button>

      {msg && <div className="card p-3 text-sm">{msg}</div>}

      {tab !== "calculator" && (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4"><span className="text-xs text-mut">De predat azi</span>
          <b className="block font-disp text-xl mt-1">{tab === "de_predat" ? orders.length : "—"}</b></div>
        {perCurier.map((c) => (
          <div key={c.id} className="card p-4"><span className="text-xs text-mut">{c.nume}</span>
            <b className="block font-disp text-xl mt-1">{c.n}</b></div>
        ))}
      </div>
      )}

      <div className="flex flex-wrap gap-2 items-center text-sm">
        {TABURI.map(([id, t]) => (
          <button key={id} onClick={() => setTab(id)} className={`rounded-full border-2 px-3.5 py-1.5 font-semibold ${tab === id ? "border-acc bg-acc/5 text-acc" : "border-line"}`}>{t}</button>
        ))}
        {tab === "de_predat" && (
          <div className="ml-auto flex gap-2">
            <button onClick={borderou} className="rounded-xl border-2 border-line px-4 py-1.5 font-semibold hover:border-acc">Printează borderoul ({sel.length})</button>
            <button onClick={marcheazaExpediat} disabled={sel.length === 0 || lucru} className="btn-acc !py-1.5 !px-4 disabled:opacity-40">
              {lucru ? "Se marchează…" : "Marchează expediate"}</button>
          </div>
        )}
      </div>

      {/* Pentru clientul care sună ÎNAINTE să comande: „cât costă transportul la Cluj?".
          Același calcul ca în comandă, cu prețul FAN pentru contul firmei. */}
      {tab === "calculator" ? (
        <div className="card p-4 max-w-xl">
          <b className="font-disp font-semibold text-[13px]">🧮 Calculator transport FAN (fără comandă)</b>
          <div className="mt-3"><CalculatorTransport /></div>
        </div>
      ) : (
      <div className="card overflow-x-auto">
        <table className="tabel-carduri w-full text-sm md:min-w-[940px]">
          <thead><tr className="text-left text-mut text-xs border-b border-line">
            {tab === "de_predat" && <th className="px-3 py-3 w-10">
              <input type="checkbox" checked={sel.length === orders.length && orders.length > 0}
                onChange={(e) => setSel(e.target.checked ? orders.map((o) => o.id) : [])} /></th>}
            <th className="px-3 py-3">AWB</th><th className="px-3 py-3">Comandă</th><th className="px-3 py-3">Destinatar</th><th className="px-3 py-3">Piese</th>
            <th className="px-3 py-3">Curier</th><th className="px-3 py-3">Greutate</th><th className="px-3 py-3">Ramburs</th></tr></thead>
          <tbody className="divide-y divide-line">
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-paper">
                {tab === "de_predat" && <td className="px-3 py-3">
                  <input type="checkbox" checked={sel.includes(o.id)}
                    onChange={(e) => setSel(e.target.checked ? [...sel, o.id] : sel.filter((x) => x !== o.id))} /></td>}
                <td data-eticheta="AWB" className="px-3 py-3">{o.awb ? <b className="text-ok">{o.awb}</b> : <span className="text-mut text-xs">negenerat</span>}
                  {o.awb && (tab === "de_predat" || tab === "in_tranzit") && (
                    <div><StergeAwb comandaId={o.id} awb={o.awb} laRezultat={(m, sters) => { setMsg(m.text); if (sters) incarca(); }} /></div>)}</td>
                <td data-eticheta="Comandă" className="px-3 py-3"><Link href={`/admin/comenzi/${o.id}`} className="font-disp font-semibold hover:text-acc">{o.numar}</Link></td>
                <td data-eticheta="Client" className="px-3 py-3">{o.firma ?? o.nume}<div className="text-[11px] text-mut">{o.oras}, {o.judet} · {o.telefon}</div></td>
                <td data-eticheta="Piese" className="celula-bloc px-3 py-3 md:min-w-[190px] md:max-w-[300px]">
                  <PieseComanda linii={piese[o.id]} orderId={o.id} cuCod /></td>
                <td data-eticheta="Curier" className="px-3 py-3">{numeCurier(o.curier)}</td>
                <td data-eticheta="Greutate" className="px-3 py-3">{greutate(o)}</td>
                <td data-eticheta="Ramburs" className="px-3 py-3">{o.plata === "ramburs" ? <b>{lei(ramburs(o))}</b> : <span className="text-mut">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {orders.length === 0 && <p className="p-8 text-center text-mut text-sm">Niciun colet în această listă.</p>}
      </div>
      )}
    </div>
  );
}

export default function Expedieri() {
  return <Suspense fallback={<div className="text-mut">Se încarcă…</div>}><ExpedieriInner /></Suspense>;
}
