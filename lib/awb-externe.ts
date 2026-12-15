// AWB-URI FĂCUTE ÎN AFARA SITE-ULUI — motorul (migrarea 65).
// Îl folosesc ceasul de seară (GET /api/awb-externe, Vercel Cron) și butonul din
// Expedieri (POST). Citește borderoul FAN pe zilele date și trece fiecare AWB prin
// `inregistreaza_awb_extern` DOAR dacă se poate LEGA de o comandă existentă (numărul „AP-…”
// scris pe AWB). Comenzi noi NU se mai creează (oprit de proprietar, 15 decembrie 2026:
// o singură rulare a umplut lista cu zeci de comenzi goale); restul apar doar în raport.
import type { SupabaseClient } from "@supabase/supabase-js";
import { borderouZi, type AwbBorderou } from "./fancourier";

export type RaportAwbExterne = {
  zile: string[]; citite: number; exista: number; legate: number;
  noi: { awb: string; numar: string; nume: string }[];
  /** AWB-uri fără comandă în site: doar arătate, nu se scrie nimic pentru ele. */
  neasociate: { awb: string; nume: string; localitate: string; ramburs: number }[];
  erori: string[];
};

/** Data de azi (sau cu `inapoi` zile în urmă) la ora României, ca YYYY-MM-DD. */
export function ziRomania(inapoi = 0, de = new Date()): string {
  const d = new Date(de.getTime() - inapoi * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Ziua dată + ziua dinainte (AWB-uri făcute după rularea de ieri seară). */
export function zileDeVerificat(zi?: string): string[] {
  const z = zi && /^\d{4}-\d{2}-\d{2}$/.test(zi) ? zi : ziRomania();
  const ieri = new Date(`${z}T12:00:00Z`); ieri.setUTCDate(ieri.getUTCDate() - 1);
  return [ieri.toISOString().slice(0, 10), z];
}

/**
 * Ce e de făcut cu un AWB din borderou. Aceleași condiții ca în `inregistreaza_awb_extern`:
 * funcția din bază ar crea o comandă nouă când nu poate lega, deci se cheamă doar la „de_legat”.
 */
async function cautaComanda(sb: SupabaseClient, a: AwbBorderou): Promise<"exista" | "de_legat" | "neasociat" | "eroare"> {
  const awb = a.awb.replace(/\D/g, "");
  if (!awb) return "eroare";
  const { data: are, error: e1 } = await sb.from("orders").select("id").eq("awb", awb).limit(1);
  if (e1) return "eroare";
  if (are?.length) return "exista";
  const ref = `${a.costCenter} ${a.continut}`.match(/AP-\d{4}-\d{5}/)?.[0];
  if (!ref) return "neasociat";
  const { data: c, error: e2 } = await sb.from("orders").select("id")
    .eq("numar", ref).is("sters_la", null).is("awb", null).neq("status", "anulata").limit(1);
  if (e2) return "eroare";
  return c?.length ? "de_legat" : "neasociat";
}

export async function verificaAwbExterne(sb: SupabaseClient, zile: string[]): Promise<RaportAwbExterne> {
  const rap: RaportAwbExterne = { zile, citite: 0, exista: 0, legate: 0, noi: [], neasociate: [], erori: [] };
  for (const zi of zile) {
    let lista;
    try { lista = await borderouZi(zi); }
    catch (e) { rap.erori.push(`Borderoul din ${zi}: ${(e as Error).message}`); continue; }
    rap.citite += lista.length;
    for (const a of lista) {
      const fel = await cautaComanda(sb, a);
      if (fel === "eroare") { rap.erori.push(`AWB ${a.awb}: comanda n-a putut fi căutată.`); continue; }
      if (fel === "exista") { rap.exista++; continue; }
      if (fel === "neasociat") {
        rap.neasociate.push({ awb: a.awb, nume: a.nume || a.persoanaContact, localitate: a.localitate, ramburs: a.ramburs });
        continue;
      }
      const { data, error } = await sb.rpc("inregistreaza_awb_extern", { p: {
        awb: a.awb, data: a.data, cost_center: a.costCenter, continut: a.continut, ramburs: a.ramburs,
        colete: a.colete, greutate: a.greutate, nume: a.nume || a.persoanaContact, telefon: a.telefon,
        judet: a.judet, localitate: a.localitate, strada: a.strada,
      } });
      const r = data as { ok?: boolean; rezultat?: string; numar?: string; mesaj?: string } | null;
      if (error || !r?.ok) { rap.erori.push(`AWB ${a.awb}: ${error?.message ?? r?.mesaj ?? "eroare necunoscută"}`); continue; }
      if (r.rezultat === "exista") rap.exista++;
      else if (r.rezultat === "legat") {
        rap.legate++;
        rap.noi.push({ awb: a.awb, numar: r.numar ?? "", nume: a.nume });
      }
    }
  }
  return rap;
}
