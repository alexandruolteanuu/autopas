-- ============================================================
-- VERIFICAREA MIGRĂRII 63 (supabase/nir-nomenclator-44.sql) — după rulare.
-- Supabase → SQL Editor → lipești tot → Run. Nu schimbă nimic: BEGIN … ROLLBACK, iar rezultatul
-- apare ÎNTOTDEAUNA în căsuța roșie de eroare (așa e regula verificărilor pe producție).
--
-- Așteptat: „REZULTAT OK: 44 categorii total | 44 active | 0 coduri duplicate …”
-- (dacă în nomenclator au fost adăugate din admin și alte articole în afara listei, apar separat.)
-- MOTOR trebuie să fie 1457070037 (nu mai e 6K08), ca la facturi.
-- ============================================================
begin;

do $$
declare
  l_cod text[] := array['1457070043','1457070047','1457070317','1457070032','1457070034','1457070115','1457070028',
    '1457070029','1457070070','1457070033','CR0921','1457070360','1457070087','1457070059','1457070053','1457070323',
    '1457070038','1457070118','1457070048','1457070031','1457070368','1457070324','1457070344','1457070050','1457070042',
    '1457070062','1457070136','1457070112','1457070037','1457070063','1457070240','1457070064','1457070044','1457070343',
    '1457070168','1457070116','1457070045','1457070069','1457070036','1457070049','1457070056','1457070039','1457070075',
    '1457070135'];
  l_den text[] := array['ACCESORII AUTO','ALTERNATOR','ANSAMBLU STERGATOARE','ARIPA','ARMATURA BARA','BAIE ULEI','BARA FATA',
    'BARA SPATE','CALCULATOARE','CAPOTA','CARENAJE ROTI','CEASURI BORD','CHIULOASA','CLAPETA ACC','COMPRESOR','CONTACT',
    'CUTIE VITEZA','EGR','ELECTROMOTOR','FAR','FURTUNE AUTO','FUZETA AUTO','GALERIE ADMISIE','GRILA RADIATOR','HAION',
    'INJECTOARE','JANTE','JUG MOTOR','MOTOR','OGLINDA','PLANETARE','PLANSA BORD','POMPA AUTO','PUNTE SPATE',
    'RACITOR GAZE','RADIATOARE','SCUT MOTOR','SENZORI','STOP AUTO','TRAGER','TURBINA','USA AUTO','VENTILATOARE','VOLANTA'];
  v_total int; v_active int; v_dup int; v_potrivite int; v_bum int; v_puncte int; v_extra int; v_unique boolean;
  v_alfa boolean;
begin
  select count(*), count(*) filter (where activ) into v_total, v_active from public.saga_nomenclator;
  select count(*) into v_dup from (select cod_saga from public.saga_nomenclator group by cod_saga having count(*) > 1) d;
  -- fiecare din cele 44: exact codul și denumirea din listă, activ, BUC
  select count(*), count(*) filter (where s.activ and s.um = 'BUC') into v_potrivite, v_bum
    from unnest(l_cod, l_den) as l(cod, den)
    join public.saga_nomenclator s on s.cod_saga = l.cod and s.denumire = l.den;
  select count(*) into v_puncte from public.saga_nomenclator where cod_saga ~ '\.0+$';
  select count(*) into v_extra from public.saga_nomenclator where cod_saga <> all (l_cod);
  select exists (select 1 from pg_constraint c join pg_attribute a
                   on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
                  where c.conrelid = 'public.saga_nomenclator'::regclass and c.contype = 'u'
                    and a.attname = 'cod_saga' and array_length(c.conkey, 1) = 1) into v_unique;
  -- ordinea (ordine, id) = ordinea alfabetică, pentru cele 44
  select bool_and(rn_ord = rn_alfa) into v_alfa from (
    select row_number() over (order by ordine, id) rn_ord, row_number() over (order by denumire collate "C") rn_alfa
      from public.saga_nomenclator where cod_saga = any (l_cod)) z;

  if v_potrivite = 44 and v_bum = 44 and v_dup = 0 and v_puncte = 0 and v_unique and v_alfa then
    raise exception 'REZULTAT OK: % categorii total | % active | % coduri duplicate. Toate cele 44 din listă: cod și denumire exacte, active, BUC, în ordine alfabetică; unique pe cod; % coduri cu „.0”; % articole în afara listei. (Apare ca eroare intenționat; nu s-a schimbat nimic.)',
      v_total, v_active, v_dup, v_puncte, v_extra;
  end if;
  raise exception 'VERIFICARE PICATĂ: % categorii total | % active | % coduri duplicate; din listă potrivite exact % / 44 (active+BUC %), coduri cu „.0”: %, unique pe cod: %, ordine alfabetică: %, în afara listei: %.',
    v_total, v_active, v_dup, v_potrivite, v_bum, v_puncte, v_unique, coalesce(v_alfa, false), v_extra;
end $$;

rollback;
