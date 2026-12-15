-- ============================================================
-- ȘTERGE comenzile create AZI de importul AWB-urilor din borderoul FAN (cerut de
-- proprietar, 15 decembrie 2026). Se rulează din SQL Editor, de proprietar, DUPĂ ce
-- codul care nu mai creează comenzi e publicat.
--
-- Atinge DOAR comenzile cu TOATE condițiile: sursa = 'selfawb', create pe 15 decembrie
-- 2026 (ora României), încă „de_completat”, fără piese, fără factură, fără decont FAN.
-- NU atinge comenzile de pe site, OLX, telefon, Facebook și nici stocul.
-- AWB-urile rămân la FAN. Jurnalul comenzii se șterge odată cu ea (cascadă).
-- IREVERSIBIL după pasul 2. Re-rularea nu mai găsește nimic.
-- ============================================================

-- PASUL 1 — DOAR CITIRE: selectează și rulează numai interogarea asta; vezi ce se șterge.
select o.numar, o.awb, o.nume, o.oras, o.awb_date->>'ramburs' as ramburs, o.created_at
from public.orders o
where o.sursa = 'selfawb' and o.status = 'de_completat'
  and (o.created_at at time zone 'Europe/Bucharest')::date = date '2026-12-15'
  and not exists (select 1 from public.order_items i where i.order_id = o.id)
  and not exists (select 1 from public.facturi f where f.order_id = o.id)
  and not exists (select 1 from public.fan_decont_linii l where l.comanda_id = o.id)
order by o.numar;

-- PASUL 2 — ȘTERGEREA: selectează și rulează numai comanda asta; întoarce lista celor șterse.
delete from public.orders o
where o.sursa = 'selfawb' and o.status = 'de_completat'
  and (o.created_at at time zone 'Europe/Bucharest')::date = date '2026-12-15'
  and not exists (select 1 from public.order_items i where i.order_id = o.id)
  and not exists (select 1 from public.facturi f where f.order_id = o.id)
  and not exists (select 1 from public.fan_decont_linii l where l.comanda_id = o.id)
returning o.numar, o.awb, o.nume;
