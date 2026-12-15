// FIȘIER EXCEL (.xlsx) FĂRĂ LIBRĂRIE — pentru exportul decontărilor FAN către contabilă.
// Un .xlsx e o arhivă ZIP cu câteva fișiere XML. Arhiva se face aici „fără compresie”
// (metoda 0, ca un dosar pus într-un plic): Excel, LibreOffice și Google Sheets o deschid
// la fel, iar codul rămâne scurt și verificabil. O foaie pe decont.
export type Foaie = { nume: string; randuri: (string | number | null)[][] };

const enc = new TextEncoder();
const xml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  // caracterele de control nu sunt permise în XML
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

/** Litera coloanei: 0 → A, 25 → Z, 26 → AA. */
const coloana = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : coloana(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

function foaieXml(f: Foaie) {
  const randuri = f.randuri.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    if (v === null || v === "") return "";
    const ref = `${coloana(ci)}${ri + 1}`;
    return typeof v === "number" && Number.isFinite(v)
      ? `<c r="${ref}"><v>${v}</v></c>`
      : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
  }).join("")}</row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${randuri}</sheetData></worksheet>`;
}

/** Numele foii: max. 31 de caractere, fără : \ / ? * [ ], unic. */
function numeFoi(foi: Foaie[]) {
  const folosite = new Set<string>();
  return foi.map((f) => {
    const baza = (f.nume.replace(/[:\\/?*[\]]/g, "-").trim() || "Foaie").slice(0, 28);
    let n = baza, i = 2;
    while (folosite.has(n.toLowerCase())) n = `${baza.slice(0, 26)} ${i++}`;
    folosite.add(n.toLowerCase());
    return n;
  });
}

// CRC-32 (cerut de formatul ZIP pentru fiecare fișier).
const TABEL = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABEL[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(fisiere: { nume: string; date: Uint8Array }[]): Uint8Array {
  const parti: Uint8Array[] = [], central: Uint8Array[] = [];
  let pozitie = 0;
  for (const f of fisiere) {
    const nume = enc.encode(f.nume), crc = crc32(f.date), n = f.date.length;
    const local = new Uint8Array(30 + nume.length), v = new DataView(local.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
    v.setUint32(14, crc, true); v.setUint32(18, n, true); v.setUint32(22, n, true); v.setUint16(26, nume.length, true);
    local.set(nume, 30);
    const c = new Uint8Array(46 + nume.length), w = new DataView(c.buffer);
    w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true);
    w.setUint32(16, crc, true); w.setUint32(20, n, true); w.setUint32(24, n, true); w.setUint16(28, nume.length, true);
    w.setUint32(42, pozitie, true); c.set(nume, 46);
    parti.push(local, f.date); central.push(c);
    pozitie += local.length + n;
  }
  const marime = central.reduce((a, c) => a + c.length, 0);
  const sfarsit = new Uint8Array(22), e = new DataView(sfarsit.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, fisiere.length, true); e.setUint16(10, fisiere.length, true);
  e.setUint32(12, marime, true); e.setUint32(16, pozitie, true);
  const tot = [...parti, ...central, sfarsit];
  const out = new Uint8Array(tot.reduce((a, p) => a + p.length, 0));
  let o = 0; for (const p of tot) { out.set(p, o); o += p.length; }
  return out;
}

export function xlsx(foi: Foaie[]): Uint8Array {
  const nume = numeFoi(foi);
  const f = (n: string, t: string) => ({ nume: n, date: enc.encode(t) });
  return zip([
    f("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${foi.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    f("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    f("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nume.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    f("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${foi.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
    ...foi.map((fo, i) => f(`xl/worksheets/sheet${i + 1}.xml`, foaieXml(fo))),
  ]);
}
