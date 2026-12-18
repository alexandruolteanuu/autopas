// ============================================================
// POTRIVIREA unei cereri de pe pieseauto.ro cu piesele din stoc. Funcții PURE (fără bază, fără rețea).
// Test: scripts/verifica-pa-potrivire.mjs. Marca și generația: regulile importului (lib/import/potrivire.mjs).
//
// Textul e scris liber de cumpărător, deci regula e: ce NU se potrivește sigur (altă piesă, altă parte, alți ani,
// altă motorizare) cade; ce nu e SPUS se trece drept îndoială. „auto” = nicio îndoială; altfel „revizuire”.
// Nimic nu se ghicește în favoarea ofertei.
// ============================================================
import { normalizeaza, potriveste, cheiMarca } from "./import/potrivire.mjs";

// Cuvinte diferite pentru aceeași piesă → un singur nume. Primul cuvânt e numele, restul felurile de a-l scrie.
const PIESE = `far faruri farul farului proiector_far
stop stopuri stopul tripla triple triplele lampi_stop
bara bare bari
proiector proiectoare proiectorul
haion hayon haionul hayonul
portbagaj
usa usi usii usile portiera portiere
oglinda oglinzi oglinzile
aripa aripi aripile
capota capotă capta
grila grile grilele
planetara planetare planetarele
injector injectoare injectoarele
turbina turbine turbo turbosuflanta turbosufanta
electromotor demaror electromotorul
calculator calculatorul ecu modul modulul unitate
cutie cutia
viteza viteze
motor motorul
motoras motorase motorasul
electroventilator ventilator ventilatoare electroventilatoare gmv
radiator radiatoare
racitor racitorul
compresor compresorul
alternator alternatorul
intercooler
pompa pompe
abs
egr
servodirectie servo
injectie
trager panou_frontal
carenaj carenaje aparatoare aparatori contraaripa
bandou bandouri
janta jante jantele
anvelopa anvelope cauciuc cauciucuri
balast balasturi droser
caseta
directie
ceas ceasuri instrumente
bord bordul
plansa plansei
clapeta clapete
acceleratie
broasca incuietoare inchizatoare yala
clanta clante maner manere manerul
macara macarale
geam geamuri geamul
parbriz
luneta
torpedou torpedo
senzor senzori senzorul
scaun scaune scaunele
bancheta
centura centuri centurile
airbag airbaguri airbagul airbag-uri
volan volanul
volanta volante
toba tobe esapament evacuare
catalizator catalizatoare
amortizor amortizoare telescop telescoape
arc arcuri
fuzeta fuzete
etrier etriere
baie baia
ulei
separator
carlig
capac capacul capace
suport suportul suporti
ornament ornamente
emblema embleme sigla
lampa lampi lumini lumina
polita
rulou
actuator
pistoane piston
chiulasa
bloc
galerie
rampa
debitmetru
fulie
conducta conducte
furtun furtunas furtunuri
carcasa
filtru
aer
apa
combustibil motorina benzina_rezervor
rezervor
vas vasul
spalator spalatoare
stergator stergatoare stergatorul
deflector deflectoare
difuzor
spoiler eleron
prag praguri
punte
cardan
diferential
brat brate bascula
rulment
butuc
buton butoane
camera
display navigatie ecran
antena
claxon
cotiera
consola
fata_interior tapiterie
trapa
plafon
cortina cortine
incalzitor rezistenta
aeroterma
ac clima climatizare climatronic
parcare
confort
portelectromotor
vacuum
tulumba servofrana
frana
disc discuri
siguranta sigurante
spirala
electrovalva
bobina bobine
bujie bujii
sonda
gaz gaze
temperatura
presiune
nox
placuta numar inmatriculare
cric
roata roti
cui
balama balamale
armatura intaritura traversa
cadru jug
schimbator timonerie
pedala pedale
maneta manete
bloc_lumini
usita
chit kit
instalatie cablaj
telecomanda cheie chei
contact
releu
baterie acumulator
coloana
supapa
distributie
ambreiaj
nuca
ochelari
xenon_bec bec becuri
semnalizare semnalizator semnalizatoare
stabilizatoare
spirala spira
panou tablou
comanda comenzi
suspensie
tava
debitmetru debimtetru debtimetru debimetru
flansa
suport tampon
vascocuplaj
transfer
lichid
racire
habitaclu
vibrochen
admisie
adblue
retur
tubulatura
termoflot
corp
overfender
drl
tempomat
culbutori
biela
blind
radar
recirculare
ventilatie
lateral_senzor
ceata
scut scuturi
prelungire
intercooler intercoolr
absorbant aborber absorber`.split("\n").map((r) => r.trim().split(/\s+/));
const CUVANT = new Map();
for (const r of PIESE) for (const c of r) CUVANT.set(normalizeaza(c).replace(/ /g, "_"), r[0]);

