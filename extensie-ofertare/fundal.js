// ============================================================
// FUNDALUL EXTENSIEI — un tur la 2 minute, într-un singur tab de lucru. Trimite DOAR ofertele alese în panou.
//
//   puls la site (primește setările) → oferta aleasă de om în panou, dacă e una → lista „Nu am ofertat încă” → trimite cererile → deschide pe rând,
//   cu pauză, cererile noi cerute de site → le trimite.
//
// Reguli: nu ocolește nicio verificare și nu imită un om. La pagină de verificare, delogare, refuz (403/429)
// sau pagini de neînțeles de 3 ori la rând se OPREȘTE, anunță site-ul și așteaptă omul („Pornește”).
// Oprită, nu mai deschide pieseauto.ro, dar spune în continuare site-ului că e oprită.
// ============================================================
const SITE_IMPLICIT = "https://autopas-dezmembrari.ro";
const LISTA = (n) => `https://www.pieseauto.ro/cereri-piese-auto/pagina-${n}?stare=0&is_new_relisted=1&nl=3&active=0&subscription=1`;
const LISTA_OFERTATE = "https://www.pieseauto.ro/cereri-piese-auto/pagina-1?stare=0&is_new_relisted=1&nl=4&active=0&subscription=1";
const ALARMA = "tur";
const PAUZA_PAGINI = 6000;        // între două pagini deschise
const MAX_PAGINI = 4;             // pagini de listă pe tur, după o pauză lungă
const PAGINI_PRIMA_DATA = 2;      // la prima pornire (altfel ar parcurge toate cele ~125)
const MAX_TUR = 5 * 60_000;       // peste atât, un tur rămas „în lucru” e considerat mort
const MOTIVE = {
  verificare: "pieseauto.ro cere o verificare (CAPTCHA). Deschideți tabul, treceți verificarea, apoi apăsați Pornește.",
  delogat: "Contul pieseauto.ro e delogat. Intrați în cont, apoi apăsați Pornește.",
  blocat: "pieseauto.ro a refuzat pagina (403 / 429). Verificați contul înainte de a porni din nou.",
  necunoscut: "Pagina nu arată ca de obicei, de 3 ori la rând. Nu porniți din nou până nu se verifică extensia.",
  eroare_http: "pieseauto.ro a dat eroare de 3 ori la rând.",
  token: "Site-ul nu recunoaște tokenul (greșit sau revocat). Puneți unul nou în Opțiuni.",
};

const astept = (ms) => new Promise((r) => setTimeout(r, ms));
const local = (k) => chrome.storage.local.get(k);
const pune = (o) => chrome.storage.local.set(o);

async function arata(culoare, text) {
  await chrome.action.setBadgeBackgroundColor({ color: { verde: "#1a7f37", galben: "#b58900", rosu: "#c62828" }[culoare] });
  await chrome.action.setBadgeText({ text: { verde: "●", galben: "‖", rosu: "!" }[culoare] });
  await pune({ culoare, mesaj: text });
}

/** Cererea către site. Tokenul pleacă doar la adresa site-ului din opțiuni. */
async function laSite(actiune, date = {}) {
  const { token, site } = await local(["token", "site"]);
  const r = await fetch(`${site || SITE_IMPLICIT}/api/pa-extensie`, {
    method: "POST", credentials: "omit", signal: AbortSignal.timeout(30_000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ actiune, versiune: chrome.runtime.getManifest().version, ...date }),
  });
  const j = await r.json().catch(() => null);
  if (r.status === 401) throw Object.assign(new Error("token"), { token: true });
  if (!r.ok || !j?.ok) throw new Error(j?.eroare || `site-ul a răspuns ${r.status}`);
  return j;
}

async function opreste(tip, detalii) {
  await pune({ pornit: false, oprit_tip: tip });
  await arata("rosu", MOTIVE[tip] ?? detalii ?? "Oprită.");
  if (tip !== "token") await laSite("eroare", { tip, detalii }).catch(() => {});
}

// ---------- Tabul de lucru ----------
async function tabLucru() {
  const { tab } = await chrome.storage.session.get("tab");
  if (tab) { try { return (await chrome.tabs.get(tab)).id; } catch { /* închis de om */ } }
  const nou = await chrome.tabs.create({ url: "about:blank", active: false });
  await chrome.storage.session.set({ tab: nou.id });
  return nou.id;
}

