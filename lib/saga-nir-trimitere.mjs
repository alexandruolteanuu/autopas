// ============================================================
// TRIMITEREA UNUI NIR ÎN SAGA — motorul (docs/nir-saga.md, „Integrarea SAGA”)
//
// `trimiteNir` duce un NIR validat până la capăt, pe modelul facturilor (lib/saga-emitere.mjs):
//   1. ia lacătul NIR-ului (doar un singur lucrător pe un NIR, oricâte ceasuri / butoane);
//   2. verifică NIR-ul și setările, construiește XML-ul (lib/saga-nir.mjs);
//   3. scrie încercarea în `nir_incercari` ÎNAINTE de POST (urma pentru „fără răspuns”);
//   4. `/Import` prin clientul SAGA comun (aceeași cheie, lacăt, rotire, jurnal);
//   5. decide din răspuns:
//      · acceptat                         → trimis_saga;
//      · „importata ... deja” + o încercare anterioară FĂRĂ răspuns → e al nostru: trimis_saga;
//      · „importata ... deja” altfel     → eroare_saga (SAGA are deja un document cu numărul ăsta —
//                                           NU se renumerotează niciodată un NIR; îl verifică omul);
//      · respins pentru date              → eroare_saga, cu mesajul SAGA;
//      · fără răspuns / 429 / 5xx / lacătul SAGA ocupat → rămâne în coadă, reîncercare cu pauze
//                                           (1, 2, 5, 10, 30 min); după ultima → eroare_saga;
//      · cheie lipsă / blocată            → eroare_saga cu mesajul legăturii (nu are rost să reîncerce).
// IDEMPOTENȚĂ: un NIR „trimis_saga” nu mai pleacă niciodată din aplicație (coada și butonul cer
// starea „validat”); numărul NIR e unic; `GUID_factura = NIR-<id>`; încercările sunt scrise înainte.
//
// Fără bază de date proprie: totul prin `depozit` (lib/saga.ts dă varianta reală), ca să poată
// fi verificat pe un SAGA simulat (scripts/verifica-saga-nir.mjs).
// ============================================================
import { construiesteXmlNir, numeFisierNir, numarNirPentruSaga, optiuniNir } from "./saga-nir.mjs";
import { citesteRaspuns, PAUZE_MINUTE, TIMEOUT_IMPORT_MS, MESAJ_LEGATURA } from "./saga-emitere.mjs";
import { EroareSaga } from "./saga-api.mjs";

export { PAUZE_MINUTE };

/**
 * `depozit`:
 *   ia(id, token|null) → token | null                (lacătul; fără token: doar un NIR liber și scadent)
 *   citesteNir(id) → rândul din `nir` cu `linii` | null
 *   setari() → { nir, saga, firma }                   (settings.integrari.nir / .saga, settings.firma)
 *   incepeIncercare({ nir_id, numar, fisier, xml, de }) → id
 *   terminaIncercare(id, { stare, http_status, raspuns, eroare })
 *   areFaraRaspuns(nirId, exceptId) → boolean
 *   seteaza(id, token, campuri)                      (doar cât lacătul e al nostru)
 * Întoarce { stare, id, numar, mesaj }.
 * @param {{ id: number, token?: string | null, client: any, depozit: any, de?: string | null,
 *   acum?: () => number, pana?: number, dorm?: (ms: number) => Promise<unknown> }} p
 * @returns {Promise<{ stare: string, id: number, numar: number | null, mesaj: string | null }>}
 */
