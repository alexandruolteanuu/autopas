// ============================================================
// EXTENSIA „AUTOPAS OFERTARE”: citirea paginilor (extensie-ofertare/parser.js) și verificarea datelor pe
// server (lib/pa-date.mjs). Fără rețea, fără bază. Rulează parserul într-un Chromium adevărat.
//   1. pe pagini inventate, cu aceeași structură ca la pieseauto.ro (merge oriunde);
//   2. pe paginile salvate din docs/pieseauto-samples/, dacă există (nu se comit: au date de cumpărători).
// Folosire: node scripts/verifica-extensie.mjs   (cere playwright-core + Chromium, ca scan-responsive.mjs;
// alt Chromium decât cel al lui Playwright: CHROMIUM=/cale/chrome node …)
// ============================================================
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { cerereDinLista, detaliiCerere, textCurat } from "../lib/pa-date.mjs";

const PARSER = readFileSync(new URL("../extensie-ofertare/parser.js", import.meta.url), "utf8");
const PROBE = new URL("../docs/pieseauto-samples/", import.meta.url);
let bune = 0, rele = 0;
const cer = (ce, ok, am) => { if (ok) bune++; else { rele++; console.log(`PICAT  ${ce}${am === undefined ? "" : ` — am: ${JSON.stringify(am)}`}`); } };

const b = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const ctx = await b.newContext({ javaScriptEnabled: true });
const pag = await ctx.newPage();
let html = "";
await pag.route("**/*", (r) => r.request().isNavigationRequest() ? r.fulfill({ contentType: "text/html; charset=utf-8", body: html }) : r.abort());
async function citeste(h, url, cod = 200) {
  html = h.replace(/<script\b[\s\S]*?<\/script>/gi, "");          // scripturile lor nu rulează în test
  await pag.goto(url, { waitUntil: "domcontentloaded" });
  return pag.evaluate(([p, c]) => { (0, eval)(p); return globalThis.AutopasParser.citeste(document, location.href, c); }, [PARSER, cod]);
}
const L = "https://www.pieseauto.ro/cereri-piese-auto/pagina-1?nl=3", C = (s) => `https://www.pieseauto.ro/cereri-piese-auto/${s}.html`;
const IESIRE = '<a href="https://www.pieseauto.ro/members.php?action=logout">Ieșire din cont</a>';
const pagina = (corp, titlu = "Cereri") => `<!doctype html><title>${titlu}</title><body>${corp}</body>`;
const item = (id, grup, slug, titlu, oferte = "") => `<div class="cr-item" data-cerere-id="${id}" data-group-id="${grup}"><a href="${C(`${slug}-${id}`)}"><span class="cr-item-title">${titlu}</span><span class="cr-item-nroffers">${oferte}</span></a></div>`;
const rand = (masina, items) => `<div class="cr-listing-group"><div class="cr-listing-group__car">${masina}</div>${items}<div class="cr-listing-group__date">Azi, 15:01</div></div>`;

// ---------- 1. Pagini inventate ----------
let r = await citeste(pagina(IESIRE + rand("Skoda Superb 3 2021, 2.0tdi, Berlina", item(1000001, "ab12", "skoda/bara-fata", "Bara  fata") + item(1000002, "ab12", "skoda/carenaj", "Carenaj", "(12 oferte)"))
  + rand("Ford Focus 2 2010", item(1000003, "1000003", "ford/far", "Far dreapta", "(1 ofertă)")) + '<div class="cr-listing-group"><div class="cr-item" data-cerere-id="77"><a href="https://altundeva.ro/x-77.html">x</a></div></div>'), L);
cer("lista: starea", r.stare === "lista", r.stare);
cer("lista: 3 cereri, rândul străin sărit", r.cereri.length === 3 && r.randuri === 3, r.cereri);
cer("lista: grupul, ofertele, anul", r.cereri[1].grup_id === "ab12" && r.cereri[1].nr_oferte === 12 && r.cereri[0].nr_oferte === 0 && r.cereri[0].an === 2021 && r.cereri[2].an === 2010, r.cereri);
cer("lista: toate trec de verificarea serverului", r.cereri.every((c) => cerereDinLista(c)?.id === c.id));
r = await citeste(pagina(`${IESIRE}<div class="cr-listing-items-wrap"><strong>Nu sunt rezultate pentru căutarea efectuată.</strong></div>`), L);
cer("lista goală", r.stare === "lista_goala", r.stare);

