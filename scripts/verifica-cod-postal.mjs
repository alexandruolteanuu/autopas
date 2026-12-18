// CODUL POȘTAL (lib/cod-postal.mjs) — test fără rețea și fără bază, pe bucăți din
// răspunsurile reale FAN (Piatra-Neamț, Roman, Bistrița, București — 18 decembrie 2026).
//   node scripts/verifica-cod-postal.mjs      (iese cu cod 1 la prima nepotrivire)
import { compacteaza, gasesteCod } from "../lib/cod-postal.mjs";

const str = (street, type, ...d) => ({ street, type, details: d.map(([fromNo, toNo, parityNo, zipCode]) => ({ fromNo, toNo, parityNo, zipCode })) });
const PIATRA = compacteaza([
  str("", "", ["1", "T", "1", ""]),
  str("1 Decembrie 1918", "Strada", ["1", "9", "1", "610225"], ["11", "37", "1", "610231"], ["2", "42", "0", "610219"], ["48", null, "0", "610290"], ["46", "56", "0", "610237"]),
  str("Eminescu Mihai", "Strada", ["1", "3", "1", "610017"], ["10", "T", "0", "610029"], ["8", null, "0", "610007"], ["17", "T", "1", "610028"]),
  str("Stefan cel Mare", "Piata", ["1", "T", "1", "610109"], ["2", "8", "0", "610022"]),
  str("Stefan cel Mare", "Strada", ["1", "T", "2", "610101"]),
  str("STR. 1 DECEMBRIE 1918 NR 41", "PayPoint", ["1", "T", "2", "610212"]),
]);
const SAT = compacteaza([str("", "", ["1", "T", "2", "617508"]), str("Baladei", "Strada", ["1", "T", "2", "617508"])]);
const BUC = compacteaza([
  str("Unirii (Bulevard)", "Bulevard", ["1", "T", "2", "040101"]), str("Unirii", "Splai", ["1", "T", "2", "040035"]),
  str("Drumul Taberei", "Strada", ["1", "T", "2", "061001"]),
]);

const CAZURI = [
  [SAT, "nr. 181", "617508"], [SAT, "", "617508"],
  [PIATRA, "Strada 1 Decembrie 1918, nr. 5", "610225"],
  [PIATRA, "str. 1 Decembrie 1918 nr.12, bl. A3, ap. 5", "610219"],
  [PIATRA, "1 Decembrie 1918 48", "610290"],
  [PIATRA, "Str. Mihai Eminescu nr 8", "610007"], [PIATRA, "Mihai Eminescu 12A", "610029"],
  [PIATRA, "Piața Ștefan cel Mare, 3", "610109"], [PIATRA, "Strada Ștefan cel Mare, 3", "610101"],
  [PIATRA, "Str. Mare nr. 5", null], [PIATRA, "Strada Inventată 5", null], [PIATRA, "", null],
  // Fără număr și fără tip: mai multe coduri -> nimic automat, doar variante.
  [PIATRA, "Mihai Eminescu", null, 4], [PIATRA, "Mihai Eminescu, bl. 8, ap. 3", null, 4], [PIATRA, "Stefan cel Mare 3", null, 2],
  [BUC, "B-dul Unirii nr. 4", "040101"], [BUC, "Splaiul Unirii 4", "040035"], [BUC, "Drumul Taberei 10, bl. C2", "061001"],
];
let picate = 0;
for (const [lista, adresa, cod, nrVariante = 0] of CAZURI) {
  const r = gasesteCod(lista, adresa);
  const bine = r.cod === cod && r.variante.length === nrVariante;
  if (!bine) picate++;
  console.log(`${bine ? "ok   " : "PICAT"} „${adresa}” → ${r.cod ?? "—"}${r.variante.length ? ` (variante: ${r.variante.join(", ")})` : ""}`);
}
if (picate) { console.error(`PICAT: ${picate} din ${CAZURI.length}`); process.exit(1); }
console.log(`REZULTAT OK: ${CAZURI.length} adrese.`);
