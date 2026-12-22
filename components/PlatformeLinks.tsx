// MAGAZINELE NOASTRE DE PE ALTE PLATFORME — OLX, PieseAuto.ro, dez.ro.
//
// Logourile sunt fișierele oficiale ale platformelor (`public/platforme/`),
// neatinse: nu se redesenează și nu se recolorează. Toate trei au părți închise
// la culoare, care ar dispărea pe subsolul negru — de aceea stau pe plăcuțe deschise.
//
// Plăcuțele sunt egale; mărimea logoului dinăuntru diferă, fiindcă proporțiile
// diferă mult (PieseAuto.ro e o bandă lungă, OLX și dez.ro sunt mai înalte).
import { PLATFORME } from "@/lib/config";

const MARIME: Record<string, string> = {
  "OLX": "h-7 sm:h-8",
  "PieseAuto.ro": "w-full",
  "dez.ro": "h-10 sm:h-11",
};

export default function PlatformeLinks() {
  return (
    <div>
      <div className="text-footerText/70 text-[13px] mb-2">Ne găsești și pe</div>
      {/* Trei coloane egale la orice lățime: pe telefon împart ecranul, de la
          `sm` în sus au lățime fixă. */}
      <ul className="grid grid-cols-3 gap-2 sm:inline-grid sm:grid-cols-[repeat(3,152px)]">
        {PLATFORME.map((p) => (
          <li key={p.nume}>
            <a href={p.href} target="_blank" rel="noopener noreferrer"
              aria-label={`Magazinul AUTOPAS pe ${p.nume} (se deschide într-o filă nouă)`}
              className="flex items-center justify-center h-14 px-2 sm:px-3 rounded-[var(--r-mediu)]
                         bg-imagineBg hover:opacity-85 transition-opacity
                         focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <img src={p.logo} alt="" loading="lazy" decoding="async"
                className={`${MARIME[p.nume] ?? "h-8"} max-w-full object-contain`} />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
