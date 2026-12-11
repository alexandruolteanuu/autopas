"use client";
// ============================================================
// NIR → SAGA: JURNALUL DE SINCRONIZARE (docs/nir-saga.md)
//
// Sus: NIR-urile care cer atenție (eroare SAGA, cu „Retrimite”) și cele din coadă.
// Jos: ultimele încercări de trimitere (`nir_incercari`, migrarea 62), cu răspunsul SAGA.
// Apelurile propriu-zise (cheia, rotirea) sunt și în jurnalul comun SAGA (`saga_trimiteri`).
// ============================================================
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { sbBrowser } from "@/lib/supabase";
import { EtichetaStareNir, type StareNir } from "@/components/admin/NirStare";

type Nir = { id: number; numar: number | null; furnizor_nume: string; status: StareNir; saga_eroare: string | null;
  saga_reincearca_la: string | null; saga_reincercari: number; saga_trimis_la: string | null };
type Incercare = { id: number; nir_id: number; numar: number | null; trimisa_la: string; stare: string;
  http_status: number | null; raspuns: string | null; eroare: string | null };
const ETICHETE: Record<string, string> = { in_curs: "în curs / fără rezultat", raspuns: "răspuns primit", fara_raspuns: "fără răspuns", netrimisa: "netrimisă" };

export default function JurnalNir() {
  const [deUrmarit, setDeUrmarit] = useState<Nir[]>([]);
  const [incercari, setIncercari] = useState<Incercare[] | null>([]);
  const [msg, setMsg] = useState<{ bun: boolean; text: string } | null>(null);
  const [lucru, setLucru] = useState<number | null>(null);

  const citeste = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    const { data: n } = await sb.from("nir").select("id,numar,furnizor_nume,status,saga_eroare,saga_reincearca_la,saga_reincercari,saga_trimis_la")
      .or("status.eq.eroare_saga,saga_reincearca_la.not.is.null").neq("status", "anulat").order("id", { ascending: false }).limit(200);
    setDeUrmarit(((n ?? []) as Nir[]).filter((x) => x.status === "eroare_saga" || x.status === "validat"));
    const { data: i, error } = await sb.from("nir_incercari").select("id,nir_id,numar,trimisa_la,stare,http_status,raspuns,eroare")
      .order("id", { ascending: false }).limit(100);
    setIncercari(error ? null : ((i ?? []) as Incercare[]));
  }, []);
  useEffect(() => { citeste(); const t = setInterval(citeste, 20_000); return () => clearInterval(t); }, [citeste]);

  async function retrimite(x: Nir) {
    if (!confirm(`Retrimiteți NIR-ul nr. ${x.numar} în SAGA? Verificați întâi în SAGA că nu e deja acolo.`)) return;
    setLucru(x.id); setMsg(null);
    try {
      const sb = sbBrowser();
      const token = sb ? (await sb.auth.getSession()).data.session?.access_token : null;
      const r = await fetch("/api/saga", { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify({ actiune: "nir-trimite", nir_id: x.id }) });
      const j = await r.json().catch(() => ({ ok: false, eroare: `Răspuns neașteptat (HTTP ${r.status}).` }));
      if (!j.ok) setMsg({ bun: false, text: `NIR ${x.numar}: ${j.eroare}` });
      else setMsg({ bun: j.stare !== "eroare_saga", text: j.stare === "trimis_saga" ? `NIR ${x.numar} a ajuns în SAGA.`
        : j.stare === "validat" ? `NIR ${x.numar}: SAGA n-a răspuns încă; se reîncearcă singur.` : `NIR ${x.numar}: ${j.mesaj ?? j.stare}` });
    } catch (e) { setMsg({ bun: false, text: (e as Error).message }); }
    setLucru(null);
    citeste();
  }

  return (
    <div className="space-y-4">
      <div>
        <Link href="/admin/nir" className="text-sm text-mut hover:text-acc">← NIR-uri</Link>
        <h1 className="font-disp font-bold text-2xl mt-1">Jurnal NIR → SAGA</h1>
        <p className="text-sm text-mut mt-1">Ce a plecat spre SAGA, ce așteaptă și ce a dat eroare. Se reîmprospătează singur.</p>
      </div>
      {msg && <div role="status" className={`card p-3 text-sm border-2 ${msg.bun ? "border-ok/30 bg-ok/10 text-ok" : "border-red-300 bg-red-50 text-red-800"}`}>{msg.text}</div>}

      <div className="card p-4 text-sm">
        <b className="font-disp font-semibold text-[13px]">De urmărit</b>
        {deUrmarit.length === 0 ? <p className="text-mut mt-2">Nimic în coadă și nicio eroare.</p> : (
          <ul className="mt-2 divide-y divide-line">
            {deUrmarit.map((x) => (
              <li key={x.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link href={`/admin/nir/${x.id}`} className="font-semibold hover:text-acc">NIR {x.numar}</Link>
                <span className="text-mut">{x.furnizor_nume}</span>
                <EtichetaStareNir stare={x.status} titlu={x.saga_eroare} />
                {x.status === "validat" && x.saga_reincearca_la && <span className="text-xs text-mut">în coadă · următoarea încercare {new Date(x.saga_reincearca_la).toLocaleTimeString("ro-RO")}</span>}
                {x.status === "eroare_saga" && (
                  <>
                    <span className="basis-full text-xs text-red-800">{x.saga_eroare}</span>
                    <button onClick={() => retrimite(x)} disabled={lucru !== null} className="btn-acc !py-1.5 !px-3 text-xs disabled:opacity-50">
                      {lucru === x.id ? "Se trimite…" : "Retrimite"}</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card p-4 text-sm">
        <b className="font-disp font-semibold text-[13px]">Ultimele încercări</b>
        {incercari === null ? <p className="text-mut mt-2">Jurnalul apare după migrarea 62 (supabase/nir-saga.sql).</p>
          : incercari.length === 0 ? <p className="text-mut mt-2">Nicio încercare de trimitere încă.</p> : (
          <div className="overflow-x-auto mt-2">
            <table className="tabel-carduri w-full text-sm">
              <thead><tr className="text-left text-mut text-xs border-b border-line">
                <th className="px-2 py-2">Când</th><th className="px-2 py-2">NIR</th><th className="px-2 py-2">Rezultat</th><th className="px-2 py-2">Răspuns SAGA</th></tr></thead>
              <tbody className="divide-y divide-line">
                {incercari.map((i) => (
                  <tr key={i.id}>
                    <td data-eticheta="Când" className="px-2 py-1.5 whitespace-nowrap text-mut">{new Date(i.trimisa_la).toLocaleString("ro-RO")}</td>
                    <td data-eticheta="NIR" className="px-2 py-1.5"><Link href={`/admin/nir/${i.nir_id}`} className="font-semibold hover:text-acc">NIR {i.numar}</Link></td>
                    <td data-eticheta="Rezultat" className="px-2 py-1.5 whitespace-nowrap">{ETICHETE[i.stare] ?? i.stare}{i.http_status ? ` · HTTP ${i.http_status}` : ""}</td>
                    <td data-eticheta="Răspuns" className="px-2 py-1.5"><span className="block max-w-xl whitespace-pre-wrap break-words text-xs text-mut">{(i.eroare ?? i.raspuns ?? "").slice(0, 600)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
