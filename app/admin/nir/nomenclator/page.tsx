"use client";
// ============================================================
// NOMENCLATORUL SAGA PENTRU NIR (tabela saga_nomenclator, migrarea 61).
// Articolele din gestiunea SAGA pe care se fac recepțiile: denumire, cod SAGA (TEXT), U/M.
// Scriere: doar adminul (RLS). Liniile NIR-urilor își COPIAZĂ denumirea și codul la salvare,
// deci o corectură aici nu schimbă NIR-urile deja făcute.
//
// Coloana „La facturi”: dacă același cod e folosit și la vânzare (Facturi → Articole SAGA sau
// articolul implicit). Dacă o piesă intră în stoc pe un cod și iese pe altul, stocul din SAGA se
// strică — de aceea diferențele se arată aici, ca să fie lămurite cu contabila.
//
// „Verifică în SAGA”: un `GetArticol` pe cod (DOAR citire, prin /api/saga, aceeași cheie ca facturile);
// rezultatul se notează pe rând (`verificat_la`, `verificat_raspuns`). „Verifică toate” merge pe rând,
// cu 3 s între apeluri (SAGA primește cel mult 60 de cereri pe minut).
// ============================================================
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { sbBrowser, scrieVerificat, citesteTot } from "@/lib/supabase";

type Articol = { id: number; denumire: string; cod_saga: string; um: string; activ: boolean; ordine: number;
  verificat_la: string | null; verificat_raspuns: string | null };
type Ciorna = { denumire: string; cod_saga: string; um: string; ordine: string; activ: boolean };

const golNou: Ciorna = { denumire: "", cod_saga: "", um: "BUC", ordine: "", activ: true };

