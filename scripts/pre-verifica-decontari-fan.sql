-- ============================================================
-- PRE-VERIFICARE pentru migrarea 66 (supabase/decontari-fan.sql) — DOAR CITIRE
-- Rezultat așteptat: un rând, toate „da” (is_facturare din migrarea 49, awb_date din 43,
-- indexul unic pe AWB din 65). `deja` = „nu” la prima rulare, „da” la o re-rulare.
-- ============================================================
select
  case when to_regprocedure('public.is_facturare()') is not null then 'da' else 'NU' end as is_facturare,
  case when exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'awb_date') then 'da' else 'NU' end as awb_date,
  case when to_regclass('public.orders_awb_unic') is not null then 'da' else 'NU' end as awb_unic_65,
  case when to_regclass('public.fan_decontari') is not null then 'da' else 'nu' end as deja;