export async function trimiteNir({ id, token = null, client, depozit, de = null,
  acum = () => Date.now(), pana = Date.now() + 40_000, dorm = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const tok = await depozit.ia(id, token);
  const n0 = await depozit.citesteNir(id);
  if (!n0) return { stare: "lipsa", id, numar: null, mesaj: "NIR-ul nu mai există." };
  if (!tok) return { stare: n0.status, id, numar: n0.numar, mesaj: n0.saga_eroare ?? null };

  const gata = async (n, campuri, mesaj) => {
    await depozit.seteaza(id, tok, { ...campuri, saga_lacat_pana: null, saga_lacat_de: null });
    return { stare: campuri.status ?? n.status, id, numar: n.numar, mesaj };
  };
  const eroare = (n, mesaj) => gata(n, { status: "eroare_saga", saga_eroare: mesaj, saga_reincearca_la: null }, mesaj);
  const programeaza = async (n, nota) => {
    const k = (Number(n.saga_reincercari) || 0) + 1;
    if (k > PAUZE_MINUTE.length)
      return eroare(n, `SAGA n-a confirmat NIR-ul nr. ${n.numar} după ${PAUZE_MINUTE.length} încercări — verificați în SAGA (Diverse → Import date), apoi „Retrimite”. (${nota})`);
    const la = new Date(acum() + PAUZE_MINUTE[k - 1] * 60_000).toISOString();
    return gata(n, { status: "validat", saga_eroare: nota, saga_reincercari: k, saga_reincearca_la: la }, null);
  };

  for (;;) {
    const n = await depozit.citesteNir(id);
    if (!n || n.status !== "validat") return gata(n ?? n0, {}, null);          // anulat între timp: nimic
    if (acum() + TIMEOUT_IMPORT_MS + 2_000 > pana)                              // nu mai încape: îl ia ceasul
      return gata(n, { saga_reincearca_la: new Date(acum()).toISOString() }, null);

    let o, xml, fisier, nrDoc, s;
    try {
      s = await depozit.setari();
      o = optiuniNir(s.nir, s.saga);
      xml = construiesteXmlNir(n, s.firma, o);
      fisier = numeFisierNir(n, s.firma?.cui);
      nrDoc = numarNirPentruSaga(n, o);
    } catch (e) {
      return eroare(n, `NIR-ul nu se poate trimite: ${e?.message ?? e}`);
    }

    let inc;
    try { inc = await depozit.incepeIncercare({ nir_id: id, numar: n.numar, fisier, xml, de }); }
    catch (e) { return programeaza(n, `Jurnalul încercărilor nu s-a putut scrie: ${e?.message ?? e}`); }

    let r;
    try {
      r = await client.importaNir({ xml, fisier, automat: o.import_automat, nirIds: [id], de });
    } catch (e) {
      const cod = e instanceof EroareSaga ? e.cod : "retea";
      const mesaj = e?.message ?? String(e);
      if (cod === "ocupat") {                                    // lacătul SAGA: nimic n-a plecat
        await depozit.terminaIncercare(inc, { stare: "netrimisa", eroare: mesaj });
        if (acum() + 3_000 + TIMEOUT_IMPORT_MS + 2_000 <= pana) { await dorm(3_000); continue; }
        return programeaza(n, mesaj);
      }
      if (cod === "fara_cheie" || cod === "config" || cod === "intrare") {
        await depozit.terminaIncercare(inc, { stare: "netrimisa", eroare: mesaj });
        return eroare(n, cod === "fara_cheie" ? MESAJ_LEGATURA : mesaj);
      }
      if (cod === "cheie_blocata") {
        await depozit.terminaIncercare(inc, { stare: "raspuns", http_status: e.status ?? null, eroare: mesaj });
        return eroare(n, MESAJ_LEGATURA);
      }
      // rotire pierdută, timeout, rețea: nu știm dacă a ajuns
      await depozit.terminaIncercare(inc, { stare: "fara_raspuns", http_status: e?.status ?? null, eroare: mesaj });
      if (cod === "rotire_pierduta") return eroare(n, MESAJ_LEGATURA);
      return programeaza(n, mesaj);
    }

    const rez = citesteRaspuns(r, nrDoc);
    await depozit.terminaIncercare(inc, {
      stare: rez.tip === "necunoscut" ? "fara_raspuns" : "raspuns", http_status: r.status, raspuns: r.text,
    });
    const trimis = (nota) => gata(n, { status: "trimis_saga", saga_eroare: nota, saga_trimis_la: new Date(acum()).toISOString(),
      saga_reincearca_la: null }, null);

    if (rez.tip === "acceptata") return trimis(rez.nota);
    if (rez.tip === "dublura") {
      if (await depozit.areFaraRaspuns(id, inc)) return trimis(`SAGA îl avea deja, de la o încercare fără răspuns („${rez.nota}”).`);
      return eroare(n, `SAGA are deja un document cu numărul ${nrDoc} („${rez.nota}”). Verificați în SAGA dacă e acest NIR (introdus de mână?); aplicația nu-l mai trimite.`);
    }
    if (rez.tip === "respinsa") return eroare(n, rez.nota);
    if (rez.tip === "neprimita" || rez.tip === "necunoscut") return programeaza(n, rez.nota);
    return eroare(n, rez.nota);
  }
}