/** Deschide adresa în tabul de lucru și o citește. */
async function citestePagina(url) {
  const id = await tabLucru();
  // Ascultătorul se pune ÎNAINTE de navigare: altfel o pagină rapidă se poate termina neobservată.
  await new Promise((gata) => {
    let pornita = false;
    const t = setTimeout(sfarsit, 45_000);
    function sfarsit() { clearTimeout(t); chrome.tabs.onUpdated.removeListener(f); gata(); }
    function f(tabId, s, tab) {
      // Un tab nou își anunță și propria pagină goală; aceea nu e pagina cerută.
      if (tabId !== id || tab.url === "about:blank") return;
      if (s.status === "loading") pornita = true;
      if (s.status === "complete" && pornita) sfarsit();
    }
    chrome.tabs.onUpdated.addListener(f);
    chrome.tabs.update(id, { url }).catch(sfarsit);
  });
  try {
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ["parser.js"] });
    const [r] = await chrome.scripting.executeScript({ target: { tabId: id }, func: () =>
      globalThis.AutopasParser.citeste(document, location.href, performance.getEntriesByType("navigation")[0]?.responseStatus ?? 0) });
    return r?.result ?? { stare: "necunoscut" };
  } catch (e) {
    // Pagina de eroare a Chrome-ului (fără net) sau altă adresă decât pieseauto.ro: n-avem voie să citim acolo.
    return { stare: "eroare_http", titlu: String(e?.message ?? e).slice(0, 120) };
  }
}

/** Formularul „Propune ofertă” din cererea deschisă: se deschide, se citește, nu se trimite. Apoi tabul pleacă de pe pagină. */
async function citesteFormularul() {
  const id = await tabLucru();
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: id }, func: () => globalThis.AutopasParser.formular(document) });
    return r?.result ?? {};
  } catch { return {}; }
  finally { await chrome.tabs.update(id, { url: "about:blank" }).catch(() => {}); }
}

/** Cheamă o funcție din parser.js în tabul de lucru. `null` = pagina a plecat sau n-a răspuns la timp. */
async function inPagina(functie, o, ms = 60_000) {
  const id = await tabLucru();
  return Promise.race([
    chrome.scripting.executeScript({ target: { tabId: id }, args: [functie, o], func: (f, x) => globalThis.AutopasParser[f](document, x) }).then(([r]) => r?.result ?? null, () => null),
    astept(ms).then(() => null),
  ]);
}

/** O ofertă aleasă de om. `false` = turul se oprește aici (extensia s-a oprit sau pagina e ciudată). */
async function trimiteOferta(o) {
  const spune = (rezultat, mesaj, pagina = null) => laSite("oferta", { id: o.id, faza: "rezultat", rezultat, mesaj, pagina });
  const p = await citestePagina(o.url);
  if (p.stare === "negasita") { await spune("esuata", "Cererea nu mai există pe pieseauto.ro."); return true; }
  if (!(await verificaStarea(p, ["cerere"]))) { await spune("esuata", `Pagina cererii nu s-a putut citi (${p.stare}). N-a plecat nimic.`); return false; }
  const c = await inPagina("completeaza", o);
  if (!c?.ok) { await spune("esuata", `Necompletată: ${c?.motiv ?? "pagina n-a răspuns"}. N-a plecat nimic.`); return true; }
  if (!(await local("pornit")).pornit) { await spune("esuata", "Extensia a fost oprită înainte de trimitere."); return false; }
  // Site-ul scrie „trimisa” ÎNAINTE de apăsare: orice s-ar întâmpla după, oferta nu mai pleacă a doua oară.
  if (!(await laSite("oferta", { id: o.id, faza: "permisiune" })).da) return true;
  const a = await inPagina("apasa", o, 40_000);
  if (a?.rezultat === "esuata") { await spune("esuata", a.mesaj, a.pagina); return true; }
  // Confirmarea: oferta se vede la cerere, sau cererea a trecut la „Am ofertat deja”.
  await astept(PAUZA_PAGINI);
  const d = await citestePagina(o.url);
  let vazuta = d.stare === "cerere" && await inPagina("seVedeOferta", o, 10_000) === true;
  if (!vazuta) { await astept(PAUZA_PAGINI); const l = await citestePagina(LISTA_OFERTATE); vazuta = l.stare === "lista" && l.cereri.some((x) => x.id === o.cerere_id); }
  await spune(vazuta ? "confirmata" : "de_verificat", vazuta ? (c.anunt ? null : "Fără anunț și poze: anunțul nu s-a găsit.") : "S-a apăsat „Adaugă oferta”, dar oferta nu s-a văzut pe pieseauto.ro.", a?.pagina ?? null);
  return true;
}

/** `true` = se poate continua. Oprește extensia la ce cere un om, sau la a treia pagină de neînțeles la rând. */
async function verificaStarea(p, asteptate) {
  if (asteptate.includes(p.stare)) { await pune({ ciudate: 0 }); return true; }
  const detalii = [p.titlu, p.cod ? `HTTP ${p.cod}` : ""].filter(Boolean).join(" · ");
  if (["verificare", "delogat", "blocat"].includes(p.stare)) { await opreste(p.stare, detalii); return false; }
  const ciudate = ((await local("ciudate")).ciudate ?? 0) + 1;
  await pune({ ciudate });
  if (ciudate >= 3) await opreste(p.stare === "eroare_http" ? "eroare_http" : "necunoscut", detalii);
  else await arata("galben", `Pagină neașteptată (${ciudate} din 3). Se reîncearcă la turul următor.`);
  return false;
}

