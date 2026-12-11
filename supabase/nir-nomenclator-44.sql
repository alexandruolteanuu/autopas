-- ============================================================
-- MIGRAREA 63 — nomenclatorul SAGA pentru NIR: de la 31 la lista finală de 44 de articole
--
-- CE FACE:
--   · adaugă cele 13 articole noi (ARMATURA BARA, BAIE ULEI, CARENAJE ROTI, CHIULOASA, CONTACT,
--     FURTUNE AUTO, FUZETA AUTO, JUG MOTOR, PLANSA BORD, PUNTE SPATE, RACITOR GAZE, RADIATOARE,
--     VOLANTA) — INSERT … ON CONFLICT DO NOTHING, deci re-rularea nu dublează nimic;
--   · toate cele 44 devin active, cu U/M = BUC;
--   · `ordine` = ordinea alfabetică a celor 44 (10, 20, … 440): așa apar în formularul NIR și în
--     Admin → NIR-uri → Nomenclator;
--   · se asigură că pe `cod_saga` există constrângerea unique (o are din migrarea 61).
--
-- SE OPREȘTE FĂRĂ SĂ SCHIMBE NIMIC dacă (în `saga_nomenclator` sau în `saga_articole` de la facturi):
--   · un cod din listă e deja folosit de un articol cu ALTĂ denumire;
--   · o denumire din listă are deja ALT cod.
-- Atunci se lămurește întâi cu proprietarul / contabila (vezi scripts/pre-verifica-nir-nomenclator-44.sql).
--
-- Codurile sunt TEXT, exact cum le dă SAGA: fără „.0”/„.00”; CR0921 și 6K08 rămân așa.
-- Nu atinge altceva: nicio funcție, niciun trigger, nicio linie de NIR.
-- Depinde de: 61 (`saga_nomenclator`), 50 (`saga_articole`). Idempotentă.
-- Pre-verificare: scripts/pre-verifica-nir-nomenclator-44.sql · Verificare: scripts/verifica-nir-nomenclator-44.sql
-- Anulare: scripts/anuleaza-nir-nomenclator-44.sql
-- ============================================================

-- Lista finală (sursa adevărului pentru cele 44)
drop table if exists pg_temp.nom44;
create temp table nom44 (denumire text primary key, cod_saga text not null unique, nou boolean not null);
insert into nom44 (denumire, cod_saga, nou) values
  ('ACCESORII AUTO',       '1457070043', false),
  ('ALTERNATOR',           '1457070047', false),
  ('ANSAMBLU STERGATOARE', '1457070317', false),
  ('ARIPA',                '1457070032', false),
  ('ARMATURA BARA',        '1457070034', true),
  ('BAIE ULEI',            '1457070115', true),
  ('BARA FATA',            '1457070028', false),
  ('BARA SPATE',           '1457070029', false),
  ('CALCULATOARE',         '1457070070', false),
  ('CAPOTA',               '1457070033', false),
  ('CARENAJE ROTI',        'CR0921',     true),
  ('CEASURI BORD',         '1457070360', false),
  ('CHIULOASA',            '1457070087', true),
  ('CLAPETA ACC',          '1457070059', false),
  ('COMPRESOR',            '1457070053', false),
  ('CONTACT',              '1457070323', true),
  ('CUTIE VITEZA',         '1457070038', false),
  ('EGR',                  '1457070118', false),
  ('ELECTROMOTOR',         '1457070048', false),
  ('FAR',                  '1457070031', false),
  ('FURTUNE AUTO',         '1457070368', true),
  ('FUZETA AUTO',          '1457070324', true),
  ('GALERIE ADMISIE',      '1457070344', false),
  ('GRILA RADIATOR',       '1457070050', false),
  ('HAION',                '1457070042', false),
  ('INJECTOARE',           '1457070062', false),
  ('JANTE',                '1457070136', false),
  ('JUG MOTOR',            '1457070112', true),
  ('MOTOR',                '6K08',       false),
  ('OGLINDA',              '1457070063', false),
  ('PLANETARE',            '1457070240', false),
  ('PLANSA BORD',          '1457070064', true),
  ('POMPA AUTO',           '1457070044', false),
  ('PUNTE SPATE',          '1457070343', true),
  ('RACITOR GAZE',         '1457070168', true),
  ('RADIATOARE',           '1457070116', true),
  ('SCUT MOTOR',           '1457070045', false),
  ('SENZORI',              '1457070069', false),
  ('STOP AUTO',            '1457070036', false),
  ('TRAGER',               '1457070049', false),
  ('TURBINA',              '1457070056', false),
  ('USA AUTO',             '1457070039', false),
  ('VENTILATOARE',         '1457070075', false),
  ('VOLANTA',              '1457070135', true);

