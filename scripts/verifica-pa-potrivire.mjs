// ============================================================
// MOTORUL DE POTRIVIRE a cererilor pieseauto.ro (lib/pa-potrivire.mjs). Fără rețea, fără bază, piese inventate.
// Regula apărată: mai bine „revizuire” sau nimic decât o ofertă pentru piesa greșită.
// Folosire: node scripts/verifica-pa-potrivire.mjs
// ============================================================
import { coduri, desparte, masinaCererii, potrivesteCererea } from "../lib/pa-potrivire.mjs";

const tax = {
  brands: [{ id: 1, slug: "vw", nume: "Volkswagen" }, { id: 2, slug: "audi", nume: "Audi" }],
  models: [{ id: 10, brand_id: 1, nume: "Golf 5 (2003–2008)", an_start: 2003, an_final: 2008 }, { id: 11, brand_id: 1, nume: "Golf 6", an_start: 2008, an_final: 2013 },
    { id: 12, brand_id: 1, nume: "Tiguan (2007–2016)", an_start: 2007, an_final: 2016 }, { id: 20, brand_id: 2, nume: "A4 B8", an_start: 2008, an_final: 2015 }],
};
let nr = 0;
const p = (nume, model_ids, ani, extra = {}) => ({ id: ++nr, nume, model_ids, ani, oem: null, pret_lei: 100, ...extra });
const stoc = [
  p("Far stanga Vw Golf 5 2004 2005 2006 2007 2008", [10], "2004–2008"), p("Far dreapta Vw Golf 5 2004 2005 2006 2007 2008", [10], "2004–2008"),
  p("Suport far stanga Vw Golf 5 2004 2005 2006", [10], "2004–2006"), p("Far stanga xenon Vw Golf 6 2009 2010 2011 2012", [11], "2009–2012"),
  p("Bara fata Vw Golf 5 2004 2005 2006 2007 2008", [10], "2004–2008"), p("Grila bara fata Vw Golf 5 2004 2005 2006 2007 2008", [10], "2004–2008"),
  p("Bara stabilizatoare fata Vw Golf 5 2004 2005 2006 2007 2008", [10], "2004–2008"), p("Prelungire bara fata Vw Golf 5 2004 2005 2006 2007 2008", [10], "2004–2008"),
  p("Alternator Vw Golf 5 1.9 TDI 2004 2005 2006 2007 2008", [10], "2004–2008"), p("Alternator Vw Golf 5 1.6 benzina 2004 2005 2006 2007 2008", [10], "2004–2008"),
  p("Calculator parcare Vw Tiguan 2010 2011 2012", [12], "2010–2012", { oem: "5N0 919 475 B" }),
  p("Haion AUDI A4 B8 combi 2008 2009 2010 2011 2012", [20], "2008–2012"), p("Haion AUDI A4 B8 berlina 2008 2009 2010 2011 2012", [20], "2008–2012"),
  p("Capota motor AUDI A4 B8 2008 2009 2010 2011", [20], "2008–2011"), p("Capota motor AUDI A4 B8 2008 2009 2010 2011", [20], "2008–2011"),
  p("Usa stanga fata AUDI A4 B8 2008 2009 2010 2011 2012", [20], "2008–2012", { pret_lei: 0 }),
];
let bune = 0, rele = 0;
const cer = (ce, ok, am) => { if (ok) bune++; else { rele++; console.log(`PICAT  ${ce} — am: ${JSON.stringify(am)}`); } };
function cauta(masina_text, titlu, extra = {}) {
  const c = { masina_text, titlu, an: Number(masina_text.match(/\b(?:19|20)\d\d\b/)?.[0]) || null, ...extra };
  const m = masinaCererii(c, tax), ids = new Set([...m.modele, ...m.familie]);
  return potrivesteCererea(c, m, stoc.filter((x) => x.model_ids.some((i) => ids.has(i))), tax);
}
const nume = (r) => r.map((x) => x.potriviri.map((q) => stoc.find((s) => s.id === q.product_id).nume.split(/ (?:Vw|AUDI) /)[0] + ":" + q.decizie));
const exact = (ce, r, vreau) => cer(ce, JSON.stringify(nume(r)) === JSON.stringify(vreau), nume(r));

