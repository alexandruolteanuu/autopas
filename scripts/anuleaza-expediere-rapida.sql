-- ============================================================
-- ANULAREA MIGRĂRII 64 (supabase/expediere-rapida.sql) — DOAR LA NEVOIE
--
-- Scoate funcțiile și cheia de idempotență. REFUZĂ cât timp există comenzi
-- create din Expediere rapidă (sursa ≠ site): coloana `sursa` e singura lor urmă.
-- Fără `cascade`. Se rulează din Supabase → SQL Editor, de proprietar.
-- ============================================================
begin;

do $$
begin
  if exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'sursa')
     and exists (select 1 from public.orders where sursa <> 'site') then
    raise exception 'OPRIT: există comenzi din Expediere rapidă (sursa ≠ site). Anularea le-ar șterge sursa; nu se face.';
  end if;
end $$;

drop function if exists public.client_dupa_telefon(text);
drop function if exists public.creeaza_comanda_rapida(text, text, jsonb, jsonb, numeric);
drop index if exists public.orders_cheie_idempotenta_unica;
alter table public.orders drop column if exists cheie_idempotenta;
alter table public.orders drop constraint if exists orders_sursa_valori;
alter table public.orders drop column if exists sursa;

commit;
