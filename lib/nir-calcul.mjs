// ============================================================
// CALCULELE NIR-ULUI — funcții pure, fără bază de date și fără rețea.
// Folosite de pagina NIR (afișarea pe loc) și de scripts/verifica-nir-calcul.mjs.
//
// BANII: niciun calcul cu numere zecimale „float” (0,1 + 0,2 ≠ 0,3 în JavaScript).
// Cantitatea (3 zecimale) și prețul (4 zecimale) se transformă în numere ÎNTREGI (BigInt),
// iar valoarea iese în BANI întregi (1 leu = 100 bani), rotunjită ca în baza de date
// (`round(cantitate × preț, 2)`: jumătatea se rotunjește în sus). Baza recalculează oricum
// valoarea la salvare — aici e doar ca adminul să vadă cifrele corecte înainte.
// ============================================================

const SCALA_CANT = 1000n;    // 3 zecimale
const SCALA_PRET = 10000n;   // 4 zecimale

/**
 * Citește un număr scris de om („10,5”, „ 3 ”, „1.25”) ca întreg scalat cu `zecimale` cifre.
 * Gol → null. Text care nu e număr sau are prea multe zecimale → NaN (eroare de afișat).
 * @param {string|number|null|undefined} text
 * @param {number} zecimale
 * @returns {bigint|null|typeof NaN}
 */
export function citesteZecimal(text, zecimale) {
  const s = String(text ?? "").trim().replace(",", ".");
  if (s === "") return null;
  const m = /^(\d{1,10})(?:\.(\d+))?$/.exec(s);
  if (!m) return NaN;
  const frac = m[2] ?? "";
  if (frac.length > zecimale) return NaN;
  return BigInt(m[1] + frac.padEnd(zecimale, "0"));
}

/** Cantitatea ca întreg în miimi; null dacă e goală; NaN dacă e greșită. */
export const cantitate = (t) => citesteZecimal(t, 3);
/** Prețul ca întreg în zecimi de miime de leu; null dacă e gol; NaN dacă e greșit. */
export const pret = (t) => citesteZecimal(t, 4);

/**
 * Valoarea liniei, în BANI: round(cantitate × preț, 2). null dacă lipsește sau e greșit ceva.
 * @returns {number|null}
 */
export function valoareBani(textCant, textPret) {
  const c = cantitate(textCant), p = pret(textPret);
  if (typeof c !== "bigint" || typeof p !== "bigint") return null;
  // c × p are 3 + 4 = 7 zecimale; banii au 2 → împărțim la 10^5, rotunjind jumătatea în sus.
  return Number((c * p + 50000n) / 100000n);
}

/** Totalul liniilor, în bani (liniile incomplete nu se adună). */
export function totalBani(linii) {
  return linii.reduce((s, l) => s + (valoareBani(l.cant_receptionata, l.pret) ?? 0), 0);
}

/** Bani → text pentru câmpurile de preț („1234.5” → „1234.50”). */
export function baniInText(bani) {
  const semn = bani < 0 ? "-" : "";
  const b = Math.abs(Math.round(bani));
  return `${semn}${Math.floor(b / 100)}.${String(b % 100).padStart(2, "0")}`;
}

/** Diferența cantitate document − cantitate recepționată (constatarea), ca text; null dacă nu se poate calcula. */
export function diferentaCantitate(textDoc, textRec) {
  const d = cantitate(textDoc), r = cantitate(textRec);
  if (typeof d !== "bigint" || typeof r !== "bigint") return null;
  const x = d - r;
  if (x === 0n) return "0";
  const semn = x < 0n ? "-" : "+";
  const a = x < 0n ? -x : x;
  const frac = String(a % SCALA_CANT).padStart(3, "0").replace(/0+$/, "");
  return `${semn}${a / SCALA_CANT}${frac ? "," + frac : ""}`;
}