-- Gărzile: orice conflict de cod sau de denumire oprește tot (Supabase anulează întreaga rulare).
do $$
declare
  v_total int; v_noi int; v_conflicte text;
begin
  select count(*), count(*) filter (where nou) into v_total, v_noi from nom44;
  if v_total <> 44 or v_noi <> 13 then
    raise exception 'OPRIT: lista are % articole (% noi); aștept 44 (13 noi).', v_total, v_noi;
  end if;
  if exists (select 1 from nom44 where cod_saga ~ '\.0+$' or cod_saga <> btrim(cod_saga)
                                    or denumire <> regexp_replace(btrim(denumire), '\s+', ' ', 'g')) then
    raise exception 'OPRIT: lista are un cod cu „.0” la final sau spații în plus.';
  end if;

  -- Nomenclatorul NIR: același cod cu altă denumire, sau aceeași denumire cu alt cod.
  select string_agg(format('%s: în bază „%s” = %s, în listă „%s” = %s', s.id, s.denumire, s.cod_saga, l.denumire, l.cod_saga), '; ')
    into v_conflicte
    from public.saga_nomenclator s
    join nom44 l on l.cod_saga = s.cod_saga
                 or l.denumire = upper(regexp_replace(btrim(s.denumire), '\s+', ' ', 'g'))
   where l.cod_saga <> s.cod_saga
      or l.denumire <> upper(regexp_replace(btrim(s.denumire), '\s+', ' ', 'g'));
  if v_conflicte is not null then
    raise exception 'OPRIT — conflict în nomenclatorul NIR (saga_nomenclator), nimic schimbat: %', v_conflicte;
  end if;

  -- Articolele de la facturi: același cod SAGA trebuie să aibă aceeași denumire.
  select string_agg(format('categoria %s: „%s” = %s, în listă „%s” = %s', a.categorie_id, a.denumire, a.cod_articol, l.denumire, l.cod_saga), '; ')
    into v_conflicte
    from public.saga_articole a
    join nom44 l on l.cod_saga = a.cod_articol
                 or l.denumire = upper(regexp_replace(btrim(a.denumire), '\s+', ' ', 'g'))
   where l.cod_saga <> a.cod_articol
      or l.denumire <> upper(regexp_replace(btrim(a.denumire), '\s+', ' ', 'g'));
  if v_conflicte is not null then
    raise exception 'OPRIT — conflict cu articolele de la facturi (saga_articole), nimic schimbat: %', v_conflicte;
  end if;
end $$;

-- Unique pe cod (există din migrarea 61; se pune doar dacă lipsește).
do $$
begin
  if not exists (select 1 from pg_constraint c
                  where c.conrelid = 'public.saga_nomenclator'::regclass and c.contype = 'u'
                    and c.conkey = array[(select attnum from pg_attribute
                                           where attrelid = 'public.saga_nomenclator'::regclass and attname = 'cod_saga')]::int2[]) then
    alter table public.saga_nomenclator add constraint saga_nomenclator_cod_saga_key unique (cod_saga);
  end if;
end $$;

-- Cele noi (re-rularea nu dublează nimic).
insert into public.saga_nomenclator (denumire, cod_saga, um, activ, ordine)
select denumire, cod_saga, 'BUC', true, 0 from nom44 order by denumire
on conflict (cod_saga) do nothing;

-- Toate cele 44: active, BUC, în ordine alfabetică. Atinge doar rândurile care chiar diferă.
update public.saga_nomenclator s
   set activ = true, um = 'BUC', ordine = o.ordine, actualizat_la = now()
  from (select cod_saga, (row_number() over (order by denumire collate "C")) * 10 as ordine from nom44) o
 where s.cod_saga = o.cod_saga
   and (s.activ is distinct from true or s.um is distinct from 'BUC' or s.ordine is distinct from o.ordine);

-- Verificarea finală a migrării: orice abatere anulează tot.
do $$
declare v_total int; v_active int; v_dup int;
begin
  select count(*), count(*) filter (where s.activ) into v_total, v_active
    from public.saga_nomenclator s join nom44 l using (cod_saga);
  select count(*) into v_dup from (select cod_saga from public.saga_nomenclator group by cod_saga having count(*) > 1) d;
  if v_total <> 44 or v_active <> 44 or v_dup <> 0 then
    raise exception 'VERIFICARE PICATĂ: % din listă în bază | % active | % coduri duplicate (aștept 44 | 44 | 0).', v_total, v_active, v_dup;
  end if;
end $$;

drop table if exists pg_temp.nom44;

select count(*) as categorii_total,
       count(*) filter (where activ) as active,
       (select count(*) from (select cod_saga from public.saga_nomenclator group by cod_saga having count(*) > 1) d) as coduri_duplicate
  from public.saga_nomenclator;
