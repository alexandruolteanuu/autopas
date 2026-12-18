// EXTENSIA „AUTOPAS OFERTARE” — /api/pa-extensie (migrarea 68; planul: docs/pieseauto-ofertare.md).
// POST, `Authorization: Bearer pa_…` (tokenul dispozitivului; în bază stă doar amprenta lui).
//   · puls    { stare, detalii }  → setările + cererile a căror pagină trebuie citită
//   · lista   { cereri }          → scrie cererile (idempotent, după numărul lor); câte erau deja știute
//   · detalii { id, cerere }      → completează cererea; { id, negasita: true } = pagina nu mai există
//   · eroare  { tip, detalii }    → dispozitivul în alertă + jurnal (același fel de eroare: o dată la 30 de minute)
//   · formular { id, formular, alegere } → HTML-ul formularului „Propune ofertă” (gol, netrimis), o singură dată: din el se
//                                  scrie etapa de trimitere. Stă în jurnal; se descarcă din panou.
//   · oferta  { id, faza: "permisiune" } → { da } : se poate apăsa „Adaugă oferta”? (da = o singură dată)
//             { id, faza: "rezultat", rezultat, mesaj, pagina } → confirmata / esuata / de_verificat (lib/pa-oferte.ts)
// După fiecare citire cererile se potrivesc cu stocul (lib/pa-motor.ts); o greșeală acolo nu oprește citirea.
// Nu se scrie în jurnal seria de șasiu sau localitatea (se păstrează 90 de zile, doar în `pa_cereri`).
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sbAdmin } from "@/lib/supabase";
import { permiteTrimiterea, rezultatulOfertei, urmatoareaOferta } from "@/lib/pa-oferte";
import { potrivesteNoi } from "@/lib/pa-motor";
import { cerereDinLista, detaliiCerere, textCurat, MAX_CERERI_LOT } from "@/lib/pa-date.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_OCTETI = 500_000;
/** Câte pagini de cerere deschide extensia într-un tur (la ~43 de cereri pe oră vin 1–2 pe tur). */
const DETALII_PE_TUR = 8;
const ERORI = ["verificare", "delogat", "blocat", "necunoscut", "eroare_http"];

// Frână pe instanța de server: un dispozitiv trimite firesc sub 15 cereri pe minut.
const PE_MINUT = 60;
const apeluri = new Map<string, number[]>();
function preaDes(cheie: string) {
  const acum = Date.now(), recente = (apeluri.get(cheie) ?? []).filter((t) => acum - t < 60_000);
  recente.push(acum); apeluri.set(cheie, recente);
  if (apeluri.size > 500) apeluri.clear();
  return recente.length > PE_MINUT;
}

const nu = (eroare: string, status: number) => NextResponse.json({ ok: false, eroare }, { status });
const verifica = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

/** Cererile din ultima zi a căror pagină nu s-a citit încă, cele mai noi întâi. */
async function deCitit(sb: SupabaseClient) {
  const { data, error } = await sb.from("pa_cereri").select("id,url").is("detalii_la", null)
    .gte("prima_vazuta_la", new Date(Date.now() - 86_400_000).toISOString()).order("id", { ascending: false }).limit(DETALII_PE_TUR);
  verifica(error);
  return data ?? [];
}

/** Cererea pe care extensia deschide formularul, cât timp nu l-am citit (cel mult 3 încercări). */
async function deInvatat(sb: SupabaseClient) {
  const { data: j, error } = await sb.from("pa_jurnal").select("eveniment").in("eveniment", ["formular_oferta", "formular_necitit"]).limit(10);
  verifica(error);
  if (j?.some((x) => x.eveniment === "formular_oferta") || (j?.length ?? 0) >= 3) return null;
  const { data, error: e } = await sb.from("pa_cereri").select("id,url").not("detalii_la", "is", null).in("stare_noastra", ["noua", "de_revizuit"])
    .eq("raw_json->>activa", "true").order("stare_noastra").order("id", { ascending: false }).limit(1);
  verifica(e);
  return data?.[0] ?? null;
}
const potriveste = (sb: SupabaseClient) => potrivesteNoi(sb).catch((e) => console.error("pa-extensie, potrivirea:", (e as Error).message));

