-- ============================================================
-- ANULAREA MIGRĂRII 66 (supabase/decontari-fan.sql) — DOAR LA NEVOIE
-- REFUZĂ cât timp există vreun decont importat (e evidență contabilă). Fără `cascade`.
-- Se rulează din Supabase → SQL Editor, de proprietar.
-- ============================================================
begin;
do $$
begin
  if to_regclass('public.fan_decontari') is not null and exists (select 1 from public.fan_decontari) then
    raise exception 'OPRIT: există decontări FAN importate. Anularea le-ar șterge; nu se face.';
  end if;
end $$;
drop view if exists public.fan_decontari_rezumat;
drop function if exists public.ignora_linie_decont(bigint, text, boolean);
drop function if exists public.asociaza_linie_decont(bigint, bigint);
drop function if exists public.importa_decont_fan(jsonb, jsonb);
drop function if exists public.decont_leaga_linie(bigint, bigint, text);
drop function if exists public.ramburs_asteptat(public.orders);
alter table public.orders drop constraint if exists orders_fan_decont_fk;
alter table public.orders drop column if exists fan_decont_id;
alter table public.orders drop column if exists ramburs_incasat_la;
drop table if exists public.fan_decont_linii;
drop table if exists public.fan_decontari;
commit;
