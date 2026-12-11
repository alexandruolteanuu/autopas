"use client";
// ============================================================
// NIR-URI — lista notelor de recepție (docs/nir-saga.md, pasul 2).
// Doar adminul le face. Citirea vine din bază (RLS: admin + contabil); scrierile trec
// prin funcțiile din supabase/nir.sql — aici se setează doar numărul următor.
// ============================================================
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { sbBrowser, citesteTot } from "@/lib/supabase";
import { ETICHETE_STARE_NIR } from "@/lib/nir-calcul.mjs";
import { EtichetaStareNir, leiBani, type StareNir } from "@/components/admin/NirStare";

type Stare = StareNir;
type RandNir = { id: number; numar: number | null; data: string; furnizor_nume: string | null;
  vehicul_descriere: string | null; total: number; status: Stare; saga_eroare: string | null };

export default function ListaNir() {
  const azi = new Date().toISOString().slice(0, 10);
  const inceput = new Date(); inceput.setMonth(inceput.getMonth() - 3);
  const [de, setDe] = useState(inceput.toISOString().slice(0, 10));
  const [pana, setPana] = useState(azi);
  const [stare, setStare] = useState<"toate" | Stare>("toate");
  const [cauta, setCauta] = useState("");
  const [rows, setRows] = useState<RandNir[] | null>(null);
  const [eroare, setEroare] = useState("");
  // Numărul pe care îl primește următorul NIR validat (tabela nir_serie).
  const [urmator, setUrmator] = useState<number | null>(null);
  const [urmatorNou, setUrmatorNou] = useState("");
  const [msgSerie, setMsgSerie] = useState("");

  const incarca = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    setEroare("");
    try {
      const r = await citesteTot<RandNir>(() => {
        let q = sb.from("nir")
          .select("id,numar,data,furnizor_nume,vehicul_descriere,total,status,saga_eroare", { count: "exact" })
          .gte("data", de).lte("data", pana).order("id", { ascending: false });
        if (stare !== "toate") q = q.eq("status", stare);
        return q;
      }, { eticheta: "NIR-urile" });
      setRows(r);
    } catch (e: any) {
      setRows([]); setEroare(`NIR-urile nu s-au putut citi: ${e?.message ?? e}`);
    }
    const { data } = await sb.from("nir_serie").select("urmator").maybeSingle();
    setUrmator((data as { urmator: number | null } | null)?.urmator ?? null);
  }, [de, pana, stare]);
  useEffect(() => { incarca(); }, [incarca]);

  async function salveazaUrmator() {
    const sb = sbBrowser(); if (!sb) return;
    setMsgSerie("");
    const n = Number(urmatorNou);
    if (!Number.isInteger(n) || n < 1) { setMsgSerie("Scrieți un număr întreg, cel puțin 1."); return; }
    if (!confirm(`Următorul NIR validat va primi numărul ${n}. Confirmați că ultimul NIR scris de mână are numărul ${n - 1}?`)) return;
    const { error } = await sb.rpc("nir_seteaza_serie", { p_urmator: n });
    if (error) { setMsgSerie(error.message); return; }
    setUrmatorNou(""); setMsgSerie(`Salvat: următorul NIR va avea numărul ${n}.`);
    incarca();
  }

  // Căutarea: după număr, furnizor sau mașină (în listă, deja încărcată).
  const t = cauta.trim().toLowerCase();
  const vizibile = (rows ?? []).filter((r) => !t
    || String(r.numar ?? "").includes(t)
    || (r.furnizor_nume ?? "").toLowerCase().includes(t)
    || (r.vehicul_descriere ?? "").toLowerCase().includes(t));

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div><div className="dim">Administrare</div><h1 className="font-disp font-bold text-2xl mt-1">NIR-uri</h1>
          <p className="text-sm text-mut mt-1">Notele de recepție și constatare de diferențe: piesele intrate în gestiune din mașinile dezmembrate.</p></div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/nir/jurnal" className="rounded-xl border-2 border-line px-4 py-2 text-sm font-semibold hover:border-acc">Jurnal SAGA</Link>
          <Link href="/admin/nir/nomenclator" className="rounded-xl border-2 border-line px-4 py-2 text-sm font-semibold hover:border-acc">Nomenclator SAGA</Link>
          <Link href="/admin/nir/nou" className="btn-acc !py-2 !px-4 text-sm">+ NIR nou</Link>
        </div>
      </div>

      {/* Numărul următor — fără el validarea se oprește cu mesaj. */}
      <div className={`card p-4 text-sm ${urmator === null ? "border-2 border-amber-300 bg-amber-50" : ""}`}>
        <div className="flex flex-wrap items-center gap-3">
          <span>{urmator === null
            ? <b className="text-amber-800">Numărul NIR de start nu e setat — validarea nu merge până nu îl puneți.</b>
            : <>Următorul NIR validat primește numărul <b className="font-disp text-base">{urmator}</b>.</>}</span>
          <input value={urmatorNou} onChange={(e) => setUrmatorNou(e.target.value.replace(/\D/g, ""))} inputMode="numeric"
            placeholder={urmator === null ? "ex. 897" : "alt număr"} className="rounded-lg border-2 border-line px-2.5 py-1.5 w-32" />
          <button onClick={salveazaUrmator} disabled={!urmatorNou}
            className="rounded-lg border-2 border-line px-3 py-1.5 font-semibold hover:border-acc disabled:opacity-40">Setează</button>
        </div>
        <p className="text-xs text-mut mt-1">Ultimul NIR scris de mână + 1. Un număr deja folosit în aplicație e refuzat.</p>
        {msgSerie && <p className="text-xs mt-1 font-semibold">{msgSerie}</p>}
      </div>

      <div className="flex flex-wrap gap-2 items-center text-sm">
        <input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="rounded-lg border-2 border-line px-2 py-1.5" aria-label="de la data" />
        <span className="text-mut">→</span>
        <input type="date" value={pana} onChange={(e) => setPana(e.target.value)} className="rounded-lg border-2 border-line px-2 py-1.5" aria-label="până la data" />
        <input value={cauta} onChange={(e) => setCauta(e.target.value)} placeholder="Caută: număr, furnizor, mașină"
          className="rounded-lg border-2 border-line px-3 py-1.5 min-w-[200px] flex-1 max-w-sm" />
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {(["toate", "draft", "validat", "trimis_saga", "eroare_saga", "anulat"] as const).map((k) => (
          <button key={k} onClick={() => setStare(k)}
            className={`rounded-full border-2 px-3 py-1 font-semibold ${stare === k ? "border-acc bg-acc/5 text-acc" : "border-line"}`}>
            {k === "toate" ? "Toate" : ETICHETE_STARE_NIR[k]}</button>
        ))}
      </div>

      {eroare && <div className="card p-3 text-sm border-2 border-red-300 bg-red-50 text-red-800">{eroare}</div>}

      <div className="card overflow-x-auto">
        {rows === null ? <p className="p-8 text-center text-mut text-sm">Se încarcă…</p>
          : vizibile.length === 0 ? (
            <div className="p-8 text-center text-sm">
              <p className="text-mut">{(rows.length === 0 && stare === "toate" && !t) ? "Nu există NIR-uri încă în intervalul ales." : "Niciun NIR nu se potrivește filtrelor."}</p>
              <Link href="/admin/nir/nou" className="inline-block mt-3 font-semibold text-acc hover:underline">+ Fă primul NIR</Link>
            </div>
          ) : (
            <table className="tabel-carduri w-full text-sm md:min-w-[720px]">
              <thead><tr className="text-left text-mut text-xs border-b border-line">
                <th className="px-4 py-3">Nr.</th><th className="px-4 py-3">Data</th><th className="px-4 py-3">Furnizor</th>
                <th className="px-4 py-3">Mașina</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3">Stare</th></tr></thead>
              <tbody className="divide-y divide-line">
                {vizibile.map((r) => (
                  <tr key={r.id} className="hover:bg-paper">
                    <td data-eticheta="Nr." className="px-4 py-3">
                      <Link href={`/admin/nir/${r.id}`} className="font-disp font-semibold hover:text-acc">
                        {r.numar ?? <span className="text-mut font-normal">ciornă #{r.id}</span>}</Link></td>
                    <td data-eticheta="Data" className="px-4 py-3 text-mut">{r.data.split("-").reverse().join(".")}</td>
                    <td data-eticheta="Furnizor" className="px-4 py-3">{r.furnizor_nume ?? <span className="text-mut">—</span>}</td>
                    <td data-eticheta="Mașina" className="px-4 py-3 text-mut">{r.vehicul_descriere ?? "—"}</td>
                    <td data-eticheta="Total" className="px-4 py-3 text-right font-disp font-semibold whitespace-nowrap">{leiBani(Number(r.total))}</td>
                    <td data-eticheta="Stare" className="px-4 py-3">
                      <EtichetaStareNir stare={r.status} titlu={r.saga_eroare} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
    </div>
  );
}
