"use client";
// „Emite factura” dintr-o listă (Comandă rapidă). Același drum ca butonul din pagina comenzii
// (lib/saga-browser.ts → /api/saga → SAGA): o comandă cu factură începută o reia cu același
// număr, deci două apăsări nu fac două facturi. Dreptul (admin / contabil) îl decide baza.
import { useState } from "react";
import { emiteSiAsteapta, textEmitere } from "@/lib/saga-browser";

type Props = {
  comandaId: number; numar: string; text?: string; className?: string;
  /** `facturaId` lipsește când SAGA a respins factura sau cererea a fost refuzată. */
  laRezultat: (mesaj: { text: string; bun: boolean; facturaId?: number }) => void;
};

export default function EmiteFactura({ comandaId, numar, text = "Emite factura", className = "text-[12px] text-acc font-semibold", laRezultat }: Props) {
  const [lucru, setLucru] = useState(false);
  async function emite() {
    if (!confirm(`Emiți factura pentru comanda ${numar}? Pleacă direct în SAGA.`)) return;
    setLucru(true);
    const j = await emiteSiAsteapta({ order_id: comandaId });
    setLucru(false);
    const t = textEmitere(j);
    laRezultat({ bun: t.bun, text: `${t.text}${t.bun ? ` pentru ${numar}.` : ` (${numar})`}`, facturaId: t.bun ? j.id : undefined });
  }
  return <button type="button" onClick={emite} disabled={lucru} className={`${className} whitespace-nowrap disabled:opacity-40`}>
    {lucru ? "Se emite…" : text}</button>;
}
