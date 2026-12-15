"use client";
// DECONT FAN — detaliul unui virament: fiecare colet cu comanda, factura și starea.
// Neasociatele primesc propuneri (nume asemănător, aceeași sumă, data AWB ±3 zile) sau
// căutare manuală; asocierea și ignorarea trec prin funcțiile din bază (migrarea 66).
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { sbBrowser } from "@/lib/supabase";
import { lei } from "@/lib/format";
import { cereDecont, exportaDeconturi, liniiDecont, STARI, type Decont, type LinieDecont } from "@/components/admin/decontFan";

type Propunere = { id: number; numar: string; nume: string; firma: string | null; ramburs: number; data: string; nume_asemanator: boolean; aceeasiSuma: boolean; aproape: boolean };
type Gasita = { id: number; numar: string; nume: string; firma: string | null; total: number; created_at: string };
const dataRo = (d: string | null) => (d ? d.slice(0, 10).split("-").reverse().join(".") : "—");

export default function DecontFan() {
  const id = Number(useParams().id);
  const [d, setD] = useState<Decont | null>(null);
  const [linii, setLinii] = useState<LinieDecont[]>([]);
  const [filtru, setFiltru] = useState<"" | LinieDecont["stare"]>("");
  const [deschisa, setDeschisa] = useState<number | null>(null);
  const [propuneri, setPropuneri] = useState<Propunere[] | null>(null);
  const [cauta, setCauta] = useState("");
  const [gasite, setGasite] = useState<Gasita[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [lucru, setLucru] = useState(false);

  const incarca = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    const { data } = await sb.from("fan_decontari_rezumat").select("*").eq("id", id).maybeSingle();
    setD(data as Decont | null);
    setLinii(await liniiDecont([id]));
  }, [id]);
  useEffect(() => { incarca(); }, [incarca]);

  const vizibile = useMemo(() => linii.filter((l) => !filtru || l.stare === filtru), [linii, filtru]);
  const sumaLinii = useMemo(() => Math.round(linii.reduce((a, l) => a + Number(l.suma), 0) * 100) / 100, [linii]);

  async function deschide(l: LinieDecont) {
    if (deschisa === l.id) { setDeschisa(null); return; }
    setDeschisa(l.id); setPropuneri(null); setCauta(""); setGasite([]); setMsg(null);
    const j = await cereDecont({ actiune: "propuneri", linie_id: l.id });
    setPropuneri(j.ok ? j.propuneri : []);
    if (!j.ok) setMsg(j.eroare);
  }

  // Căutarea manuală: număr de comandă, AWB sau nume.
  useEffect(() => {
    const q = cauta.trim(); if (q.length < 3) { setGasite([]); return; }
    const sb = sbBrowser(); if (!sb) return;
    let anulat = false;
    const t = setTimeout(async () => {
      let query = sb.from("orders").select("id,numar,nume,firma,total,created_at").is("sters_la", null);
      if (/^ap-/i.test(q) || /^\d{4,}$/.test(q)) query = query.or(`numar.ilike.%${q}%,awb.ilike.%${q}%`);
      else for (const w of q.split(/\s+/).filter((x) => x.length > 1).slice(0, 3)) query = query.ilike("nume", `%${w.replace(/[%_,()]/g, "")}%`);
      const { data } = await query.order("id", { ascending: false }).limit(10);
      if (!anulat) setGasite((data ?? []) as Gasita[]);
    }, 300);
    return () => { anulat = true; clearTimeout(t); };
  }, [cauta]);

  async function asociaza(linie: number, comanda: number) {
    const sb = sbBrowser(); if (!sb) return;
    setLucru(true);
    const { data, error } = await sb.rpc("asociaza_linie_decont", { p_linie_id: linie, p_order_id: comanda });
    setLucru(false);
    const r = data as { ok?: boolean; mesaj?: string } | null;
    if (error || !r?.ok) { setMsg(error?.message ?? r?.mesaj ?? "N-a mers."); return; }
    setDeschisa(null); incarca();
  }
  async function ignora(l: LinieDecont, da: boolean) {
    const motiv = da ? prompt("De ce se ignoră coletul? (ex. retur, colet de probă)") : "";
    if (da && !motiv?.trim()) return;
    const sb = sbBrowser(); if (!sb) return;
    const { data, error } = await sb.rpc("ignora_linie_decont", { p_linie_id: l.id, p_motiv: motiv ?? "", p_ignora: da });
    const r = data as { ok?: boolean; mesaj?: string } | null;
    if (error || !r?.ok) { setMsg(error?.message ?? r?.mesaj ?? "N-a mers."); return; }
    setDeschisa(null); incarca();
  }

  if (!d) return <p className="text-sm text-mut">Se încarcă…</p>;
  const egal = Math.abs(sumaLinii - Number(d.total)) <= 0.009;

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between flex-wrap gap-2">
        <div><Link href="/admin/decontari-fan" className="text-sm text-mut hover:text-acc">← Decontări FAN</Link>
          <h1 className="font-disp font-bold text-2xl">Virament FAN din {dataRo(d.data_virament)} <span className="text-mut text-base">#{d.id}</span></h1>
          <span className="text-sm text-mut">{d.nr_colete} colete · {d.sursa === "fisier" ? `fișier ${d.nume_fisier ?? ""}` : "API FAN"}</span></div>
        <button onClick={() => exportaDeconturi([d])} className="rounded-xl border-2 border-line px-4 py-1.5 text-sm font-semibold hover:border-acc">Export Excel pentru contabilă</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4"><span className="text-xs text-mut">Total virat</span><b className="block font-disp text-xl mt-1">{lei(Number(d.total))}</b>
          <span className={`text-[11px] ${egal ? "text-green-700" : "text-red-600 font-bold"}`}>{egal ? "✓ egal cu suma coletelor" : `coletele fac ${lei(sumaLinii)}!`}</span></div>
        <div className="card p-4"><span className="text-xs text-mut">Potrivite</span><b className="block font-disp text-xl mt-1 text-green-700">{d.potrivite}</b></div>
        <div className="card p-4"><span className="text-xs text-mut">Diferență de sumă</span><b className="block font-disp text-xl mt-1 text-yellow-700">{d.diferente}</b></div>
        <div className="card p-4"><span className="text-xs text-mut">Neasociate</span><b className="block font-disp text-xl mt-1 text-red-600">{d.neasociate}</b></div>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        {([["", `Toate (${linii.length})`], ...Object.entries(STARI).map(([k, v]) => [k, `${v.t} (${linii.filter((l) => l.stare === k).length})`])] as [string, string][]).map(([k, t]) => (
          <button key={k} onClick={() => setFiltru(k as typeof filtru)} className={`rounded-full border-2 px-3.5 py-1.5 font-semibold ${filtru === k ? "border-acc bg-acc/5 text-acc" : "border-line"}`}>{t}</button>
        ))}
      </div>

      {msg && <div className="rounded-lg border-2 border-red-600/40 bg-red-50 text-red-800 px-3 py-2 text-sm">{msg}</div>}

      <div className="card overflow-x-auto">
        <table className="tabel-carduri w-full text-sm md:min-w-[900px]">
          <thead><tr className="text-left text-mut text-xs border-b border-line">
            <th className="px-3 py-3">AWB</th><th className="px-3 py-3">Destinatar</th><th className="px-3 py-3">Sumă FAN</th>
            <th className="px-3 py-3">Comandă</th><th className="px-3 py-3">Factură SAGA</th><th className="px-3 py-3">Suma comenzii</th>
            <th className="px-3 py-3">Stare</th><th /></tr></thead>
          <tbody className="divide-y divide-line">
            {vizibile.map((l) => (<Fragment key={l.id}>
              <tr className={l.stare === "diferenta_suma" ? "bg-yellow-50" : ""}>
                <td data-eticheta="AWB" className="px-3 py-2.5 font-mono text-xs">{l.awb}<span className="block text-mut">{dataRo(l.data_awb)}</span></td>
                <td data-eticheta="Destinatar" className="px-3 py-2.5">{l.destinatar}<span className="block text-[11px] text-mut">{l.localitate}</span></td>
                <td data-eticheta="Sumă FAN" className="px-3 py-2.5 font-semibold">{lei(Number(l.suma))}</td>
                <td data-eticheta="Comandă" className="px-3 py-2.5">{l.orders
                  ? <Link href={`/admin/comenzi/${l.orders.id}`} className="font-semibold hover:text-acc">{l.orders.numar}</Link>
                  : <span className="text-mut">—</span>}
                  {l.orders && <span className="block text-[11px] text-mut">{l.orders.firma || l.orders.nume}</span>}</td>
                <td data-eticheta="Factură" className="px-3 py-2.5">{l.factura ?? (l.orders ? <span className="text-xs text-mut">nefacturată</span> : "—")}</td>
                <td data-eticheta="Suma comenzii" className="px-3 py-2.5">{l.orders ? lei(Number(l.orders.ramburs_asteptat)) : "—"}</td>
                <td data-eticheta="Stare" className="px-3 py-2.5"><span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${STARI[l.stare].cls}`}>{STARI[l.stare].t}</span>
                  {l.observatie && <span className="block text-[11px] text-mut mt-0.5">{l.observatie}</span>}</td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                  {l.stare === "neasociat" && <>
                    <button onClick={() => deschide(l)} className="text-acc font-semibold text-xs">{deschisa === l.id ? "Închide" : "Asociază…"}</button>
                    <button onClick={() => ignora(l, true)} className="text-mut text-xs ml-3 underline">Ignoră</button></>}
                  {l.stare === "ignorat" && <button onClick={() => ignora(l, false)} className="text-mut text-xs underline">Reia</button>}
                </td>
              </tr>
              {deschisa === l.id && (
                <tr><td colSpan={8} className="px-3 py-3 bg-paper">
                  <b className="text-xs">Propuneri (comenzi fără ramburs încasat: nume asemănător sau aceeași sumă la ±3 zile)</b>
                  {propuneri === null && <p className="text-xs text-mut mt-1">Se caută…</p>}
                  {propuneri?.length === 0 && <p className="text-xs text-mut mt-1">Nicio propunere. Caută manual mai jos.</p>}
                  <div className="mt-1 space-y-1">
                    {propuneri?.map((p) => (
                      <div key={p.id} className="flex items-center gap-3 text-sm">
                        <button disabled={lucru} onClick={() => asociaza(l.id, p.id)} className="btn-acc !py-1 !px-3 text-xs disabled:opacity-40">Asociază</button>
                        <b>{p.numar}</b> {p.firma || p.nume} · {lei(p.ramburs)} · {dataRo(p.data)}
                        <span className="text-[11px] text-mut">{[p.nume_asemanator && "nume", p.aceeasiSuma && "sumă", p.aproape && "dată"].filter(Boolean).join(" + ")}</span>
                      </div>
                    ))}
                  </div>
                  <label className="block text-[11px] text-mut mt-3">Caută comanda (număr AP-…, AWB sau nume)
                    <input value={cauta} onChange={(e) => setCauta(e.target.value)} className="w-full max-w-md mt-0.5 rounded-lg border-2 border-line px-2.5 py-1.5 text-sm" /></label>
                  <div className="mt-1 space-y-1">
                    {gasite.map((g) => (
                      <div key={g.id} className="flex items-center gap-3 text-sm">
                        <button disabled={lucru} onClick={() => asociaza(l.id, g.id)} className="btn-acc !py-1 !px-3 text-xs disabled:opacity-40">Asociază</button>
                        <b>{g.numar}</b> {g.firma || g.nume} · {lei(Number(g.total))} · {dataRo(g.created_at)}
                      </div>
                    ))}
                  </div>
                </td></tr>
              )}
            </Fragment>))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
