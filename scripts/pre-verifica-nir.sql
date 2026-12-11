-- ============================================================
-- PRE-VERIFICAREA MIGRĂRII 61 (supabase/nir.sql) — DOAR CITIRE, nu schimbă nimic.
-- Supabase → SQL Editor → lipești tot → Run. Trebuie: 6 × true.
--
--   is_admin     — funcția există (migrarea 1);
--   is_staff     — funcția există (migrarea 5);
--   is_facturare — funcția există (migrarea 49);
--   vehicles     — tabela mașinilor există și are coloana `id` (legătura opțională a NIR-ului);
--   nume_libere  — numele noi nu sunt folosite de ALTCEVA decât de o rulare anterioară a lui 61
--                  (dacă migrarea a mai rulat, tabelele există deja: e în regulă, e idempotentă);
--   fara_nir_rol — nu există deja un rol „nir” sau funcții cu aceleași nume dar alți parametri.
-- ============================================================
select
  to_regprocedure('public.is_admin()') is not null as is_admin,
  to_regprocedure('public.is_staff()') is not null as is_staff,
  to_regprocedure('public.is_facturare()') is not null as is_facturare,
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'vehicles' and column_name = 'id') as vehicles,
  -- dacă `nir` există, trebuie să fie a noastră (are coloana `motiv_anulare`)
  (to_regclass('public.nir') is null
     or exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'nir' and column_name = 'motiv_anulare'))
  and (to_regclass('public.saga_nomenclator') is null
     or exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'saga_nomenclator' and column_name = 'cod_saga')) as nume_libere,
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public'
                 and p.proname in ('nir_salveaza', 'nir_valideaza', 'nir_anuleaza', 'nir_sterge_ciorna', 'nir_seteaza_serie')
                 and p.oid not in (coalesce(to_regprocedure('public.nir_salveaza(jsonb)')::oid, 0),
                                   coalesce(to_regprocedure('public.nir_valideaza(bigint)')::oid, 0),
                                   coalesce(to_regprocedure('public.nir_anuleaza(bigint, text)')::oid, 0),
                                   coalesce(to_regprocedure('public.nir_sterge_ciorna(bigint)')::oid, 0),
                                   coalesce(to_regprocedure('public.nir_seteaza_serie(integer)')::oid, 0))) as fara_nir_rol;
