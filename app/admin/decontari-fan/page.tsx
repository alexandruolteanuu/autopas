"use client";
// DECONTĂRI FAN — lista viramentelor de ramburs (migrarea 66).
// Fișierul de pe e-mail se trage aici (sau se alege); „Sincronizează din FAN” citește
// viramentele unei zile din API. Totalul fiecărui decont trebuie să fie suma din bancă.
// Doar admin + contabil (RLS + ruta).
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { sbBrowser, citesteTot } from "@/lib/supabase";
import { lei } from "@/lib/format";
import { cereDecont, exportaDeconturi, type Decont } from "@/components/admin/decontFan";

const ieri = () => { const d = new Date(Date.now() - 86_400_000); return d.toLocaleDateString("en-CA", { timeZone: "Europe/Bucharest" }); };
const dataRo = (d: string) => d.split("-").reverse().join(".");

function base64(f: File): Promise<string> {
  return new Promise((ok, nu) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => nu(r.error);
    r.readAsDataURL(f);
  });
}

export default function DecontariFan() {
  const [lista, setLista] = useState<Decont[]>([]);
  const [sel, setSel] = useState<number[]>([]);
  const [msg, setMsg] = useState<{ t: string; bun: boolean } | null>(null);
  const [lucru, setLucru] = useState("");
  const [zi, setZi] = useState(ieri);
  const [peste, setPeste] = useState(false);
  const [asteaptaData, setAsteaptaData] = useState<File | null>(null);
  const [dataFisier, setDataFisier] = useState("");
  const refFisier = useRef<HTMLInputElement>(null);

  const incarca = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    const l = await citesteTot<Decont>(() => sb.from("fan_decontari_rezumat").select("*", { count: "exact" })
      .order("data_virament", { ascending: false }).order("id", { ascending: false }), { eticheta: "decontările" });
    setLista(l); setSel([]);
  }, []);
  useEffect(() => { incarca(); }, [incarca]);

  async function trimiteFisier(f: File, data?: string) {
    setLucru("fisier"); setMsg(null);
    const j = await cereDecont({ actiune: "fisier", nume: f.name, continut_b64: await base64(f), data_virament: data });
    setLucru("");
    if (j.cereData) { setAsteaptaData(f); setMsg({ t: j.eroare, bun: false }); return; }
    setAsteaptaData(null);
    if (!j.ok) { setMsg({ t: j.eroare ?? "Importul n-a mers.", bun: false }); return; }
    setMsg({ t: j.existent ? `Decontul era deja importat (#${j.id}). ${j.mesaj ?? ""}` : `✓ Decont #${j.id} importat: ${j.nr_colete} colete, ${lei(j.total)}.`, bun: true });
    incarca();
  }

  async function sincronizeaza() {
    setLucru("sync"); setMsg(null);
    const j = await cereDecont({ actiune: "sync", zi });
    setLucru("");
    if (!j.ok) { setMsg({ t: j.eroare ?? "Sincronizarea n-a mers.", bun: false }); return; }
    const d = (j.deconturi ?? []) as { data_virament: string; nr_colete: number; total: number; ok: boolean; existent?: boolean; id?: number; mesaj?: string }[];
    setMsg({
      t: d.length === 0 ? `FAN n-a raportat niciun virament pe ${dataRo(zi)}.`
        : d.map((x) => !x.ok ? `${dataRo(x.data_virament)}: ${x.mesaj}` : `${dataRo(x.data_virament)}: ${x.nr_colete} colete, ${lei(x.total)}${x.existent ? " (exista deja)" : " — importat"}`).join(" · "),
      bun: d.every((x) => x.ok),
    });
    incarca();
  }

  async function exporta() {
    const alese = lista.filter((d) => sel.includes(d.id));
    if (!alese.length) { setMsg({ t: "Bifează decontările de exportat.", bun: false }); return; }
    setLucru("export"); await exportaDeconturi(alese); setLucru("");
  }

  return (
    <div className="space-y-4">
      <div><div className="dim">Facturare</div><h1 className="font-disp font-bold text-2xl mt-1">Decontări FAN</h1>
        <p className="text-sm text-mut mt-1">Rambursul încasat de FAN și virat în bancă, colet cu colet: ce comandă și ce factură acoperă fiecare sumă.</p></div>

      {msg && <div className={`rounded-lg border-2 px-3 py-2.5 text-sm ${msg.bun ? "border-green-600/40 bg-green-50 text-green-800" : "border-red-600/40 bg-red-50 text-red-800"}`}>{msg.t}</div>}

      <div className="grid lg:grid-cols-2 gap-4">
        <div className={`card p-5 border-2 border-dashed text-center cursor-pointer ${peste ? "border-acc bg-acc/5" : "border-line"}`}
          onClick={() => refFisier.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setPeste(true); }} onDragLeave={() => setPeste(false)}
          onDrop={(e) => { e.preventDefault(); setPeste(false); const f = e.dataTransfer.files?.[0]; if (f) trimiteFisier(f); }}>
          <b className="font-disp text-[13px]">{lucru === "fisier" ? "Se importă…" : "Trage aici fișierul de decont primit pe e-mail"}</b>
          <p className="text-xs text-mut mt-1">sau dă clic să-l alegi (fișierul „EmailCC….xls” de la FAN)</p>
          <input ref={refFisier} type="file" accept=".xls,.txt,.csv,.tsv" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) trimiteFisier(f); e.target.value = ""; }} />
        </div>
        <div className="card p-5 space-y-2">
          <b className="font-disp text-[13px]">Sincronizează din FAN</b>
          <p className="text-xs text-mut">Viramentele făcute de FAN în ziua aleasă. Se face singur în fiecare dimineață (ieri și alaltăieri).</p>
          <div className="flex gap-2 items-center">
            <input type="date" value={zi} onChange={(e) => setZi(e.target.value)} className="rounded-lg border-2 border-line px-2.5 py-1.5 text-sm" />
            <button onClick={sincronizeaza} disabled={!!lucru} className="btn-acc !py-1.5 !px-4 text-sm disabled:opacity-40">
              {lucru === "sync" ? "Se citește…" : "Sincronizează acum"}</button>
          </div>
        </div>
      </div>

      {asteaptaData && (
        <div className="card p-4 flex gap-2 items-center flex-wrap text-sm">
          <span>Data viramentului pentru „{asteaptaData.name}”:</span>
          <input type="date" value={dataFisier} onChange={(e) => setDataFisier(e.target.value)} className="rounded-lg border-2 border-line px-2.5 py-1.5" />
          <button disabled={!dataFisier || !!lucru} onClick={() => trimiteFisier(asteaptaData, dataFisier)} className="btn-acc !py-1.5 !px-4 disabled:opacity-40">Importă</button>
        </div>
      )}

      <div className="flex gap-2 items-center">
        <button onClick={exporta} disabled={!sel.length || !!lucru} className="rounded-xl border-2 border-line px-4 py-1.5 text-sm font-semibold hover:border-acc disabled:opacity-40">
          {lucru === "export" ? "Se pregătește…" : `Export Excel pentru contabilă (${sel.length})`}</button>
      </div>

      <div className="card overflow-x-auto">
        <table className="tabel-carduri w-full text-sm md:min-w-[760px]">
          <thead><tr className="text-left text-mut text-xs border-b border-line">
            <th className="px-4 py-3 w-10"><input type="checkbox" aria-label="Toate" checked={sel.length === lista.length && lista.length > 0}
              onChange={(e) => setSel(e.target.checked ? lista.map((d) => d.id) : [])} /></th>
            <th className="px-4 py-3">Data viramentului</th><th className="px-4 py-3">Total</th><th className="px-4 py-3">Colete</th>
            <th className="px-4 py-3">Potrivite</th><th className="px-4 py-3">De lămurit</th><th className="px-4 py-3">Sursa</th><th /></tr></thead>
          <tbody className="divide-y divide-line">
            {lista.map((d) => (
              <tr key={d.id} className="hover:bg-paper">
                <td className="px-4 py-3"><input type="checkbox" checked={sel.includes(d.id)}
                  onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} /></td>
                <td data-eticheta="Data" className="px-4 py-3 font-semibold">{dataRo(d.data_virament)} <span className="text-mut text-xs">#{d.id}</span></td>
                <td data-eticheta="Total" className="px-4 py-3"><b>{lei(Number(d.total))}</b>
                  {Math.abs(Number(d.total) - Number(d.suma_linii)) > 0.009 && <span className="block text-[11px] text-red-600">liniile: {lei(Number(d.suma_linii))}</span>}</td>
                <td data-eticheta="Colete" className="px-4 py-3">{d.nr_colete}</td>
                <td data-eticheta="Potrivite" className="px-4 py-3 text-green-700 font-semibold">{d.potrivite}</td>
                <td data-eticheta="De lămurit" className="px-4 py-3">
                  {d.diferente > 0 && <span className="mr-2 rounded bg-yellow-100 text-yellow-800 px-1.5 text-xs font-bold">{d.diferente} diferențe</span>}
                  {d.neasociate > 0 && <span className="rounded bg-red-100 text-red-700 px-1.5 text-xs font-bold">{d.neasociate} neasociate</span>}
                  {!d.diferente && !d.neasociate && <span className="text-green-700 text-xs">✓ tot lămurit</span>}</td>
                <td data-eticheta="Sursa" className="px-4 py-3 text-xs text-mut">{d.sursa === "fisier" ? "fișier" : "API FAN"}</td>
                <td className="px-4 py-3"><Link href={`/admin/decontari-fan/${d.id}`} className="text-acc font-semibold whitespace-nowrap">Deschide →</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
        {lista.length === 0 && <p className="p-8 text-center text-mut text-sm">Niciun decont încă. Încarcă fișierul primit pe e-mail sau sincronizează din FAN.</p>}
      </div>
    </div>
  );
}
