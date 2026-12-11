-- ============================================================
-- ANULAREA MIGRĂRII 61 (supabase/nir.sql) — DOAR LA NEVOIE
--
-- Șterge tabelele NIR, nomenclatorul, contorul, istoricul și funcțiile lor.
-- REFUZĂ cât timp există vreun NIR VALIDAT (e document contabil — nu dispare dintr-o anulare).
-- Ciornele se șterg odată cu tabela. Fără `cascade`: dacă altceva depinde de ele (ex. migrările
-- 62–63 ale NIR-ului), se oprește cu eroare — acelea se anulează întâi.
-- Se rulează din Supabase → SQL Editor, de proprietar.
-- ============================================================
begin;

do $$
begin
  if to_regclass('public.nir') is not null
     and exists (select 1 from public.nir where status <> 'draft') then
    raise exception 'OPRIT: există NIR-uri validate. Anularea migrării 61 le-ar șterge; nu se face.';
  end if;
end $$;

drop trigger if exists nir_noteaza on public.nir;
drop trigger if exists nir_pazeste on public.nir;
drop trigger if exists nir_linii_pazeste on public.nir_linii;

drop function if exists public.nir_seteaza_serie(int);
drop function if exists public.nir_sterge_ciorna(bigint);
drop function if exists public.nir_anuleaza(bigint, text);
drop function if exists public.nir_valideaza(bigint);
drop function if exists public.nir_salveaza(jsonb);
drop function if exists public.nir_data(text, text);
drop function if exists public.nir_numar(text, text);
drop function if exists public.nir_text(text, int, text);
drop function if exists public.nir_noteaza();
drop function if exists public.nir_linii_pazeste();
drop function if exists public.nir_pazeste();

drop table if exists public.nir_istoric;
drop table if exists public.nir_linii;
drop table if exists public.nir;
drop table if exists public.nir_serie;
drop table if exists public.saga_nomenclator;

commit;
