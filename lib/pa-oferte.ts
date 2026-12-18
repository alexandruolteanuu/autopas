// OFERTELE PE pieseauto.ro — coada și regulile (migrarea 68). Doar pe server, cu `sbAdmin()`.
//
// Drumul unei oferte:  in_coada → preluata → trimisa → confirmata
//   · preluata     = extensia completează formularul; încă NU s-a apăsat nimic
//   · trimisa      = am dat voie să se apese „Adaugă oferta” (se scrie ÎNAINTE de apăsare)
//   · de_verificat = s-a apăsat, dar n-am văzut confirmarea: NU se retrimite singură, hotărăște omul
//   · esuata       = sigur n-a plecat; omul poate încerca din nou (același rând, nu altul)
// O singură ofertă pe cerere, garantat de baza de date (unic pe cerere_id). Limitele le ține serverul, nu extensia.
import type { SupabaseClient } from "@supabase/supabase-js";

type Rezultat = { ok: true; [k: string]: unknown } | { ok: false; eroare: string };
const verifica = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
const inUrma = (ms: number) => new Date(Date.now() - ms).toISOString();
const BLOCATA = 10 * 60_000;          // după atât, o ofertă începută și neterminată nu mai are cine s-o termine

async function inVacanta(sb: SupabaseClient) {
  const { data, error } = await sb.from("settings").select("valoare").eq("cheie", "vacanta").maybeSingle();
  verifica(error);
  return (data?.valoare as any)?.activ === true;
}
/** Piesa, dacă se mai poate vinde acum. Prețul e mereu cel din site, în lei întregi (câmpul lor nu ia zecimale). */
async function piesaBuna(sb: SupabaseClient, id: number) {
  const { data: p, error } = await sb.from("products").select("id,nume,pret_lei,pret_sufix,stoc,publicat,cod_intern,sursa,sursa_id").eq("id", id).maybeSingle();
  verifica(error);
  return p && p.publicat && p.stoc > 0 && Number(p.pret_lei) >= 1 ? { ...p, pret: Math.round(Number(p.pret_lei)) } : null;
}
/** ID-ul anunțului lor, doar la piesele venite de acolo. La celelalte extensia caută anunțul după titlu. */
const anuntul = (p: { sursa: string | null; sursa_id: string | null }) =>
  p.sursa?.startsWith("pieseauto") && /^\d{5,12}$/.test(p.sursa_id ?? "") ? p.sursa_id : null;

export async function pregatesteOferta(sb: SupabaseClient, cerereId: number, productId: number, om: string | null): Promise<Rezultat> {
  if (await inVacanta(sb)) return { ok: false, eroare: "Magazinul e în vacanță: nu se trimit oferte." };
  const { data: pot, error } = await sb.from("pa_potriviri").select("cerere_piesa_id,pa_cereri_piese!inner(cerere_id)")
    .eq("product_id", productId).eq("pa_cereri_piese.cerere_id", cerereId).limit(1);
  verifica(error);
  if (!pot?.length) return { ok: false, eroare: "Piesa nu mai e printre potrivirile cererii. Reîncarcă pagina." };
  const p = await piesaBuna(sb, productId);
  if (!p) return { ok: false, eroare: "Piesa nu mai e în stoc sau nu are preț." };

  const acum = new Date().toISOString();
  const rand = { mod: "manual", stare: "in_coada", eroare: null, dispozitiv_id: null, creat_de: om, creat_la: acum, preluata_la: null, trimisa_la: null, confirmata_la: null };
  let { data: o, error: e1 } = await sb.from("pa_oferte").upsert({ cerere_id: cerereId, ...rand, stare: "esuata" }, { onConflict: "cerere_id", ignoreDuplicates: true }).select("id");
  verifica(e1);
  if (!o?.length) {
    // Există deja un rând: se reia doar dacă sigur n-a plecat nimic.
    const r = await sb.from("pa_oferte").select("id").eq("cerere_id", cerereId).in("stare", ["esuata", "anulata"]);
    verifica(r.error); o = r.data;
    if (!o?.length) return { ok: false, eroare: "La cererea asta există deja o ofertă." };
  }
  const id = o[0].id as number;
  // Linia se scrie cât oferta e încă „esuata” (extensia n-o vede); abia apoi intră în coadă.
  verifica((await sb.from("pa_oferte_linii").delete().eq("oferta_id", id)).error);
  verifica((await sb.from("pa_oferte_linii").insert({ oferta_id: id, cerere_piesa_id: pot[0].cerere_piesa_id, product_id: p.id, titlu: p.nume, pret: p.pret, anunt_pieseauto_id: anuntul(p) })).error);
  const { data: pus, error: e2 } = await sb.from("pa_oferte").update(rand).eq("id", id).in("stare", ["esuata", "anulata"]).select("id");
  verifica(e2);
  return pus?.length ? { ok: true, id } : { ok: false, eroare: "La cererea asta există deja o ofertă." };
}

