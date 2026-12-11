-- ============================================================
-- VERIFICĂRILE MIGRĂRII 61 (supabase/nir.sql) — NIR-ul
--
-- Se rulează după migrarea 61, din Supabase → SQL Editor: lipești tot → Run. Merge pe PRODUCȚIE.
--
-- NU LASĂ NIMIC ÎN BAZĂ:
--   · creează NIR-uri de PROBĂ (furnizor „PROBA VERIFICARE NIR”), o mașină de probă nepublicată,
--     le validează pe un număr de probă foarte mare, le anulează, le șterge — totul în aceeași
--     tranzacție;
--   · totul stă între BEGIN și ROLLBACK, iar blocul se termină ÎNTOTDEAUNA cu o eroare, care
--     anulează tot: NIR-urile, contorul, istoricul, mașina de probă.
--   · Singura urmă: id-urile interne consumate (secvențele nu se anulează). Numerele NIR nu sunt atinse.
--
-- Rulează „ca” adminul: își alege singur un profil admin și îl pune în contextul tranzacției, cum
-- face Supabase pentru un utilizator logat.
--
-- REZULTATUL apare ÎNTOTDEAUNA în căsuța roșie de eroare:
--   · reușită: „REZULTAT OK: toate cele N verificări au trecut …”
--   · eșec:    „VERIFICARE PICATĂ: …”
-- ============================================================

begin;

do $$
declare
  n        int := 0;
  v_admin  uuid;
  v_contab uuid;
  a1       bigint;   -- articol din nomenclator
  a2       bigint;
  r        json;
  id1      bigint;
  id2      bigint;
  v_veh    bigint;
  v_start  int;
  v_err    boolean;
  v_msg    text;
  v_cnt    int;
  x        public.nir%rowtype;