const cerere = ({ car, altele = "", loc = "Roman, județul Neamţ" }) => pagina(`${IESIRE}<ul class="pa-breadcrumb"><li><a href="https://www.pieseauto.ro/cereri-piese-auto/land-rover/">Cereri piese Land Rover</a></li></ul>
  <h1><span class="cr-title">Far stânga, capotă</span> <span class="cr-car">pentru ${car}</span></h1><div class="cr-others">${altele}</div><div class="cr-description">Cod X1</div>
  <ul class="cr-misc"><li>Caut doar piese noi</li><li>${loc}</li></ul><div class="cr-status is-active"></div>
  <div class="cr-head__left-bottom"><div class="bottom-item">Adăugată acum 3 ore</div><div class="bottom-item"><a href="https://www.pieseauto.ro/faruri/">Faruri Land Rover</a></div></div>
  <div class="cr-messages"><div class="msg-item-wrap msg-level-0 make_offer"></div><div class="msg-item-wrap msg-level-1 make_offer"></div><div class="msg-item-wrap msg-level-0 ask_info"></div></div>`);
r = (await citeste(cerere({ car: '<a href="#">Land Rover Freelander 2</a>, an 2009, motor 2.2, diesel, varianta SUV, 4x4', altele: "Serie şasiu: salfa24b99h123456" }), C("land-rover/far-1000009"))).cerere;
cer("cererea: marca din două cuvinte și modelul", r.marca === "Land Rover" && r.model === "Freelander 2", r);
cer("cererea: an, motor, variantă", r.an === 2009 && r.motorizare === "2.2, diesel" && r.caroserie === "SUV, 4x4", r);
cer("cererea: seria de șasiu", r.vin === "SALFA24B99H123456", r.vin);
cer("cererea: tipul și localitatea", r.tip_dorit === "Caut doar piese noi" && r.oras === "Roman" && r.judet === "Neamţ", r);
cer("cererea: categoria, descrierea, ofertele primite", r.categorie_pieseauto === "Faruri Land Rover" && r.descriere === "Cod X1" && r.nr_oferte === 1 && r.activa, r);
r = (await citeste(cerere({ car: "Land Rover", loc: "București" }), C("land-rover/far-1000009"))).cerere;
cer("cererea: fără model, an și șasiu", r.model === null && r.an === null && r.vin === null && r.judet === "București", r);

const stari = [
  ["CAPTCHA", pagina('<iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe>', "pieseauto"), 200, "verificare"],
  ["verificarea browserului", pagina("<h2>Verificăm browser-ul dumneavoastră</h2>", "Un moment"), 403, "verificare"],
  ["403", pagina("Forbidden", "403"), 403, "blocat"], ["429", pagina("Slow down", "429"), 429, "blocat"],
  ["404", pagina(`${IESIRE}Pagina nu există`), 404, "negasita"], ["500", pagina("x"), 500, "eroare_http"],
  ["pagina de autentificare", pagina('<form><input type="password"></form>'), 200, "delogat"],
  ["lista văzută delogat", pagina(rand("Audi A4 2010", item(1000004, "1", "audi/far", "Far"))), 200, "delogat"],
  ["structură necunoscută", pagina(`${IESIRE}<div class="altceva">Cereri</div>`), 200, "necunoscut"],
  ["pagină goală", pagina(""), 200, "necunoscut"],
];
for (const [ce, h, cod, vreau] of stari) { r = await citeste(h, L, cod); cer(`starea: ${ce} → ${vreau}`, r.stare === vreau, r.stare); }

// Formularul de ofertă: se deschide și se citește; „Adaugă oferta” nu se apasă niciodată, orice ar scrie pe butoane.
async function formular(anunt) {
  await citeste(pagina(`${IESIRE}<h1><span class="cr-title">Far</span></h1><div class="cr-status-actions"><button type="button" class="btn" data-form_type="make_offer" data-form_container_id="loc0">Propune ofertă</button></div><div id="loc0"></div>`), C("audi/far-1000009"));
  return pag.evaluate(async ([p, anunt]) => {
    (0, eval)(p);
    let trimise = 0; document.addEventListener("submit", (e) => { e.preventDefault(); trimise++; });
    document.querySelector(".btn").onclick = () => setTimeout(() => {
      document.getElementById("loc0").innerHTML = `<form><input type="hidden" name="cheie" value="${"S".repeat(30)}"><input name="pret"><i>0741 234 567, a@b.ro</i>${anunt}<button type="submit">Adaugă oferta</button></form>`;
      const x = document.getElementById("an"); if (x) x.addEventListener("click", () => { const d = document.createElement("div"); d.innerHTML = '<b data-anunt="77">Far</b>'; document.body.append(d); });
    }, 200);
    return { ...(await globalThis.AutopasParser.formular(document)), trimise };
  }, [PARSER, anunt]);
}
r = await formular('<button type="button" id="an">Oferează cu un anunț</button>');
cer("formularul și fereastra cu anunțuri, citite; nimic trimis", /name="pret"/.test(r.formular) && /data-anunt="77"/.test(r.alegere) && r.trimise === 0, r);
cer("formularul: fără chei, telefoane, e-mailuri", !/SSSS|0741|a@b/.test(r.formular), r.formular);
r = await formular('<button id="an">Ofertează cu anunț</button>');
cer("un buton care ar trimite formularul nu se apasă", r.trimise === 0 && r.formular && r.alegere === null, r);

