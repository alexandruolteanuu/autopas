// ============================================================
// RELUAREA FACTURILOR DIN FUNDAL — /api/saga-coada (pasul 13, migrarea 60)
//
// O cheamă ceasul din bază (`saga_ceas`, pg_cron, o dată pe minut) DOAR când o factură
// e în „se_trimite”, liberă și cu reîncercarea scadentă (după un timeout, un 429 sau
// lacătul SAGA ocupat, ori când cererea butonului și-a terminat bugetul). Se legitimează
// cu secretul din `saga_trezire` (generat de migrare, nu iese din bază).
//
// Nicio regulă aici: fiecare factură trece prin același motor ca butonul
// (lib/saga-emitere.mjs), pe rând, cât încape în buget.
//
// NIR-URILE (docs/nir-saga.md, migrarea 62): același lucrător le duce și pe ele, DUPĂ facturi,
// prin lib/saga-nir-trimitere.mjs — un singur lucrător SAGA, deci niciodată două apeluri în
// paralel. Le trezește ceasul lor (`saga_ceas_nir`), cu același secret. O eroare la NIR-uri
// nu oprește facturile (și invers).
// ============================================================
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { clientSaga, depozitEmitere, depozitNir, facturiScadente, nirScadente, secretCeas } from "@/lib/saga";
import { trimiteNir } from "@/lib/saga-nir-trimitere.mjs";
import { lucreazaFactura, TIMEOUT_IMPORT_MS, BUGET_MS } from "@/lib/saga-emitere.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const acelasiSecret = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && x.length >= 32 && timingSafeEqual(x, y);
};

export async function POST(req: Request) {
  const start = Date.now();
  try {
    const secret = await secretCeas();
    if (!secret || !acelasiSecret(req.headers.get("x-autopas-saga") ?? "", secret))
      return NextResponse.json({ ok: false, eroare: "Neautorizat." }, { status: 401 });

    const ids = await facturiScadente();
    // Tabela / coloanele NIR lipsesc dacă migrările 61–62 nu sunt rulate: atunci doar facturile.
    const nirIds = await nirScadente().catch(() => [] as number[]);
    if (!ids.length && !nirIds.length) return NextResponse.json({ ok: true, facute: 0 });
    const { client, setariSaga } = await clientSaga({ timeoutMs: TIMEOUT_IMPORT_MS });
    const rezultate: { id: number; stare: string; tip: string }[] = [];
    const mai = () => Date.now() + TIMEOUT_IMPORT_MS + 2_000 <= start + BUGET_MS;
    if (ids.length) {
      const depozit = depozitEmitere();
      for (const id of ids) {
        if (!mai()) break;
        const r = await lucreazaFactura({ id, client, depozit, setariSaga, pana: start + BUGET_MS });
        rezultate.push({ id: r.id, stare: r.stare, tip: "factura" });
      }
    }
    if (nirIds.length) {
      try {
        const depozit = depozitNir();
        for (const id of nirIds) {
          if (!mai()) break;
          const r = await trimiteNir({ id, client, depozit, pana: start + BUGET_MS });
          rezultate.push({ id: r.id, stare: r.stare, tip: "nir" });
        }
      } catch (e) {
        rezultate.push({ id: 0, stare: `eroare NIR: ${(e as Error)?.message ?? e}`, tip: "nir" });
      }
    }
    return NextResponse.json({ ok: true, facute: rezultate.length, rezultate });
  } catch (e) {
    return NextResponse.json({ ok: false, eroare: (e as Error)?.message ?? String(e) }, { status: 500 });
  }
}
