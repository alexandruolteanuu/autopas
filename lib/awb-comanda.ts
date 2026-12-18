// AWB PENTRU O COMANDĂ — singurul loc care generează AWB-ul unei comenzi și îl
// scrie în ea. Îl folosesc butonul din detaliul comenzii (`app/api/awb`) și
// Comanda rapidă (`app/api/expediere-rapida`), ca regulile să stea într-un loc.
//
// REFERINȚA (cerut de proprietar, 15 decembrie 2026): numărul comenzii pleacă și
// în `costCenter`, și în `content` („AP-2026-02150 piese auto”). Raportul de
// viramente FAN (`/reports/bank-transfers`) întoarce `content`, nu `costCenter`
// — așa se leagă suma din bancă de comandă și de factură (etapa 3).
// Limitele din documentația FAN (EN_FANCourier_API_130825): content 255, costCenter 40.
import type { SupabaseClient } from "@supabase/supabase-js";
import { genereazaAwb, areDimensiuni, EroareFan } from "./fancourier";

export type ColetCerut = {
  colete: number; greutate: number;
  lungime: number | null; latime: number | null; inaltime: number | null;
  ramburs: number; observatii: string;
};
export type AdresaCeruta = { telefon?: string; judet?: string; localitate?: string; strada?: string; cod_postal?: string };

export type RezultatAwb =
  | { ok: true; awb: string; tarif: number; tva: number; tracking: string }
  | { ok: false; eroare: string; awb?: string };

/** Textul din rubrica „Conținut” a AWB-ului. */
export const continutAwb = (numar: string) => `${numar} piese auto`;

/** Un număr din formular: virgula românească acceptată, gol = NaN. */
export const nr = (v: unknown) => Number(String(v ?? "").replace(",", ".").trim() || NaN);
/** O dimensiune: centimetri întregi, sau `null` dacă e goală (opțională). */
export const dim = (v: unknown) => { const n = Math.round(nr(v)); return n >= 1 ? n : null; };
/** Unele dimensiuni scrise, altele nu — probabil o greșeală, nu o alegere. */
export const dimensiuniPartiale = (c: { lungime: number | null; latime: number | null; inaltime: number | null }) => {
  const n = [c.lungime, c.latime, c.inaltime].filter((x) => x !== null).length;
  return n > 0 && n < 3;
};

/** Coletul trimis din browser, citit și verificat. Întoarce mesajul de eroare sau coletul. */
export function citesteColet(c: any): ColetCerut | string {
  const colet: ColetCerut = {
    colete: Math.round(nr(c?.colete)), greutate: nr(c?.greutate),
    lungime: dim(c?.lungime), latime: dim(c?.latime), inaltime: dim(c?.inaltime),
    ramburs: nr(c?.ramburs), observatii: String(c?.observatii ?? "").trim(),
  };
  const lipsa: string[] = [];
  if (!(colet.colete >= 1)) lipsa.push("numărul de colete");
  if (!(colet.greutate > 0)) lipsa.push("greutatea");
  if (dimensiuniPartiale(colet)) lipsa.push("toate cele trei dimensiuni (sau lasă-le pe toate goale)");
  if (!(colet.ramburs >= 0)) lipsa.push("rambursul (0 dacă nu e cazul)");
  return lipsa.length ? `Completează ${lipsa.join(", ")}.` : colet;
}

/**
 * Generează AWB-ul la FAN pentru comanda `id` și îl salvează în comandă + jurnal.
 * `sb` = clientul cu cheia de server. Verificările (comanda există, n-are AWB, nu e
 * anulată, transportul e stabilit) se fac AICI, pe rândul citit acum din bază.
 */
export async function genereazaAwbComanda(
  sb: SupabaseClient, id: number, colet: ColetCerut, adresa: AdresaCeruta | undefined, autor: string,
): Promise<RezultatAwb> {
  const { data: o } = await sb.from("orders").select("*").eq("id", id).is("sters_la", null).maybeSingle();
  if (!o) return { ok: false, eroare: "Comanda nu există." };
  if (o.awb) return { ok: false, eroare: `Comanda are deja AWB-ul ${o.awb}. Șterge-l întâi dacă vrei altul.` };
  if (o.status === "anulata") return { ok: false, eroare: "Comanda e anulată." };
  // Decizia din 7 august 2026: fără transport stabilit, rambursul de pe AWB ar
  // fi altă sumă decât cea acceptată de client la telefon.
  if (!o.livrare_stabilit_la) return { ok: false, eroare: "Stabilește întâi costul livrării și confirmă-l cu clientul." };

  const dest = {
    nume: (o.firma || o.nume) as string,
    persoana_contact: o.firma ? o.nume as string : null,
    email: (o.email as string) || null,
    telefon: String(adresa?.telefon ?? o.telefon).trim(),
    judet: String(adresa?.judet ?? o.judet).trim(),
    localitate: String(adresa?.localitate ?? o.oras).trim(),
    strada: String(adresa?.strada ?? o.adresa).trim(),
    codPostal: String(adresa?.cod_postal ?? "").trim() || null,
  };
  if (dest.codPostal && !/^\d{6}$/.test(dest.codPostal))
    return { ok: false, eroare: "Codul poștal are 6 cifre. Corectează-l sau lasă-l gol." };

  let r;
  try {
    r = await genereazaAwb(dest, { ...colet, continut: continutAwb(o.numar), referinta: o.numar as string });
  } catch (e) {
    return { ok: false, eroare: e instanceof EroareFan ? e.message : `Eroare la legătura cu FAN Courier: ${(e as Error)?.message ?? e}` };
  }

  const awb_date = {
    colete: colet.colete, greutate: colet.greutate, lungime: colet.lungime, latime: colet.latime, inaltime: colet.inaltime,
    ramburs: colet.ramburs, serviciu: r.serviciu, tarif: r.tarif, tva: r.tva, tracking: r.tracking,
    destinatar: { telefon: dest.telefon, judet: dest.judet, localitate: dest.localitate, strada: dest.strada, cod_postal: dest.codPostal },
  };
  const { error } = await sb.from("orders")
    .update({ awb: r.awb, awb_generat_la: new Date().toISOString(), awb_date }).eq("id", id);
  if (error) {
    // AWB-ul EXISTĂ la FAN. Nu-l pierdem: îl arătăm, ca să poată fi scris de mână.
    return { ok: false, awb: r.awb,
      eroare: `FAN a generat AWB-ul ${r.awb}, dar nu s-a putut salva în comandă (${error.message}). Scrie-l de mână în câmpul de AWB.` };
  }
  await sb.from("order_events").insert({
    order_id: id, tip: "awb", autor,
    mesaj: `AWB ${r.awb} generat la FAN Courier · ${colet.colete} colet(e), ${colet.greutate} kg${areDimensiuni(colet) ? `, ${colet.lungime}×${colet.latime}×${colet.inaltime} cm` : ", fără dimensiuni"} · ramburs ${colet.ramburs} lei`,
  });
  return { ok: true, awb: r.awb, tarif: r.tarif, tva: r.tva, tracking: r.tracking };
}
