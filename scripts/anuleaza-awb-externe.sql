-- ============================================================
-- ANULAREA MIGRĂRII 65 (supabase/awb-externe.sql) — DOAR LA NEVOIE
-- Scoate cele două funcții și indexul unic pe AWB. Comenzile „selfawb” create deja
-- RĂMÂN (sunt colete reale). Fără `cascade`. Se rulează din SQL Editor, de proprietar.
-- ============================================================
begin;
drop function if exists public.completeaza_comanda_selfawb(bigint, jsonb);
drop function if exists public.inregistreaza_awb_extern(jsonb);
drop index if exists public.orders_awb_unic;
commit;
