// PARSAREA MESAJULUI CLIENTULUI (Expediere rapidă) — reguli simple, fără AI,
// fără serviciu extern. Primește textul lipit din OLX / WhatsApp / SMS și scoate
// ce poate: nume, telefon, adresă, localitate, județ. Ce nu găsește rămâne gol;
// operatorul corectează în câmpuri (care rămân editabile).
//
// Formele întâlnite:
//   · pe rânduri:  „Popescu Ion\n0722 123 456\nStr. Mare nr. 5\nRoman, jud. Neamț”
//   · pe un rând:  „Popescu Ion, 0722123456, Str. Mare 5, Roman, Neamț”
//   · cu etichete: „Nume: … / Tel: … / Adresa: … / Localitatea: … / Județul: …”

/** Județele, în forma din nomenclatorul FAN (fără diacritice), ca `fan_judete`. */
export const JUDETE = [
  "Alba", "Arad", "Arges", "Bacau", "Bihor", "Bistrita-Nasaud", "Botosani", "Braila", "Brasov", "Bucuresti",
  "Buzau", "Calarasi", "Caras-Severin", "Cluj", "Constanta", "Covasna", "Dambovita", "Dolj", "Galati", "Giurgiu",
  "Gorj", "Harghita", "Hunedoara", "Ialomita", "Iasi", "Ilfov", "Maramures", "Mehedinti", "Mures", "Neamt",
  "Olt", "Prahova", "Salaj", "Satu Mare", "Sibiu", "Suceava", "Teleorman", "Timis", "Tulcea", "Valcea",
  "Vaslui", "Vrancea",
];

export type DateMesaj = { nume: string; telefon: string; adresa: string; localitate: string; judet: string };

/** Fără diacritice, litere mici, cratima = spațiu. */
const k = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[-\s]+/g, " ").trim();
const judetDupaNume = (t: string) => {
  const c = k(t).replace(/^(municipiul|mun\.?)\s+/, "");
  if (c === "b" || /^sector(ul)?\s*\d$/.test(c) || c === "buc") return "Bucuresti";
  return JUDETE.find((j) => k(j) === c) ?? null;
};

// Telefonul: mobil (07…) sau fix (02… / 03…), cu sau fără +40 / 0040, cu spații, puncte, cratime.
const RE_TEL = /(?:(?:\+|00)\s?40[\s.\-]?|\b0)\s?([237]\d{2})[\s.\-]?(\d{3})[\s.\-]?(\d{3})\b/;
// Cuvintele care fac dintr-un segment o adresă.
const RE_ADRESA = /\b(str|strada|nr|numar(ul)?|bl|bloc(ul)?|sc|scara|ap|apartament(ul)?|et|etaj(ul)?|calea|bd|bdul|b-dul|bulevard(ul)?|aleea|al|sos|soseaua|piata|intrarea|drumul|dn|dj|cartier(ul)?|cart)\b\.?/i;
const RE_LOC = /^(loc|localitatea|localitate|oras(ul)?|municipiul|mun|comuna|com|sat(ul)?)\b\.?\s*[:\-]?\s*/i;
const RE_JUD = /\b(jud|judet(ul)?|jude[tț](ul)?)\b\.?\s*[:\-]?\s*([a-zăâîșşțţ][a-zăâîșşțţ\s\-]*)/i;

/** Eticheta de la începutul unui rând („Nume:”, „Tel.”, „Adresa -”), dacă e. */
function eticheta(rand: string): { cheie: keyof DateMesaj; rest: string } | null {
  const m = rand.match(/^\s*(nume(\s+si\s+prenume)?|numele|destinatar|tel(efon)?|telefonul|nr\.?\s*tel(efon)?|adresa|adresă|strada|localitate(a)?|oras(ul)?|ora[sș](ul)?|jude[tț](ul)?|judet(ul)?)\s*[:\-]\s*(.*)$/i);
  if (!m) return null;
  const e = k(m[1]);
  const rest = m[m.length - 1].trim();
  if (e.startsWith("num") || e === "destinatar") return { cheie: "nume", rest };
  if (e.includes("tel")) return { cheie: "telefon", rest };
  if (e.startsWith("adres") || e === "strada") return { cheie: "adresa", rest };
  if (e.startsWith("local") || e.startsWith("oras")) return { cheie: "localitate", rest };
  return { cheie: "judet", rest };
}

