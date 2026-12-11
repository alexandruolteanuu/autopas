"use client";
// ============================================================
// NIR — crearea, editarea (cât e ciornă), validarea și anularea unui NIR (docs/nir-saga.md, pasul 2).
//
// Browserul trimite doar ce a scris adminul (cantități, prețuri, texte). Valoarea fiecărei linii
// și totalul le recalculează baza (`nir_salveaza`), iar numărul îl dă baza la validare
// (`nir_valideaza`). Calculele de aici (lib/nir-calcul.mjs) sunt doar ca cifrele să se vadă pe loc.
// După validare pagina devine doar de citit: baza refuză oricum orice modificare.
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { sbBrowser, citesteTot } from "@/lib/supabase";
import { valoareBani, totalBani, diferentaCantitate, repartizeaza, cantitate, pret, citesteZecimal, TIPURI_DOCUMENT }
  from "@/lib/nir-calcul.mjs";
import { EtichetaStareNir, leiBani, type StareNir } from "@/components/admin/NirStare";
import { PanouSagaNir, tiparesteNir, descarcaXmlNir, type NirComplet } from "@/components/admin/NirSaga";

type Articol = { id: number; denumire: string; cod_saga: string; um: string; activ: boolean; ordine: number };
type Vehicul = { id: number; nume: string; cost_achizitie: number | null };
type Linie = { cheie: string; nomenclator_id: number; denumire: string; cod_saga: string; um: string;
  cant_document: string; cant_receptionata: string; pret: string; observatii: string };
type Antet = { data: string; furnizor_nume: string; furnizor_cod: string; furnizor_adresa: string;
  doc_tip: string; doc_numar: string; doc_data: string; auto_nr: string; delegat: string;
  vehicul_id: string; vehicul_descriere: string; vin: string; nr_inmatriculare: string; pret_achizitie: string;
  comisie: string[]; primit_gestiune_nume: string; gestiune: string; observatii: string };
type Stare = { status: StareNir; numar: number | null; total: number; motiv_anulare: string | null;
  saga_eroare: string | null; validat_la: string | null; anulat_la: string | null };
type Istoric = { id: number; actiune: string; de_email: string | null; la: string };

const aziRo = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Bucharest" });   // AAAA-LL-ZZ
const ANTET_GOL: Antet = { data: aziRo(), furnizor_nume: "", furnizor_cod: "", furnizor_adresa: "", doc_tip: "contract",
  doc_numar: "", doc_data: "", auto_nr: "", delegat: "", vehicul_id: "", vehicul_descriere: "", vin: "",
  nr_inmatriculare: "", pret_achizitie: "", comisie: ["", "", ""], primit_gestiune_nume: "", gestiune: "", observatii: "" };
const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
// Numerele venite din bază („10.5000”) se arată fără zerourile de la coadă.
const nr = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""));
let contorCheie = 0;
const cheieNoua = () => `l${++contorCheie}`;

