-- ============================================================
-- PRE-VERIFICARE pentru migrarea 68 (supabase/pa-ofertare.sql) — DOAR CITIRE
-- Rezultat așteptat la prima rulare: da | da | da | da | 0
-- (`tabele_pa` = 8 dacă migrarea a mai fost rulată; orice alt număr = oprește-te și întreabă.)
-- ============================================================
select
  case when to_regprocedure('public.is_admin()') is not null and to_regprocedure('public.is_staff()') is not null then 'da' else 'NU' end as roluri,
  case when (select format_type(atttypid, atttypmod) from pg_attribute
              where attrelid = to_regclass('public.products') and attname = 'id') = 'bigint' then 'da' else 'NU' end as piese_id_bigint,
  case when exists (select 1 from pg_extension where extname = 'pg_cron') then 'da' else 'NU' end as pg_cron,
  case when exists (select 1 from public.profiles where role = 'admin') then 'da' else 'NU' end as exista_admin,
  (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind = 'r' and c.relname like 'pa\_%') as tabele_pa;
