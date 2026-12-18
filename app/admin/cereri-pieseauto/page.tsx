"use client";
// CERERI PIESEAUTO — cererile cumpărătorilor de pe pieseauto.ro, citite de extensia de Chrome (migrarea 68).
// Acum doar „observare”: se văd cererile; potrivirea cu stocul și ofertele vin în etapele următoare
// (docs/pieseauto-ofertare.md). Dispozitivele și comutatorul le vede doar adminul (RLS).
import { useCallback, useEffect, useRef, useState } from "react";
import { sbBrowser, scrieVerificat } from "@/lib/supabase";

type Cerere = { id: number; url: string; grup_id: string | null; titlu: string | null; descriere: string | null; masina_text: string | null;
  categorie_pieseauto: string | null; vin: string | null; oras: string | null; judet: string | null; tip_dorit: string | null;
  nr_oferte: number; stare_noastra: string; prima_vazuta_la: string; detalii_la: string | null };
type Dispozitiv = { id: number; nume: string; stare: string; stare_detalii: string | null; versiune_extensie: string | null; ultima_activitate: string | null };
type Setari = { pornit: boolean; mod: string; verificare_secunde: number };

const STARI: Record<string, [string, string]> = {
  noua: ["Nouă", "bg-blue-100 text-blue-800"], de_revizuit: ["De revizuit", "bg-yellow-100 text-yellow-800"],
  ofertata: ["Ofertată", "bg-green-100 text-green-800"], ignorata: ["Ignorată", "bg-gray-100 text-gray-700"], eroare: ["Nu mai există", "bg-red-100 text-red-700"],
};
const MODURI: Record<string, string> = { observare: "observare — doar citește cererile", un_click: "ofertare cu un click", automat: "automat" };
const PE_PAGINA = 50;
const ora = (d: string) => new Date(d).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const acumCat = (d: string) => { const m = Math.floor((Date.now() - Date.parse(d)) / 60_000); return m < 1 ? "acum" : m < 60 ? `acum ${m} min` : m < 1440 ? `acum ${Math.floor(m / 60)} h` : ora(d); };
const CAMP = "rounded-lg border-2 border-line px-2.5 py-1.5 text-sm";
const BUTON = "rounded-xl border-2 border-line px-4 py-1.5 text-sm font-semibold hover:border-acc disabled:opacity-40";

