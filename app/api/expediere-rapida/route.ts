// COMANDĂ RAPIDĂ — comanda + AWB-ul dintr-o singură cerere (/admin/expediere-rapida).
//
// Pașii, pe server:
//   1. comanda se creează în bază prin `creeaza_comanda_rapida` (migrarea 64), cu
//      SESIUNEA operatorului (funcția verifică `is_staff()` și scrie autorul); totalul
//      și stocul se decid acolo, nu aici și nu în browser;
//   2. AWB-ul se generează prin ACELAȘI motor ca butonul din comandă (lib/awb-comanda.ts).
// Dacă AWB-ul pică, comanda RĂMÂNE (piesa e deja rezervată, clientul așteaptă):
// răspunsul are `eroareAwb`, iar pagina arată „Reîncearcă AWB” (care cheamă /api/awb).
// `fara_awb: true` = doar pasul 1; coletul nu e obligatoriu, iar ce s-a scris (kg, dimensiuni)
// rămâne în comandă, ca să fie gata completat la AWB.
// Aceeași `cheie` trimisă de două ori (dublu-clic, rețea căzută) întoarce aceeași
// comandă; dacă ea are deja AWB, nu se mai generează altul.
import { NextResponse } from "next/server";
import { esteEchipa, sbAdmin, sbCuToken } from "@/lib/supabase";
import { citesteColet, dim, genereazaAwbComanda, nr } from "@/lib/awb-comanda";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(await esteEchipa(req)))
    return NextResponse.json({ ok: false, eroare: "Nu ai dreptul la Comandă rapidă. Autentifică-te din nou în panou." }, { status: 401 });
  const sb = sbAdmin(), sbOm = sbCuToken(req);
  if (!sb || !sbOm) return NextResponse.json({ ok: false, eroare: "Serverul nu are acces la baza de date." });

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, eroare: "Cerere invalidă." }, { status: 400 }); }

  // Coletul se verifică ÎNAINTE de comandă: o greutate uitată nu trebuie să lase o
  // comandă fără AWB în urmă.
  const faraAwb = body.fara_awb === true;
  const colet = citesteColet(body.colet);
  if (!faraAwb && typeof colet === "string") return NextResponse.json({ ok: false, eroare: colet });

  const items = Array.isArray(body.items)
    ? body.items.map((i: any) => ({ id: Number(i.id), pret: nr(i.pret), cantitate: Math.round(nr(i.cantitate)) || 1 }))
    : [];
  if (items.some((i: any) => !(i.id > 0) || !(i.pret >= 0)))
    return NextResponse.json({ ok: false, eroare: "Fiecare piesă trebuie să aibă un preț (0 sau mai mult)." });
  const transport = String(body.transport ?? "").trim() === "" ? null : nr(body.transport);
  if (transport !== null && !(transport >= 0))
    return NextResponse.json({ ok: false, eroare: "Transportul trebuie să fie un număr (sau gol)." });

  const c = body.client ?? {};
  const { data: rez, error } = await sbOm.rpc("creeaza_comanda_rapida", {
    p_cheie: String(body.cheie ?? ""),
    p_sursa: String(body.sursa ?? ""),
    p_client: {
      nume: String(c.nume ?? ""), telefon: String(c.telefon ?? ""), email: String(c.email ?? ""),
      adresa: String(c.adresa ?? ""), oras: String(c.oras ?? ""), judet: String(c.judet ?? ""),
      observatii: String(c.observatii ?? ""),
    },
    p_items: items,
    p_transport: transport,
  });
  if (error) return NextResponse.json({ ok: false, eroare: `Comanda nu s-a putut crea: ${error.message}` });
  const r = rez as { ok: boolean; mesaj?: string; id?: number; numar?: string; awb?: string | null; existenta?: boolean };
  if (!r?.ok || !r.id) return NextResponse.json({ ok: false, eroare: r?.mesaj ?? "Comanda nu s-a putut crea." });

  // A doua cerere cu aceeași cheie, după ce prima a reușit complet.
  if (r.existenta && r.awb) return NextResponse.json({ ok: true, id: r.id, numar: r.numar, awb: r.awb, existenta: true });

  if (faraAwb || typeof colet === "string") {
    const kg = nr(body.colet?.greutate), d = [dim(body.colet?.lungime), dim(body.colet?.latime), dim(body.colet?.inaltime)];
    const patch: Record<string, unknown> = {};
    if (kg > 0) patch.livrare_greutate_kg = kg;
    if (d.every((x) => x !== null)) patch.livrare_dimensiuni = d.join("×");
    // Comanda e deja salvată: dacă pasul ăsta pică, kilogramele se rescriu la AWB.
    if (Object.keys(patch).length) await sb.from("orders").update(patch).eq("id", r.id);
    return NextResponse.json({ ok: true, id: r.id, numar: r.numar, awb: null });
  }

  const { data: u } = await sbOm.auth.getUser();
  const awb = await genereazaAwbComanda(sb, r.id, colet, body.destinatar ?? undefined, u.user?.email ?? "echipa");
  if (!awb.ok) {
    await sb.from("order_events").insert({ order_id: r.id, tip: "awb", autor: u.user?.email ?? "echipa",
      mesaj: `AWB-ul NU s-a generat la Comandă rapidă: ${awb.eroare}` });
    return NextResponse.json({ ok: true, id: r.id, numar: r.numar, awb: awb.awb ?? null, eroareAwb: awb.eroare });
  }
  return NextResponse.json({ ok: true, id: r.id, numar: r.numar, awb: awb.awb });
}