export default function PaginaNir() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const nou = id === "nou";
  const [antet, setAntet] = useState<Antet>(ANTET_GOL);
  const [linii, setLinii] = useState<Linie[]>([]);
  const [stare, setStare] = useState<Stare | null>(null);
  const [istoric, setIstoric] = useState<Istoric[]>([]);
  const [nomenclator, setNomenclator] = useState<Articol[]>([]);
  const [vehicule, setVehicule] = useState<Vehicul[]>([]);
  const [incarcat, setIncarcat] = useState(nou);
  const [lucreaza, setLucreaza] = useState(false);
  const [msg, setMsg] = useState<{ tip: "ok" | "eroare"; text: string } | null>(null);
  const [cautArticol, setCautArticol] = useState("");
  const [modificat, setModificat] = useState(false);
  const [brut, setBrut] = useState<NirComplet | null>(null);     // rândul din bază, pentru tipar / XML / SAGA
  const sus = useRef<HTMLDivElement>(null);

  const editabil = nou || stare?.status === "draft";

  // ---------- citirea ----------
  const incarca = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    const [nom, veh] = await Promise.all([
      citesteTot<Articol>(() => sb.from("saga_nomenclator").select("id,denumire,cod_saga,um,activ,ordine", { count: "exact" })
        .order("ordine").order("id"), { eticheta: "nomenclatorul SAGA" }).catch(() => [] as Articol[]),
      citesteTot<Vehicul>(() => sb.from("vehicles").select("id,nume,cost_achizitie", { count: "exact" })
        .order("id", { ascending: false }), { eticheta: "mașinile" }).catch(() => [] as Vehicul[]),
    ]);
    setNomenclator(nom); setVehicule(veh);
    if (nou) return;

    const { data: n, error } = await sb.from("nir").select("*").eq("id", Number(id)).maybeSingle();
    if (error || !n) { setMsg({ tip: "eroare", text: error?.message ?? "NIR-ul nu există sau nu aveți drept să-l vedeți." }); setIncarcat(true); return; }
    const { data: l } = await sb.from("nir_linii").select("*").eq("nir_id", n.id).order("nr_crt");
    const { data: h } = await sb.from("nir_istoric").select("id,actiune,de_email,la").eq("nir_id", n.id)
      .order("la", { ascending: false }).limit(50);
    const comisie = [...((n.comisie as string[]) ?? [])];
    while (comisie.length < 3) comisie.push("");
    setAntet({ data: txt(n.data), furnizor_nume: txt(n.furnizor_nume), furnizor_cod: txt(n.furnizor_cod),
      furnizor_adresa: txt(n.furnizor_adresa), doc_tip: txt(n.doc_tip), doc_numar: txt(n.doc_numar), doc_data: txt(n.doc_data),
      auto_nr: txt(n.auto_nr), delegat: txt(n.delegat), vehicul_id: txt(n.vehicul_id), vehicul_descriere: txt(n.vehicul_descriere),
      vin: txt(n.vin), nr_inmatriculare: txt(n.nr_inmatriculare), pret_achizitie: nr(n.pret_achizitie), comisie,
      primit_gestiune_nume: txt(n.primit_gestiune_nume), gestiune: txt(n.gestiune), observatii: txt(n.observatii) });
    setLinii(((l ?? []) as any[]).map((x) => ({ cheie: cheieNoua(), nomenclator_id: x.nomenclator_id, denumire: x.denumire,
      cod_saga: x.cod_saga, um: x.um, cant_document: nr(x.cant_document), cant_receptionata: nr(x.cant_receptionata),
      pret: nr(x.pret), observatii: txt(x.observatii) })));
    setStare({ status: n.status, numar: n.numar, total: Number(n.total), motiv_anulare: n.motiv_anulare,
      saga_eroare: n.saga_eroare, validat_la: n.validat_la, anulat_la: n.anulat_la });
    setIstoric((h ?? []) as Istoric[]);
    setBrut({ ...(n as any), linii: (l ?? []) as any[] });
    setModificat(false);
    setIncarcat(true);
  }, [id, nou]);
  useEffect(() => { incarca(); }, [incarca]);

  // Cât NIR-ul e în coadă spre SAGA, starea se reîmprospătează singură (la 15 s).
  const inCoada = brut?.status === "validat" && Boolean(brut?.saga_reincearca_la);
  useEffect(() => {
    if (!inCoada) return;
    const t = setInterval(() => { incarca(); }, 15_000);
    return () => clearInterval(t);
  }, [inCoada, incarca]);

  // Avertizare la închiderea paginii cu modificări nesalvate.
  useEffect(() => {
    if (!modificat) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [modificat]);

  // ---------- modificările din formular ----------
  const pune = (k: keyof Antet, v: string) => { setAntet((a) => ({ ...a, [k]: v })); setModificat(true); };
  const puneLinie = (cheie: string, k: keyof Linie, v: string) => {
    setLinii((ls) => ls.map((l) => (l.cheie === cheie ? { ...l, [k]: v } : l))); setModificat(true);
  };
  const adaugaArticol = (a: Articol) => {
    setLinii((ls) => [...ls, { cheie: cheieNoua(), nomenclator_id: a.id, denumire: a.denumire, cod_saga: a.cod_saga, um: a.um,
      cant_document: "", cant_receptionata: "", pret: "", observatii: "" }]);
    setCautArticol(""); setModificat(true);
  };
  // „Setul standard de dezmembrare” = toate articolele active care nu sunt deja pe NIR, cu cantitatea goală.
  // Liniile rămase fără cantitate nu se salvează (se scot la salvare, cu mesaj).
  const adaugaSetStandard = () => {
    const deja = new Set(linii.map((l) => l.nomenclator_id));
    const noi = nomenclator.filter((a) => a.activ && !deja.has(a.id));
    setLinii((ls) => [...ls, ...noi.map((a) => ({ cheie: cheieNoua(), nomenclator_id: a.id, denumire: a.denumire,
      cod_saga: a.cod_saga, um: a.um, cant_document: "", cant_receptionata: "", pret: "", observatii: "" }))]);
    setModificat(true);
  };
  const scoateLinie = (cheie: string) => { setLinii((ls) => ls.filter((l) => l.cheie !== cheie)); setModificat(true); };
  const alegeVehicul = (vid: string) => {
    const v = vehicule.find((x) => String(x.id) === vid);
    setAntet((a) => ({ ...a, vehicul_id: vid, vehicul_descriere: v ? v.nume : a.vehicul_descriere,
      pret_achizitie: a.pret_achizitie || (v?.cost_achizitie != null ? nr(v.cost_achizitie) : "") }));
    setModificat(true);
  };

  // ---------- calculele afișate ----------
  const liniiCompletate = linii.filter((l) => l.cant_receptionata.trim() !== "");
  const total = totalBani(liniiCompletate);
  const pretMasina = citesteZecimal(antet.pret_achizitie, 2);
  const pretMasinaBani = typeof pretMasina === "bigint" ? Number(pretMasina) : null;
  const diferentaFataDeMasina = pretMasinaBani !== null && liniiCompletate.length > 0 ? total - pretMasinaBani : 0;
  const greseli = useMemo(() => {
    const g: string[] = [];
    if (antet.pret_achizitie && pretMasinaBani === null) g.push("Prețul de achiziție nu e un număr valid (cel mult 2 zecimale).");
    linii.forEach((l, i) => {
      const c = cantitate(l.cant_receptionata), p = pret(l.pret), d = cantitate(l.cant_document);
      if (Number.isNaN(c as number)) g.push(`Linia ${i + 1} (${l.denumire}): cantitatea recepționată nu e un număr (cel mult 3 zecimale).`);
      if (Number.isNaN(d as number)) g.push(`Linia ${i + 1} (${l.denumire}): cantitatea din document nu e un număr.`);
      if (Number.isNaN(p as number)) g.push(`Linia ${i + 1} (${l.denumire}): prețul nu e un număr (cel mult 4 zecimale).`);
      if (c === BigInt(0)) g.push(`Linia ${i + 1} (${l.denumire}): cantitatea recepționată trebuie să fie mai mare decât 0 (sau lăsată goală, ca linia să fie scoasă).`);
      if (typeof c === "bigint" && c > BigInt(0) && l.pret.trim() === "") g.push(`Linia ${i + 1} (${l.denumire}): lipsește prețul.`);
    });
    return g;
  }, [linii, antet.pret_achizitie, pretMasinaBani]);

  function repartizeazaPret(mod: "cantitati" | "valori") {
    setMsg(null);
    if (pretMasinaBani === null) { setMsg({ tip: "eroare", text: "Scrieți întâi prețul de achiziție al mașinii." }); return; }
    if (liniiCompletate.length === 0) { setMsg({ tip: "eroare", text: "Completați întâi cantitățile pe liniile recepționate." }); return; }
    const r = repartizeaza(liniiCompletate, pretMasinaBani, mod);
    if (!r.ok) { setMsg({ tip: "eroare", text: r.eroare }); return; }
    const preturi = new Map(liniiCompletate.map((l, i) => [l.cheie, r.preturi[i]]));
    setLinii((ls) => ls.map((l) => (preturi.has(l.cheie) ? { ...l, pret: preturi.get(l.cheie)! } : l)));
    setModificat(true);
    setMsg({ tip: "ok", text: r.totalNou === pretMasinaBani
      ? "Prețul mașinii a fost împărțit pe linii. Verificați prețurile, apoi salvați."
      : `Prețul a fost împărțit; din cauza rotunjirii la bani pe liniile cu mai multe bucăți, totalul iese ${leiBani(r.totalNou / 100)}. Ajustați un preț dacă trebuie.` });
  }

  // ---------- salvarea, validarea, anularea ----------
  // `navigheaza` = după prima salvare a unui NIR nou, adresa devine /admin/nir/<id>.
  async function salveaza(navigheaza = true): Promise<number | null> {
    const sb = sbBrowser(); if (!sb) return null;
    setMsg(null);
    if (greseli.length) { setMsg({ tip: "eroare", text: greseli[0] }); return null; }
    const goale = linii.length - liniiCompletate.length;
    const p = { ...(nou ? {} : { id: Number(id) }), ...antet,
      comisie: antet.comisie.map((c) => c.trim()).filter(Boolean),
      linii: liniiCompletate.map((l) => ({ nomenclator_id: l.nomenclator_id, cant_document: l.cant_document,
        cant_receptionata: l.cant_receptionata, pret: l.pret, observatii: l.observatii })) };
    setLucreaza(true);
    const { data, error } = await sb.rpc("nir_salveaza", { p });
    setLucreaza(false);
    if (error) { setMsg({ tip: "eroare", text: `Nu s-a salvat: ${error.message}` }); return null; }
    const nid = Number((data as any).id);
    setModificat(false);
    setMsg({ tip: "ok", text: `Ciorna e salvată.${goale ? ` ${goale} linii fără cantitate au fost scoase.` : ""}` });
    if (nou) { if (navigheaza) router.replace(`/admin/nir/${nid}`); }
    else await incarca();
    return nid;
  }

  async function valideaza() {
    const sb = sbBrowser(); if (!sb) return;
    if (!confirm("Validați NIR-ul? Primește numărul următor și NU se mai poate modifica (doar anula, cu motiv).")) return;
    const nid = await salveaza(false);      // întâi se salvează ce e pe ecran
    if (!nid) return;
    setLucreaza(true);
    const { data, error } = await sb.rpc("nir_valideaza", { p_id: nid });
    setLucreaza(false);
    if (error) { setMsg({ tip: "eroare", text: `Nu s-a validat: ${error.message}` }); return; }
    setMsg({ tip: "ok", text: `NIR-ul a fost validat cu numărul ${(data as any).numar}.` });
    if (nou) router.replace(`/admin/nir/${nid}`); else await incarca();
    sus.current?.scrollIntoView({ behavior: "smooth" });
  }

  async function stergeCiorna() {
    const sb = sbBrowser(); if (!sb) return;
    if (!confirm("Ștergeți ciorna? Nu se poate reface.")) return;
    setLucreaza(true);
    const { error } = await sb.rpc("nir_sterge_ciorna", { p_id: Number(id) });
    setLucreaza(false);
    if (error) { setMsg({ tip: "eroare", text: error.message }); return; }
    setModificat(false);
    router.push("/admin/nir");
  }

  async function anuleaza() {
    const sb = sbBrowser(); if (!sb) return;
    const inSaga = stare?.status === "trimis_saga";
    const motiv = prompt(`Motivul anulării NIR-ului nr. ${stare?.numar}:${inSaga ? "\n\nATENȚIE: NIR-ul e deja în SAGA — contabila trebuie să-l șteargă și acolo." : ""}`);
    if (motiv === null) return;
    setLucreaza(true);
    const { error } = await sb.rpc("nir_anuleaza", { p_id: Number(id), p_motiv: motiv });
    setLucreaza(false);
    if (error) { setMsg({ tip: "eroare", text: error.message }); return; }
    setMsg({ tip: "ok", text: `NIR-ul nr. ${stare?.numar} a fost anulat.${inSaga ? " Anunțați contabila să-l șteargă și din SAGA." : ""}` });
    await incarca();
  }

  if (!incarcat) return <p className="text-mut text-sm">Se încarcă…</p>;

  const t = cautArticol.trim().toLowerCase();
  const potriviri = t ? nomenclator.filter((a) => a.activ && (a.denumire.toLowerCase().includes(t) || a.cod_saga.toLowerCase().includes(t))).slice(0, 8) : [];
  const camp = "rounded-lg border-2 border-line px-2.5 py-1.5 w-full outline-none focus:border-acc disabled:bg-paper disabled:text-text";
  const eticheta = "block text-xs text-mut mb-1";

  return (
    <div className="space-y-4" ref={sus}>
      {/* ===== TITLUL ȘI STAREA ===== */}
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <Link href="/admin/nir" className="text-sm text-mut hover:text-acc">← NIR-uri</Link>
          <h1 className="font-disp font-bold text-2xl mt-1 flex items-center gap-3 flex-wrap">
            {nou ? "NIR nou" : stare?.numar ? `NIR nr. ${stare.numar}` : `Ciornă NIR #${id}`}
            {stare && <EtichetaStareNir stare={stare.status} titlu={stare.saga_eroare} />}
          </h1>
          <p className="text-sm text-mut mt-1">Notă de recepție și constatare de diferențe — PIESE AUTO PAS SRL</p>
        </div>
      </div>

      {stare?.status === "anulat" && (
        <div className="card p-3 text-sm border-2 border-line">Anulat{stare.anulat_la ? ` la ${new Date(stare.anulat_la).toLocaleString("ro-RO")}` : ""}. Motiv: <b>{stare.motiv_anulare}</b></div>
      )}
      {stare && stare.status !== "draft" && stare.status !== "anulat" && (
        <div className="card p-3 text-sm bg-paper">Validat{stare.validat_la ? ` la ${new Date(stare.validat_la).toLocaleString("ro-RO")}` : ""} — conținutul nu se mai modifică. Pentru o corectură: anulați NIR-ul (cu motiv) și faceți altul.</div>
      )}
      {msg && (
        <div role="status" className={`card p-3 text-sm border-2 ${msg.tip === "ok" ? "border-ok/30 bg-ok/10 text-ok" : "border-red-300 bg-red-50 text-red-800"}`}>{msg.text}</div>
      )}

      {/* ===== ANTETUL ===== */}
      <fieldset disabled={!editabil || lucreaza} className="card p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
        <legend className="sr-only">Antetul NIR-ului</legend>
        <label><span className={eticheta}>Data NIR</span>
          <input type="date" value={antet.data} onChange={(e) => pune("data", e.target.value)} className={camp} /></label>
        <label className="sm:col-span-1 lg:col-span-3"><span className={eticheta}>Furnizor (nume / firmă) *</span>
          <input value={antet.furnizor_nume} onChange={(e) => pune("furnizor_nume", e.target.value)} maxLength={200} className={camp} placeholder="ex. Popescu Ion" /></label>
        <label><span className={eticheta}>CNP / CIF furnizor</span>
          <input value={antet.furnizor_cod} onChange={(e) => pune("furnizor_cod", e.target.value)} maxLength={20} inputMode="numeric" className={camp} /></label>
        <label className="sm:col-span-1 lg:col-span-3"><span className={eticheta}>Adresa furnizorului</span>
          <input value={antet.furnizor_adresa} onChange={(e) => pune("furnizor_adresa", e.target.value)} maxLength={300} className={camp} /></label>
        <label><span className={eticheta}>Document însoțitor</span>
          <select value={antet.doc_tip} onChange={(e) => pune("doc_tip", e.target.value)} className={camp}>
            <option value="">—</option>
            {TIPURI_DOCUMENT.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select></label>
        <label><span className={eticheta}>Nr. document</span>
          <input value={antet.doc_numar} onChange={(e) => pune("doc_numar", e.target.value)} maxLength={50} className={camp} /></label>
        <label><span className={eticheta}>Data documentului</span>
          <input type="date" value={antet.doc_data} onChange={(e) => pune("doc_data", e.target.value)} className={camp} /></label>
        <label><span className={eticheta}>Auto nr.</span>
          <input value={antet.auto_nr} onChange={(e) => pune("auto_nr", e.target.value)} maxLength={20} className={camp} /></label>
        <label className="lg:col-span-2"><span className={eticheta}>Delegat</span>
          <input value={antet.delegat} onChange={(e) => pune("delegat", e.target.value)} maxLength={100} className={camp} /></label>
        <label className="lg:col-span-2"><span className={eticheta}>Gestiunea</span>
          <input value={antet.gestiune} onChange={(e) => pune("gestiune", e.target.value)} maxLength={50} className={camp} placeholder="de confirmat cu contabila" /></label>
      </fieldset>

      {/* ===== MAȘINA ȘI PREȚUL EI ===== */}
      <fieldset disabled={!editabil || lucreaza} className="card p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
        <legend className="font-disp font-semibold text-[13px] px-1">Mașina din care provin piesele</legend>
        <label className="lg:col-span-2"><span className={eticheta}>Din „Mașini la dezmembrat” (opțional)</span>
          <select value={antet.vehicul_id} onChange={(e) => alegeVehicul(e.target.value)} className={camp}>
            <option value="">— fără legătură —</option>
            {vehicule.map((v) => <option key={v.id} value={v.id}>{v.nume}</option>)}
          </select></label>
        <label className="lg:col-span-2"><span className={eticheta}>Descrierea mașinii (apare pe NIR)</span>
          <input value={antet.vehicul_descriere} onChange={(e) => pune("vehicul_descriere", e.target.value)} maxLength={200} className={camp} placeholder="ex. Ford Mondeo 2.0 TDCi 2012" /></label>
        <label><span className={eticheta}>VIN</span>
          <input value={antet.vin} onChange={(e) => pune("vin", e.target.value.toUpperCase())} maxLength={17} className={`${camp} font-mono`} /></label>
        <label><span className={eticheta}>Nr. înmatriculare</span>
          <input value={antet.nr_inmatriculare} onChange={(e) => pune("nr_inmatriculare", e.target.value.toUpperCase())} maxLength={15} className={camp} /></label>
        <label><span className={eticheta}>Preț de achiziție (lei)</span>
          <input value={antet.pret_achizitie} onChange={(e) => pune("pret_achizitie", e.target.value)} inputMode="decimal" className={camp} placeholder="ex. 3700" /></label>
        {editabil && (
          <div className="flex flex-col justify-end gap-1.5">
            <span className={eticheta}>Împarte prețul mașinii pe piese</span>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => repartizeazaPret("cantitati")} className="rounded-lg border-2 border-line px-2.5 py-1.5 text-xs font-semibold hover:border-acc"
                title="Fiecare bucată primește aceeași parte">pe bucăți</button>
              <button type="button" onClick={() => repartizeazaPret("valori")} className="rounded-lg border-2 border-line px-2.5 py-1.5 text-xs font-semibold hover:border-acc"
                title="Valorile scrise deja se scalează ca suma lor să dea prețul mașinii">după valorile scrise</button>
            </div>
          </div>
        )}
      </fieldset>

      {/* ===== LINIILE ===== */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <b className="font-disp font-semibold text-[13px] mr-auto">Bunuri recepționate</b>
          {editabil && (
            <>
              <div className="relative">
                <input value={cautArticol} onChange={(e) => setCautArticol(e.target.value)} placeholder="Adaugă articol: caută denumire sau cod"
                  className="rounded-lg border-2 border-line px-3 py-1.5 text-sm w-72 max-w-full outline-none focus:border-acc" />
                {potriviri.length > 0 && (
                  <div className="absolute z-20 top-full mt-1 inset-x-0 bg-white border border-line rounded-xl shadow-card overflow-hidden">
                    {potriviri.map((a) => (
                      <button key={a.id} type="button" onClick={() => adaugaArticol(a)}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-paper flex justify-between gap-3">
                        <span>{a.denumire}</span><span className="text-mut font-mono text-xs">{a.cod_saga}</span></button>
                    ))}
                  </div>
                )}
              </div>
              <button type="button" onClick={adaugaSetStandard} className="rounded-lg border-2 border-line px-3 py-1.5 text-sm font-semibold hover:border-acc">
                + Setul standard de dezmembrare</button>
            </>
          )}
        </div>
        {linii.length === 0 ? (
          <p className="text-sm text-mut py-6 text-center">Nicio linie încă. {editabil && "Adăugați articole din nomenclator sau setul standard."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tabel-carduri w-full text-sm md:min-w-[980px]">
              <thead><tr className="text-left text-mut text-xs border-b border-line">
                <th className="px-2 py-2">Nr.</th><th className="px-2 py-2">Denumire / cod SAGA</th><th className="px-2 py-2">U/M</th>
                <th className="px-2 py-2">Cant. document</th><th className="px-2 py-2">Cant. recepționată</th><th className="px-2 py-2">Dif.</th>
                <th className="px-2 py-2">Preț unitar</th><th className="px-2 py-2 text-right">Valoare</th><th className="px-2 py-2">Observații (piesa concretă)</th>
                {editabil && <th className="px-2 py-2"></th>}</tr></thead>
              <tbody className="divide-y divide-line">
                {linii.map((l, i) => {
                  const v = valoareBani(l.cant_receptionata, l.pret);
                  const dif = diferentaCantitate(l.cant_document, l.cant_receptionata);
                  const gol = l.cant_receptionata.trim() === "";
                  return (
                    <tr key={l.cheie} className={gol ? "opacity-60" : ""}>
                      <td data-eticheta="Nr." className="px-2 py-1.5 text-mut">{i + 1}</td>
                      <td data-eticheta="Articol" className="px-2 py-1.5"><b className="font-semibold">{l.denumire}</b>
                        <span className="block text-xs text-mut font-mono">{l.cod_saga}</span></td>
                      <td data-eticheta="U/M" className="px-2 py-1.5 text-mut">{l.um}</td>
                      <td data-eticheta="Cant. document" className="px-2 py-1.5">
                        <input value={l.cant_document} onChange={(e) => puneLinie(l.cheie, "cant_document", e.target.value)} disabled={!editabil}
                          inputMode="decimal" className={`${camp} w-20`} aria-label={`cantitate document, ${l.denumire}`} /></td>
                      <td data-eticheta="Cant. recepționată" className="px-2 py-1.5">
                        <input value={l.cant_receptionata} onChange={(e) => puneLinie(l.cheie, "cant_receptionata", e.target.value)} disabled={!editabil}
                          inputMode="decimal" className={`${camp} w-20`} aria-label={`cantitate recepționată, ${l.denumire}`} /></td>
                      <td data-eticheta="Diferență" className={`px-2 py-1.5 font-semibold ${dif && dif !== "0" ? "text-red-700" : "text-mut"}`}>{dif ?? "—"}</td>
                      <td data-eticheta="Preț unitar" className="px-2 py-1.5">
                        <input value={l.pret} onChange={(e) => puneLinie(l.cheie, "pret", e.target.value)} disabled={!editabil}
                          inputMode="decimal" className={`${camp} w-28`} aria-label={`preț, ${l.denumire}`} /></td>
                      <td data-eticheta="Valoare" className="px-2 py-1.5 text-right font-disp font-semibold whitespace-nowrap">{v === null ? "—" : leiBani(v / 100)}</td>
                      <td data-eticheta="Observații" className="px-2 py-1.5">
                        <input value={l.observatii} onChange={(e) => puneLinie(l.cheie, "observatii", e.target.value)} disabled={!editabil}
                          maxLength={300} className={`${camp} min-w-[180px]`} placeholder="ex. far stânga" aria-label={`observații, ${l.denumire}`} /></td>
                      {editabil && <td className="px-2 py-1.5"><button type="button" onClick={() => scoateLinie(l.cheie)}
                        className="text-red-700 text-xs font-semibold hover:underline" aria-label={`scoate ${l.denumire}`}>Scoate</button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap justify-end items-baseline gap-x-6 gap-y-1 text-sm border-t border-line pt-3">
          {editabil && linii.length > liniiCompletate.length && (
            <span className="text-xs text-mut mr-auto">{linii.length - liniiCompletate.length} linii fără cantitate — nu se salvează.</span>
          )}
          <span>TOTAL: <b className="font-disp text-lg">{leiBani((editabil ? total : Math.round((stare?.total ?? 0) * 100)) / 100)}</b></span>
        </div>
        {pretMasinaBani !== null && diferentaFataDeMasina !== 0 && (
          <div className="rounded-lg border-2 border-amber-300 bg-amber-50 text-amber-800 p-2.5 text-sm">
            Totalul pieselor ({leiBani(total / 100)}) diferă de prețul mașinii ({leiBani(pretMasinaBani / 100)}) cu {leiBani(diferentaFataDeMasina / 100)}.
            Nu e o blocare: regula exactă (dacă totalul trebuie să fie egal cu prețul) o confirmă contabila.
          </div>
        )}
      </div>

      {/* ===== RECEPȚIA ===== */}
      <fieldset disabled={!editabil || lucreaza} className="card p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
        <legend className="font-disp font-semibold text-[13px] px-1">Comisia de recepție și gestiunea</legend>
        {antet.comisie.map((c, i) => (
          <label key={i}><span className={eticheta}>Membru comisie {i + 1}</span>
            <input value={c} maxLength={100} className={camp}
              onChange={(e) => { const v = [...antet.comisie]; v[i] = e.target.value; setAntet((a) => ({ ...a, comisie: v })); setModificat(true); }} /></label>
        ))}
        <label><span className={eticheta}>Primit în gestiune (nume)</span>
          <input value={antet.primit_gestiune_nume} onChange={(e) => pune("primit_gestiune_nume", e.target.value)} maxLength={100} className={camp} /></label>
        <label className="sm:col-span-2 lg:col-span-4"><span className={eticheta}>Observații / constatări</span>
          <textarea value={antet.observatii} onChange={(e) => pune("observatii", e.target.value)} maxLength={1000} rows={2} className={camp} /></label>
      </fieldset>

      {/* ===== ACȚIUNILE ===== */}
      <div className="flex flex-wrap gap-2 sticky bottom-0 bg-paper/95 py-3 border-t border-line z-10">
        {editabil ? (
          <>
            <button onClick={() => salveaza()} disabled={lucreaza} className="rounded-xl border-2 border-line bg-white px-4 py-2.5 text-sm font-semibold hover:border-acc disabled:opacity-50">
              {lucreaza ? "Se lucrează…" : "Salvează ciorna"}</button>
            <button onClick={valideaza} disabled={lucreaza} className="btn-acc !py-2.5 !px-4 text-sm disabled:opacity-50">Validează NIR-ul</button>
            {!nou && <button onClick={stergeCiorna} disabled={lucreaza} className="ml-auto rounded-xl border-2 border-red-300 text-red-800 px-4 py-2.5 text-sm font-semibold hover:bg-red-50 disabled:opacity-50">Șterge ciorna</button>}
          </>
        ) : stare?.status !== "anulat" ? (
          <button onClick={anuleaza} disabled={lucreaza} className="rounded-xl border-2 border-red-300 text-red-800 px-4 py-2.5 text-sm font-semibold hover:bg-red-50 disabled:opacity-50">Anulează NIR-ul…</button>
        ) : null}
        {brut && !modificat && (
          <button onClick={() => tiparesteNir(brut)} className="rounded-xl border-2 border-line bg-white px-4 py-2.5 text-sm font-semibold hover:border-acc">Tipărește</button>
        )}
        {brut && brut.status !== "draft" && brut.status !== "anulat" && (
          <button onClick={async () => { const e = await descarcaXmlNir(brut); if (e) setMsg({ tip: "eroare", text: `XML-ul nu se poate construi: ${e}` }); }}
            className="rounded-xl border-2 border-line bg-white px-4 py-2.5 text-sm font-semibold hover:border-acc"
            title="Descarcă exact fișierul care ar pleca în SAGA. Nu trimite nimic.">Previzualizează XML-ul</button>
        )}
        {modificat && <span className="self-center text-xs text-amber-800 font-semibold">Modificări nesalvate</span>}
      </div>

      {/* ===== SAGA ===== */}
      {brut && brut.status !== "draft" && brut.status !== "anulat" && <PanouSagaNir n={brut} laSchimbare={incarca} />}

      {/* ===== ISTORICUL ===== */}
      {istoric.length > 0 && (
        <details className="card p-4 text-sm">
          <summary className="font-disp font-semibold text-[13px] cursor-pointer">Istoric ({istoric.length})</summary>
          <ul className="mt-2 divide-y divide-line">
            {istoric.map((h) => (
              <li key={h.id} className="py-1.5 flex flex-wrap gap-x-3">
                <span className="text-mut">{new Date(h.la).toLocaleString("ro-RO")}</span>
                <b>{h.actiune === "linii" ? "liniile modificate" : h.actiune}</b>
                <span className="text-mut">{h.de_email ?? "sistem"}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
