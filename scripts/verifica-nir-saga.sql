-- ============================================================
-- VERIFICĂRILE MIGRĂRII 62 (supabase/nir-saga.sql) — coada NIR → SAGA
--
-- Se rulează după migrarea 62, din Supabase → SQL Editor: lipești tot → Run. Merge pe PRODUCȚIE.
-- NU trimite nimic în SAGA și NU cheamă ceasul (nicio cerere web). NU LASĂ NIMIC ÎN BAZĂ: NIR-uri
-- de probă pe un număr foarte mare, setarea „Saga — NIR” schimbată temporar — totul între BEGIN și
-- ROLLBACK, iar blocul se termină ÎNTOTDEAUNA cu o eroare, care anulează tot.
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
  a1       bigint;
  v_start  int;
  id1      bigint;   -- validat cu trimiterea automată pornită
  id2      bigint;   -- validat cu ea oprită
  r        json;
  v_tok    uuid;
  v_t2     uuid;
  v_err    boolean;
  v_msg    text;
  x        public.nir%rowtype;
begin
  select id into v_admin from public.profiles where role = 'admin' order by created_at limit 1;
  if v_admin is null then raise exception 'VERIFICARE PICATĂ: nu există niciun profil admin pentru probă.'; end if;
  select id into a1 from public.saga_nomenclator where activ order by ordine, id limit 1;
  v_start := coalesce((select max(numar) from public.nir), 0) + 1000000;

  -- Trimiterea automată PORNITĂ, temporar (rândul `integrari` există pe producție).
  update public.settings set valoare = jsonb_set(coalesce(valoare, '{}'::jsonb), '{nir}',
    coalesce(valoare -> 'nir', '{}'::jsonb) || '{"activ": true}'::jsonb) where cheie = 'integrari';

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  r := public.nir_seteaza_serie(v_start);
  r := public.nir_salveaza(jsonb_build_object('furnizor_nume', 'PROBA VERIFICARE NIR SAGA',
    'linii', jsonb_build_array(jsonb_build_object('nomenclator_id', a1, 'cant_receptionata', '1', 'pret', '100'))));
  id1 := (r ->> 'id')::bigint;

  -- 1. Ciorna nu se trimite
  begin perform public.nir_porneste_trimiterea(id1); v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: o ciornă a pornit spre SAGA'; end if;
  n := n + 1;

  -- 2. Validarea cu trimiterea automată pornită → în coadă
  r := public.nir_valideaza(id1);
  select * into x from public.nir where id = id1;
  if x.saga_reincearca_la is null or x.status <> 'validat' then
    raise exception 'VERIFICARE PICATĂ: cu „Saga — NIR” activă, NIR-ul validat nu a intrat în coadă';
  end if;
  n := n + 1;

  -- 3. Cu ea oprită → validat, dar NU în coadă
  reset role;
  update public.settings set valoare = jsonb_set(valoare, '{nir,activ}', 'false'::jsonb) where cheie = 'integrari';
  set local role authenticated;
  r := public.nir_salveaza(jsonb_build_object('furnizor_nume', 'PROBA VERIFICARE NIR SAGA',
    'linii', jsonb_build_array(jsonb_build_object('nomenclator_id', a1, 'cant_receptionata', '2', 'pret', '5'))));
  id2 := (r ->> 'id')::bigint;
  r := public.nir_valideaza(id2);
  if (select saga_reincearca_la from public.nir where id = id2) is not null then
    raise exception 'VERIFICARE PICATĂ: cu trimiterea automată oprită, NIR-ul a intrat totuși în coadă';
  end if;
  n := n + 1;

  -- 4. Butonul: dă un lacăt; a doua apăsare imediată e refuzată
  r := public.nir_porneste_trimiterea(id2);
  v_tok := (r ->> 'token')::uuid;
  if v_tok is null or (select saga_lacat_de from public.nir where id = id2) <> v_tok then
    raise exception 'VERIFICARE PICATĂ: „Trimite în SAGA” nu a dat lacătul';
  end if;
  begin perform public.nir_porneste_trimiterea(id2); v_err := false; exception when others then v_err := true; v_msg := sqlerrm; end;
  if not v_err or v_msg not like '%chiar acum%' then
    raise exception 'VERIFICARE PICATĂ: a doua apăsare pe „Trimite” cât se trimite a fost acceptată (%)', v_msg;
  end if;
  -- Anularea e refuzată cât se trimite
  begin perform public.nir_anuleaza(id2, 'probă'); v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: un NIR a fost anulat chiar în timpul trimiterii'; end if;
  n := n + 3;

  -- Drepturi: utilizatorul logat NU poate lua lacătul motorului, nici scrie încercări.
  begin perform public.nir_saga_ia(id2, null); v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: utilizatorul logat a putut lua lacătul motorului'; end if;
  begin insert into public.nir_incercari (nir_id) values (id2); v_err := false; exception when others then v_err := true; end;
  if not v_err then raise exception 'VERIFICARE PICATĂ: utilizatorul logat a scris în nir_incercari'; end if;
  n := n + 2;
  reset role;

  -- 5. Lacătul motorului (ca serverul): cu tokenul merge; fără token, NU cât e luat
  if public.nir_saga_ia(id2, v_tok) is distinct from v_tok then
    raise exception 'VERIFICARE PICATĂ: motorul nu a continuat cu tokenul butonului';
  end if;
  if public.nir_saga_ia(id2, null) is not null then
    raise exception 'VERIFICARE PICATĂ: ceasul a luat un NIR blocat de buton';
  end if;
  -- lacătul expirat → ceasul îl poate lua
  update public.nir set saga_lacat_pana = now() - interval '1 second' where id = id2;
  v_t2 := public.nir_saga_ia(id2, null);
  if v_t2 is null or v_t2 = v_tok then
    raise exception 'VERIFICARE PICATĂ: ceasul nu a luat NIR-ul după expirarea lacătului';
  end if;
  n := n + 3;

  -- 6. Motorul îl marchează trimis (cum face serverul) → nu se mai trimite din aplicație
  update public.nir set status = 'trimis_saga', saga_trimis_la = now(), saga_reincearca_la = null,
    saga_lacat_de = null, saga_lacat_pana = null where id = id2 and saga_lacat_de = v_t2;
  if (select status from public.nir where id = id2) <> 'trimis_saga' then
    raise exception 'VERIFICARE PICATĂ: paznicul nu a lăsat trecerea validat → trimis_saga';
  end if;
  if public.nir_saga_ia(id2, null) is not null then
    raise exception 'VERIFICARE PICATĂ: un NIR trimis a fost luat din nou de ceas';
  end if;
  set local role authenticated;
  begin perform public.nir_porneste_trimiterea(id2); v_err := false; exception when others then v_err := true; v_msg := sqlerrm; end;
  if not v_err or v_msg not like '%deja în SAGA%' then
    raise exception 'VERIFICARE PICATĂ: un NIR deja în SAGA a pornit din nou (%)', v_msg;
  end if;
  n := n + 3;

  -- 7. Eroarea se poate retrimite; anularea scoate din coadă
  reset role;
  update public.nir set status = 'eroare_saga', saga_eroare = 'probă', saga_reincearca_la = null where id = id1;
  set local role authenticated;
  r := public.nir_porneste_trimiterea(id1);
  select * into x from public.nir where id = id1;
  if x.status <> 'validat' or x.saga_eroare is not null or x.saga_reincearca_la is null then
    raise exception 'VERIFICARE PICATĂ: „Retrimite” nu a pus NIR-ul înapoi în coadă';
  end if;
  reset role;
  update public.nir set saga_lacat_pana = null, saga_lacat_de = null where id = id1;
  set local role authenticated;
  r := public.nir_anuleaza(id1, 'probă anulare');
  if (select saga_reincearca_la from public.nir where id = id1) is not null then
    raise exception 'VERIFICARE PICATĂ: anularea nu a scos NIR-ul din coadă';
  end if;
  reset role;
  if public.nir_saga_ia(id1, null) is not null then
    raise exception 'VERIFICARE PICATĂ: ceasul a luat un NIR anulat';
  end if;
  n := n + 3;

  -- 8. Drepturi și ceas
  if has_function_privilege('anon', 'public.nir_porneste_trimiterea(bigint)', 'execute')
     or has_function_privilege('authenticated', 'public.nir_saga_ia(bigint, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.saga_ceas_nir()', 'execute')
     or has_function_privilege('anon', 'public.saga_ceas_nir()', 'execute')
     or has_table_privilege('anon', 'public.nir_incercari', 'select')
     or has_table_privilege('authenticated', 'public.nir_incercari', 'insert')
     or has_table_privilege('authenticated', 'public.nir_trezire', 'select') then
    raise exception 'VERIFICARE PICATĂ: drepturi prea largi pe trimiterea NIR';
  end if;
  if not exists (select 1 from cron.job where jobname = 'saga-coada-nir' and command like '%saga_ceas_nir%') then
    raise exception 'VERIFICARE PICATĂ: programul pg_cron „saga-coada-nir” lipsește';
  end if;
  n := n + 2;

  raise exception 'REZULTAT OK: toate cele % verificări au trecut (NIR-uri de probă cu numerele % și %). (Apare ca eroare intenționat: așa baza anulează tot — NIR-urile de probă, contorul, setarea.)',
    n, v_start, v_start + 1;
end $$;

rollback;
