// OFERTELE PE pieseauto.ro, din panou (echipa). Regulile: lib/pa-oferte.ts; trimiterea o face extensia.
// POST { actiune: "oferteaza", cerere_id, product_id } → în coadă, la prețul din site
// POST { actiune: "anuleaza", id }                     → scoate din coadă, dacă n-a început
// POST { actiune: "hotaraste", id, plecata }           → omul lămurește o ofertă „de verificat”
import { NextResponse } from "next/server";
import { esteEchipa, sbAdmin, sbCuToken } from "@/lib/supabase";
import { anuleazaOferta, hotaraste, pregatesteOferta } from "@/lib/pa-oferte";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bun = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;

export async function POST(req: Request) {
  if (!(await esteEchipa(req))) return NextResponse.json({ ok: false, eroare: "Doar echipa." }, { status: 401 });
  const sb = sbAdmin(); if (!sb) return NextResponse.json({ ok: false, eroare: "Serverul nu are acces la bază." }, { status: 503 });
  const b = await req.json().catch(() => null);
  try {
    let r = null;
    if (b?.actiune === "oferteaza" && bun(b.cerere_id) && bun(b.product_id)) {
      const u = await sbCuToken(req)?.auth.getUser((req.headers.get("authorization") ?? "").slice(7).trim());
      r = await pregatesteOferta(sb, b.cerere_id, b.product_id, u?.data.user?.id ?? null);
    } else if (b?.actiune === "anuleaza" && bun(b.id)) r = await anuleazaOferta(sb, b.id);
    else if (b?.actiune === "hotaraste" && bun(b.id) && typeof b.plecata === "boolean") r = await hotaraste(sb, b.id, b.plecata);
    return r ? NextResponse.json(r, { status: r.ok ? 200 : 409 }) : NextResponse.json({ ok: false, eroare: "Cerere de neînțeles." }, { status: 400 });
  } catch (e) {
    console.error("pa-oferte:", (e as Error).message);
    return NextResponse.json({ ok: false, eroare: "Eroare la baza de date." }, { status: 500 });
  }
}