const curata = (t: string) => t.replace(/\s+/g, " ").replace(/^[\s,;.\-]+|[\s,;\-]+$/g, "").trim();
/** Un nume de om: 2–4 cuvinte, doar litere (și cratimă / punct). */
const pareNume = (t: string) => {
  const c = curata(t);
  return /^[A-Za-zĂÂÎȘŞȚŢăâîșşțţ.\-]+(\s+[A-Za-zĂÂÎȘŞȚŢăâîșşțţ.\-]+){1,3}$/.test(c) && !RE_ADRESA.test(c) && !judetDupaNume(c);
};

export function parseazaMesaj(text: string): Partial<DateMesaj> {
  const out: Partial<DateMesaj> = {};
  if (!text.trim()) return out;

  // 1. Telefonul, de oriunde din text.
  const t = text.match(RE_TEL);
  if (t) out.telefon = `0${t[1]}${t[2]}${t[3]}`;
  // Telefonul desparte și el câmpurile: „Andrei Pop 0733444555 Str. …” = nume | adresă.
  const faraTel = t ? text.replace(t[0], "\n") : text;

  // 2. Segmentele: rânduri; un rând lung cu virgule se mai taie după virgule.
  let segmente: string[] = [];
  for (const rand of faraTel.split(/\r?\n/)) {
    const e = eticheta(rand);
    if (e) {
      if (e.cheie === "telefon") continue;
      if (e.cheie === "judet") { const j = judetDupaNume(e.rest); if (j) out.judet = j; continue; }
      if (e.rest) out[e.cheie] = curata(e.rest);
      continue;
    }
    segmente.push(...rand.split(/[,;]/));
  }
  segmente = segmente.map(curata).filter((s) => s && !/^(buna|bună|salut|multumesc|mulțumesc|va rog|vă rog|ok)\b/i.test(s));

  // 3. Județul: „jud. Neamț” sau un segment care e chiar numele unui județ (ultimul câștigă).
  const ramase: string[] = [];
  for (const s of segmente) {
    const m = s.match(RE_JUD);
    if (m) {
      const j = judetDupaNume(m[m.length - 1]);
      if (j) {
        out.judet = out.judet ?? j;
        const inainte = curata(s.slice(0, m.index));
        if (inainte) ramase.push(inainte);
        continue;
      }
    }
    ramase.push(s);
  }
  let segmentJudet: string | null = null;
  if (!out.judet) {
    for (let i = ramase.length - 1; i >= 0; i--) {
      const j = judetDupaNume(ramase[i]);
      if (j) {
        out.judet = j;
        // Segmentul se scoate, dar se ține minte: la Iași / București județul e și localitatea.
        segmentJudet = ramase.splice(i, 1)[0];
        break;
      }
    }
  }

  // 4. Adresa, localitatea, numele.
  const adrese: string[] = [];
  const libere: string[] = [];
  for (const s of ramase) {
    if (RE_LOC.test(s)) {
      // „sat X” are prioritate față de „com. Y”: la FAN localitatea e satul.
      const v = curata(s.replace(RE_LOC, ""));
      if (/^sat/i.test(s) || !out.localitate) out.localitate = v;
    } else if (RE_ADRESA.test(s) || /\d/.test(s)) adrese.push(s);
    else libere.push(s);
  }
  if (!out.adresa && adrese.length) out.adresa = adrese.join(", ");
  if (!out.nume) {
    const i = libere.findIndex(pareNume);
    if (i >= 0) out.nume = libere.splice(i, 1)[0];
  }
  if (!out.localitate) {
    // Ce a rămas, cel mai aproape de județ (de obicei înaintea lui, la final).
    const cand = libere.filter((s) => s.split(" ").length <= 4);
    if (cand.length) out.localitate = cand[cand.length - 1];
  }
  // „sat Bistrița nr. 181” scris în adresă.
  if (!out.localitate && out.adresa) {
    const m = out.adresa.match(/\bsat(?:ul)?\.?\s+([^\s,]+(?:\s+[A-ZĂÂÎȘŞȚŢ][^\s,]*)?)/);
    if (m && !RE_ADRESA.test(m[1])) out.localitate = curata(m[1]);
  }
  // București: „sector 3” sau numele orașului în adresă.
  if (!out.judet && /\b(bucuresti|bucurești|sector(ul)?\s*[1-6])\b/i.test(text)) out.judet = "Bucuresti";
  if (out.judet === "Bucuresti") out.localitate = "Bucuresti";
  if (!out.localitate && segmentJudet) out.localitate = curata(segmentJudet);
  return out;
}