/** Scoate din coadă o ofertă neîncepută. */
export async function anuleazaOferta(sb: SupabaseClient, id: number): Promise<Rezultat> {
  const { data, error } = await sb.from("pa_oferte").update({ stare: "anulata" }).eq("id", id).eq("stare", "in_coada").select("id");
  verifica(error);
  return data?.length ? { ok: true } : { ok: false, eroare: "Extensia lucrează deja la ea sau a plecat." };
}

/** Omul s-a uitat pe pieseauto.ro la o ofertă „de verificat” și spune dacă a plecat. */
export async function hotaraste(sb: SupabaseClient, id: number, plecata: boolean): Promise<Rezultat> {
  const { data, error } = await sb.from("pa_oferte").update(plecata ? { stare: "confirmata", confirmata_la: new Date().toISOString(), eroare: null }
    : { stare: "esuata", eroare: "Verificat de om: n-a plecat." }).eq("id", id).eq("stare", "de_verificat").select("cerere_id");
  verifica(error);
  if (!data?.length) return { ok: false, eroare: "Oferta nu mai așteaptă verificarea." };
  if (!plecata) verifica((await sb.from("pa_cereri").update({ stare_noastra: "de_revizuit" }).eq("id", data[0].cerere_id).eq("stare_noastra", "ofertata")).error);
  return { ok: true };
}

/** Oferta pe care s-o completeze extensia acum, sau `null`. Aici se țin pauza și limitele. */
export async function urmatoareaOferta(sb: SupabaseClient, dispozitiv: number) {
  // Cele rămase la jumătate (Chrome închis): înainte de apăsare sigur n-au plecat; după, nu știm.
  verifica((await sb.from("pa_oferte").update({ stare: "esuata", eroare: "Calculatorul s-a oprit înainte de trimitere. N-a plecat nimic." }).eq("stare", "preluata").lt("preluata_la", inUrma(BLOCATA))).error);
  verifica((await sb.from("pa_oferte").update({ stare: "de_verificat", eroare: "Calculatorul s-a oprit după apăsare." }).eq("stare", "trimisa").lt("trimisa_la", inUrma(BLOCATA))).error);

  const { data: s, error } = await sb.from("pa_setari").select("pornit,pauza_min_secunde,limita_ora,limita_zi").maybeSingle();
  verifica(error);
  if (!s?.pornit || await inVacanta(sb)) return null;
  const { data: lucru, error: e0 } = await sb.from("pa_oferte").select("id").in("stare", ["preluata", "trimisa"]).limit(1);
  verifica(e0);
  if (lucru?.length) return null;                                  // una singură odată
  const cate = async (ms: number) => {
    const { count, error: e } = await sb.from("pa_oferte").select("id", { count: "exact", head: true }).gte("trimisa_la", inUrma(ms));
    verifica(e); return count ?? Infinity;                          // fără număr sigur nu se trimite
  };
  const [pauza, ora, zi] = await Promise.all([cate(s.pauza_min_secunde * 1000), cate(3600_000), cate(86_400_000)]);
  if (pauza > 0 || ora >= s.limita_ora || zi >= s.limita_zi) return null;

  const { data: o, error: e1 } = await sb.from("pa_oferte").select("id,incercari,cerere_id,pa_cereri(url),pa_oferte_linii(product_id,titlu,pret,anunt_pieseauto_id)").eq("stare", "in_coada").order("creat_la").order("id").limit(1);
  verifica(e1);
  const x = o?.[0] as any, l = x?.pa_oferte_linii?.[0];
  if (!x) return null;
  const p = l?.product_id && x.pa_oferte_linii.length === 1 ? await piesaBuna(sb, l.product_id) : null;
  if (!p || p.pret !== Number(l.pret)) {
    verifica((await sb.from("pa_oferte").update({ stare: "esuata", eroare: p ? "Prețul piesei s-a schimbat între timp. Trimite din nou." : "Piesa nu mai e în stoc." }).eq("id", x.id).eq("stare", "in_coada")).error);
    return null;
  }
  const { data: luata, error: e2 } = await sb.from("pa_oferte").update({ stare: "preluata", preluata_la: new Date().toISOString(), dispozitiv_id: dispozitiv, incercari: x.incercari + 1 })
    .eq("id", x.id).eq("stare", "in_coada").select("id");
  verifica(e2);
  return luata?.length ? { id: x.id, cerere_id: x.cerere_id, url: x.pa_cereri.url, titlu: l.titlu as string, pret: p.pret, anunt: l.anunt_pieseauto_id as string | null,
    um: /set/i.test(p.pret_sufix ?? "") ? 2 : 1, nota: p.cod_intern ?? `#${p.id}` } : null;
}

