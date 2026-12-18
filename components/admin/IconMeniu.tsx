// Iconițele panoului: un singur set, desenat la fel (24×24, doar contur, linie de 1,8, capete
// rotunjite), în culoarea textului de lângă ele. Una nouă se adaugă aici, în același stil.
const DESENE = {
  acasa: <><path d="M3.5 11 12 4l8.5 7" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5.5h4V20" /></>,
  comenzi: <><path d="M6 8h12l1 12H5L6 8Z" /><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5" /></>,
  fulger: <path d="M13 3 5 13.5h6L10 21l8.5-11h-6L13 3Z" />,
  livrari: <><path d="M5 17H2.5V6H14v11H9" /><path d="M14 10h4l3.5 3.5V17h-2M14 17h1.5" /><circle cx="7" cy="17.5" r="2" /><circle cx="17.5" cy="17.5" r="2" /></>,
  cereri: <><path d="M4 5h16v14H4z" /><path d="M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20" /></>,
  cautare: <><circle cx="10.5" cy="10.5" r="6.500" /><path d="m15.5 15.500 5 5M8 10.5h5M10.5 8v5" /></>,
  clienti: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5c2.1.8 3.5 2.8 3.5 5.5" /></>,
  piese: <><path d="M12 3 4 7.300v9.400L12 21l8-4.300V7.300L12 3Z" /><path d="M4 7.3 12 11.600l8-4.300M12 11.600V21" /></>,
  masina: <><path d="M3.5 17v-4.500L5.5 11l2-5h9l2 5 2 1.500V17z" /><path d="M5.5 11h13M5.5 17v2.500M18.5 17v2.500M7 14h1.500M15.5 14H17" /></>,
  lista: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth="2.6" /></>,
  anunturi: <><path d="M4 10v4h3.500L17 18.500v-13L7.5 10H4Z" /><path d="M8 14.500V19h3v-3.200M20 10v4" /></>,
  facturi: <><path d="M5.5 3h13v18l-2.2-1.500L14.2 21 12 19.5 9.8 21l-2.1-1.500L5.5 21V3Z" /><path d="M9 8h6M9 12h6" /></>,
  decontari: <><path d="M3 6.500h18v11H3z" /><circle cx="12" cy="12" r="2.5" /><path d="M6.2 12h.01M17.8 12h.01" strokeWidth="2.4" /></>,
  nir: <><path d="M8.5 5H5.500v16h13V5h-3" /><path d="M8.5 3h7v4h-7z" /><path d="m9 14 2.2 2.200L15.3 12" /></>,
  rapoarte: <><path d="M4 4v16h16" /><path d="M8.5 16v-4M13 16V8M17.5 16v-6" /></>,
  setari: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  clopotel: <><path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.5 1.500h-15L6 16.500Z" /><path d="M10 21h4" /></>,
};
export type NumeIcon = keyof typeof DESENE;

export default function IconMeniu({ nume, className = "w-5 h-5" }: { nume: NumeIcon; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{DESENE[nume]}</svg>
  );
}
