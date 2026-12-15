-- ============================================================
-- PRE-VERIFICARE pentru migrarea 65 (supabase/awb-externe.sql) — DOAR CITIRE
-- Rezultat așteptat: `awb_dubluri` = 0 și `sursa_exista` = da (migrarea 64 rulată).
-- Dacă `awb_dubluri` > 0, migrarea ar pica la indexul unic: a doua interogare
-- arată comenzile cu același AWB, de lămurit întâi (de mână).
-- ============================================================
select
  (select count(*) from (select awb from public.orders where awb is not null group by awb having count(*) > 1) d) as awb_dubluri,
  case when exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'sursa')
       then 'da' else 'NU' end as sursa_exista;

select awb, string_agg(numar, ', ' order by id) as comenzi
  from public.orders where awb is not null group by awb having count(*) > 1;
