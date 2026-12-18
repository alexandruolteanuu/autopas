-- ============================================================
-- PRE-VERIFICAREA MIGRĂRII 63 (supabase/nir-nomenclator-44.sql) — DOAR CITIRE, nu schimbă nimic.
-- Supabase → SQL Editor → lipești tot → Run.
--
-- Arată, pentru fiecare dintre cele 44 de articole, ce e azi în bază:
--   · tabela = „nomenclator NIR” (saga_nomenclator) sau „facturi” (saga_articole);
--   · situatie:
--       ok                 — același cod, aceeași denumire;
--       lipsă              — nu există (normal pentru cele 13 noi în nomenclatorul NIR;
--                            la facturi lipsa e normală: acolo sunt doar categoriile site-ului mapate);
--       COD DIFERIT        — denumirea există cu alt cod             → OPRIRE, se lămurește întâi;
--       DENUMIRE DIFERITĂ  — codul e folosit de alt articol         → OPRIRE, se lămurește întâi;
--       inactiv            — există, dar e dezactivat (migrarea îl activează);
--       se schimbă 6K08 → 1457070037 — MOTOR în nomenclatorul NIR (decizia proprietarului, o face migrarea);
--       ok (variantă acceptată) — la facturi, același cod scris SENZOR / FURTUN AUTO / ARMATURA (acceptat).
-- La final: articolele din nomenclatorul NIR care NU sunt în listă (rămân neatinse) și codurile cu „.0”.
--
-- Un singur tabel (SQL Editor-ul arată doar ultimul rezultat), cu problemele SUS.
-- Așteptat înainte de migrare: în „nomenclator NIR” 30 „ok” + 13 „lipsă” + MOTOR „se schimbă”; nicio linie cu MAJUSCULE
-- (COD DIFERIT / DENUMIRE DIFERITĂ / COD CU .0) în niciun tabel.
-- ============================================================
with l (denumire, cod_saga, nou) as (values
  ('ACCESORII AUTO','1457070043',false), ('ALTERNATOR','1457070047',false), ('ANSAMBLU STERGATOARE','1457070317',false),
  ('ARIPA','1457070032',false), ('ARMATURA BARA','1457070034',true), ('BAIE ULEI','1457070115',true),
  ('BARA FATA','1457070028',false), ('BARA SPATE','1457070029',false), ('CALCULATOARE','1457070070',false),
  ('CAPOTA','1457070033',false), ('CARENAJE ROTI','CR0921',true), ('CEASURI BORD','1457070360',false),
  ('CHIULOASA','1457070087',true), ('CLAPETA ACC','1457070059',false), ('COMPRESOR','1457070053',false),
  ('CONTACT','1457070323',true), ('CUTIE VITEZA','1457070038',false), ('EGR','1457070118',false),
  ('ELECTROMOTOR','1457070048',false), ('FAR','1457070031',false), ('FURTUNE AUTO','1457070368',true),
  ('FUZETA AUTO','1457070324',true), ('GALERIE ADMISIE','1457070344',false), ('GRILA RADIATOR','1457070050',false),
  ('HAION','1457070042',false), ('INJECTOARE','1457070062',false), ('JANTE','1457070136',false),
  ('JUG MOTOR','1457070112',true), ('MOTOR','1457070037',false), ('OGLINDA','1457070063',false),
  ('PLANETARE','1457070240',false), ('PLANSA BORD','1457070064',true), ('POMPA AUTO','1457070044',false),
  ('PUNTE SPATE','1457070343',true), ('RACITOR GAZE','1457070168',true), ('RADIATOARE','1457070116',true),
  ('SCUT MOTOR','1457070045',false), ('SENZORI','1457070069',false), ('STOP AUTO','1457070036',false),
  ('TRAGER','1457070049',false), ('TURBINA','1457070056',false), ('USA AUTO','1457070039',false),
  ('VENTILATOARE','1457070075',false), ('VOLANTA','1457070135',true)
),
variante (den_facturi, den_lista) as (values ('SENZOR','SENZORI'), ('FURTUN AUTO','FURTUNE AUTO'), ('ARMATURA','ARMATURA BARA')),
nom as (select id, cod_saga, activ, denumire as den_baza,
               upper(regexp_replace(btrim(denumire), '\s+', ' ', 'g')) as den from public.saga_nomenclator),
fac as (select categorie_id, cod_articol, denumire as den_baza,
               upper(regexp_replace(btrim(denumire), '\s+', ' ', 'g')) as den from public.saga_articole),
r as (
  -- nomenclatorul NIR
  select 1 as t, 'nomenclator NIR' as tabela, l.denumire, l.cod_saga, l.nou,
         case
           when exists (select 1 from nom where nom.cod_saga = l.cod_saga and nom.den <> l.denumire) then 'DENUMIRE DIFERITĂ'
           when l.denumire = 'MOTOR' and exists (select 1 from nom where nom.den = 'MOTOR' and nom.cod_saga = '6K08')
                then 'se schimbă 6K08 → 1457070037'
           when exists (select 1 from nom where nom.den = l.denumire and nom.cod_saga <> l.cod_saga) then 'COD DIFERIT'
           when exists (select 1 from nom where nom.cod_saga = l.cod_saga and not nom.activ) then 'inactiv'
           when exists (select 1 from nom where nom.cod_saga = l.cod_saga) then 'ok'
           else 'lipsă' end as situatie,
         (select string_agg(format('„%s” = %s', nom.den_baza, nom.cod_saga), '; ') from nom
           where nom.cod_saga = l.cod_saga or nom.den = l.denumire) as in_baza
    from l
  union all
  -- articolele de la facturi
  select 2, 'facturi', l.denumire, l.cod_saga, l.nou,
         case
           when exists (select 1 from fac where fac.den = l.denumire and fac.cod_articol <> l.cod_saga) then 'COD DIFERIT'
           when exists (select 1 from fac where fac.cod_articol = l.cod_saga and fac.den <> l.denumire
                          and not exists (select 1 from variante v where v.den_lista = l.denumire and v.den_facturi = fac.den))
                then 'DENUMIRE DIFERITĂ'
           when exists (select 1 from fac where fac.cod_articol = l.cod_saga and fac.den <> l.denumire) then 'ok (variantă acceptată)'
           when exists (select 1 from fac where fac.cod_articol = l.cod_saga) then 'ok'
           else 'lipsă' end,
         (select string_agg(format('categoria %s: „%s” = %s', fac.categorie_id, fac.den_baza, fac.cod_articol), '; ') from fac
           where fac.cod_articol = l.cod_saga or fac.den = l.denumire)
    from l
)
select x.* from (
select tabela, denumire, cod_saga, case when nou then 'nou' else '' end as nou, situatie, in_baza
  from r
union all
select 'nomenclator NIR — în plus', s.denumire, s.cod_saga, '',
       case when s.cod_saga ~ '\.0+$' then 'COD CU .0' else 'nu e în listă (rămâne neatins)' end, null
  from public.saga_nomenclator s
 where s.cod_saga not in (select cod_saga from l)
) x
 order by case when situatie in ('COD DIFERIT', 'DENUMIRE DIFERITĂ', 'COD CU .0') then 0
               when situatie = 'inactiv' then 1 else 2 end, x.tabela desc, x.denumire;

