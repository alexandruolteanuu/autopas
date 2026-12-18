// POTRIVIREA CERERILOR DE PE pieseauto.ro — partea cu baza (regulile: lib/pa-potrivire.mjs).
// Doar pe server, cu `sbAdmin()`. Nu trimite nicio ofertă: scrie ce AM putea oferta, pentru panou.
// O cerere e „potrivită” când are rânduri în `pa_cereri_piese` (se scrie mereu cel puțin unul).
import type { SupabaseClient } from "@supabase/supabase-js";
import { citesteTot } from "@/lib/supabase";
import type { Brand, Model } from "@/lib/types";
import { masinaCererii, potrivesteCererea } from "@/lib/pa-potrivire.mjs";

/** După atâtea ore o cerere are deja destule oferte; nu mai merită potrivită. */
const ORE = 48;
const COLOANE = "id,titlu,descriere,masina_text,an,motorizare,caroserie,tip_dorit,raw_json";

type Tax = { brands: Brand[]; models: Model[] };
let tax: { la: number; d: Tax } | null = null;
async function taxonomia(sb: SupabaseClient): Promise<Tax> {
  if (tax && Date.now() - tax.la < 10 * 60_000) return tax.d;
  const [brands, models] = await Promise.all([
    citesteTot<Brand>(() => sb.from("brands").select("id,slug,nume,ordine", { count: "exact" }).order("id")),
    citesteTot<Model>(() => sb.from("models").select("id,brand_id,slug,nume,an_start,an_final", { count: "exact" }).order("id")),
  ]);
  tax = { la: Date.now(), d: { brands, models } };
  return tax.d;
}

async function potrivesteUna(sb: SupabaseClient, c: any, t: Tax) {
  const masina = masinaCererii(c, t);
  const ids = [...masina.modele, ...masina.familie] as number[];
  const produse = !ids.length || c.raw_json?.activa === false ? [] : await citesteTot<any>(() =>
    sb.from("products").select("id,nume,oem,ani,pret_lei,model_ids", { count: "exact" }).eq("publicat", true).gt("stoc", 0).overlaps("model_ids", ids).order("id"));
  const rez = potrivesteCererea(c, masina, produse, t) as { text: string; potriviri: { product_id: number; scor: number; decizie: string; motive: object[] }[] }[];
  const { data: piese, error } = await sb.from("pa_cereri_piese")
    .upsert(rez.map((r) => ({ cerere_id: c.id, text: r.text })), { onConflict: "cerere_id,text" }).select("id,text");
  if (error) throw new Error(error.message);
  const id = new Map((piese ?? []).map((p) => [p.text as string, p.id as number]));
  const randuri = rez.flatMap((r) => r.potriviri.map((p) => ({ ...p, cerere_piesa_id: id.get(r.text) }))).filter((x) => x.cerere_piesa_id);
  if (randuri.length) {
    const { error: e1 } = await sb.from("pa_potriviri").upsert(randuri, { onConflict: "cerere_piesa_id,product_id" });
    if (e1) throw new Error(e1.message);
    const { error: e2 } = await sb.from("pa_cereri").update({ stare_noastra: "de_revizuit" }).eq("id", c.id).eq("stare_noastra", "noua");
    if (e2) throw new Error(e2.message);
  }
  return randuri.length > 0;
}

/** Potrivește cererile citite și încă nepotrivite, cele mai noi întâi. */
export async function potrivesteNoi(sb: SupabaseClient, limita = 10): Promise<{ facute: number; cu_piese: number }> {
  const { data, error } = await sb.from("pa_cereri").select(`${COLOANE},pa_cereri_piese!left(id)`).is("pa_cereri_piese", null)
    .eq("stare_noastra", "noua").not("detalii_la", "is", null).gte("prima_vazuta_la", new Date(Date.now() - ORE * 3600_000).toISOString())
    .order("id", { ascending: false }).limit(limita);
  if (error) throw new Error(error.message);
  if (!data?.length) return { facute: 0, cu_piese: 0 };
  const t = await taxonomia(sb);
  const rez = await Promise.all(data.map((c) => potrivesteUna(sb, c, t)));
  return { facute: rez.length, cu_piese: rez.filter(Boolean).length };
}

/** Uită potrivirile cererilor recente la care n-am ofertat, ca să se refacă după stocul și regulile de acum. */
export async function uitaPotrivirile(sb: SupabaseClient): Promise<number> {
  const deLa = new Date(Date.now() - ORE * 3600_000).toISOString();
  const cereri = await citesteTot<{ id: number }>(() => sb.from("pa_cereri").select("id,pa_oferte!left(id)", { count: "exact" }).is("pa_oferte", null)
    .in("stare_noastra", ["noua", "de_revizuit"]).gte("prima_vazuta_la", deLa).order("id"));
  for (let i = 0; i < cereri.length; i += 200) {
    const ids = cereri.slice(i, i + 200).map((c) => c.id);
    const a = await sb.from("pa_cereri_piese").delete().in("cerere_id", ids);
    const b = a.error ? a : await sb.from("pa_cereri").update({ stare_noastra: "noua" }).in("id", ids).eq("stare_noastra", "de_revizuit");
    if (b.error) throw new Error(b.error.message);
  }
  return cereri.length;
}
