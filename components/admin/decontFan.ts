// DECONTĂRI FAN — citirea din browser (prin RLS: doar admin + contabil) și exportul pentru contabilă.
// Suma așteptată a comenzii vine din bază (`ramburs_asteptat`, câmp calculat), nu se recalculează aici.
import { sbBrowser, citesteTot } from "@/lib/supabase";
import { xlsx, type Foaie } from "@/lib/xlsx-simplu";

export type Decont = {
  id: number; data_virament: string; total: number; nr_colete: number; sursa: "fisier" | "api"; nume_fisier: string | null;
  creat_la: string; suma_linii: number; potrivite: number; diferente: number; neasociate: number; ignorate: number;
};
export type LinieDecont = {
  id: number; decont_id: number; awb: string; suma: number; destinatar: string | null; localitate: string | null;
  data_awb: string | null; continut: string | null; centru_cost: string | null; comanda_id: number | null;
  stare: "potrivit" | "diferenta_suma" | "neasociat" | "ignorat"; metoda: string | null; observatie: string | null;
  orders: { id: number; numar: string; nume: string; firma: string | null; ramburs_asteptat: number; factura_serie: string | null } | null;
  factura?: string | null;
};

export const STARI: Record<LinieDecont["stare"], { t: string; cls: string }> = {
  potrivit: { t: "Potrivit", cls: "bg-green-100 text-green-800" },
  diferenta_suma: { t: "Diferență de sumă", cls: "bg-yellow-100 text-yellow-800" },
  neasociat: { t: "Neasociat", cls: "bg-red-100 text-red-700" },
  ignorat: { t: "Ignorat", cls: "bg-gray-100 text-gray-600" },
};

/** Liniile unor deconturi, cu comanda și factura (seria + numărul facturii nestornate). */
export async function liniiDecont(decontIds: number[]): Promise<LinieDecont[]> {
  const sb = sbBrowser(); if (!sb || !decontIds.length) return [];
  const linii = await citesteTot<LinieDecont>(() => sb.from("fan_decont_linii")
    .select("*, orders(id,numar,nume,firma,ramburs_asteptat,factura_serie)", { count: "exact" })
    .in("decont_id", decontIds).order("id"), { eticheta: "liniile decontului" });
  const comenzi = Array.from(new Set(linii.map((l) => l.comanda_id).filter(Boolean) as number[]));
  const facturi = new Map<number, string>();
  for (let i = 0; i < comenzi.length; i += 200) {
    const { data } = await sb.from("facturi").select("id,order_id,tip,serie,numar,storno_pentru").in("order_id", comenzi.slice(i, i + 200));
    const rows = (data ?? []) as { id: number; order_id: number; tip: string; serie: string; numar: number; storno_pentru: number | null }[];
    const stornate = new Set(rows.filter((r) => r.tip === "storno").map((r) => r.storno_pentru));
    for (const r of rows) if (r.tip === "factura" && !stornate.has(r.id)) facturi.set(r.order_id, `${r.serie} ${r.numar}`);
  }
  return linii.map((l) => ({ ...l, factura: l.comanda_id ? (facturi.get(l.comanda_id) ?? l.orders?.factura_serie ?? null) : null }));
}

const dataRo = (d: string | null) => (d ? d.split("-").reverse().join(".") : "");

/** Excel cu o foaie pe decont: data viramentului, totalul, apoi liniile. */
export async function exportaDeconturi(deconturi: Decont[]) {
  const linii = await liniiDecont(deconturi.map((d) => d.id));
  const foi: Foaie[] = deconturi.map((d) => ({
    nume: `${dataRo(d.data_virament)} #${d.id}`,
    randuri: [
      ["Decont FAN", `#${d.id}`],
      ["Data viramentului", dataRo(d.data_virament)],
      ["Total virat (lei)", Number(d.total)],
      ["Colete", d.nr_colete],
      ["Sursa", d.sursa === "fisier" ? `fișier ${d.nume_fisier ?? ""}`.trim() : "API FAN"],
      [],
      ["AWB", "Data AWB", "Client", "Localitate", "Comanda", "Factura", "Suma FAN (lei)", "Suma comenzii (lei)", "Stare", "Observație"],
      ...linii.filter((l) => l.decont_id === d.id).map((l) => [
        l.awb, dataRo(l.data_awb), l.orders?.firma || l.orders?.nume || l.destinatar || "", l.localitate ?? "",
        l.orders?.numar ?? "", l.factura ?? "", Number(l.suma), l.orders ? Number(l.orders.ramburs_asteptat) : null,
        STARI[l.stare].t, l.observatie ?? "",
      ]),
    ],
  }));
  const blob = new Blob([xlsx(foi) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = deconturi.length === 1 ? `decont-fan-${deconturi[0].data_virament}-${deconturi[0].id}.xlsx` : `decontari-fan-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export async function cereDecont(corp: object) {
  const sb = sbBrowser();
  const token = sb ? (await sb.auth.getSession()).data.session?.access_token : null;
  if (!token) return { ok: false, eroare: "Sesiunea a expirat. Autentifică-te din nou." };
  const r = await fetch("/api/decontari-fan", { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(corp) });
  return r.json().catch(() => ({ ok: false, eroare: `Serverul a răspuns cu ${r.status}.` }));
}