// Părți mari, care se cer de obicei singure: „bara fata capota far dreapta” = trei piese.
const MARI = new Set(["far", "stop", "bara", "haion", "usa", "oglinda", "aripa", "capota", "trager", "radiator", "intercooler"]);
const LIPITE = new Set(["bara", "capota", "far", "aripa"]);             // „capota far dreapta”, fără virgulă
const PERECHE = new Set(["far", "stop", "usa", "oglinda", "aripa", "proiector", "planetara", "bandou", "etrier", "fuzeta", "prag", "carenaj", "macara", "geam", "balast", "clanta", "broasca", "brat", "balama"]);
const FATA_SPATE = new Set(["bara", "usa", "aripa", "bandou", "etrier", "fuzeta", "planetara", "carenaj", "macara", "geam", "amortizor", "arc", "broasca", "clanta", "punte", "electroventilator"]);
// Depind de motorizare. Cele „cu cod” nu ajung niciodată la „auto” fără un cod identic.
const DE_MOTOR = new Set(["motor", "cutie", "turbina", "injector", "pompa", "egr", "calculator", "alternator", "electromotor", "clapeta", "planetara", "radiator", "intercooler", "compresor", "volanta", "rampa", "debitmetru", "chiulasa", "baie", "racitor", "galerie", "bloc", "electroventilator", "toba", "catalizator", "separator", "actuator", "pistoane", "ambreiaj", "carcasa", "furtun", "conducta", "cardan", "diferential", "senzor", "fulie", "electrovalva", "bobina", "capac", "suport"]);
const CU_COD = new Set(["motor", "cutie", "turbina", "injector", "calculator", "senzor", "electrovalva", "pompa", "airbag", "ceas", "actuator", "display", "compresor", "janta", "abs"]);
const DE_CAROSERIE = new Set(["haion", "stop", "geam", "polita", "luneta", "rulou", "portbagaj"]);

const STANGA = new Set(["stanga", "stang", "stg", "st", "stinga", "sg"]);
const DREAPTA = new Set(["dreapta", "drept", "dr", "drp", "drepata", "dreap"]);
const FATA = new Set(["fata", "fatza", "fat"]);
const SPATE = new Set(["spate", "spte", "posterior"]);
const SET = new Set(["set", "setul", "ambele", "pereche", "perechea", "complete", "completa", "complet"]);
// Versiuni ale aceleiași piese: trebuie spuse la fel de ambele părți.
const VARIANTE = new Map(Object.entries({ xenon: "xenon", bixenon: "xenon", led: "led", leduri: "led", leds: "led", halogen: "halogen", matrix: "led", laser: "led",
  electric: "electric", electrica: "electric", manuala: "manual", manual: "manual", automata: "automat", automat: "automat", dsg: "automat", lupa: "lupă" }));
const CULORI = new Set("alb alba albastra albastru negru neagra gri argintiu argintie rosu rosie verde bej maro galben visiniu visinie grena portocaliu inchis deschis".split(" "));
const DE_LEGATURA = new Set(("cu si de din pentru fara la pe sau in pt sa se este nu ca cel cea cele cei acest are am fi mai tot toate originala original originale oem "
  + "caut doresc vreau rog nevoie cumpar model modelul auto masina piesa piese buc bucata an anul ani fabricatie stare buna functional functionala perfecta "
  + "mecanism mecanismul ansamblu perie sistem soc motorizare cp kw tip euro cai cod codul coduri nou noi second hand sh dezmembrari facelift usi locuri exterioara exterior exterioare interior interioara "
  + "seria trepte aliaj dupa sus jos inferior superior partea ornamentala a al ale cum imi ori plus orice varianta urgent multumesc").split(" "));
