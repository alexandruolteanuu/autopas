"use client";
// Bara de taburi de deasupra paginilor grupate. Apare doar pe paginile care SUNT un tab
// (nu și pe o piesă, o factură sau un NIR deschis). Așezarea: components/admin/meniu.ts.
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { intrareaPentru, tabActiv, type Contor, type Tab } from "@/components/admin/meniu";

export default function Taburi({ rol, badges }: { rol: string; badges: Record<Contor, number> }) {
  const path = usePathname();
  const tab = useSearchParams().get("tab");
  const intrare = intrareaPentru(path);
  if (!intrare?.taburi || !intrare.roluri.includes(rol)) return null;
  const taburi = intrare.taburi.filter((t) => !t.roluri || t.roluri.includes(rol));
  const activ = tabActiv(taburi, path, tab);
  if (!activ) return null;
  const sub = activ.sub ? tabActiv(activ.sub, path, tab) : undefined;
  const rand = (lista: Tab[], ales: Tab | undefined, mic: boolean) => (
    <nav aria-label={mic ? "Secțiuni" : "Taburi"} className={`flex overflow-x-auto ${mic ? "gap-2 pt-3" : "gap-1 border-b-2 border-line"}`}>
      {lista.map((t) => {
        const e = t === ales, n = t.badge ? badges[t.badge] : 0;
        return (
          <Link key={t.href} href={t.href} aria-current={e ? "page" : undefined}
            className={`inline-flex items-center gap-2 whitespace-nowrap font-semibold ${mic
              ? `rounded-full border-2 px-3 py-1 text-xs ${e ? "border-acc bg-acc/5 text-acc" : "border-line hover:border-acc"}`
              : `px-3.5 min-h-[44px] text-sm border-b-2 ${e ? "border-acc text-acc" : "border-transparent text-mut hover:text-ink"}`}`}>
            {t.t}{n > 0 && <span className="rounded-full bg-ink text-white text-[11px] font-bold px-1.5">{n}</span>}
          </Link>
        );
      })}
    </nav>
  );
  return <div className="mb-4">{rand(taburi, activ, false)}{activ.sub && rand(activ.sub, sub, true)}</div>;
}
