// Ce primim de la extensie (cererile de pe pieseauto.ro), verificat și tăiat înainte de bază.
// Extensia e un program de pe calculatorul firmei, dar textele sunt scrise de cumpărători: nu intră nimic
// neverificat. Funcții PURE — testate în scripts/verifica-extensie.mjs.

const ADRESA = /^https:\/\/www\.pieseauto\.ro\/cereri-piese-auto\/[a-z0-9%._-]+\/[a-z0-9%._-]*-(\d{5,12})\.html$/i;
export const MAX_CERERI_LOT = 200;

/** Text curat sau `null`: fără caractere de control, spații strânse, cel mult `max` caractere. */
export function textCurat(v, max) {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}
const intreg = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);

/** Un rând din listă → coloanele din `pa_cereri`, sau `null` dacă nu e o cerere validă. */
export function cerereDinLista(x) {
  const id = intreg(x?.id, 1, 999_999_999_999), url = textCurat(x?.url, 600);
  if (!id || !url || Number(url.match(ADRESA)?.[1]) !== id) return null;
  return { id, url, grup_id: textCurat(x.grup_id, 64), titlu: textCurat(x.titlu, 300), masina_text: textCurat(x.masina_text, 200),
    an: intreg(x.an, 1950, 2049), nr_oferte: intreg(x.nr_oferte, 0, 100_000) ?? 0 };
}

/** Pagina cererii → ce se completează peste rândul din listă. */
export function detaliiCerere(x) {
  if (!x || typeof x !== "object") return null;
  const titlu = textCurat(x.titlu, 2000);
  if (!titlu) return null;
  const vin = textCurat(x.vin, 20)?.toUpperCase() ?? null;
  return { titlu, masina_text: textCurat(x.masina_text, 300), marca: textCurat(x.marca, 80), model: textCurat(x.model, 120),
    an: intreg(x.an, 1950, 2049), motorizare: textCurat(x.motorizare, 200), caroserie: textCurat(x.caroserie, 200),
    vin: vin && /^[A-Z0-9]{5,20}$/.test(vin) ? vin : null, descriere: textCurat(x.descriere, 2000), tip_dorit: textCurat(x.tip_dorit, 120),
    oras: textCurat(x.oras, 120), judet: textCurat(x.judet, 80), categorie_pieseauto: textCurat(x.categorie_pieseauto, 200),
    nr_oferte: intreg(x.nr_oferte, 0, 100_000) ?? 0, raw_json: { activa: x.activa === true } };
}
