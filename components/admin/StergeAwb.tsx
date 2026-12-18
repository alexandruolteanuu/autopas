"use client";
// ȘTERGEREA UNUI AWB — același buton în Comandă rapidă, Livrări (AWB) și pagina comenzii.
// AWB-ul se șterge la FAN și dispare din comandă (regulile: `sterge` din app/api/awb);
// comanda rămâne, iar altul se poate genera din pagina ei. Dacă FAN refuză, apare și
// „Scoate-l doar din admin" (ex. AWB de pe alt cont).
import { useState } from "react";
import { cereAwb } from "./awbBrowser";

type Props = {
  comandaId: number; awb: string;
  /** Rezultatul, în cuvinte. `sters` = AWB-ul nu mai e în comandă, deci lista se recitește. */
  laRezultat: (mesaj: { text: string; bun: boolean }, sters: boolean) => void;
  text?: string;
};

export default function StergeAwb({ comandaId, awb, laRezultat, text = "Șterge AWB" }: Props) {
  const [lucru, setLucru] = useState(false);
  const [potDoarAdmin, setPotDoarAdmin] = useState(false);

  async function sterge(doarAdmin: boolean) {
    if (!confirm(doarAdmin
      ? `Scoți AWB-ul ${awb} doar din admin? La FAN rămâne cum e — șterge-l acolo din selfawb.ro dacă mai există.`
      : `Ștergi AWB-ul ${awb} la FAN Courier și din comandă? Comanda rămâne și poți genera altul după.`)) return;
    setLucru(true);
    const j = await cereAwb({ actiune: "sterge", comanda_id: comandaId, doar_admin: doarAdmin });
    setLucru(false);
    if (!j.ok) {
      setPotDoarAdmin(!!j.poate_doar_admin);
      laRezultat({ text: j.eroare ?? "Nu s-a putut șterge AWB-ul.", bun: false }, false);
      return;
    }
    setPotDoarAdmin(false);
    laRezultat({ bun: true, text: j.rezultat === "nu_exista" ? `✓ AWB-ul ${awb} nu mai exista la FAN; a fost scos din comandă.`
      : j.rezultat === "doar_admin" ? `✓ AWB-ul ${awb} a fost scos din admin.`
      : j.deja ? "AWB-ul fusese deja scos din comandă." : `✓ AWB-ul ${awb} a fost șters la FAN și din comandă.` }, true);
  }

  return (
    <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
      <button type="button" onClick={() => sterge(false)} disabled={lucru} className="text-[12px] text-red-600 font-semibold whitespace-nowrap disabled:opacity-40">
        {lucru ? "Se șterge…" : text}</button>
      {potDoarAdmin && (
        <button type="button" onClick={() => sterge(true)} disabled={lucru} className="text-[12px] text-steel font-semibold underline underline-offset-2 disabled:opacity-40">
          Scoate-l doar din admin</button>
      )}
    </span>
  );
}
