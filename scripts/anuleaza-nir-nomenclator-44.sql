-- ============================================================
-- ANULAREA MIGRĂRII 63 (supabase/nir-nomenclator-44.sql) — DOAR LA NEVOIE
--
-- Șterge cele 13 articole adăugate de migrare. REFUZĂ dacă vreunul e deja folosit pe un NIR
-- (liniile NIR îl țin cu ON DELETE RESTRICT; un NIR validat nu se schimbă). Cele 31 de la migrarea 61
-- rămân (ordinea alfabetică și activarea lor nu se dau înapoi — sunt inofensive). MOTOR rămâne 1457070037
-- (decizia proprietarului; codul vechi 6K08 se pune înapoi doar cu mâna, din Admin → NIR-uri → Nomenclator).
-- Fără `cascade`.
-- Se rulează din Supabase → SQL Editor, de proprietar.
-- ============================================================
begin;

do $$
declare v_folosite text;
begin
  select string_agg(distinct s.denumire, ', ') into v_folosite
    from public.saga_nomenclator s join public.nir_linii nl on nl.nomenclator_id = s.id
   where s.cod_saga in ('1457070034','1457070115','CR0921','1457070087','1457070323','1457070368','1457070324',
                        '1457070112','1457070064','1457070343','1457070168','1457070116','1457070135');
  if v_folosite is not null then
    raise exception 'OPRIT: articolele % sunt deja pe NIR-uri. Nu se șterg; se pot doar dezactiva din admin.', v_folosite;
  end if;
end $$;

delete from public.saga_nomenclator
 where cod_saga in ('1457070034','1457070115','CR0921','1457070087','1457070323','1457070368','1457070324',
                    '1457070112','1457070064','1457070343','1457070168','1457070116','1457070135');

commit;
