"use client";
// ============================================================
// NIR — crearea, editarea (cât e ciornă), validarea și anularea unui NIR (docs/nir-saga.md).
//
// Formularul e un flux scurt, în 4 pași: 1. de la cine · 2. mașina · 3. piesele · 4. semnăturile.
//   · Piesele: toate articolele active din nomenclator sunt deja pe ecran, în ordine alfabetică, cu
//     căutare (denumire sau cod) — adminul doar pune cantitatea
//     (+ / −). Rândurile fără cantitate nu se salvează.
//   · Prețul: implicit se ÎMPARTE AUTOMAT prețul mașinii pe bucăți; un preț scris de mână trece pe
//     „prețuri de mână” (cu butonul „Potrivește totalul la prețul mașinii”).
//   · Ce se repetă se completează singur: comisia și „primit în gestiune” (din ultimul NIR), gestiunea
//     (din Integrări → Saga — NIR), data documentului (= data NIR-ului).
//   · Câmpurile rare (date, tipul documentului, gestiune, auto nr., delegat) stau sub „Alte date”.
//
// Browserul trimite doar ce a scris adminul. Valoarea fiecărei linii și totalul le recalculează baza
// (`nir_salveaza`), numărul îl dă baza la validare (`nir_valideaza`). Calculele de aici (lib/nir-calcul.mjs)
// sunt doar ca cifrele să se vadă pe loc. După validare pagina devine doar de citit.
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { sbBrowser, citesteTot } from "@/lib/supabase";
import { valoareBani, totalBani, repartizeaza, cantitate, pret, citesteZecimal, TIPURI_DOCUMENT } from "@/lib/nir-calcul.mjs";
import { EtichetaStareNir, leiBani, type StareNir } from "@/components/admin/NirStare";
import { PanouSagaNir, tiparesteNir, descarcaXmlNir, type NirComplet } from "@/components/admin/NirSaga";

type Articol = { id: number; denumire: string; cod_saga: string; um: string; activ: boolean; ordine: number };
type Vehicul = { id: number; nume: string; cost_achizitie: number | null };
type Linie = { nomenclator_id: number; denumire: string; cod_saga: string; um: string;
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
  doc_numar: "", doc_data: aziRo(), auto_nr: "", delegat: "", vehicul_id: "", vehicul_descriere: "", vin: "",
  nr_inmatriculare: "", pret_achizitie: "", comisie: ["", "", ""], primit_gestiune_nume: "", gestiune: "", observatii: "" };
const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
// Numerele venite din bază („10.5000”) se arată fără zerourile de la coadă.
const nr = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""));
const dataRo = (v: string) => (v ? v.split("-").reverse().join(".") : "");
const alfabetic = (x: { denumire: string }, y: { denumire: string }) => x.denumire.localeCompare(y.denumire, "ro");
const linieDin = (a: Articol): Linie => ({ nomenclator_id: a.id, denumire: a.denumire, cod_saga: a.cod_saga, um: a.um,
  cant_document: "", cant_receptionata: "", pret: "", observatii: "" });
const pusa = (l: Linie) => l.cant_receptionata.trim() !== "";
const TIPURI = TIPURI_DOCUMENT as [string, string][];

