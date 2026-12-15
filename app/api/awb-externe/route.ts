// AWB-URI FĂCUTE ÎN AFARA SITE-ULUI — /api/awb-externe (migrarea 65, lib/awb-externe.ts).
//   · GET  = ceasul de seară (Vercel Cron, vercel.json), cu `Authorization: Bearer CRON_SECRET`.
//            Fără variabila CRON_SECRET în Vercel, ruta refuză tot (închisă, nu deschisă).
//   · POST = butonul „Verifică AWB-urile de azi” din Expedieri (token-ul echipei);
//            `{ zi: "YYYY-MM-DD" }` opțional. Verifică ziua și pe cea dinainte.
import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { esteEchipa, sbAdmin } from "@/lib/supabase";
import { verificaAwbExterne, zileDeVerificat } from "@/lib/awb-externe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const acelasi = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && x.length >= 16 && timingSafeEqual(x, y);
};

async function ruleaza(zi?: string) {
  const sb = sbAdmin();
  if (!sb) return NextResponse.json({ ok: false, eroare: "Serverul nu are acces la baza de date." });
  const raport = await verificaAwbExterne(sb, zileDeVerificat(zi));
  return NextResponse.json({ ok: raport.erori.length === 0, raport });
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const antet = req.headers.get("authorization") ?? "";
  if (!secret || !acelasi(antet, `Bearer ${secret}`)) return NextResponse.json({ ok: false }, { status: 401 });
  return ruleaza();
}

export async function POST(req: Request) {
  if (!(await esteEchipa(req))) return NextResponse.json({ ok: false, eroare: "Nu ai dreptul. Autentifică-te din nou." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  return ruleaza(typeof body?.zi === "string" ? body.zi : undefined);
}
