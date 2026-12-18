"use client";
// DETALIU COMANDĂ — centrul de comandă al unei vânzări:
// produse + mașina-sursă, clientul cu acțiuni rapide, jurnalul complet (cine/când/ce),
// facturare (fluxul Saga), expediere (greutate + AWB), anulare cu republicarea pieselor.
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { numeSursa } from "@/lib/surse";
import { sbBrowser, scrieVerificat } from "@/lib/supabase";
import { lei, telefonWhatsapp } from "@/lib/format";
import { getSetariBrowser, waLinkCu, CURIERI_IMPLICITI, type Curier, type Firma, FIRMA_IMPLICITA } from "@/lib/settings";
import { SITE_DOMENIU } from "@/lib/config";
import LivrareFan from "@/components/admin/LivrareFan";
import FacturaSaga from "@/components/admin/FacturaSaga";
import CompleteazaPiese from "@/components/admin/CompleteazaPiese";
import type { OrderFull, OrderEvent } from "@/lib/types";

type Item = { id: number; nume: string; pret: number; cantitate: number; product_id: number | null;
  products: { oem: string; slug: string; greutate_kg: number | null; greutate_estimata?: boolean; vehicles: { nume: string; an: number } | null } | null };

const PASI = ["noua", "confirmata", "expediata", "livrata"];
const NUME: Record<string, string> = { de_completat: "De completat", noua: "Nouă", confirmata: "Confirmată", expediata: "Expediată", livrata: "Livrată", anulata: "Anulată" };

