// ============================================================
// CODUL POȘTAL după adresă — motorul (fără rețea, fără bază). Primește străzile unei
// localități, cum le dă FAN (`GET /reports/streets`), și textul adresei; întoarce codul.
// Îl folosesc lib/fancourier.ts (`codPostal`) și testul scripts/verifica-cod-postal.mjs.
//
// DATELE FAN (citite pe API la 18 decembrie 2026):
//   · fiecare stradă are intervale { fromNo, toNo, parityNo, zipCode };
//     parityNo: "1" = numere impare, "0" = pare, "2" = toate; toNo "T" = până la capăt,
//     toNo null = doar numărul din fromNo;
//   · numele persoanelor sunt inversate („Eminescu Mihai"), deci ordinea cuvintelor nu contează;
//   · satele au un singur cod pentru toată localitatea;
//   · „PayPoint" / „Locker" sunt puncte de ridicare, nu străzi.
//
// REGULA: se completează doar un cod SIGUR. Dacă ies mai multe coduri, se întorc ca
// variante și alege omul; dacă strada nu se recunoaște, câmpul rămâne gol (e opțional).
// ============================================================

/** Formele scrise de oameni -> tipul de stradă din nomenclator. */
const TIPURI = {
  str: "strada", strada: "strada", strazii: "strada",
  bd: "bulevard", bdul: "bulevard", blvd: "bulevard", bulevard: "bulevard", bulevardul: "bulevard",
  cal: "cale", cale: "cale", calea: "cale", al: "alee", alee: "alee", aleea: "alee",
  sos: "sosea", sosea: "sosea", soseaua: "sosea", pta: "piata", piata: "piata", piateta: "piateta",
  splai: "splai", splaiul: "splai", intr: "intrare", intrare: "intrare", intrarea: "intrare",
  drum: "drum", drumul: "drum", pasaj: "pasaj", pasajul: "pasaj", prel: "prelungire", prelungire: "prelungire", prelungirea: "prelungire",
};
const MARCAJ_NR = new Set(["nr", "numar", "numarul", "no"]);
const MARCAJ_BLOC = new Set(["bl", "bloc", "blocul", "sc", "scara", "ap", "apartament", "apartamentul", "et", "etaj", "etajul", "sector", "sectorul", "km"]);

/** Cuvintele unui text, fără diacritice; virgula, rândul nou și „;" devin „|" (despărțitor). */
function cuvinte(text) {
  return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/\bb-dul\b/g, "bdul").replace(/\bp-ta\b/g, "pta")
    .replace(/[,;\n]+/g, " | ").match(/[a-z0-9]+|\|/g) ?? [];
}
const faraParanteze = (t) => String(t ?? "").replace(/\([^)]*\)/g, " ");
const cheie = (c) => [...c].sort().join(" ");

/** Lista FAN, redusă la ce trebuie (încape în memoria cache): [nume, tip, [[de la, până la, paritate, cod]]]. */
export function compacteaza(raspuns) {
  const out = [];
  for (const s of raspuns ?? []) {
    const tip = cuvinte(s.type)[0] ?? "", nume = String(s.street ?? "").trim();
    if (tip === "paypoint" || tip === "locker" || nume.startsWith("_")) continue;
    const vazute = new Map();
    for (const d of s.details ?? [])
      if (/^\d{6}$/.test(d.zipCode ?? "")) {
        const i = [String(d.fromNo ?? ""), String(d.toNo ?? ""), String(d.parityNo ?? "2"), d.zipCode];
        vazute.set(i.join("|"), i);
      }
    if (vazute.size) out.push([nume, TIPURI[tip] ?? tip, [...vazute.values()]]);
  }
  return out;
}

const unice = (intervale) => [...new Set(intervale.map((i) => i[3]))];

/** Codurile de pe intervalele care conțin numărul; câștigă intervalul cel mai îngust. */
function dupaNumar(intervale, numar) {
  let minim = Infinity, alese = [];
  for (const i of intervale) {
    const de = parseInt(i[0], 10) || 0;
    const pana = i[1] === "T" ? Infinity : i[1] === "" ? de : parseInt(i[1], 10) || 0;
    if (numar < de || numar > pana) continue;
    if (i[2] !== "2" && numar % 2 !== Number(i[2])) continue;
    const lat = pana - de;
    if (lat < minim) { minim = lat; alese = [i]; } else if (lat === minim) alese.push(i);
  }
  return unice(alese);
}

/**
 * @param {Array} strazi  lista din `compacteaza`
 * @param {string} adresa „Strada Banatului, nr. 5, bl. A3"
 * @returns {{ cod: string | null, variante: string[] }}
 */
export function gasesteCod(strazi, adresa) {
  const raspuns = (coduri) => coduri.length === 1 ? { cod: coduri[0], variante: [] } : { cod: null, variante: coduri.slice(0, 8) };

  // 1. Toată localitatea are un singur cod (satele, orașele mici): strada nu contează.
  const toate = unice(strazi.flatMap((s) => s[2]));
  if (toate.length <= 1) return raspuns(toate);

  // 2. Strada: numele ei trebuie să stea la ÎNCEPUTUL unei părți din adresă (după virgulă sau
  //    după „str."), urmat de număr, virgulă sau „bl." — altfel „Mare" s-ar potrivi în
  //    „Stefan cel Mare". Câștigă numele cel mai lung.
  const a = cuvinte(adresa);
  const dupaNume = new Map();
  for (const s of strazi) {
    const c = cuvinte(faraParanteze(s[0]));
    if (!c.length) continue;
    const k = cheie(c);
    if (!dupaNume.has(k)) dupaNume.set(k, { n: c.length, strazi: [] });
    dupaNume.get(k).strazi.push(s);
  }
  let gasit = null;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "|" || !(i === 0 || a[i - 1] === "|" || TIPURI[a[i - 1]])) continue;
    for (let n = Math.min(8, a.length - i); n >= 1; n--) {
      if (gasit && n <= gasit.n) break;
      const urm = a[i + n];
      if (!(urm === undefined || urm === "|" || /^\d/.test(urm) || MARCAJ_NR.has(urm) || MARCAJ_BLOC.has(urm))) continue;
      const g = dupaNume.get(cheie(a.slice(i, i + n)));
      if (g) { gasit = { n, strazi: g.strazi, tip: i > 0 ? TIPURI[a[i - 1]] : undefined, dupa: i + n }; break; }
    }
  }
  if (!gasit) return { cod: null, variante: [] };
  // „Bulevardul Unirii" ≠ „Splaiul Unirii": tipul scris alege între străzile cu același nume.
  const cuTip = gasit.strazi.filter((s) => s[1] === gasit.tip);
  const intervale = (cuTip.length ? cuTip : gasit.strazi).flatMap((s) => s[2]);

  // 3. Numărul: primul de după numele străzii, înainte de bloc / scară / apartament.
  let numar = null;
  for (const c of a.slice(gasit.dupa)) {
    if (MARCAJ_BLOC.has(c)) break;
    if (/^\d/.test(c)) { numar = parseInt(c, 10); break; }
  }
  if (numar !== null) {
    const coduri = dupaNumar(intervale, numar);
    if (coduri.length) return raspuns(coduri);
  }
  return raspuns(unice(intervale));
}
