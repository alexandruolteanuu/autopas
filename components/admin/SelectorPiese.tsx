"use client";
// SELECTORUL DE PIESE din admin — căutare printre piesele CU STOC + lista aleasă
// (cantitate plafonată la stoc, preț pe bucată editabil). Îl folosesc Expedierea
// rapidă și comenzile „de completat” (AWB-uri făcute în afara site-ului).
// Decizia finală (stocul, totalul) e tot a bazei: `creeaza_comanda_rapida` /
// `completeaza_comanda_selfawb`.
import { forwardRef, useEffect, useState } from "react";
import { sbBrowser } from "@/lib/supabase";
import { tipareCautare } from "@/lib/format";

type Piesa = { id: number; nume: string; pret_lei: number; stoc: number; cod_intern: string | null; oem: string | null };
export type RandPiesa = { id: number; nume: string; stoc: number; pret: string; cantitate: number };

const camp = "w-full mt-0.5 rounded-lg border-2 border-line px-2.5 py-1.5 text-sm text-ink outline-none focus:border-acc";
const bani = (x: number) => `${(Math.round(x * 100) / 100).toFixed(2).replace(".", ",")} lei`;
export const numar = (v: string) => Number(String(v).replace(",", ".").trim() || NaN);
export const totalRanduri = (rs: RandPiesa[]) => rs.reduce((s, r) => s + (numar(r.pret) || 0) * r.cantitate, 0);

type Props = { randuri: RandPiesa[]; onChange: (r: RandPiesa[]) => void };

const SelectorPiese = forwardRef<HTMLInputElement, Props>(function SelectorPiese({ randuri, onChange }, ref) {
  const [cauta, setCauta] = useState("");
  const [gasite, setGasite] = useState<Piesa[]>([]);
  const [activ, setActiv] = useState(0);

  useEffect(() => {
    const q = cauta.trim();
    if (q.length < 2) { setGasite([]); return; }
    const sb = sbBrowser(); if (!sb) return;
    let anulat = false;
    const t = setTimeout(async () => {
      let query = sb.from("products").select("id,nume,pret_lei,stoc,cod_intern,oem").gt("stoc", 0);
      // Un număr scurt = id-ul piesei (cum apare în admin și în linkul de pe site).
      if (/^\d{1,9}$/.test(q)) query = query.or(`id.eq.${q},cautare.ilike.%${q}%`);
      else for (const tipar of tipareCautare(q)) query = query.filter("cautare", "imatch", tipar);
      const { data } = await query.order("id", { ascending: false }).limit(12);
      if (!anulat) { setGasite((data ?? []) as Piesa[]); setActiv(0); }
    }, 250);
    return () => { anulat = true; clearTimeout(t); };
  }, [cauta]);

  function adauga(p: Piesa) {
    onChange(randuri.some((r) => r.id === p.id)
      ? randuri.map((r) => r.id === p.id ? { ...r, cantitate: Math.min(r.cantitate + 1, p.stoc) } : r)
      : [...randuri, { id: p.id, nume: p.nume, stoc: p.stoc, pret: String(p.pret_lei), cantitate: 1 }]);
    setCauta(""); setGasite([]);
  }
  const schimba = (id: number, p: Partial<RandPiesa>) => onChange(randuri.map((r) => r.id === id ? { ...r, ...p } : r));

  return (<>
    <label className="block text-[11px] text-mut relative">Caută piesa (denumire, cod, marcă / model, id)
      <input ref={ref} value={cauta} className={camp} placeholder="ex. far stanga golf 5"
        role="combobox" aria-expanded={gasite.length > 0} aria-autocomplete="list"
        onChange={(e) => setCauta(e.target.value)}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActiv((a) => Math.min(a + 1, gasite.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActiv((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && gasite[activ]) { e.preventDefault(); adauga(gasite[activ]); }
          else if (e.key === "Escape") setGasite([]);
        }} />
      {gasite.length > 0 && (
        <div role="listbox" className="absolute z-30 left-0 right-0 mt-1 max-h-72 overflow-y-auto rounded-lg border-2 border-line bg-white shadow-card text-sm text-ink">
          {gasite.map((p, i) => (
            <button type="button" key={p.id} role="option" aria-selected={i === activ}
              onMouseDown={(e) => { e.preventDefault(); adauga(p); }}
              className={`flex w-full text-left px-3 py-2 gap-2 ${i === activ ? "bg-paper" : ""}`}>
              <span className="flex-1">{p.nume}<span className="block text-[11px] text-mut">#{p.id}{p.cod_intern ? ` · ${p.cod_intern}` : ""}{p.oem ? ` · OEM ${p.oem}` : ""} · stoc {p.stoc}</span></span>
              <b className="whitespace-nowrap">{bani(Number(p.pret_lei))}</b>
            </button>
          ))}
        </div>
      )}
      {cauta.trim().length >= 2 && gasite.length === 0 && (
        <span className="block text-[11px] text-mut mt-0.5">Nicio piesă cu stoc nu se potrivește.</span>
      )}
    </label>

    {randuri.length > 0 && (
      <table className="w-full text-sm">
        <thead><tr className="text-[11px] text-mut text-left"><th className="font-normal">Piesa</th><th className="font-normal w-20">Buc.</th><th className="font-normal w-28">Preț/buc (lei)</th><th className="w-6" /></tr></thead>
        <tbody>
          {randuri.map((r) => (
            <tr key={r.id} className="border-t border-line">
              <td className="py-1.5 pr-2">{r.nume}<span className="block text-[11px] text-mut">#{r.id}</span></td>
              <td><input type="number" min={1} max={r.stoc} value={r.cantitate} className={camp}
                onChange={(e) => schimba(r.id, { cantitate: Math.max(1, Math.min(r.stoc, Math.round(Number(e.target.value)) || 1)) })} /></td>
              <td><input inputMode="decimal" value={r.pret} className={camp} onChange={(e) => schimba(r.id, { pret: e.target.value })} /></td>
              <td className="text-right"><button type="button" aria-label="Scoate piesa" className="text-mut hover:text-red-600 px-1"
                onClick={() => onChange(randuri.filter((x) => x.id !== r.id))}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
  </>);
});

export default SelectorPiese;