begin
  -- ----------------------------------------------------------
  -- PREGĂTIRE
  -- ----------------------------------------------------------
  select id into v_admin from public.profiles where role = 'admin' order by created_at limit 1;
  if v_admin is null then
    raise exception 'VERIFICARE PICATĂ: nu există niciun profil admin pentru probă.';
  end if;
  select id into v_contab from public.profiles where role = 'contabil' order by created_at limit 1;
  select id into a1 from public.saga_nomenclator where activ order by ordine, id limit 1;
  select id into a2 from public.saga_nomenclator where activ and id <> a1 order by ordine, id limit 1;
  if a2 is null then
    raise exception 'VERIFICARE PICATĂ: nomenclatorul are mai puțin de două articole active.';
  end if;
  -- Un număr de probă care sigur nu e folosit (contorul se anulează la final).
  v_start := coalesce((select max(numar) from public.nir), 0) + 1000000;
  insert into public.vehicles (slug, nume, publicat) values
    ('proba-nir-' || substr(md5(random()::text), 1, 10), 'PROBA NIR', false) returning id into v_veh;

  -- ----------------------------------------------------------
  -- 1. NOMENCLATORUL: codurile sunt text curat (fără „.0”), MOTOR are codul nenumeric
  -- ----------------------------------------------------------
  if exists (select 1 from public.saga_nomenclator where cod_saga like '%.0') then
    raise exception 'VERIFICARE PICATĂ: există coduri SAGA cu „.0” în nomenclator';
  end if;
  if (select count(*) from public.saga_nomenclator) < 31 then
    raise exception 'VERIFICARE PICATĂ: nomenclatorul are mai puțin de 31 de articole';
  end if;
  n := n + 2;

  -- De aici, ca adminul logat (rolul `authenticated`, ca în aplicație).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- ----------------------------------------------------------
  -- 2. CIORNA: valoarea și totalul le calculează baza, cu virgula zecimală acceptată
  -- ----------------------------------------------------------
  r := public.nir_salveaza(jsonb_build_object(
    'furnizor_nume', '  PROBA VERIFICARE NIR  ', 'furnizor_cod', '1800101000000',
    'doc_tip', 'contract', 'doc_numar', 'P-1', 'doc_data', '2026-12-01',
    'vehicul_id', v_veh, 'vehicul_descriere', 'PROBA NIR', 'vin', 'wvwzzz1kz00000001',
    'pret_achizitie', '121,11', 'comisie', jsonb_build_array('Membru Unu', '', 'Membru Doi'),
    'linii', jsonb_build_array(
      jsonb_build_object('nomenclator_id', a1, 'cant_document', '2', 'cant_receptionata', '2', 'pret', '10,555',
                         'observatii', 'far stânga probă'),
      jsonb_build_object('nomenclator_id', a2, 'cant_receptionata', '1', 'pret', '100'))));
  id1 := (r ->> 'id')::bigint;
  select * into x from public.nir where id = id1;
  if (r ->> 'total')::numeric <> 121.11 or x.total <> 121.11 or x.status <> 'draft' or x.numar is not null then
    raise exception 'VERIFICARE PICATĂ: ciorna — total % (aștept 121.11), stare %, număr %', x.total, x.status, x.numar;
  end if;
  if x.furnizor_nume <> 'PROBA VERIFICARE NIR' or x.vin <> 'WVWZZZ1KZ00000001' or x.comisie <> array['Membru Unu', 'Membru Doi'] then
    raise exception 'VERIFICARE PICATĂ: ciorna — câmpurile nu sunt curățate (furnizor „%”, VIN %, comisie %)', x.furnizor_nume, x.vin, x.comisie;
  end if;
  if (select valoare from public.nir_linii where nir_id = id1 and nr_crt = 1) <> 21.11
     or (select cod_saga from public.nir_linii where nir_id = id1 and nr_crt = 1)
        <> (select cod_saga from public.saga_nomenclator where id = a1) then
    raise exception 'VERIFICARE PICATĂ: linia 1 — valoarea nu e 2 × 10,555 = 21,11 sau codul SAGA nu e copiat';
  end if;
  n := n + 3;

  -- 3. Date greșite → refuzate cu mesaj clar
  begin
    perform public.nir_salveaza(jsonb_build_object('id', id1, 'linii', jsonb_build_array(
      jsonb_build_object('nomenclator_id', a1, 'cant_receptionata', 'doi', 'pret', '1'))));
    v_err := false;
  exception when others then v_err := true; v_msg := sqlerrm; end;
  if not v_err or v_msg not like '%nu e un număr%' then
    raise exception 'VERIFICARE PICATĂ: o cantitate „doi” nu a fost refuzată clar (%)', v_msg;
  end if;
  begin
    perform public.nir_salveaza(jsonb_build_object('id', id1, 'linii', jsonb_build_array(
      jsonb_build_object('nomenclator_id', a1, 'cant_receptionata', '0', 'pret', '1'))));
    v_err := false;
  exception when others then v_err := true; v_msg := sqlerrm; end;
  if not v_err or v_msg not like '%mai mare decât 0%' then
    raise exception 'VERIFICARE PICATĂ: cantitatea 0 nu a fost refuzată (%)', v_msg;
  end if;
  begin
    perform public.nir_salveaza(jsonb_build_object('id', id1, 'linii', jsonb_build_array(
      jsonb_build_object('nomenclator_id', a1, 'cant_receptionata', '1', 'pret', '-5'))));
    v_err := false;
  exception when others then v_err := true; v_msg := sqlerrm; end;
  if not v_err or v_msg not like '%0 sau mai mare%' then
    raise exception 'VERIFICARE PICATĂ: prețul negativ nu a fost refuzat (%)', v_msg;
  end if;
  begin
    perform public.nir_salveaza(jsonb_build_object('id', id1, 'doc_data', '2026-02-30'));
    v_err := false;
  exception when others then v_err := true; v_msg := sqlerrm; end;
  if not v_err or v_msg not like '%nu există%' then
    raise exception 'VERIFICARE PICATĂ: data 30 februarie nu a fost refuzată (%)', v_msg;
  end if;
  -- refuzurile de mai sus nu au stricat ciorna (fiecare apel e anulat întreg)
  if (select total from public.nir where id = id1) <> 121.11 or (select count(*) from public.nir_linii where nir_id = id1) <> 2 then
    raise exception 'VERIFICARE PICATĂ: un apel refuzat a lăsat ciorna modificată';
  end if;
  n := n + 5;

  -- 4. Validarea refuză o ciornă incompletă
  r := public.nir_salveaza(jsonb_build_object('linii', '[]'::jsonb));
  id2 := (r ->> 'id')::bigint;
  begin perform public.nir_valideaza(id2); v_err := false; exception when others then v_err := true; v_msg := sqlerrm; end;
  if not v_err or v_msg not like '%furnizorul%' then
    raise exception 'VERIFICARE PICATĂ: validarea fără furnizor nu a fost refuzată (%)', v_msg;
  end if;
  perform public.nir_salveaza(jsonb_build_object('id', id2, 'furnizor_nume', 'PROBA VERIFICARE NIR'));
  begin perform public.nir_valideaza(id2); v_err := false; exception when others then v_err := true; v_msg := sqlerrm; end;
  if not v_err or v_msg not like '%nicio linie%' then
    raise exception 'VERIFICARE PICATĂ: validarea fără linii nu a fost refuzată (%)', v_msg;
  end if;
  n := n + 2;

  -- ----------------------------------------------------------
  -- 5. NUMEROTAREA: numărul se dă la validare, contorul avansează, un număr folosit e refuzat
  -- ----------------------------------------------------------
  r := public.nir_seteaza_serie(v_start);
  r := public.nir_valideaza(id1);
  if (r ->> 'numar')::int <> v_start
     or (select numar from public.nir where id = id1) <> v_start
     or (select urmator from public.nir_serie) <> v_start + 1 then
    raise exception 'VERIFICARE PICATĂ: validarea a dat numărul % (aștept %), contorul %',
      r ->> 'numar', v_start, (select urmator from public.nir_serie);
  end if;
  begin perform public.nir_seteaza_serie(v_start); v_err := false; exception when others then v_err := true; v_msg := sqlerrm; end;
  if not v_err or v_msg not like '%deja folosit%' then
    raise exception 'VERIFICARE PICATĂ: numărul următor % (deja folosit) a fost acceptat', v_start;
  end if;
  begin perform public.nir_valideaza(id1); v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: același NIR a fost validat de două ori'; end if;
  n := n + 3;

  -- ----------------------------------------------------------
  -- 6. DUPĂ VALIDARE: nimic nu se mai modifică — nici prin funcție, nici direct
  -- ----------------------------------------------------------
  begin
    perform public.nir_salveaza(jsonb_build_object('id', id1, 'furnizor_nume', 'ALTUL'));
    v_err := false;
  exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: un NIR validat a fost modificat prin nir_salveaza'; end if;
  begin perform public.nir_sterge_ciorna(id1); v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: un NIR validat a fost șters ca ciornă'; end if;

  -- Adminul logat nu are drept de scriere directă în tabele (doar prin funcții).
  begin update public.nir set observatii = 'x' where id = id2; v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: utilizatorul logat a scris direct în tabela nir'; end if;
  begin insert into public.nir_serie (unic, urmator) values (true, 1); v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: utilizatorul logat a scris direct în nir_serie'; end if;
  reset role;

  -- Chiar și cu drepturi depline (cum lucrează serverul), paznicul oprește modificarea.
  begin update public.nir set furnizor_nume = 'ALTUL' where id = id1; v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: paznicul a lăsat modificarea furnizorului unui NIR validat'; end if;
  begin update public.nir_linii set pret = 1 where nir_id = id1; v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: paznicul a lăsat modificarea unei linii a unui NIR validat'; end if;
  begin
    insert into public.nir_linii (nir_id, nr_crt, denumire, cod_saga, cant_receptionata, pret, valoare)
    values (id1, 9, 'X', 'X', 1, 1, 1);
    v_err := false;
  exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: paznicul a lăsat o linie nouă pe un NIR validat'; end if;
  begin delete from public.nir where id = id1; v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: paznicul a lăsat ștergerea unui NIR validat'; end if;
  begin update public.nir set numar = numar + 1 where id = id1; v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: paznicul a lăsat schimbarea numărului'; end if;

  -- Ștergerea mașinii din admin merge și după validare: NIR-ul păstrează descrierea copiată.
  delete from public.vehicles where id = v_veh;
  select * into x from public.nir where id = id1;
  if x.vehicul_id is not null or x.vehicul_descriere <> 'PROBA NIR' then
    raise exception 'VERIFICARE PICATĂ: după ștergerea mașinii NIR-ul are vehicul_id % și descrierea „%”', x.vehicul_id, x.vehicul_descriere;
  end if;
  n := n + 9;

  -- ----------------------------------------------------------
  -- 7. ANULAREA: cere motiv; anularea nu se retrage; ciorna se șterge
  -- ----------------------------------------------------------
  set local role authenticated;
  begin perform public.nir_anuleaza(id1, ' '); v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: anularea fără motiv a fost acceptată'; end if;
  r := public.nir_anuleaza(id1, 'probă de anulare');
  if (select status from public.nir where id = id1) <> 'anulat'
     or (select numar from public.nir where id = id1) <> v_start then
    raise exception 'VERIFICARE PICATĂ: după anulare starea nu e „anulat” sau numărul s-a pierdut';
  end if;
  begin perform public.nir_anuleaza(id2, 'ciornă'); v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: o ciornă a fost „anulată” în loc să fie ștearsă'; end if;
  r := public.nir_sterge_ciorna(id2);
  if exists (select 1 from public.nir where id = id2) then
    raise exception 'VERIFICARE PICATĂ: ciorna nu a fost ștearsă';
  end if;
  reset role;
  begin update public.nir set status = 'validat' where id = id1; v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: un NIR anulat a redevenit valid'; end if;
  n := n + 4;

  -- 8. Istoricul: creare, linii, validare, anulare, numărul următor — cu autorul
  if (select count(distinct actiune) from public.nir_istoric
       where nir_id = id1 and de = v_admin
         and actiune in ('creare', 'linii', 'draft → validat', 'validat → anulat')) <> 4
     or not exists (select 1 from public.nir_istoric where actiune = 'numar_urmator' and de = v_admin
                     and (dupa ->> 'urmator')::int = v_start)
     or not exists (select 1 from public.nir_istoric where nir_id = id2 and actiune = 'stergere') then
    raise exception 'VERIFICARE PICATĂ: istoricul nu are toate acțiunile (creare, linii, validare, anulare, numărul, ștergerea)';
  end if;
  n := n + 1;

  -- ----------------------------------------------------------
  -- 9. PERMISIUNI
  -- ----------------------------------------------------------
  -- Un utilizator logat fără rol de echipă: nu vede NIR-uri, nu poate salva.
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  set local role authenticated;
  select count(*) into v_cnt from public.nir;
  begin perform public.nir_salveaza('{}'::jsonb); v_err := false; exception when others then v_err := true; end;
  reset role;
  if v_cnt <> 0 or not v_err then
    raise exception 'VERIFICARE PICATĂ: un utilizator fără rol vede % NIR-uri sau a salvat unul', v_cnt;
  end if;
  n := n + 1;

  -- Contabilul (dacă există): vede NIR-urile, dar nu le scrie.
  if v_contab is not null then
    perform set_config('request.jwt.claim.sub', v_contab::text, true);
    set local role authenticated;
    select count(*) into v_cnt from public.nir where id = id1;
    begin perform public.nir_salveaza('{}'::jsonb); v_err := false; exception when others then v_err := true; end;
    if not v_err then reset role; raise exception 'VERIFICARE PICATĂ: contabilul a putut salva un NIR'; end if;
    begin perform public.nir_seteaza_serie(v_start + 5); v_err := false; exception when others then v_err := true; end;
    reset role;
    if v_cnt <> 1 or not v_err then
      raise exception 'VERIFICARE PICATĂ: contabilul nu vede NIR-ul (%) sau a putut schimba numărul următor', v_cnt;
    end if;
    n := n + 1;
  end if;

  -- Vizitatorul anonim: niciun drept pe tabele sau funcții; logații nu scriu direct.
  if has_table_privilege('anon', 'public.nir', 'select')
     or has_table_privilege('anon', 'public.nir_linii', 'select')
     or has_table_privilege('anon', 'public.nir_istoric', 'select')
     or has_table_privilege('anon', 'public.nir_serie', 'select')
     or has_table_privilege('anon', 'public.saga_nomenclator', 'select')
     or has_function_privilege('anon', 'public.nir_salveaza(jsonb)', 'execute')
     or has_function_privilege('anon', 'public.nir_valideaza(bigint)', 'execute')
     or has_function_privilege('anon', 'public.nir_anuleaza(bigint, text)', 'execute')
     or has_function_privilege('anon', 'public.nir_sterge_ciorna(bigint)', 'execute')
     or has_function_privilege('anon', 'public.nir_seteaza_serie(integer)', 'execute')
     or has_table_privilege('authenticated', 'public.nir', 'insert')
     or has_table_privilege('authenticated', 'public.nir_linii', 'update')
     or has_table_privilege('authenticated', 'public.nir_istoric', 'delete')
     or has_table_privilege('authenticated', 'public.nir_serie', 'update') then
    raise exception 'VERIFICARE PICATĂ: drepturi prea largi pe NIR pentru anon sau authenticated';
  end if;
  n := n + 1;

  raise exception 'REZULTAT OK: toate cele % verificări au trecut (NIR de probă cu numărul %, anulat). (Apare ca eroare intenționat: așa baza anulează tot — NIR-urile de probă, contorul, istoricul, mașina de probă.)',
    n, v_start;
end $$;

rollback;