/**
 * REPARTIZAREA PREȚULUI MAȘINII PE LINII (ajutor, nu regulă contabilă — regula o confirmă contabila).
 *
 * mod „cantitati”: fiecare bucată primește aceeași parte (o linie cu 2 buc. ia dublu față de una cu 1);
 * mod „valori”:    valorile deja scrise se scalează proporțional, ca suma lor să dea prețul mașinii
 *                  (adminul pune întâi valori estimative, apoi apasă butonul).
 *
 * Împărțirea se face în bani întregi, cu metoda „celor mai mari resturi”: suma părților e EXACT
 * prețul. Prețul unitar = valoarea liniei / cantitate, cu 4 zecimale; pe liniile cu cantitate > 1
 * rotunjirea poate lăsa câțiva bani diferență — `totalNou` o arată, iar pagina avertizează.
 *
 * @param {{cant_receptionata:string, pret:string}[]} linii
 * @param {number} pretBani prețul mașinii, în bani
 * @param {"cantitati"|"valori"} mod
 * @returns {{ ok: true, preturi: string[], totalNou: number } | { ok: false, eroare: string }}
 */
export function repartizeaza(linii, pretBani, mod) {
  if (!Number.isInteger(pretBani) || pretBani < 0) return { ok: false, eroare: "Prețul mașinii nu e valid." };
  if (linii.length === 0) return { ok: false, eroare: "Nu există linii pe care să se împartă prețul." };
  const cant = linii.map((l) => cantitate(l.cant_receptionata));
  if (cant.some((c) => typeof c !== "bigint" || c <= 0n)) {
    return { ok: false, eroare: "Completați întâi cantitatea recepționată pe toate liniile (mai mare decât 0)." };
  }
  let ponderi;
  if (mod === "cantitati") {
    ponderi = cant;
  } else {
    ponderi = linii.map((l) => BigInt(valoareBani(l.cant_receptionata, l.pret) ?? 0));
    if (ponderi.every((p) => p === 0n)) {
      return { ok: false, eroare: "Pentru împărțirea „după valori” scrieți întâi o valoare estimativă pe linii." };
    }
  }
  const suma = ponderi.reduce((a, b) => a + b, 0n);
  const tinta = BigInt(pretBani);
  // Partea întreagă + restul fiecărei linii; banii rămași merg la liniile cu cele mai mari resturi.
  const parti = ponderi.map((p) => (tinta * p) / suma);
  const resturi = ponderi.map((p, i) => ({ i, r: (tinta * p) % suma }));
  let ramas = tinta - parti.reduce((a, b) => a + b, 0n);
  resturi.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i));
  for (const { i } of resturi) { if (ramas <= 0n) break; parti[i] += 1n; ramas -= 1n; }

  // Prețul unitar (4 zecimale) = valoarea liniei / cantitate, rotunjit.
  const preturi = parti.map((bani, i) => {
    // bani / (cant/1000) lei-bani → în zecimi de miime de leu: bani × 100 × 1000 / cant
    const numarator = bani * 100n * SCALA_CANT;
    const p = (numarator * 2n + cant[i]) / (2n * cant[i]);   // rotunjire la cel mai apropiat
    const intreg = p / SCALA_PRET, frac = String(p % SCALA_PRET).padStart(4, "0").replace(/0+$/, "");
    return frac ? `${intreg}.${frac}` : String(intreg);
  });
  const totalNou = totalBani(linii.map((l, i) => ({ cant_receptionata: l.cant_receptionata, pret: preturi[i] })));
  return { ok: true, preturi, totalNou };
}

/** Etichetele stărilor NIR, pentru liste și pagini. */
export const ETICHETE_STARE_NIR = {
  draft: "Ciornă",
  validat: "Validat",
  trimis_saga: "Trimis în SAGA",
  eroare_saga: "Eroare SAGA",
  anulat: "Anulat",
};

/** Tipurile documentului însoțitor (aceleași valori ca în baza de date). */
export const TIPURI_DOCUMENT = [
  ["contract", "Contract de vânzare-cumpărare"],
  ["proces_verbal", "Proces-verbal de dezmembrare"],
  ["factura", "Factură"],
  ["aviz", "Aviz de însoțire"],
  ["altul", "Alt document"],
];
