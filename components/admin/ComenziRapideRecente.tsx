"use client";
// ULTIMELE COMENZI RAPIDE — sub formular: eticheta din nou, ștergerea AWB-ului greșit,
// sau AWB pentru o comandă salvată fără el.
import { useEffect, useState } from "react";
import Link from "next/link";
import { sbBrowser } from "@/lib/supabase";
import { lei } from "@/lib/format";
import { SURSE_RAPIDE, numeSursa } from "@/lib/surse";
import { arataEticheta } from "./awbBrowser";
import StergeAwb from "./StergeAwb";

type Rand = { id: number; numar: string; nume: string; oras: string; total: number; status: string; sursa: string; awb: string | null; created_at: string };

/** `versiune` se schimbă după fiecare comandă nouă: lista se recitește. */
export default function ComenziRapideRecente({ versiune }: { versiune: number }) {
  const [randuri, setRanduri] = useState<Rand[]>([]);
  const [msg, setMsg] = useState<{ text: string; bun: boolean } | null>(null);
  const [sterse, setSterse] = useState(0);

  useEffect(() => {
    const sb = sbBrowser(); if (!sb) return;
    let anulat = false;
    sb.from("orders").select("id,numar,nume,oras,total,status,sursa,awb,created_at")
      .in("sursa", SURSE_RAPIDE.map((s) => s.id)).is("sters_la", null)
      .order("id", { ascending: false }).limit(10)
      .then(({ data, error }) => {
        if (anulat) return;
        if (error) setMsg({ text: `Ultimele comenzi nu s-au putut citi: ${error.message}`, bun: false });
        else setRanduri((data ?? []) as Rand[]);
      });
    return () => { anulat = true; };
  }, [versiune, sterse]);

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
      {msg && <p role="status" className={`px-4 pt-2 text-[13px] ${msg.bun ? "text-ok" : "text-red-600"}`}>{msg.text}</p>}
      <table className="tabel-carduri w-full text-sm mt-2">
        <thead><tr className="text-left text-mut text-xs border-b border-line">
          <th className="px-4 py-2">Comandă</th><th className="px-4 py-2">Client</th><th className="px-4 py-2">Sursa</th>
          <th className="px-4 py-2">Total</th><th className="px-4 py-2">AWB</th><th className="px-4 py-2"></th></tr></thead>
        <tbody className="divide-y divide-line">
          {randuri.map((r) => (
            <tr key={r.id}>
              <td data-eticheta="Comandă" className="px-4 py-2"><Link href={`/admin/comenzi/${r.id}`} className="font-disp font-semibold hover:text-acc">{r.numar}</Link>
                <div className="text-[11px] text-mut">{new Date(r.created_at).toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div></td>
              <td data-eticheta="Client" className="px-4 py-2">{r.nume}<div className="text-[11px] text-mut">{r.oras}</div></td>
              <td data-eticheta="Sursa" className="px-4 py-2">{numeSursa(r.sursa)}</td>
              <td data-eticheta="Total" className="px-4 py-2 whitespace-nowrap">{lei(Number(r.total))}</td>
              <td data-eticheta="AWB" className="px-4 py-2">{r.awb ? <b className="text-ok">{r.awb}</b>
                : <span className="text-mut text-xs">{r.status === "anulata" ? "comandă anulată" : "negenerat"}</span>}</td>
              <td className="px-4 py-2">
                <div className="flex flex-wrap gap-x-3 gap-y-1 items-center">
                  {r.awb ? (<>
                    <button type="button" onClick={() => eticheta(r)} className="text-[12px] text-acc font-semibold">Eticheta</button>
                    {/* Un colet livrat nu se mai șterge de aici. */}
                    {r.status !== "livrata" && <StergeAwb comandaId={r.id} awb={r.awb}
                      laRezultat={(m, sters) => { setMsg(m); if (sters) setSterse((n) => n + 1); }} />}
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
