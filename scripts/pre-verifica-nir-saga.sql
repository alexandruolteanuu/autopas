-- ============================================================
-- PRE-VERIFICAREA MIGRĂRII 62 (supabase/nir-saga.sql) — DOAR CITIRE.
-- Supabase → SQL Editor → Run. Trebuie: 5 × true.
--
--   nir_61       — migrarea 61 e rulată (tabela nir, cu coloanele de trimitere);
--   trezire_60   — `saga_trezire` există (migrarea 60): ceasul NIR folosește adresa și secretul ei;
--   jurnal_52    — `saga_trimiteri` există (migrarea 52);
--   pg_cron      — extensia e activă (Supabase → Database → Extensions → pg_cron);
--   pg_net       — extensia e activă.
-- ============================================================
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'nir' and column_name = 'saga_lacat_de') as nir_61,
  to_regclass('public.saga_trezire') is not null as trezire_60,
  to_regclass('public.saga_trimiteri') is not null as jurnal_52,
  exists (select 1 from pg_extension where extname = 'pg_cron') as pg_cron,
  exists (select 1 from pg_extension where extname = 'pg_net') as pg_net;
