"use client";
// ULTIMELE COMENZI RAPIDE — sub formular: eticheta din nou, ștergerea AWB-ului greșit,
// AWB pentru o comandă salvată fără el și factura (doar admin / contabil).
import { useEffect, useState } from "react";
import Link from "next/link";
import { sbBrowser } from "@/lib/supabase";
import { lei } from "@/lib/format";
import { SURSE_RAPIDE, numeSursa } from "@/lib/surse";
import { arataEticheta } from "./awbBrowser";
import StergeAwb from "./StergeAwb";
import TiparesteFactura, { SE_TIPARESTE } from "@/components/admin/TiparesteFactura";
import EmiteFactura from "./EmiteFactura";
import { ETICHETE_STARE, SE_REIA } from "./FacturaSaga";
import type { SagaStatus } from "@/lib/types";

type Rand = { id: number; numar: string; nume: string; oras: string; total: number; status: string; sursa: string; awb: string | null; created_at: string; factura_serie: string | null; factura_status: string | null };
type Factura = { id: number; order_id: number; serie: string; numar: number; saga_status: SagaStatus };

/** `versiune` se schimbă după fiecare comandă nouă: lista se recitește. */
export default function ComenziRapideRecente({ versiune, poateFactura, laFactura }: {
  versiune: number; poateFactura: boolean; laFactura: (comandaId: number) => void;
}) {
  const [facturi, setFacturi] = useState<Record<number, Factura>>({});
  const [randuri, setRanduri] = useState<Rand[]>([]);
  const [msg, setMsg] = useState<{ text: string; bun: boolean; facturaId?: number } | null>(null);
  const [recitiri, setRecitiri] = useState(0);

  useEffect(() => {
    const sb = sbBrowser(); if (!sb) return;
    let anulat = false;
    sb.from("orders").select("id,numar,nume,oras,total,status,sursa,awb,created_at,factura_serie,factura_status")
      .in("sursa", SURSE_RAPIDE.map((s) => s.id)).is("sters_la", null)
      .order("id", { ascending: false }).limit(10)
      .then(async ({ data, error }) => {
        if (anulat) return;
        if (error) { setMsg({ text: `Ultimele comenzi nu s-au putut citi: ${error.message}`, bun: false }); return; }
        const lista = (data ?? []) as Rand[];
        // Factura valabilă a fiecărei comenzi (nu cele stornate). Operatorul n-are drept să le
        // citească: el vede doar seria notată în comandă.
        const f: Record<number, Factura> = {};
        if (poateFactura && lista.length) {
          const r = await sb.from("facturi").select("id,order_id,serie,numar,saga_status")
            .in("order_id", lista.map((o) => o.id)).eq("tip", "factura").eq("stornata", false).order("id");
          if (anulat) return;
          if (r.error) setMsg({ text: `Facturile nu s-au putut citi: ${r.error.message}`, bun: false });
          for (const x of (r.data ?? []) as Factura[]) f[x.order_id] = x;
        }
        setFacturi(f); setRanduri(lista);
      });
    return () => { anulat = true; };
  }, [versiune, recitiri, poateFactura]);

  // O factură pe care o termină serverul în fundal: lista se recitește până se lămurește.
  useEffect(() => {
    if (!Object.values(facturi).some((f) => f.saga_status === "se_trimite")) return;
    const t = setTimeout(() => setRecitiri((n) => n + 1), 5000);
    return () => clearTimeout(t);
  }, [facturi]);

  function celulaFactura(r: Rand) {
    const f = facturi[r.id];
    const buton = (text: string) => <EmiteFactura comandaId={r.id} numar={r.numar} text={text}
      laRezultat={(m) => { setMsg(m); setRecitiri((n) => n + 1); laFactura(r.id); }} />;
    if (f) return (<>
      <Link href={`/admin/facturi/${f.id}`} className="font-semibold hover:text-acc whitespace-nowrap">{f.serie} {f.numar}</Link>
      {f.saga_status !== "confirmata" && <div className="text-[11px] text-mut">{ETICHETE_STARE[f.saga_status]}</div>}
      {SE_TIPARESTE.includes(f.saga_status) && <div><TiparesteFactura facturaId={f.id} /></div>}
      {SE_REIA.includes(f.saga_status) && <div>{buton("Reia factura")}</div>}
    </>);
    if (r.factura_serie || (r.factura_status ?? "de_emis") !== "de_emis")
      return <span className="text-xs">{r.factura_serie ?? ""}{r.factura_status === "stornata" ? " (stornată)" : ""}</span>;
    if (r.status === "anulata") return <span className="text-mut">—</span>;
    return poateFactura ? buton("Emite factura") : <span className="text-mut text-xs">de emis</span>;
  }

  async function eticheta(r: Rand) {
    const w = window.open("", "_blank");
    setMsg(null);
    const e = await arataEticheta(w, r.id, r.awb!);
    if (e) setMsg({ text: e, bun: false });
  }

  if (!randuri.length && !msg) return null;
  return (
    <div className="card overflow-x-auto">
      <b className="block px-4 pt-3 font-disp font-semibold text-[13px]">Ultimele comenzi rapide</b>
      {msg && <p role="status" className={`px-4 pt-2 text-[13px] ${msg.bun ? "text-ok" : "text-red-600"}`}>{msg.text}
        {msg.facturaId && <> <Link href={`/admin/facturi/${msg.facturaId}`} className="underline">Deschide factura</Link> · <TiparesteFactura facturaId={msg.facturaId} className="underline" /></>}</p>}
      <table className="tabel-carduri w-full text-sm mt-2">
        <thead><tr className="text-left text-mut text-xs border-b border-line">
          <th className="px-4 py-2">Comandă</th><th className="px-4 py-2">Client</th><th className="px-4 py-2">Sursa</th>
          <th className="px-4 py-2">Total</th><th className="px-4 py-2">Factură</th><th className="px-4 py-2">AWB</th><th className="px-4 py-2"></th></tr></thead>
        <tbody className="divide-y divide-line">
          {randuri.map((r) => (
            <tr key={r.id}>
              <td data-eticheta="Comandă" className="px-4 py-2"><Link href={`/admin/comenzi/${r.id}`} className="font-disp font-semibold hover:text-acc">{r.numar}</Link>
                <div className="text-[11px] text-mut">{new Date(r.created_at).toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div></td>
              <td data-eticheta="Client" className="px-4 py-2">{r.nume}<div className="text-[11px] text-mut">{r.oras}</div></td>
              <td data-eticheta="Sursa" className="px-4 py-2">{numeSursa(r.sursa)}</td>
              <td data-eticheta="Total" className="px-4 py-2 whitespace-nowrap">{lei(Number(r.total))}</td>
              <td data-eticheta="Factură" className="px-4 py-2">{celulaFactura(r)}</td>
              <td data-eticheta="AWB" className="px-4 py-2">{r.awb ? <b className="text-ok">{r.awb}</b>
                : <span className="text-mut text-xs">{r.status === "anulata" ? "comandă anulată" : "negenerat"}</span>}</td>
              <td className="px-4 py-2">
                <div className="flex flex-wrap gap-x-3 gap-y-1 items-center">
                  {r.awb ? (<>
                    <button type="button" onClick={() => eticheta(r)} className="text-[12px] text-acc font-semibold">Eticheta</button>
                    {/* Un colet livrat nu se mai șterge de aici. */}
                    {r.status !== "livrata" && <StergeAwb comandaId={r.id} awb={r.awb}
                      laRezultat={(m, sters) => { setMsg(m); if (sters) setRecitiri((n) => n + 1); }} />}
                  </>) : r.status !== "anulata" && (
                    <Link href={`/admin/comenzi/${r.id}`} className="text-[12px] text-acc font-semibold">Fă AWB-ul →</Link>)}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