export default function DetaliuComanda() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [o, setO] = useState<OrderFull | null>(null);
  // Câte facturi emise din aplicație are comanda (pasul 6 din docs/saga-plan.md). Cu
  // factură, comanda nu se poate șterge din bază (cheia străină
  // `comanda_facturata_nu_se_poate_sterge`); „Șterge” o ascunde din admin (migrarea 55).
  const [areFactura, setAreFactura] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [msg, setMsg] = useState("");
  // Blochează butoanele cât ține o scriere, ca un al doilea click să nu trimită
  // aceeași schimbare de status încă o dată.
  const [salvez, setSalvez] = useState(false);
  const [gata, setGata] = useState(false);
  const [curieri, setCurieri] = useState<Curier[]>(CURIERI_IMPLICITI);
  const [firma, setFirma] = useState<Firma>(FIRMA_IMPLICITA);
  useEffect(() => { getSetariBrowser().then((s) => { setCurieri(s.curieri); setFirma(s.firma); }); }, []);

  const incarca = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    const [ord, it, ev, fa] = await Promise.all([
      sb.from("orders").select("*").eq("id", id).single(),
      sb.from("order_items").select("*, products(oem,slug,greutate_kg,greutate_estimata,vehicles(nume,an))").eq("order_id", id),
      sb.from("order_events").select("*").eq("order_id", id).order("created_at", { ascending: false }),
      sb.from("facturi").select("id", { count: "exact", head: true }).eq("order_id", id),
    ]);
    setO(ord.data as OrderFull); setItems((it.data ?? []) as Item[]); setEvents((ev.data ?? []) as OrderEvent[]);
    setAreFactura((fa.count ?? 0) > 0);
    setGata(true);
  }, [id]);
  useEffect(() => { incarca(); }, [incarca]);

  async function salveaza(campuri: Record<string, unknown>, jurnal?: string) {
    const sb = sbBrowser()!; setMsg(""); setSalvez(true);
    const r = await scrieVerificat(sb.from("orders").update(campuri).eq("id", id));
    if (!r.ok) { setSalvez(false); setMsg(`Nu s-a salvat: ${r.eroare}`); return; }
    if (jurnal) {
      // Nota din jurnal se scria fără să se uite nimeni la rezultat: comanda se
      // schimba, iar urma din jurnal dispărea tăcut. Acum se spune.
      const { error } = await sb.from("order_events").insert({
        order_id: Number(id), tip: "nota", mesaj: jurnal,
        autor: (await sb.auth.getUser()).data.user?.email ?? "echipa",
      });
      if (error) setMsg(`Comanda s-a salvat, dar nota din jurnal NU: ${error.message}`);
    }
    setSalvez(false);
    incarca();
  }

  async function anuleaza() {
    if (!confirm("Anulezi comanda? Piesele revin automat pe stoc și se republică pe site.")) return;
    const sb = sbBrowser()!;
    const { error } = await sb.rpc("anuleaza_comanda", { oid: Number(id) });
    if (error) setMsg("Eroare: " + error.message); else incarca();
  }

  async function stergeComanda() {
    if (!confirm(areFactura
      ? "Comanda va dispărea din admin. Factura rămâne în evidență, în Facturi. Stocul nu se modifică. Dacă vânzarea nu a avut loc, anulează comanda și stornează factura înainte."
      : "Ștergi definitiv comanda? Piesele revin pe stoc, iar jurnalul comenzii se pierde. Acțiunea nu poate fi anulată.")) return;
    const sb = sbBrowser()!;
    const { data, error } = await sb.rpc("sterge_comanda", { oid: Number(id) });
    // Plasă doar pentru o bază FĂRĂ migrarea 55: atunci comanda cu factură e oprită de
    // cheia străină `comanda_facturata_nu_se_poate_sterge` (migrarea 49), cu mesaj tehnic.
    if (error?.message.includes("comanda_facturata_nu_se_poate_sterge")) {
      setMsg("Comanda are o factură emisă și nu se mai poate șterge. Factura se stornează, iar comanda se poate anula.");
      return;
    }
    if (error) { setMsg("Eroare: " + error.message); return; }
    const r = data as { ok: boolean; mesaj: string };
    if (!r.ok) { setMsg(r.mesaj); return; }
    router.push("/admin/comenzi");
  }

  if (!gata) return <div className="text-mut">Se încarcă…</div>;
  // Comanda cu factură ștearsă din admin (migrarea 55) arată ca una inexistentă.
  if (!o || o.sters_la) return <div className="card p-8 text-center"><b>{o ? "Comanda a fost ștearsă." : "Comanda nu există."}</b> <Link href="/admin/comenzi" className="text-acc font-semibold block mt-2">← Înapoi la comenzi</Link></div>;

  const curier = curieri.find((c) => c.id === o.curier);
  const pasCurent = PASI.indexOf(o.status);
  // Cât timp costul livrării nu e stabilit, comanda nu are un total real și nu se expediază.
  const livrareStabilita = Boolean(o.livrare_stabilit_la);
  // Ce încasează firma: DOAR piesele. Transportul îl încasează FAN (15 septembrie 2026).
  // Calculat din subtotal, nu din `total`: comenzile mai vechi au transportul inclus în total.
  const pieseDeIncasat = Math.round((Number(o.subtotal) - Number(o.discount_valoare || 0)) * 100) / 100;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><Link href="/admin/comenzi" className="text-sm text-mut hover:text-acc">← Comenzi</Link>
          <h1 className="font-disp font-bold text-2xl">{o.numar}</h1>
          <span className="text-sm text-mut">{new Date(o.created_at).toLocaleString("ro-RO")}
            {/* Migrarea 64: comenzile din Comandă rapidă își arată sursa. */}
            {o.sursa && o.sursa !== "site" && <b className="ml-2 rounded bg-acc/15 px-1.5 py-0.5 text-[11px]">{numeSursa(o.sursa)}</b>}</span></div>
        <div className="flex gap-2">
          {o.status !== "anulata" && o.status !== "livrata" && (
            <button onClick={anuleaza} className="rounded-xl border-2 border-red-200 text-red-600 px-4 py-2 text-sm font-semibold hover:bg-red-50">Anulează</button>)}
          {/* Cu factură, „Șterge” o ascunde din admin (migrarea 55); fără, o șterge ca înainte. */}
          <button onClick={stergeComanda} title={areFactura ? "Doar administratorul; comanda are factură, deci dispare din admin, iar factura rămâne în Facturi" : "Doar administratorul; piesele revin pe stoc"}
            className="rounded-xl border-2 border-line text-mut px-4 py-2 text-sm font-semibold hover:border-red-300 hover:text-red-600">Șterge</button>
        </div>
      </div>

      {/* Atenționare cât timp transportul nu e calculat — clientul încă nu știe cât plătește */}
      {!livrareStabilita && o.status !== "anulata" && (
        <div className="rounded-xl border-2 border-yellow-300 bg-yellow-50 px-4 py-3 text-sm">
          <b className="text-yellow-800">Costul livrării nu e stabilit.</b>
          <span className="text-yellow-800"> Clientul a comandat fără să știe cât plătește transportul.
            Calculează transportul în cardul „Livrare — FAN Courier", sună-l cu totalul, apoi generează AWB-ul.</span>
        </div>
      )}

      {/* Statusul — pași apăsabili */}
      <div className="card p-4">
        <div className="flex items-center gap-1 flex-wrap">
          {PASI.map((s, i) => (
            <button key={s} onClick={() => salveaza({ status: s })} disabled={o.status === "anulata" || o.status === "de_completat"}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold border-2 transition
                ${o.status === s ? "border-acc bg-acc text-white" : i <= pasCurent ? "border-ok/40 bg-ok/5 text-ok" : "border-line text-mut hover:border-acc/40"}`}>
              {i < pasCurent && o.status !== "anulata" ? "✓ " : ""}{NUME[s]}</button>
          ))}
          {o.status === "anulata" && <span className="px-3.5 py-2 rounded-xl bg-red-100 text-red-600 text-sm font-bold">Anulată — piesele au fost republicate</span>}
          {o.status === "de_completat" && <span className="px-3.5 py-2 rounded-xl bg-amber-100 text-amber-800 text-sm font-bold">De completat — adaugă piesele mai jos</span>}
        </div>
        <p className="text-xs text-mut mt-2">Apasă pe pasul următor pentru a avansa comanda — fiecare schimbare intră automat în jurnal.</p>
      </div>

      <div className="grid lg:grid-cols-[1.35fr,1fr] gap-4 items-start">
        <div className="space-y-4">
          {/* Migrarea 65: AWB făcut în afara site-ului, fără piese încă. */}
          {o.status === "de_completat" && <CompleteazaPiese o={o} laSchimbare={incarca} />}
          {/* Produse */}
          <div className="card">
            <b className="font-disp font-semibold text-[13px] block px-5 py-3.5 border-b border-line">Produse — {items.length}</b>
            <div className="divide-y divide-line">
              {items.map((i) => (
                <div key={i.id} className="px-5 py-3 flex items-center gap-3 text-sm">
                  <div className="flex-1 min-w-0">
                    {i.products ? <Link href={`/piese/${i.products.slug}`} className="font-semibold hover:text-acc">{i.nume}</Link> : <b>{i.nume}</b>}
                    <div className="text-[11px] text-mut">
                      {i.products ? `OEM ${i.products.oem}` : ""}{i.products?.vehicles ? ` · din ${i.products.vehicles.nume} · ${i.products.vehicles.an}` : ""}
                    </div>
                  </div>
                  <span className="text-mut">×{i.cantitate}</span>
                  <b className="font-disp whitespace-nowrap">{lei(Number(i.pret) * i.cantitate)}</b>
                </div>
              ))}
            </div>
            <div className="px-5 py-3.5 border-t border-line text-sm space-y-1">
              <div className="flex justify-between text-mut"><span>Subtotal</span><span>{lei(Number(o.subtotal))}</span></div>
              {Number(o.discount_valoare) > 0 && <div className="flex justify-between text-ok"><span>Reducere {o.discount_cod}</span><span>−{lei(Number(o.discount_valoare))}</span></div>}
              {/* Transportul îl încasează FAN direct de la client (15 septembrie 2026): de
                  aceea NU intră în totalul de încasat. Se afișează separat, ca informație. */}
              <div className="flex justify-between text-base"><b>De încasat {o.plata === "ramburs" ? "(ramburs pe AWB)" : ""}</b>
                <b className="font-disp text-xl text-acc">{lei(pieseDeIncasat)}</b></div>
              {livrareStabilita ? (
                <div className="flex justify-between text-mut"><span>Transport — îl plătește clientul la {curier?.nume ?? o.curier}</span><span>{lei(Number(o.livrare))}</span></div>
              ) : (
                <div className="flex justify-between text-yellow-700"><span>Transport — {curier?.nume ?? o.curier}</span><span className="font-semibold">necalculat</span></div>
              )}
            </div>
          </div>

          {/* Jurnalul */}
          <div className="card">
            <b className="font-disp font-semibold text-[13px] block px-5 py-3.5 border-b border-line">Istoricul acțiunilor (jurnal)</b>
            <div className="divide-y divide-line max-h-80 overflow-y-auto">
              {events.map((e) => (
                <div key={e.id} className="px-5 py-2.5 text-sm flex gap-3">
                  <span className="text-mut text-xs whitespace-nowrap w-32 shrink-0">{new Date(e.created_at).toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                  <span className="min-w-0">{e.mesaj} <span className="text-mut text-xs">· {e.autor}</span></span>
                </div>
              ))}
              {events.length === 0 && <p className="px-5 py-4 text-sm text-mut">Jurnalul e gol (comenzile plasate după rularea admin.sql se jurnalizează automat).</p>}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {/* Client */}
          <div className="card p-5 text-sm">
            <b className="font-disp font-semibold text-[13px]">Client</b>
            <p className="mt-2"><b>{o.firma ?? o.nume}</b> · {o.tip_client === "firma" ? `firmă (CUI ${o.cui})` : "persoană fizică"}</p>
            <p className="text-mut">{o.adresa}, {o.oras}, jud. {o.judet}</p>
            <p className="mt-1">{o.telefon} · {o.email}</p>
            {/* Ce a scris clientul la checkout. Scos în evidență fiindcă schimbă
                ce se împachetează: „Oglindă stânga/dreapta" e o singură piesă pe
                site, iar partea o află echipa doar de aici. */}
            {o.observatii && (
              <div className="mt-3 rounded-lg border-l-4 border-amber-400 bg-amber-50 px-3 py-2">
                <b className="text-[12px]">Observațiile clientului</b>
                <p className="whitespace-pre-line break-words mt-0.5">{o.observatii}</p>
              </div>
            )}
            <div className="flex flex-wrap gap-2 mt-3">
              {/* Mesajul de confirmare include defalcarea transportului — e suma pe care
                  clientul o acceptă înainte de expediere.
                  Domeniul vine din SITE_DOMENIU (lib/config.ts), nu scris de mână: mesajul
                  ăsta pleacă direct la client, iar aici scria „autopas.ro", care nu e
                  domeniul firmei. */}
              <a href={waLinkCu(telefonWhatsapp(o.telefon),
                `Bună ziua, ${o.nume}! Confirmăm comanda ${o.numar}${SITE_DOMENIU ? ` de pe ${SITE_DOMENIU}` : ""}:\n` +
                items.map((i) => `• ${i.nume} — ${Number(i.pret)} lei`).join("\n") +
                (Number(o.discount_valoare) > 0 ? `\nReducere ${o.discount_cod}: −${Number(o.discount_valoare)} lei` : "") +
                (livrareStabilita
                  ? `\nPiese (ramburs): ${pieseDeIncasat} lei` +
                    `\nTransport FAN Courier: ${Number(o.livrare)} lei` +
                    (o.livrare_greutate_kg ? ` (colet ${Number(o.livrare_greutate_kg)} kg)` : "") +
                    (o.livrare_nota ? `\n${o.livrare_nota}` : "") +
                    `\nTOTAL DE PLATĂ LA LIVRARE: ${Math.round((pieseDeIncasat + Number(o.livrare)) * 100) / 100} lei, achitați curierului (piesele prin ramburs, transportul direct către FAN Courier).`
                  : `\nTotal produse: ${pieseDeIncasat} lei. Vă comunicăm costul transportului imediat ce îl calculăm.`) +
                `\nLivrare prin ${curier?.nume ?? o.curier} în 1–3 zile lucrătoare. Vă mulțumim!`)}
                target="_blank" rel="noopener noreferrer" className="rounded-xl bg-[#25D366] text-white px-3.5 py-2 text-xs font-bold">
                {livrareStabilita ? "Trimite totalul pe WhatsApp" : "Trimite confirmarea pe WhatsApp"}</a>
              <a href={`https://wa.me/${telefonWhatsapp(o.telefon)}?text=${encodeURIComponent(`Bună ziua! Vă contactăm de la Autopas Dezmembrări în legătură cu comanda ${o.numar}.`)}`}
                target="_blank" rel="noopener noreferrer" className="rounded-xl bg-[#25D366] text-white px-3.5 py-2 text-xs font-bold">WhatsApp</a>
              <a href={`mailto:${o.email}?subject=Comanda ${o.numar} — Autopas Dezmembrări`} className="rounded-xl bg-ink text-white px-3.5 py-2 text-xs font-bold">E-mail</a>
              <a href={`tel:${o.telefon}`} className="rounded-xl border-2 border-line px-3.5 py-2 text-xs font-bold">Sună</a>
            </div>
          </div>

          {/* Livrare — calculatorul de transport FAN + AWB-ul, într-un singur card */}
          <LivrareFan o={o} laSchimbare={incarca}
            salveazaManual={(v) => salveaza({ awb: v, awb_generat_la: new Date().toISOString() }, `AWB ${v} introdus manual`)} />

          {/* Facturare — emiterea din aplicație sau seria notată manual (pasul 6, docs/saga-plan.md) */}
          <FacturaSaga o={o} laSchimbare={incarca}
            salveazaManual={(serie) => salveaza({ factura_serie: serie || null, factura_status: serie ? "emisa" : "de_emis" },
              serie ? `Factura ${serie} notată ca emisă` : undefined)} />

          {/* Notă internă */}
          <div className="card p-5 text-sm">
            <b className="font-disp font-semibold text-[13px]">Notă internă <span className="font-normal text-mut">(doar echipa o vede)</span></b>
            <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget);
              salveaza({ nota_interna: f.get("nota") || null }, "Notă internă actualizată"); }}>
              <textarea name="nota" rows={3} defaultValue={o.nota_interna ?? ""}
                className="w-full mt-2 rounded-xl border-2 border-line px-3 py-2 outline-none focus:border-acc"
                placeholder="ex. clientul ridică personal sâmbătă / verificat telefonic" />
              <button className="btn-dark w-full mt-2 !py-2 text-xs">Salvează nota</button>
            </form>
          </div>
          {msg && <p className="text-sm text-red-600">{msg}</p>}
        </div>
      </div>
    </div>
  );
}