const MOTOARE = new Set("tdi tsi tfsi fsi sdi dci cdi hdi crdi tdci cdti jtd jtdm multijet benzina diesel motorina disel hibrid hybrid electric quattro 4motion 4x4 4x2 gti gtd vtec tce phev ecoboost bluehdi d4d dsl benzin phtev".split(" "));
const CAROSERII = [["break", /\b(break|brake|combi|kombi|variant|avant|touring|sw|estate|tourer|sportswagon|wagon|breack)\b/], ["hatchback", /\b(hatch|hatchback|hatchaback|hb|sportback)\b/],
  ["berlina", /\b(berlina|sedan|limuzina|limousine|limo)\b/], ["coupe", /\b(coupe|cupe|cabrio|cabriolet)\b/], ["duba", /\b(duba|furgon|van|platforma|dokka|doka|prelata)\b/]];

const compact = (s) => normalizeaza(s).replace(/ /g, "");
const caroserie = (t) => { const n = normalizeaza(t); return CAROSERII.find(([, r]) => r.test(n))?.[0] ?? null; };
const combustibil = (t) => { const n = " " + normalizeaza(t) + " ";
  const d = / (tdi|dci|cdi|hdi|crdi|tdci|cdti|jtd|jtdm|multijet|diesel|disel|motorina|bluehdi|d4d|sdi|\d+ ?tdi) /.test(n), b = / (tsi|tfsi|fsi|benzina|benzin|tce|vtec|gti|ecoboost|mpi) /.test(n);
  return d === b ? null : d ? "diesel" : "benzină"; };
/** Capacitatea în zecimi de litru: „2.0”, „2,0tdi”, „1998”, „1400 benzina”. */
function capacitate(t) {
  const s = String(t ?? "").toLowerCase();
  const m = s.match(/(?:^|[^\d.,])(\d)[.,](\d)(?!\d)/);
  if (m && +m[1] > 0 && +m[1] < 8) return +m[1] * 10 + +m[2];
  // Între 1950 și 2049 e mai degrabă un an, în afară de 1968 / 1998, capacități cunoscute.
  const c = s.match(/(?:^|\D)([1-4]\d{3})\s*(?:cm|cc|tdi|diesel|benzin|motorin|$)/)?.[1];
  return c && (+c < 1950 || +c > 2049 || +c === 1968 || +c === 1998) ? Math.round(+c / 100) : null;
}

/** Codurile de piesă: „5qa 919 298 d”, „a0009054109”, „4M0 941 773 C”. Scrise la un loc, fără spații. */
export function coduri(text) {
  const t = normalizeaza(text).split(" "), out = new Set();
  for (let i = 0; i < t.length; i++) {
    let s = "";
    for (let k = i; k < Math.min(t.length, i + 5); k++) {
      if (!/\d/.test(t[k]) && t[k].length > 2) break;
      s += t[k];
      const cifre = s.replace(/\D/g, "").length;
      // Doi ani la rând („2008 2009”) sau un an lipit de un număr nu sunt cod.
      if (s.length >= 8 && s.length <= 14 && cifre >= 6 && !/(19|20)\d\d(19|20)\d\d/.test(s) && !(k === i + 1 && t[i].length === 4 && /^(19|20)\d\d$/.test(t[i]))) out.add(s);
    }
  }
  return [...out];
}

