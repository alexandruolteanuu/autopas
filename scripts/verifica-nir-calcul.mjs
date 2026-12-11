// ============================================================
// VERIFICĂRILE CALCULELOR NIR (lib/nir-calcul.mjs) — fără bază de date, fără rețea.
// Folosire: node scripts/verifica-nir-calcul.mjs   → iese cu cod 1 la prima verificare picată.
// ============================================================
import { citesteZecimal, valoareBani, totalBani, baniInText, diferentaCantitate, repartizeaza }
  from "../lib/nir-calcul.mjs";

let n = 0;
function egal(primit, asteptat, ce) {
  const a = JSON.stringify(primit), b = JSON.stringify(asteptat);
  if (a !== b) { console.error(`PICAT: ${ce}\n  primit:  ${a}\n  așteptat: ${b}`); process.exit(1); }
  n++;
}

// 1. Citirea numerelor scrise de om
egal(String(citesteZecimal("10,5", 4)), "105000", "virgula zecimală");
egal(citesteZecimal("", 2), null, "gol → null");
egal(Number.isNaN(citesteZecimal("doi", 2)), true, "text → NaN");
egal(Number.isNaN(citesteZecimal("1.2345", 3)), true, "prea multe zecimale → NaN");
egal(Number.isNaN(citesteZecimal("-1", 2)), true, "negativ → NaN (cantitățile și prețurile nu sunt negative)");

// 2. Valoarea în bani, rotunjită ca în bază (round(cant × preț, 2))
egal(valoareBani("2", "10,555"), 2111, "2 × 10,555 = 21,11");
egal(valoareBani("3", "0.1"), 30, "3 × 0,1 = 0,30 (fără eroarea float)");
egal(valoareBani("1", "0.005"), 1, "jumătatea de ban se rotunjește în sus");
egal(valoareBani("1", "0.0049"), 0, "sub jumătate se rotunjește în jos");
egal(valoareBani("1,5", "3700"), 555000, "1,5 × 3700 = 5550,00");
egal(valoareBani("", "10"), null, "fără cantitate → null");
egal(totalBani([{ cant_receptionata: "2", pret: "10,555" }, { cant_receptionata: "1", pret: "100" }, { cant_receptionata: "", pret: "5" }]),
  12111, "totalul ignoră liniile incomplete");
egal(baniInText(12111), "121.11", "bani → text");
egal(baniInText(5), "0.05", "bani → text, sub un leu");

// 3. Diferențele de cantitate (constatarea)
egal(diferentaCantitate("2", "2"), "0", "fără diferență");
egal(diferentaCantitate("3", "2"), "+1", "lipsă la recepție");
egal(diferentaCantitate("1", "1,5"), "-0,5", "plus la recepție");
egal(diferentaCantitate("", "1"), null, "fără cantitatea din document → nimic");

// 4. Repartizarea prețului mașinii: suma exactă
{
  const linii = [{ cant_receptionata: "1", pret: "" }, { cant_receptionata: "1", pret: "" }, { cant_receptionata: "1", pret: "" }];
  const r = repartizeaza(linii, 370000, "cantitati");
  egal(r.ok && r.preturi, ["1233.34", "1233.33", "1233.33"], "3700 lei pe 3 bucăți → banul rămas merge pe prima linie");
  egal(r.totalNou, 370000, "suma = exact prețul mașinii");
}
{
  const linii = [{ cant_receptionata: "2", pret: "" }, { cant_receptionata: "1", pret: "" }];
  const r = repartizeaza(linii, 300000, "cantitati");
  egal(r.ok && r.preturi, ["1000", "1000"], "pe cantități: o linie cu 2 buc. ia dublu");
  egal(r.totalNou, 300000, "suma = 3000 lei");
}
{
  const linii = [{ cant_receptionata: "1", pret: "300" }, { cant_receptionata: "1", pret: "100" }];
  const r = repartizeaza(linii, 200000, "valori");
  egal(r.ok && r.preturi, ["1500", "500"], "după valori: proporțiile 3:1 se păstrează");
}
{
  // cantitate 3 și un preț care nu se împarte exact: diferența de bani e raportată, nu ascunsă
  const r = repartizeaza([{ cant_receptionata: "3", pret: "" }], 100000, "cantitati");
  egal(r.ok && r.preturi, ["333.3333"], "1000 lei pe 3 buc. → 333,3333 / buc.");
  egal(r.totalNou, 100000, "3 × 333,3333 = 999,9999 → rotunjit 1000,00");
}
egal(repartizeaza([{ cant_receptionata: "", pret: "" }], 1000, "cantitati").ok, false, "fără cantitate → refuz");
egal(repartizeaza([{ cant_receptionata: "1", pret: "" }], 1000, "valori").ok, false, "după valori fără valori → refuz");
egal(repartizeaza([], 1000, "cantitati").ok, false, "fără linii → refuz");

console.log(`REZULTAT OK: toate cele ${n} verificări ale calculelor NIR au trecut.`);
