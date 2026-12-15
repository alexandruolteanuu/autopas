// AWB-URI FĂCUTE ÎN AFARA SITE-ULUI — motorul (migrarea 65).
// Îl folosesc ceasul de seară (GET /api/awb-externe, Vercel Cron) și butonul din
// Expedieri (POST). Citește borderoul FAN pe zilele date și trece fiecare AWB prin
// `inregistreaza_awb_extern` — acolo se decide tot (există / leagă / creează), sub lacăt,
// deci rularea de mai multe ori nu dublează nimic.
import type { SupabaseClient } from "@supabase/supabase-js";
import { borderouZi } from "./fancourier";

export type RaportAwbExterne = {
  zile: string[]; citite: number; exista: number; legate: number; create: number;
  noi: { awb: string; numar: string; rezultat: "legat" | "creat"; nume: string }[];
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

export async function verificaAwbExterne(sb: SupabaseClient, zile: string[]): Promise<RaportAwbExterne> {
  const rap: RaportAwbExterne = { zile, citite: 0, exista: 0, legate: 0, create: 0, noi: [], erori: [] };
  for (const zi of zile) {
    let lista;
    try { lista = await borderouZi(zi); }
    catch (e) { rap.erori.push(`Borderoul din ${zi}: ${(e as Error).message}`); continue; }
    rap.citite += lista.length;
    for (const a of lista) {
      const { data, error } = await sb.rpc("inregistreaza_awb_extern", { p: {
        awb: a.awb, data: a.data, cost_center: a.costCenter, continut: a.continut, ramburs: a.ramburs,
        colete: a.colete, greutate: a.greutate, nume: a.nume || a.persoanaContact, telefon: a.telefon,
        judet: a.judet, localitate: a.localitate, strada: a.strada,
      } });
      const r = data as { ok?: boolean; rezultat?: string; numar?: string; mesaj?: string } | null;
      if (error || !r?.ok) { rap.erori.push(`AWB ${a.awb}: ${error?.message ?? r?.mesaj ?? "eroare necunoscută"}`); continue; }
      if (r.rezultat === "exista") rap.exista++;
      else if (r.rezultat === "legat" || r.rezultat === "creat") {
        if (r.rezultat === "legat") rap.legate++; else rap.create++;
        rap.noi.push({ awb: a.awb, numar: r.numar ?? "", rezultat: r.rezultat, nume: a.nume });
      }
    }
  }
  return rap;
}