/** Textul unei piese → ce e, pe ce parte, ce variantă, ce n-am înțeles. `deMasina` = cuvintele care numesc mașina. */
export function citestePiesa(text, deMasina = new Set()) {
  const brut = String(text ?? "").replace(/\bl\s*[+/]\s*r\b/gi, " stanga dreapta ");
  const t = normalizeaza(brut.replace(/\b\d\s*[.,]\s*[\do]\b/g, " ")).split(" ").filter(Boolean);
  const r = { text: brut, piese: [], stanga: false, dreapta: false, fata: false, spate: false, set: false, variante: new Set(), culoare: null,
    facelift: /facelift|lci/i.test(brut), fara: /\bf[aă]r[aă]\b|\bnu\b/i.test(brut), coduri: coduri(brut), motoare: [], necunoscute: [], straine: [], accesorii: new Set() };
  const bucatiCod = new Set(r.coduri);
  let dupaCu = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "cu" || c === "fara") { dupaCu = true; continue; }
    if (STANGA.has(c)) r.stanga = true;
    else if (DREAPTA.has(c)) r.dreapta = true;
    else if (FATA.has(c)) r.fata = true;
    else if (SPATE.has(c)) r.spate = true;
    else if (c === "sofer") { r.stanga = true; r.fata = true; }
    else if (c === "pasager" || c === "pasagerului") { r.dreapta = true; r.fata = true; }
    else if (SET.has(c)) r.set = true;
    else if (VARIANTE.has(c)) r.variante.add(VARIANTE.get(c));
    else if (CULORI.has(c)) r.culoare = c;
    else if (caroserie(c)) continue;                                  // se compară separat
    else if (deMasina.has(c) || DE_LEGATURA.has(c) || MOTOARE.has(c)) continue;
    else if (CUVANT.has(c)) {
      const p = CUVANT.get(c);
      if (c === "ecu" && !r.piese.includes("motor")) r.piese.push("calculator", "motor");
      else if (dupaCu && r.piese.length) r.accesorii.add(p);          // „bara cu proiectoare” e tot bara
      else r.piese.push(p);
    }
    else if (/^[a-z]{3,4}$/.test(c) && new RegExp(`\\b${c.toUpperCase()}\\b`).test(brut)) r.motoare.push(c);   // „BXE”, „CAGA”
    else if (/\d/.test(c) || c.length < 3 || bucatiCod.has(c)) continue;
    else { r.necunoscute.push(c); if (!r.piese.length) r.straine.push(c); }   // scris ÎNAINTEA piesei = poate altă piesă
  }
  r.piese = [...new Set(r.piese)];
  // Același lucru, spus în două feluri.
  const are = (...x) => x.every((p) => r.piese.includes(p));
  if (r.piese[0] === "lampa" && r.spate && !are("portbagaj")) r.piese = ["stop"];
  if (r.piese[0] === "panou" || are("caseta", "directie")) r.piese = r.piese.filter((p) => p !== "servodirectie");
  if (r.piese[0] === "cutie" && !are("viteza") && r.piese.length === 1 && r.variante.size) r.piese.push("viteza");
  if (r.piese[0] === "capota" && are("motor")) r.piese = r.piese.filter((p) => p !== "motor");
  if (r.piese[0] === "capota" && are("portbagaj")) r.piese = ["haion"];
  if (r.piese[0] === "polita" || r.piese[0] === "haion") r.piese = r.piese.filter((p) => p !== "portbagaj");
  if (r.piese[0] === "stop") r.spate = r.fata = false;                // stopul e mereu în spate, farul mereu în față
  if (r.piese[0] === "far" || r.piese[0] === "capota" || r.piese[0] === "trager") r.fata = r.spate = false;
  if (r.piese[0] === "haion") r.spate = r.fata = false;
  return r;
}

/** „Bara fata, capota, far stanga” → trei texte. Virgula din „1,4” și „st/dr” nu despart. */
export function desparte(titlu, deMasina = new Set()) {
  // „Bara cu spalator si proiectoare” rămâne o singură piesă: ce vine după „cu” ține de ea.
  const felii = String(titlu ?? "").split(/\s*(?:,(?!\d)|;|\+|\n)\s*/).flatMap((x) => (/\scu\s.*\s[sș]i\s/i.test(x) ? [x] : x.split(/\s[sș]i\s/i))).filter((x) => x.trim());
  const out = [];
  for (const f of felii) {
    const cuv = f.split(/\s+/); let bucata = [], cap = null, dupaLoc = false, pozitii = 0;
    for (const w of cuv) {
      const n = normalizeaza(w), p = CUVANT.get(n);
      if (p && MARI.has(p) && cap && MARI.has(cap) && (dupaLoc || (p !== cap && LIPITE.has(p) && LIPITE.has(cap)))) { out.push(bucata.join(" ")); bucata = []; cap = null; }
      if (p && !cap) cap = p;
      dupaLoc = FATA.has(n) || SPATE.has(n) || STANGA.has(n) || DREAPTA.has(n) || (dupaLoc && !p);
      pozitii++; bucata.push(w);
    }
    out.push(bucata.join(" "));
  }
  // O felie fără nicio piesă („dreapta”, „albastra”) ține de cea dinainte.
  const gata = [];
  for (const b of out) {
    if (gata.length && !citestePiesa(b, deMasina).piese.length) gata[gata.length - 1] += ", " + b;
    else gata.push(b.trim());
  }
  return [...new Set(gata.filter(Boolean))].slice(0, 20);
}