async function cere(body: object): Promise<any> {
  const { data } = await sbBrowser()!.auth.getSession();
  try {
    const r = await fetch("/api/pa-dispozitive", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return { ok: false, eroare: "Serverul n-a răspuns. Încearcă din nou." }; }
}

export default function CereriPieseauto() {
  const [lista, setLista] = useState<Cerere[] | null>(null);
  const [total, setTotal] = useState(0);
  const [cate, setCate] = useState(PE_PAGINA);
  const [stare, setStare] = useState("");
  const [cauta, setCauta] = useState("");
  const [doarVin, setDoarVin] = useState(false);
  const [disp, setDisp] = useState<Dispozitiv[]>([]);
  const [set, setSet] = useState<Setari | null>(null);
  const [admin, setAdmin] = useState(false);
  const [nume, setNume] = useState("");
  const [token, setToken] = useState("");
  const [msg, setMsg] = useState<{ t: string; bun: boolean } | null>(null);
  const [lucru, setLucru] = useState(false);
  const [copiat, setCopiat] = useState(false);
  const cererea = useRef(0);

  const incarca = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    const nr = ++cererea.current;
    let c = sb.from("pa_cereri").select("id,url,grup_id,titlu,descriere,masina_text,categorie_pieseauto,vin,oras,judet,tip_dorit,nr_oferte,stare_noastra,prima_vazuta_la,detalii_la", { count: "exact" });
    if (stare) c = c.eq("stare_noastra", stare);
    if (doarVin) c = c.not("vin", "is", null);
    // Doar litere, cifre, spații și cratime: restul au înțeles special în filtrul PostgREST.
    for (const q of cauta.replace(/[^0-9A-Za-zÀ-žȘ-ț\s-]/g, " ").split(/\s+/).filter(Boolean).slice(0, 6))
      c = c.or(`titlu.ilike.%${q}%,masina_text.ilike.%${q}%,vin.ilike.%${q}%`);
    const [l, d, s] = await Promise.all([
      c.order("id", { ascending: false }).range(0, cate - 1),
      sb.from("pa_dispozitive").select("id,nume,stare,stare_detalii,versiune_extensie,ultima_activitate").is("revocat_la", null).order("id"),
      sb.from("pa_setari").select("pornit,mod,verificare_secunde").maybeSingle(),
    ]);
    if (nr !== cererea.current) return;      // a plecat între timp o citire mai nouă
    const e = l.error ?? d.error ?? s.error;
    if (e) { setMsg({ t: `Nu s-au putut citi cererile: ${e.message}`, bun: false }); return; }
    setLista(l.data as Cerere[]); setTotal(l.count ?? 0); setDisp(d.data as Dispozitiv[]); setSet(s.data as Setari | null);
  }, [stare, cauta, doarVin, cate]);

  useEffect(() => {
    const t = setTimeout(incarca, 250);
    const i = setInterval(() => { if (!document.hidden) incarca(); }, 20_000);
    return () => { clearTimeout(t); clearInterval(i); };
  }, [incarca]);
  useEffect(() => { sbBrowser()?.rpc("is_admin").then(({ data }) => setAdmin(data === true)); }, []);

  async function comuta() {
    if (!set) return;
    setLucru(true);
    const r = await scrieVerificat(sbBrowser()!.from("pa_setari").update({ pornit: !set.pornit, actualizat_la: new Date().toISOString() }).eq("unic", true));
    setLucru(false);
    setMsg(r.ok ? { t: set.pornit ? "Oprit. Extensia se oprește la următoarea verificare (cel mult 2 minute)." : "Pornit. Extensia începe la următoarea verificare (cel mult 2 minute).", bun: true } : { t: `Nu s-a salvat: ${r.eroare}`, bun: false });
    incarca();
  }
  async function dispozitivNou() {
    setLucru(true); const j = await cere({ actiune: "nou", nume }); setLucru(false);
    if (!j.ok) { setMsg({ t: j.eroare, bun: false }); return; }
    setToken(j.token); setCopiat(false); setNume(""); setMsg(null); incarca();
  }
  async function revoca(d: Dispozitiv) {
    if (!confirm(`Revoci „${d.nume}”? Extensia de pe el nu mai poate trimite nimic. Nu se poate da înapoi; se face un token nou.`)) return;
    setLucru(true); const j = await cere({ actiune: "revoca", id: d.id }); setLucru(false);
    setMsg(j.ok ? { t: `„${d.nume}” e revocat.`, bun: true } : { t: j.eroare, bun: false }); incarca();
  }

  return (
    <div className="space-y-4">
      <div><div className="dim">Vânzări</div><h1 className="font-disp font-bold text-2xl mt-1">Cereri pieseauto</h1>
        <p className="text-sm text-mut mt-1">Ce caută cumpărătorii pe pieseauto.ro, citit de extensia de Chrome. Lista se reîmprospătează singură.</p></div>

      {msg && <div role="status" className={`rounded-lg border-2 px-3 py-2.5 text-sm ${msg.bun ? "border-green-600/40 bg-green-50 text-green-800" : "border-red-600/40 bg-red-50 text-red-800"}`}>{msg.t}</div>}

      {admin && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="card p-5 space-y-2">
            <b className="font-disp text-[13px]">Citirea cererilor</b>
            <p className="text-sm">{set ? <>Acum e <b>{set.pornit ? "pornită" : "oprită"}</b>. Mod: {MODURI[set.mod] ?? set.mod}. Verifică la {Math.round(set.verificare_secunde / 60)} minute.</> : "Se citește…"}</p>
            <button onClick={comuta} disabled={!set || lucru} className={set?.pornit ? BUTON : "btn-acc !py-1.5 !px-4 text-sm disabled:opacity-40"}>{set?.pornit ? "Oprește citirea" : "Pornește citirea"}</button>
          </div>
          <div className="card p-5 space-y-3">
            <b className="font-disp text-[13px]">Calculatorul cu extensia</b>
            {disp.map((d) => {
              const tacut = !d.ultima_activitate || Date.now() - Date.parse(d.ultima_activitate) > 15 * 60_000;
              const [t, cul] = d.stare === "alerta" ? ["S-a oprit singură", "bg-red-100 text-red-700"] : !d.ultima_activitate ? ["Încă nelegată", "bg-gray-100 text-gray-700"]
                : tacut ? ["Fără semn", "bg-red-100 text-red-700"] : d.stare === "activ" ? ["Merge", "bg-green-100 text-green-800"] : ["Oprită", "bg-yellow-100 text-yellow-800"];
              return (
                <div key={d.id} className="text-sm flex items-start justify-between gap-3">
                  <div><b>{d.nume}</b> <span className={`rounded px-1.5 text-xs font-bold ${cul}`}>{t}</span>
                    <span className="block text-xs text-mut">{d.ultima_activitate ? `Ultimul semn: ${acumCat(d.ultima_activitate)}` : "Pune tokenul în opțiunile extensiei."}{d.versiune_extensie && ` · versiunea ${d.versiune_extensie}`}</span>
                    {d.stare_detalii && <span className="block text-xs text-red-700">{d.stare_detalii}</span>}</div>
                  <button onClick={() => revoca(d)} disabled={lucru} className="text-xs font-semibold text-red-700 hover:underline disabled:opacity-40">Revocă</button>
                </div>);
            })}
            {token ? (
              <div className="rounded-lg border-2 border-acc p-3 space-y-2 text-sm">
                <p>Copiază tokenul acum. <b>Nu se mai arată a doua oară.</b></p>
                <code className="block break-all text-xs bg-paper p-2 rounded">{token}</code>
                <div className="flex gap-2"><button className={BUTON} onClick={() => navigator.clipboard.writeText(token).then(() => setCopiat(true))}>{copiat ? "✓ Copiat" : "Copiază"}</button>
                  <button className={BUTON} onClick={() => setToken("")}>Gata</button></div>
              </div>
            ) : (
              <form className="flex gap-2 flex-wrap" onSubmit={(e) => { e.preventDefault(); dispozitivNou(); }}>
                <input value={nume} onChange={(e) => setNume(e.target.value)} maxLength={60} placeholder="ex. Calculatorul din birou" aria-label="Numele dispozitivului" className={`${CAMP} flex-1 min-w-[180px]`} />
                <button disabled={!nume.trim() || lucru} className={BUTON}>Dispozitiv nou</button>
              </form>
            )}
            <details className="text-sm"><summary className="cursor-pointer font-semibold text-acc">Cum instalez extensia</summary>
              <ol className="list-decimal pl-5 mt-2 space-y-1">
                <li>Dezarhivează <b>extensie-ofertare.zip</b> într-un folder care rămâne pe calculator.</li>
                <li>Recomandat: în Chrome fă un profil separat, „Autopas Ofertare”, și intră acolo în contul pieseauto.ro.</li>
                <li>Deschide <b>chrome://extensions</b> și pornește „Developer mode” (dreapta sus).</li>
                <li>Apasă „Load unpacked” și alege folderul dezarhivat.</li>
                <li>Aici, scrie un nume, apasă „Dispozitiv nou” și copiază tokenul.</li>
                <li>Extensia → Opțiuni → lipește tokenul → „Salvează și verifică”.</li>
                <li>Apasă aici „Pornește citirea”, apoi „Pornește” în extensie. Chrome trebuie să rămână deschis.</li>
              </ol></details>
          </div>
        </div>
      )}

      <div className="flex gap-2 items-center flex-wrap">
        <input type="search" value={cauta} onChange={(e) => { setCauta(e.target.value); setCate(PE_PAGINA); }} placeholder="Caută piesă, mașină sau serie de șasiu" aria-label="Caută" className={`${CAMP} flex-1 min-w-[220px]`} />
        <select value={stare} onChange={(e) => { setStare(e.target.value); setCate(PE_PAGINA); }} aria-label="Starea" className={CAMP}>
          <option value="">Toate stările</option>{Object.entries(STARI).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select>
        <label className="text-sm flex items-center gap-1.5"><input type="checkbox" checked={doarVin} onChange={(e) => { setDoarVin(e.target.checked); setCate(PE_PAGINA); }} /> cu serie de șasiu</label>
        <span className="text-sm text-mut">{total} cereri</span>
      </div>

      <div className="card overflow-x-auto">
        <table className="tabel-carduri w-full text-sm md:min-w-[860px]">
          <thead><tr className="text-left text-mut text-xs border-b border-line">
            <th className="px-4 py-3">Văzută</th><th className="px-4 py-3">Mașina</th><th className="px-4 py-3">Ce caută</th><th className="px-4 py-3">Oferte</th><th className="px-4 py-3">Stare</th><th /></tr></thead>
          <tbody className="divide-y divide-line">
            {(lista ?? []).map((c) => {
              const [t, cul] = STARI[c.stare_noastra] ?? [c.stare_noastra, "bg-gray-100 text-gray-700"];
              return (
                <tr key={c.id} className="hover:bg-paper align-top">
                  <td data-eticheta="Văzută" className="px-4 py-3 whitespace-nowrap">{acumCat(c.prima_vazuta_la)}</td>
                  <td data-eticheta="Mașina" className="px-4 py-3"><b>{c.masina_text}</b>
                    {c.vin && <span className="block text-xs text-mut break-all">Șasiu: {c.vin}</span>}
                    {c.oras && <span className="block text-xs text-mut">{c.oras}{c.judet && c.judet !== c.oras ? `, ${c.judet}` : ""}</span>}</td>
                  <td data-eticheta="Ce caută" className="px-4 py-3">{c.titlu}
                    {c.descriere && <span className="block text-xs text-mut">{c.descriere}</span>}
                    <span className="block text-xs text-mut">{[c.categorie_pieseauto, c.tip_dorit, !c.detalii_la && "se citesc detaliile…"].filter(Boolean).join(" · ")}</span></td>
                  <td data-eticheta="Oferte" className="px-4 py-3">{c.nr_oferte}</td>
                  <td data-eticheta="Stare" className="px-4 py-3"><span className={`rounded px-1.5 text-xs font-bold whitespace-nowrap ${cul}`}>{t}</span></td>
                  <td className="px-4 py-3"><a href={c.url} target="_blank" rel="noopener noreferrer" className="text-acc font-semibold whitespace-nowrap">Vezi cererea ↗</a></td>
                </tr>);
            })}
          </tbody>
        </table>
        {lista && lista.length === 0 && <p className="p-8 text-center text-mut text-sm">{stare || cauta || doarVin ? "Nicio cerere nu se potrivește cu filtrele." : "Nicio cerere încă. Apar după ce extensia e instalată și citirea e pornită."}</p>}
        {!lista && !msg && <p className="p-8 text-center text-mut text-sm">Se citește…</p>}
      </div>
      {lista && lista.length < total && cate < 1000 && <button onClick={() => setCate(cate + PE_PAGINA)} className={BUTON}>Arată mai multe</button>}
    </div>
  );
}