export default function PaginaNir() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const nou = id === "nou";
  const [antet, setAntet] = useState<Antet>(ANTET_GOL);
  const [linii, setLinii] = useState<Linie[]>([]);
  const [stare, setStare] = useState<Stare | null>(null);
  const [istoric, setIstoric] = useState<Istoric[]>([]);
  const [vehicule, setVehicule] = useState<Vehicul[]>([]);
  const [incarcat, setIncarcat] = useState(false);
  const [lucreaza, setLucreaza] = useState(false);
  const [msg, setMsg] = useState<{ tip: "ok" | "eroare"; text: string } | null>(null);
  const [cauta, setCauta] = useState("");
  const [doarPuse, setDoarPuse] = useState(false);
  const [pretAuto, setPretAuto] = useState(nou);        // împărțirea automată a prețului mașinii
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
    setVehicule(veh);
    // Piesele apar în ordine alfabetică (și cele adăugate mai târziu din nomenclator).
    const active = nom.filter((a) => a.activ).sort(alfabetic);

    if (nou) {
      // Ce se repetă: comisia și „primit în gestiune” din ultimul NIR, gestiunea din setările NIR.
      const [{ data: ultim }, { data: s }] = await Promise.all([
        sb.from("nir").select("comisie,primit_gestiune_nume,gestiune").order("id", { ascending: false }).limit(1).maybeSingle(),
        sb.from("settings").select("valoare").eq("cheie", "integrari").maybeSingle(),
      ]);
      const u = (ultim ?? {}) as { comisie?: string[]; primit_gestiune_nume?: string; gestiune?: string };
      const comisie = [...(u.comisie ?? [])];
      while (comisie.length < 3) comisie.push("");
      setAntet({ ...ANTET_GOL, comisie, primit_gestiune_nume: txt(u.primit_gestiune_nume),
        gestiune: txt((s as any)?.valoare?.nir?.gestiune) || txt(u.gestiune) });
      setLinii(active.map(linieDin));
      setIncarcat(true);
      return;
    }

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
    // Liniile salvate, apoi (la o ciornă) restul articolelor active, goale — ca lista să fie completă.
    const salvate = ((l ?? []) as any[]).map((x): Linie => ({ nomenclator_id: x.nomenclator_id, denumire: x.denumire,
      cod_saga: x.cod_saga, um: x.um, cant_document: nr(x.cant_document), cant_receptionata: nr(x.cant_receptionata),
      pret: nr(x.pret), observatii: txt(x.observatii) }));
    const deja = new Set(salvate.map((x) => x.nomenclator_id));
    setLinii(n.status === "draft" ? [...salvate, ...active.filter((a) => !deja.has(a.id)).map(linieDin)].sort(alfabetic) : salvate);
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

  // ---------- calculele ----------
  const pretMasina = citesteZecimal(antet.pret_achizitie, 2);
  const pretMasinaBani = typeof pretMasina === "bigint" ? Number(pretMasina) : null;
  const puse = useMemo(() => linii.filter(pusa), [linii]);
  // Prețurile automate (pe bucăți), când se poate: preț de mașină valid și cantități valide pe toate rândurile puse.
  const automat = useMemo(() => {
    if (!pretAuto || pretMasinaBani === null || puse.length === 0) return null;
    const r = repartizeaza(puse, pretMasinaBani, "cantitati");
    return r.ok ? new Map(puse.map((l, i) => [l.nomenclator_id, r.preturi[i]])) : null;
  }, [pretAuto, pretMasinaBani, puse]);
  const pretDe = useCallback((l: Linie) => (pretAuto ? automat?.get(l.nomenclator_id) ?? "" : l.pret), [pretAuto, automat]);
  const efective = useMemo(() => puse.map((l) => ({ ...l, pret: pretDe(l) })), [puse, pretDe]);
  const total = totalBani(efective);
  const bucati = puse.reduce((s, l) => s + (Number(l.cant_receptionata.replace(",", ".")) || 0), 0);
  const diferentaFataDeMasina = pretMasinaBani !== null && puse.length > 0 ? total - pretMasinaBani : 0;

  const greseli = useMemo(() => {
    const g: string[] = [];
    if (!antet.furnizor_nume.trim()) g.push("Scrieți numele furnizorului (pasul 1).");
    if (antet.pret_achizitie && pretMasinaBani === null) g.push("Prețul mașinii nu e un număr valid (cel mult 2 zecimale).");
    efective.forEach((l) => {
      const c = cantitate(l.cant_receptionata), p = pret(l.pret);
      if (Number.isNaN(c as number)) g.push(`${l.denumire}: cantitatea nu e un număr (cel mult 3 zecimale).`);
      else if (c === BigInt(0)) g.push(`${l.denumire}: cantitatea trebuie să fie mai mare decât 0.`);
      if (Number.isNaN(p as number)) g.push(`${l.denumire}: prețul nu e un număr (cel mult 4 zecimale).`);
      else if (l.pret.trim() === "") g.push(pretAuto
        ? "Scrieți prețul de cumpărare al mașinii (pasul 2) ca să se împartă pe piese, sau alegeți „Prețuri de mână”."
        : `${l.denumire}: lipsește prețul.`);
    });
    return Array.from(new Set(g));
  }, [antet.furnizor_nume, antet.pret_achizitie, pretMasinaBani, efective, pretAuto]);

  // ---------- modificările din formular ----------
  const pune = (k: keyof Antet, v: string) => {
    // Data documentului ține pasul cu data NIR-ului, cât timp adminul n-a schimbat-o separat.
    setAntet((a) => ({ ...a, [k]: v, ...(k === "data" && (a.doc_data === "" || a.doc_data === a.data) ? { doc_data: v } : {}) }));
    setModificat(true);
  };
  const puneLinie = (nid: number, k: keyof Linie, v: string) => {
    setLinii((ls) => ls.map((l) => (l.nomenclator_id === nid ? { ...l, [k]: v } : l))); setModificat(true);
  };
  const schimbaCant = (l: Linie, pas: number) => {
    const c = Number(l.cant_receptionata.replace(",", ".")) || 0;
    const n = Math.max(0, Math.round((c + pas) * 1000) / 1000);
    puneLinie(l.nomenclator_id, "cant_receptionata", n === 0 ? "" : String(n));
  };
  // Trecerea pe „prețuri de mână”: prețurile calculate până atunci rămân scrise pe rânduri.
  const treciLaMana = () => {
    if (!pretAuto) return;
    setLinii((ls) => ls.map((x) => (pusa(x) ? { ...x, pret: automat?.get(x.nomenclator_id) ?? x.pret } : x)));
    setPretAuto(false); setModificat(true);
  };
  const scriePret = (l: Linie, v: string) => {
    if (pretAuto) {
      setLinii((ls) => ls.map((x) => (x.nomenclator_id === l.nomenclator_id ? { ...x, pret: v }
        : pusa(x) ? { ...x, pret: automat?.get(x.nomenclator_id) ?? x.pret } : x)));
      setPretAuto(false); setModificat(true);
    } else puneLinie(l.nomenclator_id, "pret", v);
  };
  const alegeVehicul = (vid: string) => {
    const v = vehicule.find((x) => String(x.id) === vid);
    setAntet((a) => ({ ...a, vehicul_id: vid, vehicul_descriere: v ? v.nume : a.vehicul_descriere,
      pret_achizitie: v?.cost_achizitie != null ? nr(v.cost_achizitie) : a.pret_achizitie }));
    setModificat(true);
  };
  function potrivesteLaMasina() {
    setMsg(null);
    if (pretMasinaBani === null) { setMsg({ tip: "eroare", text: "Scrieți întâi prețul mașinii (pasul 2)." }); return; }
    const r = repartizeaza(puse, pretMasinaBani, "valori");
    if (!r.ok) { setMsg({ tip: "eroare", text: r.eroare }); return; }
    const m = new Map(puse.map((l, i) => [l.nomenclator_id, r.preturi[i]]));
    setLinii((ls) => ls.map((l) => (m.has(l.nomenclator_id) ? { ...l, pret: m.get(l.nomenclator_id)! } : l)));
    setModificat(true);
    setMsg({ tip: "ok", text: "Prețurile au fost scalate ca totalul să dea prețul mașinii." });
  }

  // ---------- salvarea, validarea, anularea ----------
  // `navigheaza` = după prima salvare a unui NIR nou, adresa devine /admin/nir/<id>.
  async function salveaza(navigheaza = true): Promise<number | null> {
    const sb = sbBrowser(); if (!sb) return null;
    setMsg(null);
    if (greseli.length) { setMsg({ tip: "eroare", text: greseli[0] }); return null; }
    const p = { ...(nou ? {} : { id: Number(id) }), ...antet,
      comisie: antet.comisie.map((c) => c.trim()).filter(Boolean),
      linii: efective.map((l) => ({ nomenclator_id: l.nomenclator_id, cant_document: l.cant_document,
        cant_receptionata: l.cant_receptionata, pret: l.pret, observatii: l.observatii })) };
    setLucreaza(true);
    const { data, error } = await sb.rpc("nir_salveaza", { p });
    setLucreaza(false);
    if (error) { setMsg({ tip: "eroare", text: `Nu s-a salvat: ${error.message}` }); return null; }
    const nid = Number((data as any).id);
    setModificat(false);
    setMsg({ tip: "ok", text: "Ciorna e salvată." });
    if (nou) { if (navigheaza) router.replace(`/admin/nir/${nid}`); }
    else { setPretAuto(false); await incarca(); }
    return nid;
  }

  async function valideaza() {
    const sb = sbBrowser(); if (!sb) return;
    if (greseli.length) { setMsg({ tip: "eroare", text: greseli[0] }); return; }
    if (puse.length === 0) { setMsg({ tip: "eroare", text: "Puneți cantitatea pe cel puțin o piesă (pasul 3)." }); return; }
    if (!confirm(`Validați NIR-ul (${puse.length} articole, ${leiBani(total / 100)})?\n\nPrimește numărul următor și NU se mai poate modifica (doar anula, cu motiv).`)) return;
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

  const t = cauta.trim().toLowerCase();
  // Piesele puse rămân mereu la vedere (și când se caută altceva), ca să nu „dispară”.
  const vizibile = !editabil ? linii : linii.filter((l) => (!doarPuse || pusa(l))
    && (pusa(l) || !t || l.denumire.toLowerCase().includes(t) || l.cod_saga.toLowerCase().includes(t)));
  const camp = "rounded-lg border-2 border-line px-2.5 py-2 w-full outline-none focus:border-acc disabled:bg-paper disabled:text-text";
  const eticheta = "block text-xs text-mut mb-1";
  const titluPas = (n: number, titlu: string, extra?: ReactNode) => (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3">
      <h2 className="font-disp font-semibold text-[15px]">{editabil && <span className="text-mut mr-1.5">{n}.</span>}{titlu}</h2>{extra}
    </div>
  );
  const comisieText = antet.comisie.filter((c) => c.trim()).join(", ");
  const semnaturiCompletate = Boolean(comisieText || antet.primit_gestiune_nume.trim());
  const segment = (activ: boolean) => `rounded-md px-3 py-1.5 font-semibold ${activ ? "bg-ink text-white" : "text-mut hover:text-ink"}`;

  return (
    <div className="space-y-4" ref={sus}>
      {/* ===== TITLUL ȘI STAREA ===== */}
      <div>
        <Link href="/admin/nir" className="text-sm text-mut hover:text-acc">← NIR-uri</Link>
        <h1 className="font-disp font-bold text-2xl mt-1 flex items-center gap-3 flex-wrap">
          {nou ? "NIR nou" : stare?.numar ? `NIR nr. ${stare.numar}` : `Ciornă NIR #${id}`}
          {stare && <EtichetaStareNir stare={stare.status} titlu={stare.saga_eroare} />}
        </h1>
        {nou && <p className="text-sm text-mut mt-1">Furnizorul, mașina și cantitățile pieselor — restul se completează singur.</p>}
      </div>

      {stare?.status === "anulat" && (
        <div className="card p-3 text-sm border-2 border-line">Anulat{stare.anulat_la ? ` la ${new Date(stare.anulat_la).toLocaleString("ro-RO")}` : ""}. Motiv: <b>{stare.motiv_anulare}</b></div>
      )}
      {stare && stare.status !== "draft" && stare.status !== "anulat" && (
        <div className="card p-3 text-sm bg-paper">Validat{stare.validat_la ? ` la ${new Date(stare.validat_la).toLocaleString("ro-RO")}` : ""} — nu se mai modifică. Pentru o corectură: anulați NIR-ul (cu motiv) și faceți altul.</div>
      )}

      {/* ===== 1. DE LA CINE ===== */}
      <fieldset disabled={!editabil || lucreaza} className="card p-4 text-sm">
        {titluPas(1, "De la cine am cumpărat")}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="sm:col-span-2"><span className={eticheta}>Nume furnizor *</span>
            <input value={antet.furnizor_nume} onChange={(e) => pune("furnizor_nume", e.target.value)} maxLength={200} className={camp}
              placeholder="ex. Popescu Ion" autoFocus={nou} /></label>
          <label><span className={eticheta}>CNP / CIF</span>
            <input value={antet.furnizor_cod} onChange={(e) => pune("furnizor_cod", e.target.value.replace(/\s/g, ""))} maxLength={20}
              inputMode="numeric" className={camp} /></label>
          <label><span className={eticheta}>Contract nr.</span>
            <input value={antet.doc_numar} onChange={(e) => pune("doc_numar", e.target.value)} maxLength={50} className={camp} /></label>
          <label className="sm:col-span-2 lg:col-span-4"><span className={eticheta}>Adresa furnizorului</span>
            <input value={antet.furnizor_adresa} onChange={(e) => pune("furnizor_adresa", e.target.value)} maxLength={300} className={camp}
              placeholder="ex. Bicaz, jud. Neamț" /></label>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-mut hover:text-acc select-none">
            Alte date: NIR din {dataRo(antet.data)} · {TIPURI.find(([v]) => v === antet.doc_tip)?.[1] ?? "fără document"}
            {antet.doc_data && antet.doc_data !== antet.data ? ` din ${dataRo(antet.doc_data)}` : ""}
            {antet.gestiune ? ` · gestiunea ${antet.gestiune}` : ""}{antet.auto_nr ? ` · auto ${antet.auto_nr}` : ""}
            {editabil ? " — apăsați pentru a schimba" : ""}
          </summary>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mt-3">
            <label><span className={eticheta}>Data NIR</span>
              <input type="date" value={antet.data} onChange={(e) => pune("data", e.target.value)} className={camp} /></label>
            <label><span className={eticheta}>Document însoțitor</span>
              <select value={antet.doc_tip} onChange={(e) => pune("doc_tip", e.target.value)} className={camp}>
                <option value="">—</option>
                {TIPURI.map(([v, x]) => <option key={v} value={v}>{x}</option>)}
              </select></label>
            <label><span className={eticheta}>Data documentului</span>
              <input type="date" value={antet.doc_data} onChange={(e) => pune("doc_data", e.target.value)} className={camp} /></label>
            <label><span className={eticheta}>Gestiunea</span>
              <input value={antet.gestiune} onChange={(e) => pune("gestiune", e.target.value)} maxLength={50} className={camp} /></label>
            <label><span className={eticheta}>Auto nr.</span>
              <input value={antet.auto_nr} onChange={(e) => pune("auto_nr", e.target.value.toUpperCase())} maxLength={20} className={camp} /></label>
            <label className="lg:col-span-3"><span className={eticheta}>Delegat</span>
              <input value={antet.delegat} onChange={(e) => pune("delegat", e.target.value)} maxLength={100} className={camp} /></label>
          </div>
        </details>
      </fieldset>

      {/* ===== 2. MAȘINA ===== */}
      <fieldset disabled={!editabil || lucreaza} className="card p-4 text-sm">
        {titluPas(2, "Mașina")}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="sm:col-span-2"><span className={eticheta}>Din „Mașini la dezmembrat” (completează singur)</span>
            <select value={antet.vehicul_id} onChange={(e) => alegeVehicul(e.target.value)} className={camp}>
              <option value="">— alta / fără legătură —</option>
              {vehicule.map((v) => <option key={v.id} value={v.id}>{v.nume}</option>)}
            </select></label>
          <label className="sm:col-span-2"><span className={eticheta}>Descrierea mașinii (apare pe NIR)</span>
            <input value={antet.vehicul_descriere} onChange={(e) => pune("vehicul_descriere", e.target.value)} maxLength={200} className={camp}
              placeholder="ex. Ford Mondeo 2.0 TDCi 2012" /></label>
          <label><span className={eticheta}>Preț de cumpărare (lei)</span>
            <input value={antet.pret_achizitie} onChange={(e) => pune("pret_achizitie", e.target.value)} inputMode="decimal"
              className={`${camp} font-semibold`} placeholder="ex. 3700" /></label>
          <label><span className={eticheta}>VIN (opțional)</span>
            <input value={antet.vin} onChange={(e) => pune("vin", e.target.value.toUpperCase().replace(/\s/g, ""))} maxLength={17} className={`${camp} font-mono`} /></label>
          <label><span className={eticheta}>Nr. înmatriculare (opțional)</span>
            <input value={antet.nr_inmatriculare} onChange={(e) => pune("nr_inmatriculare", e.target.value.toUpperCase())} maxLength={15} className={camp} /></label>
        </div>
      </fieldset>

      {/* ===== 3. PIESELE ===== */}
      <div className="card p-4 text-sm">
        {titluPas(3, "Piesele recepționate", editabil && (
          <span className="text-xs text-mut">Puneți doar cantitatea; rândurile fără cantitate nu intră pe NIR.</span>
        ))}

        {editabil && (
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <input value={cauta} onChange={(e) => setCauta(e.target.value)} placeholder="Caută piesa (denumire sau cod)"
              className="rounded-lg border-2 border-line px-3 py-2 w-64 max-w-full outline-none focus:border-acc" />
            <button type="button" onClick={() => setDoarPuse((x) => !x)} aria-pressed={doarPuse}
              className={`rounded-lg border-2 px-3 py-2 font-semibold ${doarPuse ? "border-acc" : "border-line hover:border-acc"}`}>
              {doarPuse ? "✓ " : ""}Doar ce am pus ({puse.length})</button>
            <div className="sm:ml-auto flex flex-wrap items-center gap-1 rounded-lg border-2 border-line p-1" role="radiogroup" aria-label="Cum se pun prețurile">
              <button type="button" role="radio" aria-checked={pretAuto} onClick={() => { if (!pretAuto) { setPretAuto(true); setModificat(true); } }}
                className={segment(pretAuto)} title="Prețul mașinii se împarte egal pe fiecare bucată">Împarte prețul mașinii</button>
              <button type="button" role="radio" aria-checked={!pretAuto} onClick={treciLaMana}
                className={segment(!pretAuto)} title="Scrieți prețul fiecărei piese">Prețuri de mână</button>
            </div>
          </div>
        )}
        {editabil && pretAuto && pretMasinaBani === null && puse.length > 0 && (
          <p className="mb-3 rounded-lg border-2 border-amber-300 bg-amber-50 text-amber-800 p-2.5">
            Scrieți prețul de cumpărare al mașinii (pasul 2): se împarte singur, egal pe fiecare bucată.</p>
        )}

        {vizibile.length === 0 ? (
          <p className="text-mut py-6 text-center">{linii.length === 0
            ? "Nomenclatorul e gol — adăugați articole din „Nomenclator SAGA”." : "Nicio piesă nu se potrivește căutării."}</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {vizibile.map((l) => {
              const e = pusa(l);
              const pr = e ? pretDe(l) : "";
              const v = e ? valoareBani(l.cant_receptionata, pr) : null;
              return (
                <li key={l.nomenclator_id}
                  className={`py-2 px-2 grid gap-x-3 gap-y-2 items-center grid-cols-[1fr_auto] md:grid-cols-[minmax(150px,1.2fr)_auto_130px_110px_minmax(140px,1fr)] ${e ? "bg-paper" : ""}`}>
                  <div className={e ? "" : "text-mut"}>
                    <b className={`font-semibold ${e ? "text-ink" : ""}`}>{l.denumire}</b>
                    <span className="block text-[11px] font-mono">{l.cod_saga} · {l.um}</span>
                  </div>
                  {/* cantitatea, cu + / − mari (pentru tabletă) */}
                  <div className="flex items-center gap-1 justify-self-end md:justify-self-start">
                    {editabil && <button type="button" onClick={() => schimbaCant(l, -1)} disabled={!e || lucreaza} aria-label={`scade ${l.denumire}`}
                      className="h-9 w-9 rounded-lg border-2 border-line bg-white text-lg font-bold leading-none disabled:opacity-30 hover:border-acc">−</button>}
                    <input value={l.cant_receptionata} onChange={(x) => puneLinie(l.nomenclator_id, "cant_receptionata", x.target.value)}
                      disabled={!editabil || lucreaza} inputMode="decimal" placeholder="0" aria-label={`cantitate, ${l.denumire}`}
                      className="h-9 w-14 rounded-lg border-2 border-line bg-white text-center font-semibold outline-none focus:border-acc disabled:bg-transparent disabled:border-transparent" />
                    {editabil && <button type="button" onClick={() => schimbaCant(l, 1)} disabled={lucreaza} aria-label={`adaugă ${l.denumire}`}
                      className="h-9 w-9 rounded-lg border-2 border-line bg-white text-lg font-bold leading-none hover:border-acc">+</button>}
                  </div>
                  {e && (
                    <>
                      <label className="flex items-center gap-1.5">
                        <span className="text-xs text-mut md:hidden">Preț/buc</span>
                        <input value={pr} onChange={(x) => scriePret(l, x.target.value)} disabled={!editabil || lucreaza} inputMode="decimal"
                          aria-label={`preț pe bucată, ${l.denumire}`} placeholder={pretAuto ? "auto" : "preț"}
                          className={`h-9 w-full rounded-lg border-2 border-line bg-white px-2 text-right outline-none focus:border-acc disabled:bg-transparent disabled:border-transparent ${pretAuto ? "text-mut" : ""}`} />
                      </label>
                      <span className="text-right font-disp font-semibold whitespace-nowrap">{v === null ? "—" : leiBani(v / 100)}</span>
                      <input value={l.observatii} onChange={(x) => puneLinie(l.nomenclator_id, "observatii", x.target.value)} disabled={!editabil || lucreaza}
                        maxLength={300} placeholder={editabil ? "detaliu (opțional), ex. stânga față" : ""} aria-label={`observații, ${l.denumire}`}
                        className="col-span-2 md:col-span-1 h-9 rounded-lg border-2 border-line bg-white px-2 text-xs outline-none focus:border-acc disabled:bg-transparent disabled:border-transparent" />
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {editabil && !pretAuto && puse.length > 0 && pretMasinaBani !== null && diferentaFataDeMasina !== 0 && (
          <div className="mt-3 rounded-lg border-2 border-amber-300 bg-amber-50 text-amber-800 p-2.5 flex flex-wrap items-center gap-2">
            <span className="mr-auto">Totalul pieselor ({leiBani(total / 100)}) diferă de prețul mașinii ({leiBani(pretMasinaBani / 100)}) cu {leiBani(diferentaFataDeMasina / 100)}. Nu e o blocare.</span>
            <button type="button" onClick={potrivesteLaMasina} className="rounded-lg border-2 border-amber-400 bg-white px-3 py-1.5 font-semibold">
              Potrivește totalul la prețul mașinii</button>
          </div>
        )}
        {editabil && pretAuto && automat && diferentaFataDeMasina !== 0 && (
          <p className="mt-3 text-xs text-mut">Din rotunjirea la bani pe piesele cu mai multe bucăți, totalul iese cu {leiBani(Math.abs(diferentaFataDeMasina) / 100)} diferit de prețul mașinii.</p>
        )}
      </div>

      {/* ===== 4. SEMNĂTURILE ===== */}
      <fieldset disabled={!editabil || lucreaza} className="card p-4 text-sm">
        <details open={!editabil || !semnaturiCompletate}>
          <summary className="cursor-pointer select-none">
            <span className="font-disp font-semibold text-[15px]">{editabil && <span className="text-mut mr-1.5">4.</span>}Comisia de recepție și observații</span>
            <span className="block text-xs text-mut mt-0.5">
              {semnaturiCompletate
                ? `Comisia: ${comisieText || "—"} · primit în gestiune: ${antet.primit_gestiune_nume || "—"}${nou ? " (ca la NIR-ul anterior)" : ""}${editabil ? " — apăsați pentru a schimba" : ""}`
                : "Se completează o singură dată; NIR-urile următoare le preiau singure."}
            </span>
          </summary>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mt-3">
            {antet.comisie.map((c, i) => (
              <label key={i}><span className={eticheta}>Membru comisie {i + 1}</span>
                <input value={c} maxLength={100} className={camp}
                  onChange={(e) => { const v = [...antet.comisie]; v[i] = e.target.value; setAntet((a) => ({ ...a, comisie: v })); setModificat(true); }} /></label>
            ))}
            <label><span className={eticheta}>Primit în gestiune (nume)</span>
              <input value={antet.primit_gestiune_nume} onChange={(e) => pune("primit_gestiune_nume", e.target.value)} maxLength={100} className={camp} /></label>
            <label className="sm:col-span-2 lg:col-span-4"><span className={eticheta}>Observații / constatări (opțional)</span>
              <textarea value={antet.observatii} onChange={(e) => pune("observatii", e.target.value)} maxLength={1000} rows={2} className={camp} /></label>
          </div>
        </details>
      </fieldset>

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

      {/* ===== BARA DE JOS: totalul, mesajele și acțiunile, mereu la vedere ===== */}
      <div className="sticky bottom-0 z-10 bg-paper/95 backdrop-blur border-t border-line py-3 space-y-2">
        {msg && (
          <div role="status" className={`rounded-lg p-2.5 text-sm border-2 ${msg.tip === "ok" ? "border-ok/30 bg-ok/10 text-ok" : "border-red-300 bg-red-50 text-red-800"}`}>{msg.text}</div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto text-sm leading-tight">
            <span className="text-mut">{editabil ? puse.length : linii.length} articole{editabil && bucati ? ` · ${bucati} buc.` : ""} · </span>
            TOTAL <b className="font-disp text-lg">{leiBani((editabil ? total : Math.round((stare?.total ?? 0) * 100)) / 100)}</b>
            {modificat && <span className="block text-xs text-amber-800 font-semibold">Modificări nesalvate</span>}
          </div>
          {editabil ? (
            <>
              {!nou && <button onClick={stergeCiorna} disabled={lucreaza} className="rounded-xl border-2 border-red-300 text-red-800 px-3 py-2.5 text-sm font-semibold hover:bg-red-50 disabled:opacity-50">Șterge</button>}
              {brut && !modificat && <button onClick={() => tiparesteNir(brut)} className="rounded-xl border-2 border-line bg-white px-3 py-2.5 text-sm font-semibold hover:border-acc">Tipărește</button>}
              <button onClick={() => salveaza()} disabled={lucreaza} className="rounded-xl border-2 border-line bg-white px-4 py-2.5 text-sm font-semibold hover:border-acc disabled:opacity-50">
                {lucreaza ? "Se lucrează…" : "Salvează ciorna"}</button>
              <button onClick={valideaza} disabled={lucreaza} className="btn-acc !py-2.5 !px-5 text-sm disabled:opacity-50">Validează NIR-ul</button>
            </>
          ) : (
            <>
              {brut && <button onClick={() => tiparesteNir(brut)} className="btn-acc !py-2.5 !px-5 text-sm">Tipărește</button>}
              {brut && brut.status !== "anulat" && (
                <button onClick={async () => { const e = await descarcaXmlNir(brut); if (e) setMsg({ tip: "eroare", text: `XML-ul nu se poate construi: ${e}` }); }}
                  className="rounded-xl border-2 border-line bg-white px-3 py-2.5 text-sm font-semibold hover:border-acc"
                  title="Descarcă exact fișierul care ar pleca în SAGA. Nu trimite nimic.">XML pentru SAGA</button>
              )}
              {stare?.status !== "anulat" && (
                <button onClick={anuleaza} disabled={lucreaza} className="rounded-xl border-2 border-red-300 text-red-800 px-3 py-2.5 text-sm font-semibold hover:bg-red-50 disabled:opacity-50">Anulează…</button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
