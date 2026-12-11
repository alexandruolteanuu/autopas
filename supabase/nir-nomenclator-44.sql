-- ============================================================
-- MIGRAREA 63 — nomenclatorul SAGA pentru NIR: lista finală de 44 de articole
--
-- Un singur bloc (fără tabele temporare — SQL Editor-ul Supabase nu le păstrează între instrucțiuni):
--   1. MOTOR: codul 6K08 → 1457070037, ca la facturi (decizia proprietarului, 11 dec. 2026);
--   2. oprire fără nicio schimbare dacă o denumire din listă are alt cod în nomenclator, sau un cod
--      din listă e al altui articol;
--   3. adaugă cele 13 noi (ON CONFLICT DO NOTHING — re-rularea nu dublează nimic);
--   4. toate cele 44: active, BUC, în ordine alfabetică;
--   5. verifică: 44 | 44 | 0.
-- Facturile (`saga_articole`) NU se ating. Idempotentă.
-- ============================================================

do $$
declare
  l_den text[] := array['ACCESORII AUTO','ALTERNATOR','ANSAMBLU STERGATOARE','ARIPA','ARMATURA BARA','BAIE ULEI',
    'BARA FATA','BARA SPATE','CALCULATOARE','CAPOTA','CARENAJE ROTI','CEASURI BORD','CHIULOASA','CLAPETA ACC',
    'COMPRESOR','CONTACT','CUTIE VITEZA','EGR','ELECTROMOTOR','FAR','FURTUNE AUTO','FUZETA AUTO','GALERIE ADMISIE',
    'GRILA RADIATOR','HAION','INJECTOARE','JANTE','JUG MOTOR','MOTOR','OGLINDA','PLANETARE','PLANSA BORD',
    'POMPA AUTO','PUNTE SPATE','RACITOR GAZE','RADIATOARE','SCUT MOTOR','SENZORI','STOP AUTO','TRAGER','TURBINA',
    'USA AUTO','VENTILATOARE','VOLANTA'];
  l_cod text[] := array['1457070043','1457070047','1457070317','1457070032','1457070034','1457070115',
    '1457070028','1457070029','1457070070','1457070033','CR0921','1457070360','1457070087','1457070059',
    '1457070053','1457070323','1457070038','1457070118','1457070048','1457070031','1457070368','1457070324','1457070344',
    '1457070050','1457070042','1457070062','1457070136','1457070112','1457070037','1457070063','1457070240','1457070064',
    '1457070044','1457070343','1457070168','1457070116','1457070045','1457070069','1457070036','1457070049','1457070056',
    '1457070039','1457070075','1457070135'];
  v_conflict text;
  v_total int; v_active int; v_dup int;
begin
  -- 1. MOTOR → 1457070037 (doar dacă noul cod nu e deja al altui articol)
  update public.saga_nomenclator
     set cod_saga = '1457070037', verificat_la = null, verificat_raspuns = null, actualizat_la = now()
   where cod_saga = '6K08' and upper(btrim(denumire)) = 'MOTOR'
     and not exists (select 1 from public.saga_nomenclator where cod_saga = '1457070037');

  -- 2. Conflicte în nomenclator: aceeași denumire cu alt cod, sau același cod cu altă denumire
  select string_agg(format('„%s” = %s (în listă: „%s” = %s)', s.denumire, s.cod_saga, l.den, l.cod), '; ')
    into v_conflict
    from unnest(l_den, l_cod) as l(den, cod)
    join public.saga_nomenclator s on s.cod_saga = l.cod or upper(btrim(s.denumire)) = l.den
   where s.cod_saga <> l.cod or upper(btrim(s.denumire)) <> l.den;
  if v_conflict is not null then
    raise exception 'OPRIT, nimic schimbat — conflict în nomenclatorul NIR: %', v_conflict;
  end if;

  -- 3. Cele noi
  insert into public.saga_nomenclator (denumire, cod_saga, um, activ, ordine)
  select den, cod, 'BUC', true, 0 from unnest(l_den, l_cod) as l(den, cod)
  on conflict (cod_saga) do nothing;

  -- 4. Toate cele 44: active, BUC, ordine alfabetică (lista e deja alfabetică: 10, 20, … 440)
  update public.saga_nomenclator s
     set activ = true, um = 'BUC', ordine = l.nr * 10, actualizat_la = now()
    from unnest(l_cod) with ordinality as l(cod, nr)
   where s.cod_saga = l.cod
     and (not s.activ or s.um <> 'BUC' or s.ordine <> l.nr * 10);

  -- 5. Verificarea
  select count(*), count(*) filter (where activ) into v_total, v_active
    from public.saga_nomenclator where cod_saga = any (l_cod);
  select count(*) into v_dup from (select cod_saga from public.saga_nomenclator group by cod_saga having count(*) > 1) d;
  if v_total <> 44 or v_active <> 44 or v_dup <> 0 then
    raise exception 'VERIFICARE PICATĂ: % | % | % (aștept 44 | 44 | 0). Nimic schimbat.', v_total, v_active, v_dup;
  end if;
end $$;

select count(*) as categorii_total,
       count(*) filter (where activ) as active,
       (select count(*) from (select cod_saga from public.saga_nomenclator group by cod_saga having count(*) > 1) d) as coduri_duplicate
  from public.saga_nomenclator;
