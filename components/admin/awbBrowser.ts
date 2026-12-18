// AWB-ul din browser: cererile către /api/awb și deschiderea etichetei PDF.
// Le folosesc Comanda rapidă, pagina comenzii și Livrări (AWB).
import { sbBrowser } from "@/lib/supabase";

async function token() {
  const sb = sbBrowser();
  return sb ? (await sb.auth.getSession()).data.session?.access_token ?? null : null;
}

/** POST cu sesiunea omului din panou. Nu aruncă: o rețea căzută se întoarce ca `eroare`. */
export async function cereServer(cale: string, corp: object): Promise<any> {
  const t = await token();
  if (!t) return { ok: false, eroare: "Sesiunea a expirat. Autentifică-te din nou." };
  try {
    const r = await fetch(cale, { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify(corp) });
    return await r.json().catch(() => ({ ok: false, eroare: `Serverul a răspuns cu ${r.status}.` }));
  } catch (e) {
    return { ok: false, retea: true, eroare: `Legătura cu serverul a căzut (${(e as Error).message}).` };
  }
}
export const cereAwb = (corp: object) => cereServer("/api/awb", corp);

/** Eticheta PDF într-o fereastră deschisă DEJA, în clic (deschisă după un `await`, browserul
 *  ar bloca-o). Întoarce mesajul de eroare sau `null`. */
export async function arataEticheta(w: Window | null, comandaId: number, awb: string): Promise<string | null> {
  const t = await token();
  const r = t ? await fetch(`/api/awb?comanda_id=${comandaId}`, { headers: { Authorization: `Bearer ${t}` } }).catch(() => null) : null;
  if (!r || !r.ok || !(r.headers.get("content-type") ?? "").includes("pdf")) {
    w?.close();
    const j = r ? await r.json().catch(() => null) : null;
    return j?.eroare ?? "Eticheta nu s-a putut descărca. Încearcă din nou din pagina comenzii.";
  }
  const url = URL.createObjectURL(await r.blob());
  if (w) w.location.href = url;
  else { const a = document.createElement("a"); a.href = url; a.download = `AWB-${awb}.pdf`; a.click(); }
  return null;
}