// ---------- Turul ----------
async function tur() {
  const { token, pornit, oprit_tip } = await local(["token", "pornit", "oprit_tip"]);
  if (!token) return arata("galben", "Puneți tokenul în Opțiuni.");
  const { inLucru } = await chrome.storage.session.get("inLucru");
  if (inLucru && Date.now() - inLucru < MAX_TUR) return;
  await chrome.storage.session.set({ inLucru: Date.now() });
  // Chrome adoarme fundalul după 30 de secunde fără activitate; în mijlocul unei oferte n-are voie.
  const treaz = setInterval(() => chrome.runtime.getPlatformInfo(), 20_000);
  try {
    const s = await laSite("puls", { stie_oferte: true, stare: pornit ? "activ" : "oprit", detalii: pornit ? null : MOTIVE[oprit_tip] ?? null });
    await pune({ mod: s.mod, pornitSite: s.pornit });
    await potrivesteAlarma(s.verificare_secunde);
    if (!pornit) return;
    if (!s.pornit) return arata("galben", "Oprită din panoul site-ului.");

    if (s.oferta) {
      if (!(await trimiteOferta(s.oferta))) return;
      await astept(PAUZA_PAGINI);
    }
    let deCitit = s.de_citit ?? [];
    const { citita } = await local("citita");
    const pagini = citita ? MAX_PAGINI : PAGINI_PRIMA_DATA;
    for (let n = 1; n <= pagini; n++) {
      const p = await citestePagina(LISTA(n));
      // O listă cu rânduri din care nu înțelegem niciunul = structura s-a schimbat.
      if (p.stare === "lista" && !p.cereri.length) p.stare = "necunoscut";
      if (!(await verificaStarea(p, ["lista", "lista_goala"]))) return;
      if (p.stare === "lista_goala") break;
      const r = await laSite("lista", { cereri: p.cereri });
      deCitit = r.de_citit ?? [];
      if (r.stiute > 0) break;                       // am ajuns la cereri deja trimise
      if (n < pagini) await astept(PAUZA_PAGINI);
    }
    await pune({ citita: true });

    for (const c of deCitit) {
      await astept(PAUZA_PAGINI);
      if (!(await local("pornit")).pornit) return;   // omul a apăsat Oprește
      const p = await citestePagina(c.url);
      if (p.stare === "negasita") { await laSite("detalii", { id: c.id, negasita: true }); continue; }
      if (p.stare === "cerere" && p.cerere?.id !== c.id) p.stare = "necunoscut";
      if (!(await verificaStarea(p, ["cerere"]))) return;
      await laSite("detalii", { id: c.id, cerere: p.cerere });
    }
    if (s.de_invatat) {
      await astept(PAUZA_PAGINI);
      if (!(await local("pornit")).pornit) return;
      const p = await citestePagina(s.de_invatat.url);
      if (p.stare !== "negasita" && !(await verificaStarea(p, ["cerere"]))) return;
      const f = p.stare === "cerere" ? await citesteFormularul() : {};
      await laSite("formular", { id: s.de_invatat.id, ...f });
    }
    await pune({ ultima: Date.now() });
    await arata("verde", "Merge.");
  } catch (e) {
    if (e.token) await opreste("token");
    else await arata("galben", `Nu pot vorbi cu site-ul: ${e.message}`);
  } finally {
    clearInterval(treaz);
    await chrome.storage.session.remove("inLucru");
  }
}

// ---------- Ceasul ----------
async function potrivesteAlarma(secunde = 120) {
  const minute = Math.max(2, secunde / 60);
  const a = await chrome.alarms.get(ALARMA);
  if (!a || a.periodInMinutes !== minute) await chrome.alarms.create(ALARMA, { delayInMinutes: minute, periodInMinutes: minute });
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARMA) return tur(); });
chrome.runtime.onInstalled.addListener(() => { potrivesteAlarma(); tur(); });
chrome.runtime.onStartup.addListener(() => { potrivesteAlarma(); });
// La fiecare trezire a fundalului: alarma trebuie să existe (Chrome o poate pierde la repornire).
chrome.alarms.get(ALARMA).then((a) => { if (!a) potrivesteAlarma(); });

chrome.runtime.onMessage.addListener((m, _de, raspunde) => {
  (async () => {
    if (m.ce === "porneste") { await pune({ pornit: true, oprit_tip: null, ciudate: 0 }); await arata("galben", "Se verifică…"); tur(); }
    if (m.ce === "opreste") { await pune({ pornit: false, oprit_tip: null }); await arata("galben", "Oprită de om."); tur(); }
    if (m.ce === "proba") { try { const s = await laSite("puls", { stare: "oprit" }); raspunde({ ok: true, nume: s.nume }); } catch (e) { raspunde({ ok: false, eroare: e.token ? MOTIVE.token : e.message }); } return; }
    raspunde({ ok: true });
  })();
  return true;
});