// ---------- 2. Verificarea de pe server ----------
const buna = { id: 1000001, url: C("skoda/far-1000001"), titlu: "Far" };
cer("server: adresă din altă parte refuzată", cerereDinLista({ ...buna, url: "https://www.pieseauto.ro.rau.ro/cereri-piese-auto/a/far-1000001.html" }) === null);
cer("server: numărul din adresă trebuie să fie al cererii", cerereDinLista({ ...buna, id: 1000002 }) === null);
cer("server: javascript: refuzat", cerereDinLista({ ...buna, url: "javascript:alert(1)" }) === null);
cer("server: id text sau lipsă refuzat", cerereDinLista({ ...buna, id: "1000001" }) === null && cerereDinLista(null) === null);
cer("server: câmpurile necunoscute nu trec", !("stare_noastra" in cerereDinLista({ ...buna, stare_noastra: "ofertata" })));
cer("server: textul lung se taie, caracterele de control se scot", textCurat("a\u0000b" + "c".repeat(50), 10) === "a bccccccc", textCurat("a\u0000b" + "c".repeat(50), 10));
cer("server: pagina fără titlu refuzată", detaliiCerere({ titlu: " " }) === null);
cer("server: nimic despre cumpărător", !JSON.stringify(Object.keys(detaliiCerere({ titlu: "x", user_id: "Zf" }))).includes("user"));

// ---------- 3. Paginile reale, dacă sunt ----------
const proba = (n) => existsSync(new URL(n, PROBE)) ? readFileSync(new URL(n, PROBE), "utf8") : null;
const reale = { "lista-nl3.html": 50, "lista-nl3-pagina2.html": 50 };
let cate = 0;
for (const [f, n] of Object.entries(reale)) {
  const h = proba(f); if (!h) continue; cate++;
  r = await citeste(h, L);
  cer(`${f}: ${n} de cereri, toate valide, toate cu mașină și an`, r.stare === "lista" && r.cereri.length === n && r.cereri.every((c) => cerereDinLista(c) && c.masina_text && c.an && c.titlu), { stare: r.stare, n: r.cereri?.length });
}
const goala = proba("lista-nl4.html");
if (goala) { cate++; r = await citeste(goala, L); cer("lista-nl4.html: goală", r.stare === "lista_goala", r.stare); }
for (const [f, vreau] of [["cerere-cu-serie.html", { marca: "Ford", model: "Transit Custom", an: 2015, caroserie: "Dubă", oras: "București", categorie_pieseauto: "Aripă față Ford Transit Custom" }],
  ["cerere-fara-vin.html", { marca: "Mazda", model: "CX-60", an: 2013, vin: null, descriere: "Cod motor SH", tip_dorit: "Caut doar piese din dezmembrari auto", nr_oferte: 7 }]]) {
  const h = proba(f); if (!h) continue; cate++;
  const url = h.match(/saved from url=\(\d+\)(\S+)/)[1];
  r = (await citeste(h, url)).cerere;
  cer(`${f}: câmpurile`, !!r && Object.entries(vreau).every(([k, v]) => r[k] === v) && !!r.motorizare === (f === "cerere-cu-serie.html") && (vreau.vin === null || r.vin?.length === 17) && !!detaliiCerere(r), r && { ...r, vin: r.vin && "…" });
}
await b.close();
console.log(`${rele ? "VERIFICARE PICATĂ" : "REZULTAT OK"}: ${bune} verificări bune, ${rele} picate (${cate} pagini reale).`);
process.exit(rele ? 1 : 0);
