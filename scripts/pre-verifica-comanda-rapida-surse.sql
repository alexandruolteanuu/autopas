-- ============================================================
-- PRE-VERIFICARE pentru migrarea 67 (supabase/comanda-rapida-surse.sql) — DOAR CITIRE
-- Rezultat așteptat: un rând, cu functia = „ca în git” și surse_necunoscute = 0.
-- ============================================================
select
  case (select md5(replace(prosrc, E'\r', '')) from pg_proc
         where oid = to_regprocedure('public.creeaza_comanda_rapida(text,text,jsonb,jsonb,numeric)'))
    when 'b1f9126cb7d3652a612a863c4a43d2b8' then 'ca în git (64)'
    when 'b2f8a726cb71da2917ce242c47a8e033' then 'ca în git (67 deja rulată)'
    else 'DIFERĂ — nu rula migrarea' end as functia,
  (select count(*) from public.orders
    where sursa not in ('site', 'olx', 'pieseauto', 'dezro', 'telefon', 'facebook', 'altele', 'selfawb')) as surse_necunoscute;
