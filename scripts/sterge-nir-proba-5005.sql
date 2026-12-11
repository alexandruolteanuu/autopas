-- ============================================================
-- Șterge DEFINITIV NIR-ul de probă nr. 5005 (furnizor „Test Nir”), cu liniile lui.
--
-- De ce un script: NIR-ul e validat, iar paznicul `nir_pazeste` refuză ștergerea unui NIR validat
-- (din admin se poate doar anula, iar unul anulat rămâne în listă). Aici paznicul se oprește DOAR
-- pentru această ștergere și se repornește imediat, în aceeași tranzacție.
--
-- Întâi pleacă încercările lui de trimitere în SAGA (`nir_incercari`, migrarea 62), care îl țin legat.
-- Siguranțe: se oprește fără să schimbe nimic dacă nu găsește EXACT un NIR 5005 cu furnizorul
-- „Test Nir”. Liniile pleacă în cascadă; în `nir_istoric` rămâne un rând „stergere” (auditul).
-- Numărul următor: dacă el e 5006 și 5005 era ultimul NIR, contorul revine la 5005, ca primul NIR
-- real să ia numărul 5005 (altfel ar rămâne o gaură în numerotare).
--
-- Rulare: o singură dată, în Supabase → SQL Editor. Supabase rulează tot ca o tranzacție:
-- orice eroare anulează tot, inclusiv oprirea paznicului.
-- ============================================================

do $$
declare
  v_nr   int;
  v_id   bigint;
  v_st   text;
  v_furn text;
begin
  select count(*) into v_nr from public.nir where numar = 5005;
  if v_nr <> 1 then
    raise exception 'OPRIT: am găsit % NIR-uri cu numărul 5005 (aștept exact 1). Nimic schimbat.', v_nr;
  end if;
  select id, status, furnizor_nume into v_id, v_st, v_furn from public.nir where numar = 5005;
  if btrim(lower(coalesce(v_furn, ''))) <> 'test nir' then
    raise exception 'OPRIT: NIR-ul 5005 are furnizorul „%”, nu „Test Nir”. Nimic schimbat.', v_furn;
  end if;
  raise notice 'NIR 5005: id %, stare %. Îl șterg.', v_id, v_st;
  if v_st = 'trimis_saga' then
    raise notice 'ATENȚIE: NIR-ul 5005 a ajuns în SAGA — acolo se șterge separat (contabila).';
  end if;
end $$;

-- Încercările de trimitere în SAGA ale acestui NIR (migrarea 62) țin NIR-ul legat: pleacă întâi.
delete from public.nir_incercari
 where nir_id = (select id from public.nir where numar = 5005 and btrim(lower(furnizor_nume)) = 'test nir');

alter table public.nir disable trigger nir_pazeste;
delete from public.nir where numar = 5005 and btrim(lower(furnizor_nume)) = 'test nir';
alter table public.nir enable trigger nir_pazeste;

-- Contorul: înapoi la 5005 doar dacă arăta 5006 și nu mai există niciun NIR cu număr ≥ 5005.
update public.nir_serie set urmator = 5005, actualizat_la = now()
 where unic and urmator = 5006
   and not exists (select 1 from public.nir where numar >= 5005);

-- Verificarea finală (orice abatere anulează tot).
do $$
begin
  if exists (select 1 from public.nir where numar = 5005) then
    raise exception 'VERIFICARE PICATĂ: NIR-ul 5005 încă există. Nimic schimbat.';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'nir_pazeste'
                   and tgrelid = 'public.nir'::regclass and tgenabled = 'O') then
    raise exception 'VERIFICARE PICATĂ: paznicul nir_pazeste nu e pornit. Nimic schimbat.';
  end if;
end $$;

select 'REZULTAT OK: NIR-ul 5005 a fost șters; numărul următor = ' || coalesce(urmator::text, '(nesetat)') as rezultat
  from public.nir_serie where unic;
