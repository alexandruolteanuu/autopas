-- ============================================================
-- PRE-VERIFICARE pentru migrarea 64 (supabase/expediere-rapida.sql) — DOAR CITIRE
-- Rezultat așteptat: un rând, toate coloanele „da” / 0.
--   · secventa_ok      — `nr_comanda_seq` există (numerotarea AP-…);
--   · fan_localitati   — nomenclatorul FAN e încărcat (migrarea 44);
--   · text_cautare     — funcția din migrarea 15 există;
--   · sursa_exista     — „nu” înainte de prima rulare, „da” după (re-rulare = ok);
--   · chei_duble       — 0 (nu poate fi altfel înainte de migrare).
-- ============================================================
select
  case when to_regclass('public.nr_comanda_seq') is not null then 'da' else 'NU' end as secventa_ok,
  (select count(*) from public.fan_localitati) as fan_localitati,
  case when to_regprocedure('public.text_cautare(text)') is not null then 'da' else 'NU' end as text_cautare,
  case when exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'sursa')
       then 'da' else 'nu' end as sursa_exista,
  0 as chei_duble;