/** Mașina din cerere → modelele noastre. `modele` = generația sigură; `familie` = același model, fără generație scrisă. */
export function masinaCererii(c, tax) {
  const text = String(c.masina_text ?? "").split(",")[0].replace(/\b(19|20)\d\d\b/g, " ").replace(/\s+/g, " ").trim();
  const an = c.an ?? null;
  const ext = { titlu: `${text} ${an ?? ""}`, compat: [text], an_min: an, an_max: an };
  let p = potriveste(ext, tax);
  // „Golf 6 Plus”, „Kuga 3”: dacă numele întreg nu există la noi, se încearcă fără ultimul cuvânt, dar rămâne îndoială.
  let aproximat = false;
  const cuv = text.split(" ");
  for (let n = cuv.length - 1; !p.model_id && n >= 2; n--) { p = potriveste({ ...ext, compat: [cuv.slice(0, n).join(" ")] }, tax); aproximat = !!p.model_id; }
  const brand = tax.brands.find((b) => b.id === p.brand_id) ?? null;
  const model = tax.models.find((m) => m.id === p.model_id) ?? null;
  const baza = (m) => normalizeaza(m.nume.replace(/\(.*$/, ""));
  const familie = !brand ? [] : tax.models.filter((m) => m.brand_id === brand.id && m.id !== model?.id
    && (model ? baza(model).startsWith(baza(m) + " ") || baza(m) === baza(model) : normalizeaza(text).endsWith(" " + baza(m)) || ` ${normalizeaza(text)} `.includes(` ${baza(m)} `))).map((m) => m.id);
  const anGresit = !!(model && an && ((model.an_start && an < model.an_start) || (model.an_final && an > model.an_final)));
  const deMasina = new Set([...(brand ? cheiMarca(brand).flatMap((k) => normalizeaza(k).split(" ")) : []), ...normalizeaza(text).split(" "),
    ...normalizeaza(c.motorizare ?? "").split(" "), ...normalizeaza(c.caroserie ?? "").split(" ")].filter((x) => x && !CUVANT.has(x) && !STANGA.has(x) && !DREAPTA.has(x)));
  if (brand) for (const m of tax.models) if (m.brand_id === brand.id) for (const x of baza(m).split(" ")) if (x.length > 2 && !CUVANT.has(x)) deMasina.add(x);
  for (const m of ["volkswagen", "wolkswagen", "vw", "golf", "passat", "audi", "skoda", "sckoda", "kodiac", "mercedes", "bmw", "opel", "ford", "dacia", "renault", "seat", "volvo"]) deMasina.add(m);
  const masina = `${c.masina_text ?? ""} ${c.motorizare ?? ""} ${c.caroserie ?? ""}`;
  const faraModel = String(c.masina_text ?? "").split(",").slice(1).join(" , ") + " " + (c.motorizare ?? "");
  return { brand, model, modele: model ? [model.id] : [], familie, an, anGresit, aproximat, deMasina,
    capacitate: capacitate(faraModel) ?? capacitate(c.titlu), combustibil: combustibil(masina + " " + (c.titlu ?? "")), caroserie: caroserie(masina) };
}

const aniPiesa = (p) => { const m = String(p.ani ?? "").match(/(\d{4})(?:\D+(\d{4}))?/); return m ? [+m[1], +(m[2] ?? m[1])] : null; };

/** O piesă cerută față de o piesă din stoc → `null` (nu e ea) sau { scor, decizie, motive }. */
export function compara(cerut, masina, p, tax) {
  const brandP = new Set((p.model_ids ?? []).map((id) => tax.models.find((m) => m.id === id)).filter(Boolean)
    .flatMap((m) => [...normalizeaza(m.nume).split(" "), ...normalizeaza(tax.brands.find((b) => b.id === m.brand_id)?.nume ?? "").split(" ")]).filter((x) => !CUVANT.has(x)));
  const a = citestePiesa(p.nume, new Set([...masina.deMasina, ...brandP]));
  const motive = [], cap = cerut.piese[0];
  let scor = 100;
  const bun = (t) => motive.push({ ok: true, t });
  const indoiala = (t, cat) => { motive.push({ ok: false, t }); scor -= cat; };

  // 1. Codul scris de cumpărător e cea mai sigură dovadă.
  const alNostru = compact(`${p.oem ?? ""} ${p.nume}`);
  const codBun = cerut.coduri.find((c) => alNostru.includes(c)) ?? null;

  // 2. Ce piesă e: același cuvânt principal, aceleași cuvinte care o descriu.
  if (!cap || a.piese[0] !== cap) return null;
  const lipsa = cerut.piese.filter((x) => !a.piese.includes(x) && !a.accesorii.has(x));
  const inPlus = a.piese.filter((x) => !cerut.piese.includes(x) && !cerut.accesorii.has(x));
  if (lipsa.length) return null;
  if (a.straine.length || (cap === "stop" && inPlus.includes("frana")) || (cap === "bara" && inPlus.includes("stabilizatoare"))) return null;
  if (inPlus.length) indoiala(`titlul nostru mai spune: ${inPlus.join(", ")}`, (MARI.has(cap) || cap === "grila" || cap === "motor" ? 25 : 15) * inPlus.length);
  else bun("aceeași piesă");

  // 3. Mașina.
  const ids = p.model_ids ?? [];
  if (ids.some((id) => masina.modele.includes(id))) {
    if (masina.aproximat) indoiala(`modelul exact nu e la noi; potrivit cu ${masina.model.nume}`, 15); else bun(`${masina.brand.nume} ${masina.model.nume}`);
  } else if (ids.some((id) => masina.familie.includes(id))) indoiala("generația nu e sigură", 12);
  else return null;
  if (masina.anGresit) indoiala(`anul ${masina.an} nu e al generației cerute`, 15);
  const ani = aniPiesa(p);
  if (!masina.an) indoiala("cererea nu spune anul", 12);
  else if (!ani) indoiala("piesa noastră nu are ani", 12);
  else if (masina.an >= ani[0] && masina.an <= ani[1]) bun(`anul ${masina.an} e între ${ani[0]} și ${ani[1]}`);
  else if (masina.an >= ani[0] - 1 && masina.an <= ani[1] + 1) indoiala(`anul ${masina.an} e la limită (avem ${ani[0]}–${ani[1]})`, 12);
  else return null;

  // 4. Partea. Stânga nu e dreapta la nicio piesă.
  if ((cerut.stanga && !cerut.dreapta && a.dreapta && !a.stanga) || (cerut.dreapta && !cerut.stanga && a.stanga && !a.dreapta)) return null;
  if (PERECHE.has(cap)) {
    const amandoua = a.stanga && a.dreapta, ceruteAmandoua = (cerut.stanga && cerut.dreapta) || (cerut.set && !cerut.stanga && !cerut.dreapta);
    if (ceruteAmandoua) { if (!amandoua) indoiala("cere ambele părți, avem una", 20); else bun("ambele părți"); }
    else if (cerut.stanga || cerut.dreapta) {
      if (!a.stanga && !a.dreapta) indoiala("titlul nostru nu spune partea", 20);
      else if (amandoua) indoiala("anunțul nostru e pentru ambele părți", 10);
      else bun(cerut.stanga ? "stânga" : "dreapta");
    } else indoiala("cererea nu spune partea", 15);
  }
  if ((cerut.fata && a.spate && !a.fata) || (cerut.spate && a.fata && !a.spate)) return null;
  if (FATA_SPATE.has(cap)) {
    if (!cerut.fata && !cerut.spate) indoiala("cererea nu spune față sau spate", 15);
    else if (!a.fata && !a.spate) indoiala("titlul nostru nu spune față sau spate", 15);
    else bun(cerut.fata ? "față" : "spate");
  }

  // 5. Motorizarea și caroseria, unde contează.
  if (DE_MOTOR.has(cap)) {
    const cp = capacitate(p.nume), fp = combustibil(p.nume);
    if (masina.combustibil && fp && masina.combustibil !== fp) return null;
    if (masina.capacitate && cp && masina.capacitate !== cp) return null;
    if (masina.capacitate && cp) bun(`motor ${(cp / 10).toFixed(1)}`); else indoiala("motorizarea nu e sigură", 12);
    if (!masina.combustibil || !fp) indoiala("combustibilul nu e sigur", 5);
  }
  if (DE_CAROSERIE.has(cap) || ((cap === "bara" || cap === "usa" || cap === "aripa") && cerut.spate)) {
    const x = caroserie(p.nume);
    if (masina.caroserie && x && masina.caroserie !== x) return null;
    if (masina.caroserie && x) bun(x); else indoiala("caroseria nu e sigură", 8);
  } else { const x = caroserie(p.nume); if (x && x !== masina.caroserie) indoiala(`a noastră e de pe ${x}`, 8); }

  if (DE_MOTOR.has(cap) && a.motoare.length && !a.motoare.some((x) => ` ${normalizeaza(cerut.text)} ${[...masina.deMasina].join(" ")} `.includes(` ${x} `)))
    indoiala(`a noastră e de pe motor ${a.motoare.slice(0, 3).join(" / ").toUpperCase()}`, 5);

  // 6. Variantele (xenon, LED, electric…), culoarea, codurile și ce n-am înțeles.
  for (const v of cerut.variante) if (a.variante.has(v)) bun(v); else indoiala(`cere ${v}, titlul nostru nu spune`, 12);
  for (const v of a.variante) if (!cerut.variante.has(v)) indoiala(`a noastră e ${v}, cererea nu spune`, 10);
  if (a.facelift && !cerut.facelift) indoiala("a noastră e de facelift", 8);
  if (cerut.culoare) indoiala(`cere culoarea ${cerut.culoare}`, 5);
  const faraAcc = [...cerut.accesorii].filter((x) => !a.accesorii.has(x) && !a.piese.includes(x));
  if (faraAcc.length) indoiala(`cere și: ${faraAcc.join(", ")}`, Math.min(15, 6 * faraAcc.length));
  if (codBun) { bun(`codul ${codBun.toUpperCase()}`); scor += 15; }
  else if (cerut.coduri.length) indoiala("codul cerut nu apare la piesa noastră", 15);
  else if (CU_COD.has(cap)) indoiala("se potrivește după cod, iar cererea nu are", 10);
  if (cerut.fara) indoiala("cererea are o condiție („fără” / „nu”)", 10);
  if (cerut.necunoscute.length) indoiala(`de citit: „${cerut.necunoscute.slice(0, 4).join(" ")}”`, Math.min(15, 4 * cerut.necunoscute.length));
  if (a.necunoscute.length) indoiala(`în titlul nostru: „${a.necunoscute.slice(0, 4).join(" ")}”`, Math.min(12, 3 * a.necunoscute.length));
  if (!(Number(p.pret_lei) > 0)) return null;

  const sigur = motive.every((m) => m.ok);
  scor = Math.max(0, Math.min(sigur ? 100 : 99, scor));
  return scor < 50 ? null : { scor, decizie: sigur ? "auto" : "revizuire", motive };
}

const DOAR_NOI = /doar\s+piese\s+noi(?!\s+sau)/i;
/** Cererea întreagă → [{ text, potriviri: [{ product_id, scor, decizie, motive }] }]. `produse` = cele publicate, în stoc. */
export function potrivesteCererea(c, masina, produse, tax, maxim = 5) {
  const texte = desparte(c.titlu, masina.deMasina);
  const doarNoi = DOAR_NOI.test(normalizeaza(c.tip_dorit ?? ""));
  return (texte.length ? texte : [String(c.titlu ?? "").trim() || "(fără text)"]).map((text) => {
    const cerut = citestePiesa(text, masina.deMasina);
    if (doarNoi || !cerut.piese.length) return { text: text.slice(0, 500), potriviri: [] };
    // O observație a cumpărătorului poate schimba piesa cerută; n-o interpretăm, o dăm omului de citit.
    const potriviri = [];
    for (const p of produse) {
      const r = compara(cerut, masina, p, tax);
      if (!r) continue;
      if (c.descriere) { r.motive.push({ ok: false, t: "cumpărătorul a scris și o observație" }); r.decizie = "revizuire"; r.scor = Math.min(r.scor, 95); }
      potriviri.push({ product_id: p.id, ...r });
    }
    potriviri.sort((x, y) => y.scor - x.scor || x.product_id - y.product_id);
    // Două piese la fel de bune = omul alege care.
    if (potriviri.filter((x) => x.decizie === "auto").length > 1)
      for (const x of potriviri) if (x.decizie === "auto") { x.decizie = "revizuire"; x.scor = 98; x.motive.push({ ok: false, t: "avem mai multe la fel" }); }
    return { text: text.slice(0, 500), potriviri: potriviri.slice(0, maxim) };
  });
}
