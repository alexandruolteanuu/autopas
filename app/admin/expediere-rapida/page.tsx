"use client";
// EXPEDIERE RAPIDĂ — comandă + AWB + etichetă pentru vânzările de pe OLX / telefon / Facebook.
//
// Gândit pentru tastatură, pe calculator: lipești mesajul clientului (câmpurile se
// completează singure), cauți piesa (Enter o adaugă), alegi greutatea, Ctrl+Enter.
// Totul pe server, într-o singură cerere (`/api/expediere-rapida`): comanda în bază
// (migrarea 64), apoi AWB-ul prin același motor ca butonul din comandă.
//
// BANI (decizia proprietarului, 15 decembrie 2026): rambursul = DOAR piesele;
// transportul îl plătește clientul direct la FAN. Câmpul „Transport” e informativ.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { sbBrowser } from "@/lib/supabase";
import { parseazaMesaj } from "@/lib/parsare-mesaj";
import AlegeAdresa, { adresaText, type Adresa } from "@/components/AlegeAdresa";
import SelectorPiese, { totalRanduri, type RandPiesa } from "@/components/admin/SelectorPiese";

type Sursa = "olx" | "telefon" | "facebook" | "altele";
const SURSE: { id: Sursa; t: string }[] = [
  { id: "olx", t: "OLX" }, { id: "telefon", t: "Telefon" }, { id: "facebook", t: "Facebook" }, { id: "altele", t: "Altele" },
];
const GREUTATI = [1, 5, 15, 30];

type Anterior = { numar: string; nume: string; telefon: string; email: string; adresa: string; oras: string; judet: string };
type Rezultat = { id: number; numar: string; awb: string | null; eroareAwb?: string };

const camp = "w-full mt-0.5 rounded-lg border-2 border-line px-2.5 py-1.5 text-sm text-ink outline-none focus:border-acc";
const eticheta = "block text-[11px] text-mut";
const n = (v: string) => Number(String(v).replace(",", ".").trim() || NaN);
const bani = (x: number) => `${(Math.round(x * 100) / 100).toFixed(2).replace(".", ",")} lei`;
const cheieNoua = () => (typeof crypto !== "undefined" && "randomUUID" in crypto)
  ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const ADRESA_GOALA: Adresa = { judet: "", localitate: "", strada: "", numar: "" };

async function token() {
  const sb = sbBrowser();
  return sb ? (await sb.auth.getSession()).data.session?.access_token ?? null : null;
}

/** Eticheta PDF într-o fereastră deschisă DEJA (deschisă după un `await`, browserul ar bloca-o). */
async function arataEticheta(w: Window | null, comandaId: number, awb: string): Promise<string | null> {
  const t = await token();
  const r = t ? await fetch(`/api/awb?comanda_id=${comandaId}`, { headers: { Authorization: `Bearer ${t}` } }) : null;
  if (!r || !r.ok || !(r.headers.get("content-type") ?? "").includes("pdf")) {
    w?.close();
    const j = r ? await r.json().catch(() => null) : null;
    return j?.eroare ?? "Eticheta nu s-a putut descărca. Deschide comanda și apasă „Printează eticheta”.";
  }
  const url = URL.createObjectURL(await r.blob());
  if (w) w.location.href = url;
  else { const a = document.createElement("a"); a.href = url; a.download = `AWB-${awb}.pdf`; a.click(); }
  return null;
}

