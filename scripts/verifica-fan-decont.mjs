// ============================================================
// TESTUL DECONTĂRILOR FAN (etapa 3) — singurul test automat cerut. Fără rețea, fără bază.
//   1. parsarea fișierului de probă docs/fan-samples/decont_fan_2026-12-14.xls (local,
//      necomis: are datele clienților) → 25 de linii, total 4170.00, AWB-uri fără apostrof,
//      5 numere de comandă (AP-2026-02127, 02128, 02131, 02133, 02138), data viramentului
//      din numele fișierului;
//   2. potrivirea pe comenzi FICTIVE: după AWB, după „AP-…”, propunerile (nume în altă
//      ordine și fără diacritice, aceeași sumă la ±3 zile), răspunsul din API grupat pe zi.
// Folosire: node scripts/verifica-fan-decont.mjs [fisier]   — iese cu cod 1 la prima picare.
// ============================================================
import { readFileSync, existsSync } from "node:fs";
import { parseazaFisierDecont, identificaComanda, propuneComenzi, decontariDinApi, dataDinNumeFisier, numarComandaDin } from "../lib/fan-decont.mjs";

let n = 0;
const ok = (cond, ce) => { if (!cond) { console.error(`PICAT: ${ce}`); process.exit(1); } n++; console.log(`ok   ${ce}`); };

// ---------- 1. fișierul de probă ----------
const fisier = process.argv[2] ?? "docs/fan-samples/decont_fan_2026-12-14.xls";
if (!existsSync(fisier)) { console.error(`PICAT: lipsește ${fisier} (e local, nu e în git).`); process.exit(1); }
// Numele real al fișierului de pe e-mail (EmailCC + IBAN + 26121401); IBAN-ul de aici e fictiv.
const p = parseazaFisierDecont(readFileSync(fisier, "latin1"), "EmailCCRO00XXXX000000000000000026121401.xls");
ok(p.erori.length === 0, `fără rânduri necitite (${p.erori.join(" | ") || "—"})`);
ok(p.linii.length === 25 && p.nr_colete === 25, `25 de linii (are ${p.linii.length})`);
ok(p.total === 4170, `total 4170.00 (are ${p.total.toFixed(2)})`);
ok(p.linii.every((l) => /^\d{13}$/.test(l.awb)), "toate AWB-urile au 13 cifre, fără apostrof");
ok(p.linii[0].awb === "7000190322729" && p.linii[0].suma === 100 && p.linii[0].data_awb === "2026-12-07", "primul rând: AWB 7000190322729, 100 lei, 07.12.2026");
const nrComenzi = p.linii.map((l) => numarComandaDin(l.continut, l.centru_cost)).filter(Boolean).sort();
ok(JSON.stringify(nrComenzi) === JSON.stringify(["AP-2026-02127", "AP-2026-02128", "AP-2026-02131", "AP-2026-02133", "AP-2026-02138"]),
  `5 numere de comandă extrase (${nrComenzi.join(", ")})`);
ok(p.data_virament === "2026-12-14" && p.nr_virament === 1, "data viramentului din nume: 14.12.2026, nr. 01");
ok(dataDinNumeFisier("x.xls") === null, "un nume fără dată nu inventează o dată");

// ---------- 2. potrivirea, pe comenzi fictive ----------
const comenzi = [
  { id: 1, numar: "AP-2026-00001", awb: "7000000000001" },
  { id: 2, numar: "AP-2026-00002", awb: null },
];
ok(identificaComanda({ awb: "7000000000001", continut: "", centru_cost: "" }, comenzi).metoda === "awb", "(1) AWB identic → comanda 1");
const r2 = identificaComanda({ awb: "7000000000099", continut: "AP-2026-00002 piese auto", centru_cost: "" }, comenzi);
ok(r2.comanda_id === 2 && r2.metoda === "referinta", "(2) „AP-2026-00002 piese auto” în conținut → comanda 2");
ok(identificaComanda({ awb: "7000000000099", continut: "", centru_cost: "ap-2026-00002" }, comenzi).comanda_id === 2, "(2) numărul în centrul de cost, cu litere mici");
ok(identificaComanda({ awb: "7000000000098", continut: "", centru_cost: "" }, comenzi).comanda_id === null, "(3) nimic → neasociat");

const candidati = [
  { id: 10, numar: "AP-2026-00010", nume: "Ștefănescu Ion", firma: null, ramburs: 250, data: "2026-12-08" },
  { id: 11, numar: "AP-2026-00011", nume: "Maria Pop", firma: null, ramburs: 120, data: "2026-12-09" },
  { id: 12, numar: "AP-2026-00012", nume: "Vasile Ene", firma: null, ramburs: 120, data: "2026-11-20" },
  { id: 13, numar: "AP-2026-00013", nume: "Gheorghe Dan", firma: "Auto Adrian Service SRL", ramburs: 950, data: "2026-12-09" },
];
const pr1 = propuneComenzi({ awb: "1", suma: 250, destinatar: "ION STEFANESCU", data_awb: "2026-12-09" }, candidati);
ok(pr1[0]?.id === 10 && pr1[0].nume_asemanator && pr1[0].aceeasiSuma, "propunere: nume în altă ordine, fără diacritice, aceeași sumă → prima");
const pr2 = propuneComenzi({ awb: "2", suma: 120, destinatar: "Necunoscut", data_awb: "2026-12-10" }, candidati);
ok(pr2.length === 1 && pr2[0].id === 11, "propunere: aceeași sumă la ±3 zile da, la 20 de zile nu");
ok(propuneComenzi({ awb: "3", suma: 950, destinatar: "auto Adrian Service SRL", data_awb: "2026-12-09" }, candidati)[0]?.id === 13, "propunere: după firma de pe comandă");

const api = decontariDinApi([
  { info: { awbNumber: 7000000000001, awbDate: "07.12.2026", amountCollected: 100, content: "AP-2026-00001 piese auto", transferDate: "14.12.2026" }, recipient: { name: "A", address: { locality: "Roman" } } },
  { info: { awbNumber: "7000000000002", awbDate: "08.12.2026", amountCollected: "50.5", content: null, transferDate: "14.12.2026" }, recipient: { name: "B" } },
  { info: { awbNumber: 7000000000003, awbDate: "08.12.2026", amountCollected: 20, transferDate: "15.12.2026" }, recipient: {} },
]);
ok(api.length === 2 && api[0].data_virament === "2026-12-14" && api[0].nr_colete === 2 && api[0].total === 150.5, "API: grupat pe data viramentului (2 deconturi, 150,50 lei pe 14.12)");

console.log(`REZULTAT OK: toate cele ${n} verificări au trecut.`);
