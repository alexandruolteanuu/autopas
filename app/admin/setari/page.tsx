"use client";
// SETĂRI — datele firmei și prețurile curierilor se salvează în baza de date
// și sunt folosite automat în footer, la checkout și în exportul pentru Saga.
// Tot aici se administrează rolurile echipei.
import { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { sbBrowser, scrieVerificat } from "@/lib/supabase";
import { getSetariBrowser, type Firma, type Curier, FIRMA_IMPLICITA, CURIERI_IMPLICITI } from "@/lib/settings";
import ModVacanta from "@/components/admin/ModVacanta";

type Profil = { id: string; email: string; nume: string | null; role: string };
const ROLURI = [
  { id: "client", t: "Client", d: "doar contul lui de pe site" },
  { id: "operator", t: "Operator depozit", d: "comenzi, produse, cereri, expedieri" },
  { id: "contabil", t: "Contabil", d: "doar comenzi și facturi" },
  { id: "admin", t: "Administrator", d: "acces complet, inclusiv setări" },
];

function SetariInner() {
  // Taburile (bara de sus): firma + vacanța, echipa, livrarea.
  const cerut = useSearchParams().get("tab");
  const tab = cerut === "echipa" || cerut === "livrare" ? cerut : "firma";
  const [firma, setFirma] = useState<Firma>(FIRMA_IMPLICITA);
  const [curieri, setCurieri] = useState<Curier[]>(CURIERI_IMPLICITI);
  const [useri, setUseri] = useState<Profil[]>([]);
  const [msg, setMsg] = useState("");
  const [eAdmin, setEAdmin] = useState(false);
  // Ce se salvează chiar acum: „firma", „curieri" sau id-ul contului căruia i se
  // schimbă rolul. Ține butonul dezactivat cât ține cererea, ca un al doilea
  // click să nu trimită aceleași date încă o dată.
  const [salvez, setSalvez] = useState<string | null>(null);
  // Câte încărcări de date s-au terminat. Numărul ăsta e `key`-ul formularului de
  // firmă și există dintr-un motiv precis (măsurat la 25 august 2026):
  //
  // câmpurile sunt NECONTROLATE (`defaultValue`), iar datele vin asincron, după ce
  // pagina s-a randat cu valorile de rezervă din FIRMA_IMPLICITA. Când sosesc
  // datele reale, React actualizează atributul `value`, dar browserul nu mai
  // sincronizează valoarea AFIȘATĂ, fiindcă inputul e deja „murdar". Rezultatul,
  // văzut în DOM: atributul și `defaultValue` aveau adresa nouă, iar pe ecran
  // rămânea cea veche — adică salvarea reușea, dar operatorul vedea valoarea
  // veche la refresh și credea că s-a pierdut.
  //
  // `key` schimbat = React remontează câmpurile, cu steagul „murdar" resetat, deci
  // ce se vede e ce e în bază. Se schimbă doar când se încarcă date, niciodată în
  // timp ce cineva scrie în formular.
  const [incarcari, setIncarcari] = useState(0);

  const incarca = useCallback(async () => {
    const s = await getSetariBrowser(); setFirma(s.firma); setCurieri(s.curieri);
    const sb = sbBrowser(); if (!sb) return;
    const { data: u } = await sb.auth.getUser();
    if (u.user) {
      const { data: p } = await sb.from("profiles").select("role").eq("id", u.user.id).single();
      setEAdmin(p?.role === "admin");
    }
    const { data } = await sb.from("profiles").select("id,email,nume,role").order("created_at");
    setUseri((data ?? []) as Profil[]);
    setIncarcari((n) => n + 1);
  }, []);
  useEffect(() => { incarca(); }, [incarca]);

  /** Golește cache-ul paginilor publice. `app/layout.tsx` are `revalidate = 300`,
   *  iar datele firmei se citesc pe server — fără asta, subsolul, contactul și
   *  documentele legale ar arăta valoarea veche încă până la 5 minute. */
  async function golesteCache() {
    const sb = sbBrowser();
    const token = sb ? (await sb.auth.getSession()).data.session?.access_token : null;
    if (!token) return;
    await fetch("/api/revalideaza", { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  }

  async function salveaza(cheie: string, valoare: unknown) {
    const sb = sbBrowser()!; setMsg(""); setSalvez(cheie);
    // `scrieVerificat`, nu `error === null`: un UPDATE oprit de RLS întoarce zero
    // rânduri și NICIO eroare, deci varianta veche anunța „salvat" fără să salveze.
    const r = await scrieVerificat(sb.from("settings").update({ valoare }).eq("cheie", cheie));
    if (r.ok) await golesteCache();
    setSalvez(null);
    setMsg(r.ok
      ? "✓ Salvat — se vede imediat pe site."
      : `Nu s-a salvat: ${r.eroare}`);
    if (r.ok) incarca();
  }

  async function schimbaRol(p: Profil, role: string) {
    const sb = sbBrowser()!; setMsg(""); setSalvez(p.id);
    const r = await scrieVerificat(sb.from("profiles").update({ role }).eq("id", p.id));
    setSalvez(null);
    setMsg(r.ok ? `✓ ${p.email} are acum rolul „${role}".` : `Rolul NU s-a schimbat: ${r.eroare}`);
    incarca();
  }

  return (
    <div className="space-y-4">
      <div><div className="dim">Administrare</div><h1 className="font-disp font-bold text-2xl mt-1">Setări</h1>
        {!eAdmin && <p className="text-sm text-yellow-700 bg-yellow-50 border border-yellow-200 rounded-xl px-3 py-2 mt-2">Doar administratorul poate salva modificările de aici.</p>}</div>

      {/* Modul vacanță stă SUS, pe toată lățimea: e singurul comutator de aici
          care oprește vânzarea, deci nu are ce căuta sub datele de facturare. */}
      {tab === "firma" && <ModVacanta eAdmin={eAdmin} />}

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {/* Firma */}
        {tab === "firma" && <form key={incarcari} onSubmit={async (e) => { e.preventDefault();
          const f = new FormData(e.currentTarget);
          const txt = (k: string) => String(f.get(k) ?? "").trim();
          // `...firma` ÎNTÂI: salvarea rescrie tot obiectul din `settings.firma`, deci
          // orice cheie care nu e în formular s-ar pierde. Așa rămâne neatinsă, de
          // exemplu, vechea `serie_factura` („AUTP”), scoasă din formular la pasul 3
          // din docs/saga-plan.md.
          const nou: Firma = { ...firma,
            denumire: String(f.get("denumire")), cui: String(f.get("cui")), reg_com: String(f.get("reg_com")),
            adresa: String(f.get("adresa")), iban: String(f.get("iban")),
            telefon: String(f.get("telefon")), email: String(f.get("email")),
            whatsapp: String(f.get("whatsapp")).replace(/\D/g, ""),
            capital: txt("capital"), banca: txt("banca"), localitate: txt("localitate"),
            judet: txt("judet"), tara: txt("tara").toUpperCase() };
          // Țara: cod de două litere (RO), cum o cere XML-ul SAGA.
          if (nou.tara !== "" && !/^[A-Z]{2}$/.test(nou.tara)) {
            setMsg(`Țara „${nou.tara}” nu e un cod de două litere (de exemplu RO). Nu s-a salvat nimic.`);
            return;
          }
          // Județul se verifică în bază, cu aceeași funcție care îl va traduce în cod
          // pentru factură (`cod_judet`, migrarea 47). Un județ scris greșit s-ar
          // descoperi abia la prima factură; aici se vede pe loc.
          if (nou.judet !== "") {
            const sb = sbBrowser();
            const { data: cod, error } = sb ? await sb.rpc("cod_judet", { p_judet: nou.judet }) : { data: null, error: null };
            if (error) { setMsg(`Nu am putut verifica județul: ${error.message}. Nu s-a salvat nimic.`); return; }
            if (!cod) { setMsg(`Județul „${nou.judet}” nu e recunoscut (scrie-l ca „Neamț” sau „NT”). Nu s-a salvat nimic.`); return; }
          }
          setFirma(nou); salveaza("firma", nou); }}
          className="card p-5 grid gap-3 text-sm">
          <b className="font-disp font-semibold text-[13px]">Date firmă și fiscale</b>
          <p className="text-xs text-mut -mt-1">Apar în subsolul site-ului, pe documentele legale și în exportul pentru Saga. Capitalul, banca, localitatea, județul și țara apar doar pe facturi, nu pe site. Seria facturilor se setează în Facturi → Setări serie.</p>
          <div className="fld"><label>Denumire</label><input name="denumire" defaultValue={firma.denumire} /></div>
          {/* Sediul social — apare în subsol, în certificatul de garanție și în politica GDPR */}
          <div className="fld"><label>Sediu social</label>
            <input name="adresa" defaultValue={firma.adresa} placeholder="Str. …, com. …, jud. …" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="fld"><label>CUI</label><input name="cui" defaultValue={firma.cui} placeholder="RO…" /></div>
            <div className="fld"><label>Reg. Com.</label><input name="reg_com" defaultValue={firma.reg_com} placeholder="J27/…" /></div>
            <div className="fld"><label>Telefon afișat</label><input name="telefon" defaultValue={firma.telefon} /></div>
            <div className="fld"><label>Capital social</label><input name="capital" defaultValue={firma.capital} placeholder="suma și moneda" /></div>
          </div>
          <div className="fld"><label>IBAN</label><input name="iban" defaultValue={firma.iban} placeholder="RO…" /></div>
          <div className="fld"><label>Banca</label><input name="banca" defaultValue={firma.banca} placeholder="numele băncii și sucursala" /></div>
          {/* Localitatea, județul și țara SEPARAT de sediul de mai sus: XML-ul facturii
              pentru SAGA le cere în câmpuri proprii. Nu apar pe site. */}
          <div className="grid grid-cols-2 gap-3">
            <div className="fld"><label>Localitatea sediului</label><input name="localitate" defaultValue={firma.localitate} /></div>
            <div className="fld"><label>Județul sediului</label><input name="judet" defaultValue={firma.judet} placeholder="de ex. Neamț" /></div>
            <div className="fld"><label>Țara <span className="font-normal text-mut">(cod, ex. RO)</span></label><input name="tara" defaultValue={firma.tara} maxLength={2} /></div>
          </div>
          <div className="fld"><label>E-mail comenzi</label><input name="email" type="email" defaultValue={firma.email} /></div>
          <div className="fld"><label>Număr WhatsApp <span className="font-normal text-mut">(format internațional, ex. 40740123456)</span></label>
            <input name="whatsapp" defaultValue={firma.whatsapp} placeholder="40740123456" /></div>
          <p className="text-[11px] text-mut -mt-1">Se aplică instant pe tot site-ul: butonul plutitor, pagina de produs, butoanele din admin.</p>
          <button className="btn-acc" disabled={!eAdmin || salvez !== null}>
            {salvez === "firma" ? "Se salvează…" : "Salvează datele firmei"}</button>
        </form>}

        <div className="space-y-4">
          {/* Curieri */}
          {tab === "livrare" && <form onSubmit={(e) => { e.preventDefault(); salveaza("curieri", curieri); }} className="card p-5 grid gap-3 text-sm">
            <b className="font-disp font-semibold text-[13px]">Curieri și prețuri de livrare</b>
            <p className="text-xs text-mut -mt-1">Se folosesc la checkout — modificarea se vede instant pe site.</p>
            {curieri.map((c, i) => (
              <div key={c.id} className="grid grid-cols-[1fr,90px] gap-2 items-end">
                <div className="fld"><label>{c.nume}</label>
                  <input value={c.detalii} onChange={(e) => { const n = [...curieri]; n[i] = { ...c, detalii: e.target.value }; setCurieri(n); }} /></div>
                <div className="fld"><label>lei</label>
                  <input type="number" step="0.1" value={c.pret}
                    onChange={(e) => { const n = [...curieri]; n[i] = { ...c, pret: Number(e.target.value) }; setCurieri(n); }} /></div>
              </div>
            ))}
            <button className="btn-acc" disabled={!eAdmin || salvez !== null}>
              {salvez === "curieri" ? "Se salvează…" : "Salvează curierii"}</button>
            <p className="text-xs text-mut">Conturile FAN: <Link href="/admin/integrari#fan" className="underline">livrare</Link> · <Link href="/admin/integrari#fan_retur" className="underline">retururi</Link></p>
          </form>}

          {/* Roluri */}
          {tab === "echipa" && <div className="card p-5 text-sm">
            <b className="font-disp font-semibold text-[13px]">Echipa și rolurile</b>
            <p className="text-xs text-mut mt-1">Conturile se creează prin înregistrare pe site; aici le atribui rolul.</p>
            {useri.length <= 1 && (
              <p className="text-[11px] text-yellow-700 bg-yellow-50 border border-yellow-200 rounded-lg px-2.5 py-2 mt-2">
                Dacă vezi doar contul tău, rulează migrarea <b>admin-fix.sql</b> — până atunci baza de date nu îi arată adminului ceilalți utilizatori.</p>
            )}
            <div className="mt-3 divide-y divide-line">
              {useri.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center gap-3">
                  <span className="flex-1 min-w-0 truncate">{u.email}{u.nume ? <span className="text-mut"> · {u.nume}</span> : null}</span>
                  <select value={u.role} onChange={(e) => schimbaRol(u, e.target.value)} disabled={!eAdmin || salvez !== null}
                    className="rounded-lg border-2 border-line px-2 py-1 text-xs bg-white disabled:opacity-50">
                    {ROLURI.map((r) => <option key={r.id} value={r.id}>{r.t}</option>)}
                  </select>
                </div>
              ))}
            </div>
            <ul className="mt-3 space-y-0.5 text-[11px] text-mut">
              {ROLURI.map((r) => <li key={r.id}>• <b>{r.t}</b> — {r.d}</li>)}
            </ul>
          </div>}
        </div>
      </div>
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  );
}

export default function Setari() {
  return <Suspense fallback={<div className="text-mut">Se încarcă…</div>}><SetariInner /></Suspense>;
}
