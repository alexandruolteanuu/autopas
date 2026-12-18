"use client";
// CODUL POȘTAL — se completează singur din nomenclatorul FAN, după adresă (lib/cod-postal.mjs).
// E opțional: AWB-ul se generează și fără el. Ce scrie operatorul de mână nu se mai
// schimbă singur, cât timp localitatea e aceeași; câmpul golit revine la completarea automată.
import { useEffect, useRef, useState } from "react";
import { cereAwb } from "./awbBrowser";

type Props = { judet: string; localitate: string; strada: string; value: string; onChange: (v: string) => void };

export default function CodPostal({ judet, localitate, strada, value, onChange }: Props) {
  const [stare, setStare] = useState<"" | "caut" | "gasit" | "variante" | "negasit" | "eroare">("");
  const [variante, setVariante] = useState<string[]>([]);
  const [manual, setManual] = useState(false);
  const scrie = useRef(onChange); scrie.current = onChange;

  // Altă localitate (sau formularul golit): un cod scris pentru cea veche nu mai e bun.
  useEffect(() => { setManual(false); }, [judet, localitate]);

  useEffect(() => {
    if (manual) return;
    // Codul vechi dispare imediat ce se schimbă adresa: nu pleacă pe AWB un cod de pe altă stradă.
    scrie.current(""); setVariante([]);
    if (!judet || !localitate) { setStare(""); return; }
    let anulat = false;
    setStare("caut");
    const t = setTimeout(async () => {
      const j = await cereAwb({ actiune: "cod_postal", judet, localitate, strada });
      if (anulat) return;
      if (!j.ok) { setStare("eroare"); return; }
      setVariante(j.variante ?? []);
      if (j.cod) scrie.current(j.cod);
      setStare(j.cod ? "gasit" : j.variante?.length ? "variante" : "negasit");
    }, 600);
    return () => { anulat = true; clearTimeout(t); };
  }, [judet, localitate, strada, manual]);

  const mesaj = manual ? "Scris de mână. Golește câmpul ca să se completeze singur."
    : stare === "caut" ? "Se caută la FAN…" : stare === "gasit" ? "Completat după adresă."
    : stare === "variante" ? "Mai multe coduri posibile — alege sau scrie strada și numărul:"
    : stare === "negasit" ? "Negăsit după stradă. Îl poți scrie de mână sau lăsa gol."
    : stare === "eroare" ? "Nu s-a putut căuta la FAN. Îl poți scrie de mână sau lăsa gol." : "Se completează după adresă.";

  return (
    <div>
      <label className="block text-[11px] text-mut">Cod poștal (opțional)
        <input inputMode="numeric" maxLength={6} value={value} placeholder="ex. 610101"
          onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setManual(v !== ""); onChange(v); }}
          className="w-full mt-0.5 rounded-lg border-2 border-line px-2.5 py-1.5 text-sm text-ink outline-none focus:border-acc" /></label>
      <span className="block text-[11px] text-mut mt-0.5" aria-live="polite">{mesaj}</span>
      {!manual && stare === "variante" && (
        <span className="flex flex-wrap gap-1 mt-1">
          {variante.map((v) => (
            <button key={v} type="button" onClick={() => { setManual(true); onChange(v); }}
              className="rounded-lg border-2 border-line px-2 py-0.5 text-xs font-semibold hover:border-acc">{v}</button>
          ))}
        </span>
      )}
    </div>
  );
}
