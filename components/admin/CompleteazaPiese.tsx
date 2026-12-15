"use client";
// COMANDĂ „DE COMPLETAT” — AWB făcut în afara site-ului (selfAWB), găsit în borderoul FAN
// (migrarea 65). Operatorul adaugă piesele care au plecat în colet; baza verifică stocul,
// scade stocul, pune totalul = piesele și trece comanda la „confirmată” (apoi facturare).
import { useMemo, useState } from "react";
import { sbBrowser } from "@/lib/supabase";
import type { OrderFull } from "@/lib/types";
import SelectorPiese, { totalRanduri, type RandPiesa } from "@/components/admin/SelectorPiese";

const bani = (x: number) => `${(Math.round(x * 100) / 100).toFixed(2).replace(".", ",")} lei`;

export default function CompleteazaPiese({ o, laSchimbare }: { o: OrderFull; laSchimbare: () => void }) {
  const [randuri, setRanduri] = useState<RandPiesa[]>([]);
  const [lucru, setLucru] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const total = useMemo(() => totalRanduri(randuri), [randuri]);
  const ramburs = Number((o.awb_date as { ramburs?: number } | null)?.ramburs ?? NaN);
  const diferenta = Number.isFinite(ramburs) && randuri.length > 0 && Math.abs(ramburs - total) > 0.009;

  async function salveaza() {
    if (!randuri.length) { setMsg("Adaugă cel puțin o piesă."); return; }
    if (diferenta && !confirm(`Piesele fac ${bani(total)}, dar rambursul de pe AWB e ${bani(ramburs)}. Salvezi așa?`)) return;
    const sb = sbBrowser(); if (!sb) return;
    setLucru(true); setMsg(null);
    const { data, error } = await sb.rpc("completeaza_comanda_selfawb", {
      p_order_id: o.id, p_items: randuri.map((r) => ({ id: r.id, pret: r.pret, cantitate: r.cantitate })),
    });
    setLucru(false);
    const r = data as { ok?: boolean; mesaj?: string } | null;
    if (error || !r?.ok) { setMsg(error?.message ?? r?.mesaj ?? "Nu s-a putut salva."); return; }
    laSchimbare();
  }

  return (
    <div className="card p-4 space-y-3 border-2 border-amber-400">
      <div>
        <b className="font-disp font-semibold text-[13px]">AWB făcut în afara site-ului — completează piesele</b>
        <p className="text-xs text-mut mt-1">
          AWB {o.awb} a apărut în borderoul FAN fără comandă{Number.isFinite(ramburs) ? `, cu ramburs ${bani(ramburs)}` : ""}.
          Adaugă piesele din colet: stocul scade, iar comanda trece la „Confirmată” și poate fi facturată.
        </p>
      </div>
      <SelectorPiese randuri={randuri} onChange={setRanduri} />
      {randuri.length > 0 && (
        <p className={`text-sm ${diferenta ? "text-amber-700 font-semibold" : "text-mut"}`}>
          Piese: {bani(total)}{Number.isFinite(ramburs) ? ` · ramburs pe AWB: ${bani(ramburs)}` : ""}{diferenta ? " — diferă!" : ""}
        </p>
      )}
      {msg && <p className="text-sm text-red-600">{msg}</p>}
      <button type="button" onClick={salveaza} disabled={lucru || !randuri.length} className="btn-acc !py-2 !px-4 text-sm disabled:opacity-40">
        {lucru ? "Se salvează…" : "Salvează piesele"}</button>
    </div>
  );
}