export default function NomenclatorNir() {
  const [rows, setRows] = useState<Articol[] | null>(null);
  const [edit, setEdit] = useState<Record<number, Ciorna>>({});
  const [nou, setNou] = useState<Ciorna>(golNou);
  const [msg, setMsg] = useState<{ tip: "ok" | "eroare"; text: string } | null>(null);
  // codul SAGA → denumirea lui la facturi (din saga_articole + articolul implicit)
  const [laFacturi, setLaFacturi] = useState<Map<string, string>>(new Map());
  const [verific, setVerific] = useState<number | "toate" | null>(null);
  const opreste = useRef(false);

  const incarca = useCallback(async () => {
    const sb = sbBrowser(); if (!sb) return;
    try {
      setRows(await citesteTot<Articol>(() => sb.from("saga_nomenclator")
        .select("id,denumire,cod_saga,um,activ,ordine,verificat_la,verificat_raspuns", { count: "exact" }).order("ordine").order("id"), { eticheta: "nomenclatorul" }));
    } catch (e: any) { setRows([]); setMsg({ tip: "eroare", text: `Nomenclatorul nu s-a putut citi: ${e?.message ?? e}` }); }
    const m = new Map<string, string>();
    const art = await citesteTot<{ cod_articol: string; denumire: string }>(() => sb.from("saga_articole")
      .select("cod_articol,denumire,id", { count: "exact" }).order("id"), { eticheta: "articolele facturilor" }).catch(() => []);
    art.forEach((a) => m.set(a.cod_articol, a.denumire));
    const { data: s } = await sb.from("settings").select("valoare").eq("cheie", "integrari").maybeSingle();
    const saga = (s as any)?.valoare?.saga;
    if (saga?.articol_implicit) m.set(String(saga.articol_implicit), `${saga.articol_implicit_denumire ?? ""} (articolul implicit)`);
    setLaFacturi(m);
  }, []);
  useEffect(() => { incarca(); }, [incarca]);

  // Verificările de formă (baza le repetă oricum).
  function verifica(c: Ciorna): string | null {
    if (!c.denumire.trim()) return "Scrieți denumirea.";
    if (!c.cod_saga.trim()) return "Scrieți codul SAGA.";
    if (/\s/.test(c.cod_saga.trim())) return "Codul SAGA nu are spații.";
    if (/\.0$/.test(c.cod_saga.trim())) return "Codul se termină în „.0” — probabil copiat din Excel ca număr. Scrieți-l fără „.0”.";
    if (!c.um.trim()) return "Scrieți unitatea de măsură (ex. BUC).";
    if (c.ordine && !/^\d{1,6}$/.test(c.ordine)) return "Ordinea e un număr întreg.";
    return null;
  }
  const curat = (c: Ciorna) => ({ denumire: c.denumire.trim().toUpperCase(), cod_saga: c.cod_saga.trim(),
    um: c.um.trim().toUpperCase(), activ: c.activ, ordine: c.ordine ? Number(c.ordine) : 0 });

  async function adauga() {
    const sb = sbBrowser(); if (!sb) return;
    setMsg(null);
    const g = verifica(nou); if (g) { setMsg({ tip: "eroare", text: g }); return; }
    const c = curat(nou);
    if (!nou.ordine) c.ordine = Math.max(0, ...(rows ?? []).map((r) => r.ordine)) + 10;
    const { error } = await sb.from("saga_nomenclator").insert(c);
    if (error) {
      setMsg({ tip: "eroare", text: error.code === "23505" ? `Codul ${c.cod_saga} există deja în nomenclator.` : `Nu s-a adăugat: ${error.message}` });
      return;
    }
    setNou(golNou); setMsg({ tip: "ok", text: `Adăugat: ${c.denumire} (${c.cod_saga}).` });
    incarca();
  }

  async function salveaza(id: number) {
    const sb = sbBrowser(); if (!sb) return;
    setMsg(null);
    const e = edit[id]; const g = verifica(e); if (g) { setMsg({ tip: "eroare", text: g }); return; }
    const r = await scrieVerificat(sb.from("saga_nomenclator")
      .update({ ...curat(e), actualizat_la: new Date().toISOString() }).eq("id", id));
    if (!r.ok) { setMsg({ tip: "eroare", text: `Nu s-a salvat: ${r.eroare}` }); return; }
    setEdit((x) => { const y = { ...x }; delete y[id]; return y; });
    setMsg({ tip: "ok", text: "Salvat. NIR-urile deja făcute își păstrează codul de atunci." });
    incarca();
  }

  async function sterge(a: Articol) {
    const sb = sbBrowser(); if (!sb) return;
    if (!confirm(`Ștergeți articolul „${a.denumire}” (${a.cod_saga}) din nomenclator?`)) return;
    setMsg(null);
    const r = await scrieVerificat(sb.from("saga_nomenclator").delete().eq("id", a.id));
    if (!r.ok) {
      setMsg({ tip: "eroare", text: /foreign key|violates/i.test(r.eroare ?? "")
        ? `„${a.denumire}” e folosit pe NIR-uri și nu se poate șterge. Debifați „Activ” ca să nu mai apară la NIR-urile noi.`
        : `Nu s-a șters: ${r.eroare}` });
      return;
    }
    incarca();
  }

  // Un articol: GetArticol în SAGA, comparat cu denumirea / UM de aici; rezultatul se notează pe rând.
  async function verificaInSaga(a: Articol): Promise<boolean> {
    const sb = sbBrowser(); if (!sb) return false;
    const token = (await sb.auth.getSession()).data.session?.access_token;
    const r = await fetch("/api/saga", { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
      body: JSON.stringify({ actiune: "verifica-articol", cod: a.cod_saga, denumire: a.denumire, um: a.um }) });
    const j = await r.json().catch(() => ({ ok: false, eroare: `Răspuns neașteptat (HTTP ${r.status}).` }));
    if (!j.ok) { setMsg({ tip: "eroare", text: `${a.denumire} (${a.cod_saga}): ${j.eroare}` }); return false; }
    const text = !j.exista ? `NU există în SAGA${j.mesaj ? ` (${j.mesaj})` : ""}`
      : j.potrivit ? `există: ${j.articol?.denumire ?? ""}${j.articol?.um ? ` · ${j.articol.um}` : ""}`
      : `există, dar diferă: ${(j.diferente ?? []).join("; ") || (j.articol?.denumire ?? "")}`;
    await scrieVerificat(sb.from("saga_nomenclator").update({ verificat_la: new Date().toISOString(), verificat_raspuns: text.slice(0, 500) }).eq("id", a.id));
    return true;
  }
  async function verificaUnul(a: Articol) {
    setVerific(a.id); setMsg(null);
    await verificaInSaga(a);
    setVerific(null); incarca();
  }
  async function verificaToate() {
    const lista = (rows ?? []).filter((a) => a.activ);
    if (!confirm(`Verific în SAGA ${lista.length} articole, câte unul la 3 secunde (cam ${Math.ceil(lista.length * 3 / 60)} min)? Doar citire.`)) return;
    setVerific("toate"); setMsg(null); opreste.current = false;
    for (let i = 0; i < lista.length && !opreste.current; i++) {
      if (!(await verificaInSaga(lista[i]))) break;           // la o eroare de legătură ne oprim
      if (i < lista.length - 1) await new Promise((r) => setTimeout(r, 3000));
    }
    setVerific(null); incarca();
  }

  const camp = "rounded-lg border-2 border-line px-2 py-1 w-full outline-none focus:border-acc";
  const incepeEdit = (a: Articol) => setEdit((x) => ({ ...x, [a.id]: { denumire: a.denumire, cod_saga: a.cod_saga, um: a.um,
    ordine: String(a.ordine), activ: a.activ } }));
  const puneEdit = (id: number, k: keyof Ciorna, v: string | boolean) => setEdit((x) => ({ ...x, [id]: { ...x[id], [k]: v } }));
  const faraFacturi = (rows ?? []).filter((a) => a.activ && !laFacturi.has(a.cod_saga)).length;

  return (
    <div className="space-y-4">
      <div>
        <Link href="/admin/nir" className="text-sm text-mut hover:text-acc">← NIR-uri</Link>
        <h1 className="font-disp font-bold text-2xl mt-1">Nomenclator SAGA pentru NIR</h1>
        <p className="text-sm text-mut mt-1">Articolele din gestiunea SAGA pe care se fac recepțiile. Codul se scrie exact ca în SAGA (text: poate avea și litere, ex. CR0921).</p>
      </div>

      {faraFacturi > 0 && laFacturi.size > 0 && (
        <div className="card p-3 text-sm border-2 border-amber-300 bg-amber-50 text-amber-800">
          {faraFacturi} articole active au un cod care <b>nu e folosit la facturi</b> (coloana „La facturi”). Dacă piesa intră în stoc pe un cod și
          se vinde pe altul, stocul din SAGA nu mai e corect. Lămuriți cu contabila codul bun, apoi corectați aici sau în Facturi → Articole SAGA.
        </div>
      )}
      {msg && <div role="status" className={`card p-3 text-sm border-2 ${msg.tip === "ok" ? "border-ok/30 bg-ok/10 text-ok" : "border-red-300 bg-red-50 text-red-800"}`}>{msg.text}</div>}

      <div className="flex flex-wrap gap-2 items-center text-sm">
        {verific === "toate"
          ? <button onClick={() => { opreste.current = true; }} className="rounded-xl border-2 border-line px-4 py-2 font-semibold">Se verifică… Oprește</button>
          : <button onClick={verificaToate} disabled={verific !== null || !rows?.length} className="rounded-xl border-2 border-line px-4 py-2 font-semibold hover:border-acc disabled:opacity-50">Verifică toate în SAGA</button>}
        <span className="text-xs text-mut">Doar citire (GetArticol), cu aceeași legătură ca facturile.</span>
      </div>

      {/* Adăugare */}
      <div className="card p-4 grid gap-2 sm:grid-cols-[2fr,1fr,80px,80px,auto] items-end text-sm">
        <label><span className="block text-xs text-mut mb-1">Denumire</span>
          <input value={nou.denumire} onChange={(e) => setNou({ ...nou, denumire: e.target.value })} maxLength={100} className={camp} placeholder="ex. AMORTIZOR" /></label>
        <label><span className="block text-xs text-mut mb-1">Cod SAGA</span>
          <input value={nou.cod_saga} onChange={(e) => setNou({ ...nou, cod_saga: e.target.value })} maxLength={30} className={`${camp} font-mono`} /></label>
        <label><span className="block text-xs text-mut mb-1">U/M</span>
          <input value={nou.um} onChange={(e) => setNou({ ...nou, um: e.target.value })} maxLength={10} className={camp} /></label>
        <label><span className="block text-xs text-mut mb-1">Ordine</span>
          <input value={nou.ordine} onChange={(e) => setNou({ ...nou, ordine: e.target.value })} inputMode="numeric" className={camp} placeholder="auto" /></label>
        <button onClick={adauga} className="btn-acc !py-2 !px-4 text-sm">+ Adaugă</button>
      </div>

      <div className="card overflow-x-auto">
        {rows === null ? <p className="p-8 text-center text-mut text-sm">Se încarcă…</p>
          : rows.length === 0 ? <p className="p-8 text-center text-mut text-sm">Nomenclatorul e gol. Adăugați primul articol mai sus.</p> : (
          <table className="tabel-carduri w-full text-sm md:min-w-[760px]">
            <thead><tr className="text-left text-mut text-xs border-b border-line">
              <th className="px-3 py-2">Ordine</th><th className="px-3 py-2">Denumire</th><th className="px-3 py-2">Cod SAGA</th>
              <th className="px-3 py-2">U/M</th><th className="px-3 py-2">Activ</th><th className="px-3 py-2">La facturi</th><th className="px-3 py-2">În SAGA</th><th className="px-3 py-2"></th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((a) => {
                const e = edit[a.id];
                const fact = laFacturi.get(a.cod_saga);
                return (
                  <tr key={a.id} className={a.activ ? "" : "opacity-50"}>
                    <td data-eticheta="Ordine" className="px-3 py-2 w-20">{e ? <input value={e.ordine} onChange={(x) => puneEdit(a.id, "ordine", x.target.value)} className={camp} /> : a.ordine}</td>
                    <td data-eticheta="Denumire" className="px-3 py-2">{e ? <input value={e.denumire} onChange={(x) => puneEdit(a.id, "denumire", x.target.value)} className={camp} /> : <b>{a.denumire}</b>}</td>
                    <td data-eticheta="Cod SAGA" className="px-3 py-2 font-mono">{e ? <input value={e.cod_saga} onChange={(x) => puneEdit(a.id, "cod_saga", x.target.value)} className={`${camp} font-mono`} /> : a.cod_saga}</td>
                    <td data-eticheta="U/M" className="px-3 py-2 w-20">{e ? <input value={e.um} onChange={(x) => puneEdit(a.id, "um", x.target.value)} className={camp} /> : a.um}</td>
                    <td data-eticheta="Activ" className="px-3 py-2">{e
                      ? <input type="checkbox" checked={e.activ} onChange={(x) => puneEdit(a.id, "activ", x.target.checked)} aria-label="activ" />
                      : a.activ ? "da" : "nu"}</td>
                    <td data-eticheta="La facturi" className="px-3 py-2 text-xs">{fact
                      ? <span className="text-ok font-semibold" title={fact}>da · {fact}</span>
                      : <span className="text-amber-800 font-semibold">nu e folosit la facturi</span>}</td>
                    <td data-eticheta="În SAGA" className="px-3 py-2 text-xs max-w-[260px]">
                      {a.verificat_raspuns
                        ? <span className={/^există:/.test(a.verificat_raspuns) ? "text-ok" : "text-amber-800 font-semibold"}
                            title={a.verificat_la ? new Date(a.verificat_la).toLocaleString("ro-RO") : ""}>{a.verificat_raspuns}</span>
                        : <span className="text-mut">neverificat</span>}
                      <button onClick={() => verificaUnul(a)} disabled={verific !== null} className="block font-semibold hover:text-acc disabled:opacity-50">
                        {verific === a.id ? "Se verifică…" : "Verifică"}</button></td>
                    <td className="px-3 py-2 whitespace-nowrap text-right">
                      {e ? (<>
                        <button onClick={() => salveaza(a.id)} className="font-semibold text-acc hover:underline mr-3">Salvează</button>
                        <button onClick={() => setEdit((x) => { const y = { ...x }; delete y[a.id]; return y; })} className="text-mut hover:underline">Renunță</button>
                      </>) : (<>
                        <button onClick={() => incepeEdit(a)} className="font-semibold hover:text-acc mr-3">Modifică</button>
                        <button onClick={() => sterge(a)} className="text-red-700 hover:underline">Șterge</button>
                      </>)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
