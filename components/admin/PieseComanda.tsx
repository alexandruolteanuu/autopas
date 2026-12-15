"use client";
// Piesele unei comenzi, cu poză și denumire — aceleași în Comenzi și în Livrări (AWB).
// După ele se caută piesa în depozit la ambalare, deci nicio listă nu are voie să le ascundă.
import Link from "next/link";
import { sbBrowser, citesteDupaIduri } from "@/lib/supabase";
import ProductPhoto from "@/components/ProductPhoto";

// O linie de comandă, cu poza piesei adusă din `products`. `order_items` ține
// numele și prețul de la momentul comenzii (ca să nu se schimbe retroactiv), dar
// nu și poza — de aceea o cerem prin legătura `product_id`.
export type LiniePiesa = {
  order_id: number; product_id: number | null; nume: string; cantitate: number;
  products: { poze: string[] | null; art: string; slug: string; oem: string | null; cod_intern: string | null } | null;
};

/** Piesele comenzilor date, grupate pe comandă. `citesteDupaIduri` sparge în loturi de 200. */
export async function citestePiesele(ids: number[]): Promise<Record<number, LiniePiesa[]>> {
  const sb = sbBrowser(); const pe: Record<number, LiniePiesa[]> = {};
  if (!sb || !ids.length) return pe;
  for (const id of ids) pe[id] = [];
  // `any` fiindcă supabase-js tipează orice legătură încorporată ca VECTOR;
  // `product_id` e o cheie străină simplă, deci vine un singur obiect.
  const linii = await citesteDupaIduri<any>(ids,
    (lot) => sb.from("order_items")
      .select("order_id,product_id,nume,cantitate,products(poze,art,slug,oem,cod_intern)", { count: "exact" })
      .in("order_id", lot).order("id"),
    { eticheta: "piesele comenzilor" });
  (linii as LiniePiesa[]).forEach((l) => { (pe[l.order_id] ??= []).push(l); });
  return pe;
}

/** `max` = câte piese se văd înainte de „+ încă N”; fără el se văd toate. */
export default function PieseComanda({ linii, orderId, max = Infinity, cuCod = false }:
  { linii?: LiniePiesa[]; orderId: number; max?: number; cuCod?: boolean }) {
  // `undefined` = încă nu au sosit; `[]` = comandă fără linii.
  if (!linii) return <span className="text-mut text-xs">…</span>;
  if (!linii.length) return <span className="text-mut text-xs">—</span>;
  const ramase = linii.length - max;
  return (
    <div className="space-y-1">
      {linii.slice(0, max).map((l, k) => {
        const cod = cuCod ? [l.products?.cod_intern, l.products?.oem && `OEM ${l.products.oem}`].filter(Boolean).join(" · ") : "";
        const continut = (
          <>
            <ProductPhoto poze={l.products?.poze} art={l.products?.art ?? "engine"} alt=""
              className="w-10 h-10 rounded-lg shrink-0 border border-line" />
            <span className="min-w-0 text-xs leading-tight">
              <span className="line-clamp-2">{l.nume}
                {l.cantitate > 1 && <b className="text-mut"> × {l.cantitate}</b>}</span>
              {cod && <span className="block text-[11px] text-mut">{cod}</span>}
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
        <Link href={`/admin/comenzi/${orderId}`} className="block text-[11px] text-mut font-semibold hover:text-acc">
          + încă {ramase} {ramase === 1 ? "piesă" : "piese"}
        </Link>
      )}
    </div>
  );
}
