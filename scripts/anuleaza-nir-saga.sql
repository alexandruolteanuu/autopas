-- ============================================================
-- ANULAREA MIGRĂRII 62 (supabase/nir-saga.sql) — DOAR LA NEVOIE
--
-- Oprește ceasul NIR, șterge coada (triggerul), funcțiile de trimitere, jurnalul încercărilor și
-- coloana `saga_trimiteri.nir_ids`. REFUZĂ cât timp există încercări de trimitere (sunt urma a ce
-- a plecat spre SAGA). NIR-urile rămân (sunt ale migrării 61). Fără `cascade`.
-- Se rulează din Supabase → SQL Editor, de proprietar.
-- ============================================================
begin;

do $$
begin
  if to_regclass('public.nir_incercari') is not null and exists (select 1 from public.nir_incercari) then
    raise exception 'OPRIT: există încercări de trimitere a NIR-urilor în SAGA. Anularea le-ar șterge urma; nu se face.';
  end if;
  if exists (select 1 from cron.job where jobname = 'saga-coada-nir') then
    perform cron.unschedule('saga-coada-nir');
  end if;
end $$;

drop function if exists public.saga_ceas_nir();
drop table if exists public.nir_trezire;
drop function if exists public.nir_saga_ia(bigint, uuid);
drop function if exists public.nir_porneste_trimiterea(bigint);
drop trigger if exists nir_coada on public.nir;
drop function if exists public.nir_coada();
drop table if exists public.nir_incercari;
alter table public.saga_trimiteri drop column if exists nir_ids;

commit;
