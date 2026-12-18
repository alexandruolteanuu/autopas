// TOKENURILE EXTENSIEI „AUTOPAS OFERTARE” — /api/pa-dispozitive (doar admin).
//   · POST { actiune: "nou", nume } → tokenul, arătat O SINGURĂ DATĂ (în bază rămâne doar amprenta SHA-256)
//   · POST { actiune: "revoca", id } → tokenul nu mai merge; rândul rămâne, pentru jurnal
import { NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { esteAdmin, sbAdmin } from "@/lib/supabase";
import { textCurat } from "@/lib/pa-date.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const nu = (eroare: string, status = 400) => NextResponse.json({ ok: false, eroare }, { status });

export async function POST(req: Request) {
  const om = await esteAdmin(req);
  if (!om) return nu("Doar administratorul.", 401);
  const sb = sbAdmin(); if (!sb) return nu("Serverul nu are acces la bază.", 503);
  const b = await req.json().catch(() => ({}));

  if (b.actiune === "nou") {
    const nume = textCurat(b.nume, 60);
    if (!nume) return nu("Scrie un nume pentru dispozitiv.");
    const token = `pa_${randomBytes(32).toString("hex")}`;
    const { data, error } = await sb.from("pa_dispozitive")
      .insert({ nume, token_hash: createHash("sha256").update(token).digest("hex"), stare: "oprit", creat_de: om }).select("id").single();
    if (error) return nu(error.message, 500);
    await sb.from("pa_jurnal").insert({ eveniment: "dispozitiv_nou", detalii: { nume }, dispozitiv_id: data.id });
    return NextResponse.json({ ok: true, token });
  }
  if (b.actiune === "revoca") {
    const { data, error } = await sb.from("pa_dispozitive").update({ stare: "revocat", revocat_la: new Date().toISOString() })
      .eq("id", Number(b.id)).is("revocat_la", null).select("id,nume");
    if (error) return nu(error.message, 500);
    if (!data?.length) return nu("Dispozitivul nu există sau era deja revocat.", 404);
    await sb.from("pa_jurnal").insert({ eveniment: "dispozitiv_revocat", detalii: { nume: data[0].nume }, dispozitiv_id: data[0].id });
    return NextResponse.json({ ok: true });
  }
  return nu("Acțiune necunoscută.");
}
