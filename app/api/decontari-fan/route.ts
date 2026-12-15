// DECONTĂRI FAN — /api/decontari-fan (migrarea 66, motorul: lib/fan-decont.mjs).
//   · POST { actiune: "fisier", nume, continut_b64, data_virament? } — fișierul de pe e-mail;
//   · POST { actiune: "sync", zi: "YYYY-MM-DD" } — „Sincronizează din FAN” (bank-transfers);
//   · POST { actiune: "propuneri", linie_id } — comenzile care seamănă cu o linie neasociată;
//   · GET  = ceasul de dimineață (Vercel Cron, `Authorization: Bearer CRON_SECRET`): ieri și alaltăieri.
// Doar admin + contabil (`esteFacturare`). Potrivirea sigură (AWB, „AP-…”) o face motorul;
// banii (potrivit / diferență de sumă) îi compară baza, în `importa_decont_fan`.
import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { esteFacturare, sbAdmin, sbCuToken } from "@/lib/supabase";
import { viramenteZi, EroareFan } from "@/lib/fancourier";
import { parseazaFisierDecont, decontariDinApi, identificaComanda, numarComandaDin, propuneComenzi } from "@/lib/fan-decont.mjs";
import { ziRomania } from "@/lib/awb-externe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Linie = { awb: string; suma: number; destinatar: string; localitate: string; data_awb: string | null; continut: string; centru_cost: string };

const bucati = <T,>(a: T[], n = 200) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Comenzile cu AWB-urile sau numerele din linii (cu cheia de server: citire, nu scriere). */
async function comenziPentru(sb: SupabaseClient, linii: Linie[]) {
  const awbs = Array.from(new Set(linii.map((l) => l.awb)));
  const numere = Array.from(new Set(linii.map((l) => numarComandaDin(l.continut, l.centru_cost)).filter(Boolean) as string[]));
  const tot: { id: number; numar: string; awb: string | null }[] = [];
  for (const b of bucati(awbs)) {
    const { data, error } = await sb.from("orders").select("id,numar,awb").in("awb", b).is("sters_la", null);
    if (error) throw new Error(error.message); tot.push(...(data ?? []));
  }
  for (const b of bucati(numere)) {
    const { data, error } = await sb.from("orders").select("id,numar,awb").in("numar", b).is("sters_la", null);
    if (error) throw new Error(error.message); tot.push(...(data ?? []));
  }
  return tot;
}

async function importa(sbRpc: SupabaseClient, sb: SupabaseClient, antet: Record<string, unknown>, linii: Linie[]) {
  const comenzi = await comenziPentru(sb, linii);
  const cuComanda = linii.map((l) => ({ ...l, ...identificaComanda(l, comenzi) }));
  const { data, error } = await sbRpc.rpc("importa_decont_fan", { p_antet: antet, p_linii: cuComanda });
  if (error) return { ok: false, mesaj: error.message };
  return data as { ok: boolean; id?: number; existent?: boolean; mesaj?: string };
}

/** Viramentele unei zile → câte un decont pe dată de virament. */
async function sincronizeaza(sbRpc: SupabaseClient, sb: SupabaseClient, zi: string) {
  const deconturi = decontariDinApi(await viramenteZi(zi));
  const rez = [];
  for (const d of deconturi)
    rez.push({ data_virament: d.data_virament, total: d.total, nr_colete: d.nr_colete,
      ...(await importa(sbRpc, sb, { data_virament: d.data_virament, total: d.total, nr_colete: d.nr_colete, sursa: "api" }, d.linii)) });
  return rez;
}

const acelasi = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && x.length >= 16 && timingSafeEqual(x, y);
};

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret || !acelasi(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return NextResponse.json({ ok: false }, { status: 401 });
  const sb = sbAdmin(); if (!sb) return NextResponse.json({ ok: false, eroare: "Fără acces la bază." });
  const rez: unknown[] = [], erori: string[] = [];
  for (const zi of [ziRomania(2), ziRomania(1)]) {
    try { rez.push({ zi, deconturi: await sincronizeaza(sb, sb, zi) }); }
    catch (e) { erori.push(`${zi}: ${(e as Error).message}`); }
  }
  return NextResponse.json({ ok: erori.length === 0, rez, erori });
}

