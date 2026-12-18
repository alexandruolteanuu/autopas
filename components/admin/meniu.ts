// MENIUL PANOULUI — singurul loc în care se hotărăște așezarea: grupuri → intrări → taburi.
// Taburile sunt paginile existente, cu adresele lor de dinainte; de aceea nu există
// redirecționări, iar linkurile vechi (e-mailuri, clopoțel, butonul de browser) merg neschimbate.
import type { NumeIcon } from "@/components/admin/IconMeniu";

export type Contor = "comenzi" | "cereri" | "completat" | "noi";
export type Tab = { href: string; t: string; roluri?: string[]; badge?: Contor; sub?: Tab[] };
export type Intrare = {
  href: string; t: string; ic: NumeIcon; roluri: string[]; badge?: Contor;
  taburi?: Tab[];
  /** Alte adrese care țin de intrare, fără să fie taburi. */
  cai?: string[];
};
export type Grup = { titlu: string | null; intrari: Intrare[] };

const TOTI = ["admin", "operator", "contabil"], DEPOZIT = ["admin", "operator"], BANI = ["admin", "contabil"], ADMIN = ["admin"];

export const MENIU: Grup[] = [
  { titlu: null, intrari: [{ href: "/admin", t: "Acasă", ic: "acasa", roluri: DEPOZIT }] },
  { titlu: "Vânzări", intrari: [
    // Comenzi, Livrări și Cereri au taburile în pagina lor (cu numărători), nu aici.
    { href: "/admin/comenzi", t: "Comenzi", ic: "comenzi", roluri: TOTI, badge: "comenzi" },
    { href: "/admin/expediere-rapida", t: "Comandă rapidă", ic: "fulger", roluri: DEPOZIT },
    { href: "/admin/expedieri", t: "Livrări (AWB)", ic: "livrari", roluri: DEPOZIT },
    { href: "/admin/cereri", t: "Cereri", ic: "cereri", roluri: DEPOZIT, badge: "cereri" },
    { href: "/admin/cereri-pieseauto", t: "Cereri pieseauto", ic: "cautare", roluri: DEPOZIT },
    { href: "/admin/clienti", t: "Clienți", ic: "clienti", roluri: DEPOZIT },
  ] },
  { titlu: "Piese", intrari: [
    { href: "/admin/produse", t: "Piese", ic: "piese", roluri: DEPOZIT, cai: ["/admin/preia-anunt"], taburi: [
      { href: "/admin/produse", t: "Toate" },
      { href: "/admin/piese-de-completat", t: "De completat", badge: "completat" },
      { href: "/admin/piese-noi", t: "Noi din pieseauto.ro", badge: "noi" },
    ] },
    { href: "/admin/masini", t: "Mașini la dezmembrat", ic: "masina", roluri: DEPOZIT },
    { href: "/admin/categorii", t: "Nomenclatoare", ic: "lista", roluri: ADMIN, taburi: [
      { href: "/admin/categorii", t: "Categorii" },
      { href: "/admin/marci", t: "Mărci și modele" },
    ] },
  ] },
  { titlu: "Anunțuri", intrari: [
    { href: "/admin/olx", t: "Publicare online", ic: "anunturi", roluri: DEPOZIT, taburi: [
      { href: "/admin/olx", t: "OLX", sub: [
        { href: "/admin/olx", t: "Anunțuri" },
        { href: "/admin/olx/categorii", t: "Categoriile OLX" },
      ] },
      { href: "/admin/dezro", t: "dez.ro" },
      { href: "/admin/feed", t: "Feed Google/Meta" },
      { href: "/admin/marketing", t: "Coduri reducere", roluri: ADMIN },
    ] },
  ] },
  { titlu: "Contabilitate", intrari: [
    { href: "/admin/facturi", t: "Facturi", ic: "facturi", roluri: BANI, taburi: [
      { href: "/admin/facturi", t: "Facturi emise" },
      { href: "/admin/facturi?tab=registru", t: "Registru comenzi" },
    ] },
    { href: "/admin/decontari-fan", t: "Decontări FAN", ic: "decontari", roluri: BANI },
    { href: "/admin/nir", t: "NIR-uri", ic: "nir", roluri: ADMIN, taburi: [
      { href: "/admin/nir", t: "NIR-uri" },
      { href: "/admin/nir/jurnal", t: "Jurnal SAGA" },
    ] },
    { href: "/admin/rapoarte", t: "Rapoarte", ic: "rapoarte", roluri: ADMIN },
  ] },
  { titlu: "Setări", intrari: [
    { href: "/admin/setari", t: "Setări", ic: "setari", roluri: ADMIN, taburi: [
      { href: "/admin/setari", t: "Firmă și vacanță" },
      { href: "/admin/setari?tab=echipa", t: "Echipă și roluri" },
      { href: "/admin/setari?tab=livrare", t: "Livrare FAN" },
      { href: "/admin/integrari", t: "Integrări" },
      { href: "/admin/facturi/setari", t: "SAGA", sub: [
        { href: "/admin/facturi/setari", t: "Serie facturi" },
        { href: "/admin/facturi/articole", t: "Articole SAGA facturi" },
        { href: "/admin/nir/nomenclator", t: "Nomenclator NIR" },
        // Cardurile stau în Integrări (aceeași salvare); ancora îl deschide pe cel potrivit.
        { href: "/admin/integrari#saga_nir", t: "Setări NIR →" },
      ] },
      { href: "/admin/import", t: "Avansat (Import CSV)" },
    ] },
  ] },
];

const faraCoada = (h: string) => h.split(/[?#]/)[0];
const toate = (i: Intrare) => (i.taburi ?? []).flatMap((t) => [t, ...(t.sub ?? [])]).filter((t) => !t.href.includes("#"));

/** Intrarea căreia îi aparține adresa: întâi taburile ei exacte, apoi paginile de detaliu. */
export function intrareaPentru(path: string): Intrare | undefined {
  const lista = MENIU.flatMap((g) => g.intrari);
  return lista.find((i) => i.href === path || toate(i).some((t) => faraCoada(t.href) === path))
    ?? lista.find((i) => i.href !== "/admin" && [i.href, ...(i.cai ?? [])].some((c) => path === c || path.startsWith(`${c}/`)));
}

/** Tabul deschis acum: aceeași pagină și același `?tab=` (lipsă sau necunoscut = primul). */
export function tabActiv(taburi: Tab[], path: string, tab: string | null): Tab | undefined {
  const peCale = (t: Tab) => !t.href.includes("#") && faraCoada(t.href) === path;
  return taburi.find((t) => peCale(t) && !!tab && t.href.endsWith(`?tab=${tab}`))
    ?? taburi.find((t) => t.href === path || (t.sub ?? []).some(peCale));
}
