"use client";
// COMENZI — coada de lucru: filtre pe status cu numărători live, căutare, export Saga.
import { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { sbBrowser, citesteTot, citesteDupaIduri } from "@/lib/supabase";
import { lei } from "@/lib/format";
import ProductPhoto from "@/components/ProductPhoto";
import type { OrderFull } from "@/lib/types";

const FILTRE = [
  { id: "", t: "Toate" }, { id: "noua", t: "Noi" }, { id: "confirmata", t: "Confirmate" },
  { id: "expediata", t: "Expediate" }, { id: "livrata", t: "Livrate" }, { id: "anulata", t: "Anulate" },
];
// O linie de comandă, cu poza piesei adusă din `products`. `order_items` ține
// numele și prețul de la momentul comenzii (ca să nu se schimbe retroactiv), dar
// nu și poza — de aceea o cerem prin legătura `product_id`.
type Linie = {
  order_id: number; product_id: number | null; nume: string; cantitate: number;
  products: { poze: string[] | null; art: string; slug: string } | null;
};
// Câte piese se văd pe rând înainte de „+N". Peste atât, rândul ar deveni mai
// înalt decât restul tabelului și lista și-ar pierde rostul de coadă de lucru.
const MAX_PIESE = 3;

const STATUS: Record<string, string> = { de_completat: "bg-amber-100 text-amber-800", noua: "bg-acc/10 text-acc", confirmata: "bg-blue-100 text-blue-700", expediata: "bg-purple-100 text-purple-700", livrata: "bg-ok/10 text-ok", anulata: "bg-red-100 text-red-600" };

function ComenziInner() {
  const sp = useSearchParams();
  const [filtru, setFiltru] = useState(sp.get("f") ?? "");
  const [q, setQ] = useState("");
  const [orders, setOrders] = useState<OrderFull[]>([]);
  const [piese, setPiese] = useState<Record<number, Linie[]>>({});
  const [contor, setContor] = useState<Record<string, number>>({});
  const [gata, setGata] = useState(false);

  const incarca = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    // `sters_la is null`: comenzile cu factură șterse din admin (migrarea 55) nu mai apar.
    let query = sb.from("orders").select("*").is("sters_la", null).order("created_at", { ascending: false }).limit(200);
    if (filtru) query = query.eq("status", filtru);
    if (q.trim()) query = query.or(`numar.ilike.%${q}%,nume.ilike.%${q}%,telefon.ilike.%${q}%,email.ilike.%${q}%`);
    const { data } = await query;
    const lista = (data ?? []) as OrderFull[];
    setOrders(lista); setGata(true);

    // Piesele din fiecare comandă, ca operatorul să vadă ce s-a comandat fără să
    // deschidă comanda. Se cer DUPĂ ce lista e afișată: tabelul apare imediat, iar
    // pozele se umplu când sosesc. `citesteDupaIduri` sparge în loturi de 200 —
    // `.in("order_id", …)` cu 200 de id-uri încape în URL, cu câteva mii nu.
    setPiese({});
    if (lista.length) {
      // `any` fiindcă supabase-js tipează orice legătură încorporată ca VECTOR;
      // `product_id` e o cheie străină simplă, deci vine un singur obiect. Aceeași
      // turnare ca în pagina de detaliu a comenzii.
      const linii = await citesteDupaIduri<any>(lista.map((o) => o.id),
        (lot) => sb.from("order_items")
          .select("order_id,product_id,nume,cantitate,products(poze,art,slug)", { count: "exact" })
          .in("order_id", lot).order("id"),
        { eticheta: "piesele comenzilor" });
      const pe: Record<number, Linie[]> = {};
      (linii as Linie[]).forEach((l) => { (pe[l.order_id] ??= []).push(l); });
      setPiese(pe);
    }
    // PAGINAT: contoarele taburilor numărau TOATE comenzile, dar primeau cel mult
    // 1.000. Lista de deasupra rămâne la 200 — e o listă de lucru, nu un raport —
    // însă contorul trebuie să spună adevărul.
    const toate = await citesteTot<{ status: string }>(
      () => sb.from("orders").select("status", { count: "exact" }).is("sters_la", null).order("id"),
      { eticheta: "comenzile" });
    const c: Record<string, number> = { "": toate.length };
    toate.forEach((o) => { c[o.status] = (c[o.status] ?? 0) + 1; });
    setContor(c);
  }, [filtru, q]);
  useEffect(() => { const t = setTimeout(incarca, q ? 300 : 0); return () => clearTimeout(t); }, [incarca, q]);

  // Export Saga — CSV cu prețuri defalcate bază + TVA, gata de importat de contabil
  async function exportSaga() {
    const sb = sbBrowser()!;
    const de = orders.filter((o) => o.status !== "anulata");
    const items = await citesteDupaIduri<any>(de.map((o) => o.id),
      (lot) => sb.from("order_items").select("*", { count: "exact" }).in("order_id", lot).order("id"),
      { eticheta: "liniile comenzilor" });
    const rows = [["Numar comanda","Data","Client","CUI","Adresa","Oras","Judet","Email","Telefon","Produs","Cant","Pret cu TVA","Baza (fara TVA)","TVA 19%","Curier","Cost livrare","Plata","Serie factura"]];
    for (const o of de) for (const i of items.filter((x: any) => x.order_id === o.id)) {
      const brut = Number(i.pret) * i.cantitate, baza = brut / 1.19;
      rows.push([o.numar, new Date(o.created_at).toLocaleDateString("ro-RO"), o.firma ?? o.nume, o.cui ?? "-", o.adresa, o.oras, o.judet, o.email, o.telefon, i.nume, String(i.cantitate), brut.toFixed(2), baza.toFixed(2), (brut - baza).toFixed(2), o.curier,
        // Transportul doar dacă l-am încasat noi (inclus în total, comenzile vechi);
        // din 15 septembrie 2026 îl încasează FAN direct de la client.
        (Number(o.total) > Number(o.subtotal) - Number(o.discount_valoare || 0) + 0.009 ? Number(o.livrare) : 0).toFixed(2),
        o.plata, o.factura_serie ?? ""]);
    }
    const csv = "\uFEFF" + rows.map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `autopas-saga-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div><div className="dim">Administrare</div><h1 className="font-disp font-bold text-2xl mt-1">Comenzi</h1></div>
        <button onClick={exportSaga} className="rounded-xl bg-ok/10 text-ok border-2 border-ok/30 px-4 py-2 text-sm font-semibold hover:bg-ok/20">Export Saga (CSV)</button>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTRE.map((f) => (
          <button key={f.id} onClick={() => setFiltru(f.id)}
            className={`px-3.5 py-1.5 rounded-full text-sm font-semibold border-2 ${filtru === f.id ? "border-acc bg-acc/5 text-acc" : "border-line hover:border-acc/40"}`}>
            {f.t} <span className="text-mut">({contor[f.id] ?? 0})</span></button>
        ))}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Caută nr. / client / telefon…"
          className="ml-auto rounded-xl border-2 border-line px-3.5 py-1.5 text-sm outline-none focus:border-acc min-w-[220px]" />
      </div>

      <div className="card overflow-x-auto">
        <table className="tabel-carduri w-full text-sm md:min-w-[980px]">
          <thead><tr className="text-left text-mut text-xs border-b border-line">
            <th className="px-4 py-3">Comandă</th><th className="px-4 py-3">Client</th><th className="px-4 py-3">Piese</th><th className="px-4 py-3">Plată</th>
            <th className="px-4 py-3">Total</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Factură</th>
            <th className="px-4 py-3">AWB</th><th className="px-4 py-3"></th></tr></thead>
          <tbody className="divide-y divide-line">
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-paper">
                <td data-eticheta="Comandă" className="px-4 py-3"><b className="font-disp">{o.numar}</b>
                  <div className="text-[11px] text-mut">{new Date(o.created_at).toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div></td>
                <td data-eticheta="Client" className="px-4 py-3">{o.firma ?? o.nume}<div className="text-[11px] text-mut">{o.oras} · {o.telefon}</div>
                  {/* Semn că clientul a lăsat observații (ex. partea stângă/dreaptă) — se citesc în detaliu. */}
                  {o.observatii && <div className="text-[11px] font-semibold text-amber-700">✎ are observații</div>}</td>
                <td data-eticheta="Piese" className="celula-bloc px-4 py-3 md:min-w-[240px] md:max-w-[320px]">
                  {(() => {
                    const linii = piese[o.id];
                    // `undefined` = încă nu au sosit; `[]` = comandă fără linii (nu
                    // se întâmplă azi, dar un „—" e mai onest decât un loc gol).
                    if (!linii) return <span className="text-mut text-xs">…</span>;
                    if (!linii.length) return <span className="text-mut text-xs">—</span>;
                    const ramase = linii.length - MAX_PIESE;
                    return (
                      <div className="space-y-1">
                        {linii.slice(0, MAX_PIESE).map((l, k) => {
                          const continut = (
                            <>
                              <ProductPhoto poze={l.products?.poze} art={l.products?.art ?? "engine"} alt=""
                                className="w-10 h-10 rounded-lg shrink-0 border border-line" />
                              <span className="min-w-0 text-xs leading-tight line-clamp-2">
                                {l.nume}
                                {l.cantitate > 1 && <b className="text-mut"> × {l.cantitate}</b>}
                              </span>
                            </>
                          );
                          // Rândul întreg e ținta de atins, nu doar denumirea: 44px
                          // înălțime, cât cere o atingere pe telefon.
                          return l.products?.slug
                            ? <a key={k} href={`/piese/${l.products.slug}`} target="_blank" rel="noopener"
                                className="flex items-center gap-2 min-h-[44px] hover:text-acc">{continut}</a>
                            : <div key={k} className="flex items-center gap-2 min-h-[44px]">{continut}</div>;
                        })}
                        {ramase > 0 && (
                          <Link href={`/admin/comenzi/${o.id}`} className="block text-[11px] text-mut font-semibold hover:text-acc">
                            + încă {ramase} {ramase === 1 ? "piesă" : "piese"}
                          </Link>
                        )}
                      </div>
                    );
                  })()}
                </td>
                <td data-eticheta="Plată" className="px-4 py-3">{o.plata}</td>
                <td data-eticheta="Total" className="px-4 py-3 font-disp font-semibold">{lei(Number(o.total))}
                  {/* fără cost de livrare, totalul afișat e incomplet — semnalăm explicit */}
                  {!o.livrare_stabilit_la && o.status !== "anulata" &&
                    <div className="text-[10px] text-yellow-700 font-sans font-bold">+ transport necalculat</div>}</td>
                <td data-eticheta="Status" className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${STATUS[o.status] ?? "bg-paper"}`}>{o.status}</span></td>
                <td data-eticheta="Factură" className="px-4 py-3 text-xs">{o.factura_serie ? <span className="text-ok font-semibold">{o.factura_serie}</span> : <span className="text-mut">de emis</span>}</td>
                <td data-eticheta="AWB" className="px-4 py-3 text-xs">{o.awb ? <span className="text-ok font-semibold">{o.awb}</span> : <span className="text-mut">—</span>}</td>
                <td className="px-4 py-3"><Link href={`/admin/comenzi/${o.id}`} className="text-acc font-semibold whitespace-nowrap">Deschide →</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
        {gata && orders.length === 0 && (
          <div className="p-10 text-center">
            <b className="font-disp font-bold text-lg block">Nicio comandă pentru acest filtru</b>
            <p className="text-mut mt-2 text-sm">Schimbă filtrul de status sau așteaptă prima comandă — apare aici imediat ce clientul o plasează.</p>
            <Link href="/admin/comenzi" className="btn-sec mt-5">Vezi toate comenzile</Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Comenzi() {
  return <Suspense fallback={<div className="text-mut">Se încarcă…</div>}><ComenziInner /></Suspense>;
}
