// Bucăți comune paginilor NIR (docs/nir-saga.md): eticheta stării și formatul sumelor cu bani.
import { ETICHETE_STARE_NIR } from "@/lib/nir-calcul.mjs";

export type StareNir = "draft" | "validat" | "trimis_saga" | "eroare_saga" | "anulat";

// Sumele NIR-ului se afișează cu bani (2 zecimale), nu rotunjite la leu ca `lei()`.
export const leiBani = (x: number) =>
  new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x) + " lei";

// Culorile stărilor sunt semantice (ok / eroare / avertizare), nu din tema site-ului.
const CULOARE: Record<StareNir, string> = {
  draft: "bg-paper text-mut border-line",
  validat: "bg-amber-50 text-amber-800 border-amber-300",
  trimis_saga: "bg-ok/10 text-ok border-ok/30",
  eroare_saga: "bg-red-50 text-red-800 border-red-300",
  anulat: "bg-paper text-mut border-line line-through",
};

export function EtichetaStareNir({ stare, titlu }: { stare: StareNir; titlu?: string | null }) {
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ${CULOARE[stare]}`} title={titlu ?? undefined}>
      {ETICHETE_STARE_NIR[stare]}
    </span>
  );
}
