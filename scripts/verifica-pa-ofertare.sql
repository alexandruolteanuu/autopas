-- ============================================================
-- VERIFICAREA MIGRĂRII 68 — pe PRODUCȚIE, în tranzacție ANULATĂ.
-- Se încheie MEREU cu o eroare: „REZULTAT OK …” sau „VERIFICARE PICATĂ …”. Nu rămâne nimic în bază.
-- Cererile de probă au numere peste 9.000.000.000.000.
-- ============================================================
begin;

do $$
declare
  c1 constant bigint := 9000000000001; c2 constant bigint := 9000000000002;
  v_admin uuid; v_prod bigint; v_of bigint; v_p bigint; k int; n int := 0; t text; x record;
begin
  select id into v_admin from public.profiles where role = 'admin' order by created_at limit 1;
  select id into v_prod from public.products order by id limit 1;
  if v_admin is null or v_prod is null then raise exception 'VERIFICARE PICATĂ: nu există admin sau piese.'; end if;

  insert into public.pa_cereri (id, url, vin, oras, judet, raw_json) values
    (c1, 'https://www.pieseauto.ro/proba-1', 'VINPROBA1', 'Roman', 'Neamt', '{"vin":"VINPROBA1"}'),
    (c2, 'https://www.pieseauto.ro/proba-2', 'VINPROBA2', 'Roman', 'Neamt', '{"vin":"VINPROBA2"}');
  insert into public.pa_cereri_piese (cerere_id, text) values (c1, 'far stanga') returning id into v_p;
  insert into public.pa_potriviri (cerere_piesa_id, product_id, scor, decizie) values (v_p, v_prod, 100, 'auto');

  -- 1. A doua ofertă la aceeași cerere e refuzată, chiar dacă prima a eșuat.
  insert into public.pa_oferte (cerere_id, mod, stare) values (c1, 'manual', 'esuata') returning id into v_of;
  begin
    insert into public.pa_oferte (cerere_id, mod) values (c1, 'auto');
    raise exception using errcode = 'P0002', message = 'VERIFICARE PICATĂ: a doua ofertă la aceeași cerere a trecut.';
  exception when unique_violation then n := n + 1; end;

  -- 2. Aceeași piesă de două ori în aceeași ofertă: refuzată.
  insert into public.pa_oferte_linii (oferta_id, cerere_piesa_id, product_id, titlu, pret) values (v_of, v_p, v_prod, 'Proba', 100);
  begin
    insert into public.pa_oferte_linii (oferta_id, product_id, titlu, pret) values (v_of, v_prod, 'Proba', 100);
    raise exception using errcode = 'P0002', message = 'VERIFICARE PICATĂ: aceeași piesă de două ori în ofertă.';
  exception when unique_violation then n := n + 1; end;

  -- 3. O cerere cu ofertă nu se poate șterge.
  begin
    delete from public.pa_cereri where id = c1;
    raise exception using errcode = 'P0002', message = 'VERIFICARE PICATĂ: cererea cu ofertă s-a șters.';
  exception when foreign_key_violation then n := n + 1; end;

  -- 4. Pauza sub 45 de secunde e refuzată.
  begin
    update public.pa_setari set pauza_min_secunde = 10 where unic;
    raise exception using errcode = 'P0002', message = 'VERIFICARE PICATĂ: pauza de 10 secunde a trecut.';
  exception when check_violation then n := n + 1; end;

  -- 5. 90 de zile: cererea veche pierde VIN-ul, localitatea și copia brută; cea nouă, nu.
  --    (Data primei vederi nu se poate modifica, deci cererea veche se inserează direct veche.)
  insert into public.pa_cereri (id, url, vin, oras, judet, raw_json, prima_vazuta_la)
  values (9000000000003, 'https://www.pieseauto.ro/proba-3', 'VINPROBA3', 'Roman', 'Neamt', '{"a":1}', now() - interval '91 days');
  perform public.pa_sterge_date_personale();
  select * into x from public.pa_cereri where id = 9000000000003;
  if x.vin is not null or x.oras is not null or x.judet is not null or x.raw_json is not null or x.date_sterse_la is null then
    raise exception 'VERIFICARE PICATĂ: datele de peste 90 de zile n-au fost șterse.';
  end if;
  if (select vin from public.pa_cereri where id = c2) is distinct from 'VINPROBA2' then
    raise exception 'VERIFICARE PICATĂ: s-au șters date mai noi de 90 de zile.';
  end if;
  n := n + 1;

  -- 6. Recitirea cererii vechi nu readuce VIN-ul.
  update public.pa_cereri set vin = 'VINPROBA3', oras = 'Roman', raw_json = '{"a":1}', nr_oferte = 4 where id = 9000000000003;
  select * into x from public.pa_cereri where id = 9000000000003;
  if x.vin is not null or x.oras is not null or x.raw_json is not null or x.nr_oferte <> 4 then
    raise exception 'VERIFICARE PICATĂ: recitirea a readus datele șterse.';
  end if;
  n := n + 1;

  -- 7. Anonimul nu are niciun drept, pe nicio tabelă; echipa nu poate chema ștergerea.
  foreach t in array array['pa_dispozitive','pa_setari','pa_cereri','pa_cereri_piese','pa_potriviri','pa_oferte','pa_oferte_linii','pa_jurnal'] loop
    if has_table_privilege('anon', 'public.' || t, 'select, insert, update, delete, truncate')
       or has_table_privilege('authenticated', 'public.' || t, 'insert, delete, truncate')
       or (t <> 'pa_setari' and has_table_privilege('authenticated', 'public.' || t, 'update')) then
      raise exception 'VERIFICARE PICATĂ: drepturi prea largi pe %.', t;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.pa_sterge_date_personale()', 'execute')
     or has_function_privilege('authenticated', 'public.pa_sterge_date_personale()', 'execute') then
    raise exception 'VERIFICARE PICATĂ: ștergerea datelor poate fi chemată din browser.';
  end if;
  n := n + 1;

  -- 8. Un cont care nu e din echipă nu vede nimic și nu schimbă setările.
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', (current_setting('request.jwt.claims')::json->>'sub'), true);
  set local role authenticated;
  select (select count(*) from public.pa_cereri) + (select count(*) from public.pa_setari) into k;
  update public.pa_setari set pornit = true where unic;
  if k <> 0 or found then reset role; raise exception 'VERIFICARE PICATĂ: un client vede cererile sau schimbă setările.'; end if;
  reset role;
  n := n + 1;

  -- 9. Adminul vede cererile și poate schimba setările.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  set local role authenticated;
  select count(*) into k from public.pa_cereri where id in (c1, c2);
  update public.pa_setari set actualizat_la = now() where unic;
  if k <> 2 or not found then reset role; raise exception 'VERIFICARE PICATĂ: adminul nu vede cererile sau nu poate schimba setările.'; end if;
  reset role;
  n := n + 1;

  -- 10. Programul zilnic de ștergere există, o singură dată.
  if (select count(*) from cron.job where jobname = 'pa-date-personale') <> 1 then
    raise exception 'VERIFICARE PICATĂ: programul zilnic lipsește.';
  end if;
  n := n + 1;

  raise exception 'REZULTAT OK: toate cele % verificări ale migrării 68 au trecut. (Apare ca eroare intenționat; nu s-a schimbat nimic.)', n;
end $$;

rollback;