/** Textul fișierului: UTF-8 dacă e valid, altfel Windows-1250 (Excel / programele FAN pe Windows). */
function decodeaza(b: Buffer) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); }
  catch { return new TextDecoder("windows-1250").decode(b); }
}

export async function POST(req: Request) {
  if (!(await esteFacturare(req))) return NextResponse.json({ ok: false, eroare: "Doar administratorul sau contabilul." }, { status: 401 });
  const sb = sbAdmin(), sbOm = sbCuToken(req);
  if (!sb || !sbOm) return NextResponse.json({ ok: false, eroare: "Serverul nu are acces la baza de date." });
  const body = await req.json().catch(() => ({}));

  try {
    if (body.actiune === "fisier") {
      const buf = Buffer.from(String(body.continut_b64 ?? ""), "base64");
      if (!buf.length || buf.length > 5_000_000) return NextResponse.json({ ok: false, eroare: "Fișierul e gol sau prea mare." });
      const nume = String(body.nume ?? "");
      const p = parseazaFisierDecont(decodeaza(buf), nume);
      if (p.erori.length) return NextResponse.json({ ok: false, eroare: `Fișierul nu se poate importa: ${p.erori.slice(0, 5).join(" ")}` });
      const data = /^\d{4}-\d{2}-\d{2}$/.test(String(body.data_virament ?? "")) ? body.data_virament : p.data_virament;
      if (!data) return NextResponse.json({ ok: false, cereData: true, eroare: "Din numele fișierului nu reiese data viramentului. Alege-o și încarcă din nou." });
      const r = await importa(sbOm, sb, { data_virament: data, total: p.total, nr_colete: p.nr_colete, sursa: "fisier", nume_fisier: nume }, p.linii);
      return NextResponse.json(r.ok ? { ok: true, id: r.id, existent: r.existent, mesaj: r.mesaj, total: p.total, nr_colete: p.nr_colete } : { ok: false, eroare: r.mesaj });
    }

    if (body.actiune === "sync") {
      const zi = /^\d{4}-\d{2}-\d{2}$/.test(String(body.zi ?? "")) ? String(body.zi) : ziRomania(1);
      const deconturi = await sincronizeaza(sbOm, sb, zi);
      return NextResponse.json({ ok: true, zi, deconturi });
    }

    if (body.actiune === "propuneri") {
      const { data: l } = await sbOm.from("fan_decont_linii").select("*").eq("id", Number(body.linie_id)).maybeSingle();
      if (!l) return NextResponse.json({ ok: false, eroare: "Linia nu există." });
      // Candidații: comenzi fără ramburs încasat, din ultimele 60 de zile, neanulate.
      const de = new Date(Date.parse(l.data_awb ?? new Date().toISOString()) - 60 * 86_400_000).toISOString();
      const { data: o } = await sb.from("orders")
        .select("id,numar,nume,firma,subtotal,discount_valoare,awb,awb_date,awb_generat_la,created_at,status")
        .is("ramburs_incasat_la", null).is("sters_la", null).neq("status", "anulata").gte("created_at", de)
        .order("id", { ascending: false }).limit(1000);
      const candidati = (o ?? []).map((x: any) => ({
        id: x.id, numar: x.numar, nume: x.nume, firma: x.firma, awb: x.awb,
        // Aceeași regulă ca `ramburs_asteptat` din bază — aici doar pentru ordonarea propunerilor.
        ramburs: x.awb_date?.ramburs != null ? Number(x.awb_date.ramburs) : Number(x.subtotal) - Number(x.discount_valoare || 0),
        data: x.awb_generat_la ?? x.created_at,
      }));
      return NextResponse.json({ ok: true, propuneri: propuneComenzi(l, candidati) });
    }
    return NextResponse.json({ ok: false, eroare: "Acțiune necunoscută." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, eroare: e instanceof EroareFan ? e.message : `Eroare: ${(e as Error).message}` });
  }
}
