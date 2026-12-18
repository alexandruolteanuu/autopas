// POTRIVIREA cererilor pieseauto.ro, din panou (echipa). Nu trimite nicio ofertă.
// POST { actiune: "uita" }       → uită potrivirile din ultimele 48 de ore (la cererile fără ofertă)
// POST { actiune: "potriveste" } → potrivește următoarele 25; panoul cheamă până când `facute` e 0
import { NextResponse } from "next/server";
import { esteEchipa, sbAdmin } from "@/lib/supabase";
import { potrivesteNoi, uitaPotrivirile } from "@/lib/pa-motor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!(await esteEchipa(req))) return NextResponse.json({ ok: false, eroare: "Doar echipa." }, { status: 401 });
  const sb = sbAdmin(); if (!sb) return NextResponse.json({ ok: false, eroare: "Serverul nu are acces la bază." }, { status: 503 });
  const b = await req.json().catch(() => null);
  try {
    if (b?.actiune === "uita") return NextResponse.json({ ok: true, cereri: await uitaPotrivirile(sb) });
    if (b?.actiune === "potriveste") return NextResponse.json({ ok: true, ...(await potrivesteNoi(sb, 25)) });
    return NextResponse.json({ ok: false, eroare: "Acțiune necunoscută." }, { status: 400 });
  } catch (e) {
    console.error("pa-potriviri:", (e as Error).message);
    return NextResponse.json({ ok: false, eroare: "Eroare la baza de date." }, { status: 500 });
  }
}