export default function ExpediereRapida() {
  const [sursa, setSursa] = useState<Sursa>("olx");
  const [mesaj, setMesaj] = useState("");
  const [nume, setNume] = useState("");
  const [telefon, setTelefon] = useState("");
  const [adresa, setAdresa] = useState<Adresa>(ADRESA_GOALA);
  const [anterior, setAnterior] = useState<Anterior | null>(null);
  const [randuri, setRanduri] = useState<RandPiesa[]>([]);
  const [transport, setTransport] = useState("");
  const [ramburs, setRamburs] = useState("");
  const [rambursManual, setRambursManual] = useState(false);
  const [greutate, setGreutate] = useState("");
  const [colete, setColete] = useState("1");
  const [observatii, setObservatii] = useState("");
  const [lucru, setLucru] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bun: boolean } | null>(null);
  const [esuat, setEsuat] = useState<Rezultat | null>(null);
  const [cheie, setCheie] = useState(cheieNoua);
  const refMesaj = useRef<HTMLTextAreaElement>(null);
  const refCauta = useRef<HTMLInputElement>(null);
  const trimis = useRef(false); // blochează și apăsările din același moment (înainte de re-randare)

  const totalPiese = useMemo(() => totalRanduri(randuri), [randuri]);
  // Rambursul urmează piesele, până când operatorul îl scrie de mână.
  useEffect(() => {
    if (!rambursManual) setRamburs(totalPiese ? String(Math.round(totalPiese * 100) / 100) : "");
  }, [totalPiese, rambursManual]);

  useEffect(() => { refMesaj.current?.focus(); }, []);

  // ---- mesajul lipit -> câmpuri ----
  function completeaza(text: string) {
    const d = parseazaMesaj(text);
    if (d.nume) setNume(d.nume);
    if (d.telefon) { setTelefon(d.telefon); cautaAnterior(d.telefon); }
    if (d.judet || d.localitate || d.adresa)
      setAdresa((a) => ({
        judet: d.judet ?? a.judet, localitate: d.localitate ?? (d.judet ? "" : a.localitate),
        strada: d.adresa ?? a.strada, numar: d.adresa ? "" : a.numar,
      }));
  }

  // ---- clientul cunoscut, după telefon ----
  async function cautaAnterior(tel: string) {
    if (tel.replace(/\D/g, "").length < 9) { setAnterior(null); return; }
    const sb = sbBrowser(); if (!sb) return;
    const { data } = await sb.rpc("client_dupa_telefon", { p_telefon: tel });
    setAnterior(((data ?? []) as Anterior[])[0] ?? null);
  }
  function folosesteAnterior() {
    if (!anterior) return;
    setNume(anterior.nume);
    setAdresa({ judet: anterior.judet, localitate: anterior.oras, strada: anterior.adresa, numar: "" });
    setAnterior(null);
    refCauta.current?.focus();
  }


  // ---- trimiterea ----
  const goleste = useCallback(() => {
    setMesaj(""); setNume(""); setTelefon(""); setAdresa(ADRESA_GOALA); setAnterior(null);
    setRanduri([]); setTransport(""); setRamburs(""); setRambursManual(false);
    setGreutate(""); setColete("1"); setObservatii(""); setEsuat(null); setCheie(cheieNoua());
    setTimeout(() => refMesaj.current?.focus(), 0);
  }, []);

  const colet = () => ({ colete: colete, greutate: greutate, ramburs: ramburs, observatii,
    lungime: "", latime: "", inaltime: "" });

  async function genereaza() {
    if (trimis.current || lucru) return;
    const lipsa: string[] = [];
    if (!nume.trim()) lipsa.push("numele");
    if (telefon.replace(/\D/g, "").length < 10) lipsa.push("telefonul");
    if (!adresa.judet || !adresa.localitate) lipsa.push("județul și localitatea");
    if (!adresaText(adresa)) lipsa.push("adresa");
    if (!randuri.length) lipsa.push("cel puțin o piesă");
    if (randuri.some((r) => !(n(r.pret) >= 0))) lipsa.push("prețul fiecărei piese");
    if (!(n(greutate) > 0)) lipsa.push("greutatea");
    if (!(n(ramburs) >= 0)) lipsa.push("rambursul");
    if (lipsa.length) { setMsg({ text: `Completează ${lipsa.join(", ")}.`, bun: false }); return; }

    trimis.current = true; setLucru(true); setMsg(null); setEsuat(null);
    // Fereastra etichetei se deschide ACUM, cât suntem încă în clicul omului.
    const w = window.open("", "_blank");
    try {
      const t = await token();
      if (!t) { w?.close(); setMsg({ text: "Sesiunea a expirat. Autentifică-te din nou.", bun: false }); return; }
      const r = await fetch("/api/expediere-rapida", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
        body: JSON.stringify({
          cheie, sursa,
          client: { nume, telefon, adresa: adresaText(adresa), oras: adresa.localitate, judet: adresa.judet, observatii: "" },
          items: randuri.map((x) => ({ id: x.id, pret: x.pret, cantitate: x.cantitate })),
          transport, colet: colet(),
        }),
      });
      const j = await r.json().catch(() => ({ ok: false, eroare: `Serverul a răspuns cu ${r.status}.` }));
      if (!j.ok) { w?.close(); setMsg({ text: j.eroare ?? "Nu s-a putut crea comanda.", bun: false }); return; }
      if (!j.awb || j.eroareAwb) {
        // Comanda e salvată; doar AWB-ul a picat. Formularul NU se golește.
        w?.close();
        setEsuat({ id: j.id, numar: j.numar, awb: j.awb ?? null, eroareAwb: j.eroareAwb });
        setMsg({ text: `Comanda ${j.numar} e salvată, dar AWB-ul NU s-a generat: ${j.eroareAwb ?? "motiv necunoscut"}`, bun: false });
        return;
      }
      const e = await arataEticheta(w, j.id, j.awb);
      setMsg({ text: `✓ AWB ${j.awb} generat pentru ${j.numar}.${e ? ` ${e}` : ""}`, bun: !e });
      goleste();
    } catch (e) {
      w?.close();
      // Rețeaua a căzut: cheia rămâne aceeași, deci „Generează” din nou NU dublează comanda.
      setMsg({ text: `Legătura cu serverul a căzut (${(e as Error).message}). Apasă din nou — comanda nu se dublează.`, bun: false });
    } finally {
      trimis.current = false; setLucru(false);
    }
  }

  async function reincearcaAwb() {
    if (!esuat || trimis.current) return;
    trimis.current = true; setLucru(true); setMsg(null);
    const w = window.open("", "_blank");
    try {
      const t = await token();
      const r = await fetch("/api/awb", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
        body: JSON.stringify({ actiune: "genereaza", comanda_id: esuat.id, colet: colet() }),
      });
      const j = await r.json().catch(() => ({ ok: false, eroare: `Serverul a răspuns cu ${r.status}.` }));
      if (!j.ok) { w?.close(); setMsg({ text: `AWB-ul tot nu s-a generat pentru ${esuat.numar}: ${j.eroare}`, bun: false }); return; }
      const e = await arataEticheta(w, esuat.id, j.awb);
      setMsg({ text: `✓ AWB ${j.awb} generat pentru ${esuat.numar}.${e ? ` ${e}` : ""}`, bun: !e });
      goleste();
    } finally {
      trimis.current = false; setLucru(false);
    }
  }

  // Ctrl+Enter (sau Cmd+Enter) de oriunde din pagină.
  const ref = useRef(genereaza); ref.current = esuat ? reincearcaAwb : genereaza;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ref.current(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex items-end justify-between flex-wrap gap-2">
        <div><div className="dim">Comandă + AWB + etichetă, dintr-un singur buton</div>
          <h1 className="font-disp font-bold text-2xl mt-1">Expediere rapidă</h1></div>
        <span className="text-xs text-mut">Ctrl+Enter = Generează · Enter în căutare = adaugă piesa</span>
      </div>

      {msg && (
        <div className={`rounded-lg border-2 px-3 py-2.5 text-sm ${msg.bun ? "border-green-600/40 bg-green-50 text-green-800" : "border-red-600/40 bg-red-50 text-red-800"}`}>
          {msg.text}
          {esuat && (
            <div className="mt-2 flex gap-2 flex-wrap">
              <button type="button" onClick={reincearcaAwb} disabled={lucru} className="btn-acc !py-1.5 !px-4 text-sm disabled:opacity-40">
                {lucru ? "Se generează…" : "Reîncearcă AWB"}</button>
              <Link href={`/admin/comenzi/${esuat.id}`} className="text-sm underline self-center">Deschide comanda {esuat.numar}</Link>
              <button type="button" onClick={goleste} className="text-sm underline self-center">Golește formularul</button>
            </div>
          )}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {/* ---------- STÂNGA: clientul ---------- */}
        <div className="card p-4 space-y-3">
          <div className="flex gap-1.5 flex-wrap" role="radiogroup" aria-label="Sursa">
            {SURSE.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={sursa === s.id} onClick={() => setSursa(s.id)}
                className={`rounded-lg border-2 px-3 py-1 text-sm font-semibold ${sursa === s.id ? "border-acc bg-acc/10" : "border-line text-mut"}`}>
                {s.t}</button>
            ))}
          </div>

          <label className={eticheta}>Lipește mesajul clientului
            <textarea ref={refMesaj} rows={4} value={mesaj} className={camp}
              placeholder={"ex. Popescu Ion, 0722 123 456\nStr. Mare nr. 5, Roman, jud. Neamț"}
              onChange={(e) => setMesaj(e.target.value)}
              onPaste={(e) => { const t = e.clipboardData.getData("text"); setTimeout(() => completeaza(t), 0); }}
              onBlur={() => { if (mesaj.trim() && !nume && !telefon) completeaza(mesaj); }} />
          </label>
          {mesaj.trim() && (
            <button type="button" onClick={() => completeaza(mesaj)} className="text-xs underline text-mut -mt-2">Completează din nou din mesaj</button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className={eticheta}>Nume destinatar *
              <input value={nume} onChange={(e) => setNume(e.target.value)} className={camp} /></label>
            <label className={eticheta}>Telefon *
              <input value={telefon} inputMode="tel" onChange={(e) => setTelefon(e.target.value)}
                onBlur={() => cautaAnterior(telefon)} className={camp} /></label>
          </div>
          {anterior && (
            <div className="rounded-lg border-2 border-acc/40 bg-acc/5 px-3 py-2 text-[13px] flex items-center gap-3">
              <span className="flex-1">Client cunoscut ({anterior.numar}): <b>{anterior.nume}</b>, {anterior.adresa}, {anterior.oras}, {anterior.judet}</span>
              <button type="button" onClick={folosesteAnterior} className="btn-acc !py-1 !px-3 text-xs">Folosește</button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <AlegeAdresa stil="admin" value={adresa} onChange={setAdresa} />
          </div>
          <label className={eticheta}>Observații pe AWB (opțional)
            <input value={observatii} maxLength={200} onChange={(e) => setObservatii(e.target.value)} className={camp} /></label>
        </div>

        {/* ---------- DREAPTA: piesele și coletul ---------- */}
        <div className="card p-4 space-y-3">
          <SelectorPiese ref={refCauta} randuri={randuri} onChange={setRanduri} />

          <div className="grid grid-cols-2 gap-2">
            <label className={eticheta}>Transport (lei, opțional — îl plătește clientul la FAN)
              <input inputMode="decimal" value={transport} onChange={(e) => setTransport(e.target.value)} className={camp} /></label>
            <label className={eticheta}>Ramburs (lei) = piesele {rambursManual && (
              <button type="button" className="underline ml-1" onClick={() => setRambursManual(false)}>recalculează</button>)}
              <input inputMode="decimal" value={ramburs} className={camp}
                onChange={(e) => { setRamburs(e.target.value); setRambursManual(true); }} /></label>
          </div>
          {transport.trim() && n(transport) >= 0 && (
            <p className="text-[11px] text-mut -mt-1">Clientul plătește în total {bani((n(ramburs) || 0) + n(transport))}: {bani(n(ramburs) || 0)} ramburs + {bani(n(transport))} transport, direct la FAN.</p>
          )}

          <div>
            <span className={eticheta}>Greutate (kg) *</span>
            <div className="flex gap-1.5 mt-0.5 items-center flex-wrap">
              {GREUTATI.map((g) => (
                <button key={g} type="button" onClick={() => setGreutate(String(g))}
                  className={`rounded-lg border-2 px-3 py-1 text-sm font-semibold ${n(greutate) === g ? "border-acc bg-acc/10" : "border-line text-mut"}`}>
                  {g} kg</button>
              ))}
              <input inputMode="decimal" value={greutate} onChange={(e) => setGreutate(e.target.value)} placeholder="alt"
                aria-label="Greutate în kg" className={`${camp} !w-20 !mt-0`} />
              <label className="text-[11px] text-mut ml-auto flex items-center gap-1">Colete
                <input type="number" min={1} value={colete} onChange={(e) => setColete(e.target.value)} className={`${camp} !w-16 !mt-0`} /></label>
            </div>
          </div>

          <button type="button" onClick={esuat ? reincearcaAwb : genereaza} disabled={lucru}
            className="btn-acc w-full !py-2.5 text-sm disabled:opacity-40">
            {lucru ? "Se generează…" : esuat ? `Reîncearcă AWB pentru ${esuat.numar} (Ctrl+Enter)` : "Generează AWB și printează (Ctrl+Enter)"}
          </button>
          <p className="text-[11px] text-mut">Fără opțiuni (fără deschidere la livrare, FANbox, asigurare) — ca butonul de AWB din comandă.
            Comanda se creează confirmată și intră în Livrări (AWB) și la facturare.</p>
        </div>
      </div>
    </div>
  );
}
