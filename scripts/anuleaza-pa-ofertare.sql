-- ============================================================
-- ANULAREA MIGRĂRII 68 (supabase/pa-ofertare.sql) — DOAR LA NEVOIE
-- REFUZĂ dacă vreo ofertă a plecat (sau poate a plecat) spre pieseauto.ro: am uita la ce cereri am ofertat.
-- Altfel șterge cererile citite, potrivirile, setările și tokenurile extensiei. Fără `cascade`.
-- Se rulează din Supabase → SQL Editor, de proprietar.
-- ============================================================
begin;
do $$
begin
  if to_regclass('public.pa_oferte') is not null then
    if exists (select 1 from public.pa_oferte where trimisa_la is not null
                  or stare in ('preluata', 'trimisa', 'confirmata', 'de_verificat')) then
      raise exception 'OPRIT: există oferte trimise sau în lucru. Anularea le-ar șterge; nu se face.';
    end if;
  end if;
  if exists (select 1 from cron.job where jobname = 'pa-date-personale') then
    perform cron.unschedule('pa-date-personale');
  end if;
end $$;
drop table if exists public.pa_jurnal;
drop table if exists public.pa_oferte_linii;
drop table if exists public.pa_oferte;
drop table if exists public.pa_potriviri;
drop table if exists public.pa_cereri_piese;
drop table if exists public.pa_cereri;
drop table if exists public.pa_setari;
drop table if exists public.pa_dispozitive;
drop function if exists public.pa_cereri_fara_date_sterse();
drop function if exists public.pa_sterge_date_personale();
commit;