export async function POST(req: Request) {
  const token = (req.headers.get("authorization") ?? "").match(/^Bearer (pa_[0-9a-f]{64})$/)?.[1];
  if (!token) return nu("Token lipsă.", 401);
  const hash = createHash("sha256").update(token).digest("hex");
  if (preaDes(hash)) return nu("Prea multe cereri într-un minut.", 429);
  const sb = sbAdmin(); if (!sb) return nu("Serverul nu are acces la bază.", 503);

  try {
    const { data: d, error } = await sb.from("pa_dispozitive").select("id,nume,stare").eq("token_hash", hash).is("revocat_la", null).maybeSingle();
    verifica(error);
    if (!d) return nu("Token necunoscut sau revocat.", 401);

    const brut = await req.text();
    if (brut.length > MAX_OCTETI) return nu("Cererea e prea mare.", 413);
    let b: any; try { b = JSON.parse(brut); } catch { b = null; }
    if (!b || typeof b !== "object") return nu("Cerere de neînțeles.", 400);

    const acum = new Date().toISOString();
    const semn = { ultima_activitate: acum, versiune_extensie: textCurat(b.versiune, 20) };
    const semneaza = async (extra = {}) => verifica((await sb.from("pa_dispozitive").update({ ...semn, ...extra }).eq("id", d.id)).error);

    if (b.actiune === "puls") {
      const detalii = textCurat(b.detalii, 300);
      // Oprită cu un motiv = s-a oprit singură: rămâne alertă până o pornește omul.
      const stare = b.stare === "activ" ? "activ" : detalii ? "alerta" : "oprit";
      await semneaza({ stare, stare_detalii: detalii });
      const { data: s, error: e } = await sb.from("pa_setari").select("pornit,mod,verificare_secunde").maybeSingle();
      verifica(e);
      const merge = b.stare === "activ" && s?.pornit === true;
      if (merge) await potriveste(sb);
      // Doar versiunile care știu să trimită primesc oferte (1.2.0+) și o spun singure.
      const oferta = merge && b.stie_oferte === true ? await urmatoareaOferta(sb, d.id) : null;
      return NextResponse.json({ ok: true, nume: d.nume, pornit: s?.pornit === true, mod: s?.mod ?? "observare",
        verificare_secunde: s?.verificare_secunde ?? 120, de_citit: merge ? await deCitit(sb) : [], de_invatat: merge ? await deInvatat(sb) : null, oferta });
    }

    if (b.actiune === "lista") {
      if (!Array.isArray(b.cereri) || b.cereri.length > MAX_CERERI_LOT) return nu("Lista nu e validă.", 400);
      const bune = new Map<number, NonNullable<ReturnType<typeof cerereDinLista>>>();
      for (const x of b.cereri) { const c = cerereDinLista(x); if (c) bune.set(c.id, c); }
      const toate = Array.from(bune.values());
      if (toate.length === 0) return nu("Nicio cerere validă în listă.", 400);
      const { data: vechi, error: e1 } = await sb.from("pa_cereri").select("id").in("id", toate.map((c) => c.id));
      verifica(e1);
      const stiute = new Set((vechi ?? []).map((x) => Number(x.id)));
      const noi = toate.filter((c) => !stiute.has(c.id));
      // `ignoreDuplicates`: două trimiteri în același timp nu se calcă.
      if (noi.length) verifica((await sb.from("pa_cereri").upsert(noi, { onConflict: "id", ignoreDuplicates: true })).error);
      // La cele știute se schimbă DOAR numărul de oferte (titlul întreg vine din pagina cererii, în listă e tăiat).
      const deja = toate.filter((c) => stiute.has(c.id)).map((c) => ({ id: c.id, url: c.url, nr_oferte: c.nr_oferte, ultima_vazuta_la: acum }));
      if (deja.length) verifica((await sb.from("pa_cereri").upsert(deja, { onConflict: "id" })).error);
      await semneaza();
      return NextResponse.json({ ok: true, noi: noi.length, stiute: deja.length, sarite: b.cereri.length - toate.length, de_citit: await deCitit(sb) });
    }

    if (b.actiune === "detalii") {
      if (!Number.isSafeInteger(b.id)) return nu("Cerere fără număr.", 400);
      const c = b.negasita === true ? null : detaliiCerere(b.cerere);
      if (!c && b.negasita !== true) return nu("Pagina cererii nu are titlu.", 400);
      const { data, error: e } = await sb.from("pa_cereri").update(c ? { ...c, detalii_la: acum, ultima_vazuta_la: acum } : { stare_noastra: "eroare", detalii_la: acum })
        .eq("id", b.id).select("id");
      verifica(e);
      if (!data?.length) return nu("Cererea nu e în listă.", 404);
      await semneaza();
      await potriveste(sb);
      return NextResponse.json({ ok: true });
    }

    if (b.actiune === "formular") {
      if (!Number.isSafeInteger(b.id)) return nu("Cerere fără număr.", 400);
      const html = (v: unknown) => (typeof v === "string" && v.trim() ? v.slice(0, 200_000) : null);
      const formular = html(b.formular);
      verifica((await sb.from("pa_jurnal").insert({ eveniment: formular ? "formular_oferta" : "formular_necitit",
        detalii: { formular, alegere: html(b.alegere) }, cerere_id: b.id, dispozitiv_id: d.id })).error);
      await semneaza();
      return NextResponse.json({ ok: true });
    }

    if (b.actiune === "oferta") {
      if (!Number.isSafeInteger(b.id)) return nu("Ofertă fără număr.", 400);
      if (b.faza === "permisiune") return NextResponse.json({ ok: true, da: await permiteTrimiterea(sb, b.id, d.id) });
      if (b.faza !== "rezultat" || !["confirmata", "esuata", "de_verificat"].includes(b.rezultat)) return nu("Rezultat necunoscut.", 400);
      const mesaj = textCurat(b.mesaj, 300);
      const cerere = await rezultatulOfertei(sb, b.id, d.id, b.rezultat, mesaj);
      verifica((await sb.from("pa_jurnal").insert({ eveniment: `oferta_${b.rezultat}`, cerere_id: cerere, dispozitiv_id: d.id,
        detalii: { oferta: b.id, mesaj, pagina: typeof b.pagina === "string" ? b.pagina.slice(0, 100_000) : null } })).error);
      await semneaza();
      return NextResponse.json({ ok: true });
    }

    if (b.actiune === "eroare") {
      const tip = ERORI.includes(b.tip) ? b.tip : "necunoscut", detalii = textCurat(b.detalii, 300);
      await semneaza({ stare: "alerta", stare_detalii: detalii ? `${tip}: ${detalii}` : tip });
      const { data: recent, error: e } = await sb.from("pa_jurnal").select("id").eq("eveniment", `oprita_${tip}`).eq("dispozitiv_id", d.id)
        .gte("la", new Date(Date.now() - 30 * 60_000).toISOString()).limit(1);
      verifica(e);
      if (!recent?.length) verifica((await sb.from("pa_jurnal").insert({ eveniment: `oprita_${tip}`, detalii: { pagina: detalii }, dispozitiv_id: d.id })).error);
      return NextResponse.json({ ok: true });
    }
    return nu("Acțiune necunoscută.", 400);
  } catch (e) {
    console.error("pa-extensie:", (e as Error).message);
    return nu("Eroare la baza de date.", 500);
  }
}