/** Ultima verificare, chiar înainte de apăsare. `true` = se poate apăsa, o singură dată. */
export async function permiteTrimiterea(sb: SupabaseClient, id: number, dispozitiv: number): Promise<boolean> {
  const { data: o, error } = await sb.from("pa_oferte").select("cerere_id,pa_oferte_linii(product_id,pret)").eq("id", id).eq("stare", "preluata").eq("dispozitiv_id", dispozitiv).maybeSingle();
  verifica(error);
  const l = (o as any)?.pa_oferte_linii?.[0];
  if (!o || !l) return false;
  const [p, s, vacanta] = await Promise.all([piesaBuna(sb, l.product_id), sb.from("pa_setari").select("pornit").maybeSingle(), inVacanta(sb)]);
  verifica(s.error);
  const motiv = !p || p.pret !== Number(l.pret) ? "Piesa s-a vândut sau și-a schimbat prețul." : !s.data?.pornit || vacanta ? "Oprit din panou." : null;
  if (motiv) { verifica((await sb.from("pa_oferte").update({ stare: "esuata", eroare: motiv }).eq("id", id).eq("stare", "preluata")).error); return false; }
  const { data, error: e } = await sb.from("pa_oferte").update({ stare: "trimisa", trimisa_la: new Date().toISOString() }).eq("id", id).eq("stare", "preluata").eq("dispozitiv_id", dispozitiv).select("id");
  verifica(e);
  if (!data?.length) return false;
  verifica((await sb.from("pa_cereri").update({ stare_noastra: "ofertata" }).eq("id", o.cerere_id)).error);
  return true;
}

/** Ce a văzut extensia. `esuata` după apăsare se acceptă doar când formularul lor a arătat o eroare, deci n-a plecat. */
export async function rezultatulOfertei(sb: SupabaseClient, id: number, dispozitiv: number, r: "confirmata" | "esuata" | "de_verificat", mesaj: string | null) {
  const { data, error } = await sb.from("pa_oferte").update({ stare: r, eroare: mesaj, ...(r === "confirmata" ? { confirmata_la: new Date().toISOString() } : {}), ...(r === "esuata" ? { trimisa_la: null } : {}) })
    .eq("id", id).eq("dispozitiv_id", dispozitiv).in("stare", r === "esuata" ? ["preluata", "trimisa"] : ["trimisa"]).select("cerere_id");
  verifica(error);
  const c = data?.[0]?.cerere_id;
  if (c && r === "esuata") verifica((await sb.from("pa_cereri").update({ stare_noastra: "de_revizuit" }).eq("id", c).eq("stare_noastra", "ofertata")).error);
  return c ?? null;
}