const G5 = "Volkswagen Golf 5 2006, 1.9 tdi, hatchback", A4 = "Audi A4 B8 2010, 2.0 tdi, combi";
exact("farul stânga: doar el, sigur", cauta(G5, "Far stg golf 5"), [["Far stanga:auto"]]);
exact("„dr” = dreapta", cauta(G5, "Far dr"), [["Far dreapta:auto"]]);
exact("„sofer” = stânga", cauta(G5, "Far sofer"), [["Far stanga:auto"]]);
cer("fără parte spusă → niciodată sigur", cauta(G5, "Far")[0].potriviri.length === 2 && cauta(G5, "Far")[0].potriviri.every((x) => x.decizie === "revizuire"), nume(cauta(G5, "Far")));
exact("bara față nu e grila, stabilizatoarea sau prelungirea", cauta(G5, "Bară față"), [["Bara fata:auto"]]);
exact("grila barei nu e bara", cauta(G5, "Grilă bară față"), [["Grila bara fata:auto"]]);
exact("bara spate nu e bara față", cauta(G5, "Bara spate"), [[]]);
exact("trei piese într-un titlu, cu și fără virgule", cauta(G5, "Bara fata, far dreapta far stanga"), [["Bara fata:auto"], ["Far dreapta:auto"], ["Far stanga:auto"]]);
exact("alt motor cade", cauta(G5, "Alternator"), [["Alternator:auto"]]);
cer("motorul nescris → revizuire", cauta("Volkswagen Golf 5 2006", "Alternator")[0].potriviri.every((x) => x.decizie === "revizuire"));
exact("alt an cade", cauta("Volkswagen Golf 5 2001", "Far stanga"), [[]]);
exact("altă mașină cade", cauta("Audi A4 B8 2010", "Far stanga"), [[]]);
cer("xenonul nostru, necerut → revizuire", nume(cauta("Volkswagen Golf 6 2010", "Far stanga"))[0][0] === "Far stanga xenon:revizuire", nume(cauta("Volkswagen Golf 6 2010", "Far stanga")));
exact("xenon cerut", cauta("Volkswagen Golf 6 2010", "Far stanga bixenon"), [["Far stanga xenon:auto"]]);
exact("haionul de combi nu e cel de berlină; „hayon”", cauta(A4, "Hayon"), [["Haion:auto"]]);
cer("două la fel → omul alege", cauta(A4, "Capota").every((x) => x.potriviri.length === 2 && x.potriviri.every((y) => y.decizie === "revizuire")));
exact("piesa fără preț nu se propune", cauta(A4, "Usa stanga fata"), [[]]);
exact("doar piese noi → nimic", cauta(G5, "Far stanga", { tip_dorit: "Caut doar piese noi" }), [[]]);
exact("„noi sau second” → da", cauta(G5, "Far stanga", { tip_dorit: "Caut piese noi sau second" }), [["Far stanga:auto"]]);
cer("observația cumpărătorului → revizuire", cauta(G5, "Far stanga", { descriere: "doar negru" })[0].potriviri[0].decizie === "revizuire");
cer("o condiție („fără”) → revizuire", cauta(G5, "Bara fata fara senzori")[0].potriviri[0].decizie === "revizuire");
const T = "Volkswagen Tiguan 2011";
cer("codul identic se recunoaște", cauta(T, "Modul parcare 5n0919475b")[0].potriviri[0]?.motive.some((m) => m.ok && /5N0919475B/.test(m.t)), cauta(T, "Modul parcare 5n0919475b"));
cer("alt cod → revizuire", cauta(T, "Modul parcare 5N0 919 475 F")[0].potriviri[0]?.decizie === "revizuire");
cer("text fără piesă → nimic, dar un rând", JSON.stringify(nume(cauta(G5, "dezmembrez urgent"))) === "[[]]", nume(cauta(G5, "dezmembrez urgent")));
cer("text gol", cauta(G5, null).length === 1 && cauta(G5, "").length === 1);
cer("anii nu sunt cod", coduri("golf 2008 2009 2010").length === 0, coduri("golf 2008 2009 2010"));
cer("codul cu spații", coduri("far 4M0 941 773 C").includes("4m0941773c"), coduri("far 4M0 941 773 C"));
cer("„1,4” nu desparte", desparte("Clapeta acceleratie 1,4").length === 1, desparte("Clapeta acceleratie 1,4"));
cer("cel mult 20 de piese", desparte(Array(60).fill(0).map((_, i) => `far model${i}`).join(", ")).length === 20);
console.log(`${rele ? "VERIFICARE PICATĂ" : "REZULTAT OK"}: ${bune} verificări bune, ${rele} picate.`);
process.exit(rele ? 1 : 0);
