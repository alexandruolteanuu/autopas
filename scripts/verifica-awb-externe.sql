-- ============================================================
-- VERIFICAREA MIGRĂRII 65 — pe PRODUCȚIE, în tranzacție ANULATĂ.
-- Se încheie MEREU cu o eroare: „REZULTAT OK …” sau „VERIFICARE PICATĂ …”.
-- AWB-urile de probă încep cu 999999 (nu există la FAN). Nu rămâne nimic în bază.
-- ============================================================
begin;

do $$
declare
  v_admin uuid;
  v_prod  record;
  v_tinta bigint;
  v_numar text;
  r       json;
  n       int := 0;
begin
  select id into v_admin from public.profiles where role = 'admin' order by created_at limit 1;
  select id, stoc into v_prod from public.products where stoc > 0 order by id limit 1;
  if v_admin is null or v_prod.id is null then raise exception 'VERIFICARE PICATĂ: lipsește un admin sau o piesă pe stoc.'; end if;

  -- A. Echipa (authenticated) NU poate chema funcția de server.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'email', 'proba@verifica')::text, true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  set local role authenticated;
  begin
    r := public.inregistreaza_awb_extern('{"awb":"9999990000001"}'::jsonb);
    reset role;
    raise exception 'VERIFICARE PICATĂ: un utilizator autentificat a putut chema inregistreaza_awb_extern';
  exception when insufficient_privilege then reset role;
  end;
  n := n + 1;

  -- B. AWB necunoscut, fără referință -> comandă nouă „de_completat”, sursa selfawb, fără e-mail.
  r := public.inregistreaza_awb_extern(jsonb_build_object('awb', '9999990000002', 'data', '2026-12-15 10:00:00',
        'ramburs', 150, 'nume', 'Proba Borderou', 'telefon', '0700000000', 'judet', 'Neamt',
        'localitate', 'Bistrita', 'strada', 'Str. Proba 1', 'colete', 1, 'greutate', 5));
  if r->>'rezultat' <> 'creat' then raise exception 'VERIFICARE PICATĂ: B a dat %', r; end if;
  if not exists (select 1 from public.orders where id = (r->>'id')::bigint and status = 'de_completat'
                   and sursa = 'selfawb' and email = '' and total = 0 and (awb_date->>'ramburs')::numeric = 150) then
    raise exception 'VERIFICARE PICATĂ: comanda din borderou nu are forma așteptată.';
  end if;
  n := n + 1;

  -- C. A doua rulare cu același AWB -> „exista”, nicio comandă nouă.
  if public.inregistreaza_awb_extern('{"awb":"9999990000002"}'::jsonb)->>'rezultat' <> 'exista' then
    raise exception 'VERIFICARE PICATĂ: a doua rulare n-a recunoscut AWB-ul.';
  end if;
  if (select count(*) from public.orders where awb = '9999990000002') <> 1 then raise exception 'VERIFICARE PICATĂ: AWB dublat.'; end if;
  n := n + 1;

  -- D. Referința din conținut -> se leagă de comanda existentă fără AWB.
  insert into public.orders (numar, nume, email, telefon, adresa, oras, judet, curier, plata, subtotal, livrare, total, status)
  values ('AP-2099-99999', 'Proba Legare', '', '0700000001', 'x', 'Bistrita', 'Neamt', 'fan', 'ramburs', 10, 0, 10, 'confirmata')
  returning id into v_tinta;
  r := public.inregistreaza_awb_extern(jsonb_build_object('awb', '9999990000003', 'continut', 'AP-2099-99999 piese auto', 'ramburs', 10));
  if r->>'rezultat' <> 'legat' or (r->>'id')::bigint <> v_tinta
     or (select awb from public.orders where id = v_tinta) <> '9999990000003' then
    raise exception 'VERIFICARE PICATĂ: legarea după referință n-a mers: %', r;
  end if;
  n := n + 1;

  -- E. Completarea pieselor (ca echipă): total = piesele, status confirmata, stocul scade.
  set local role authenticated;
  r := public.completeaza_comanda_selfawb((select id from public.orders where awb = '9999990000002'),
        jsonb_build_array(jsonb_build_object('id', v_prod.id, 'pret', 150, 'cantitate', 1)));
  reset role;
  if not coalesce((r->>'ok')::boolean, false) then raise exception 'VERIFICARE PICATĂ: completarea a dat %', r; end if;
  if not exists (select 1 from public.orders where awb = '9999990000002' and status = 'confirmata' and total = 150) then
    raise exception 'VERIFICARE PICATĂ: comanda completată nu are total 150 / status confirmata.';
  end if;
  if (select stoc from public.products where id = v_prod.id) <> v_prod.stoc - 1 then raise exception 'VERIFICARE PICATĂ: stocul nu a scăzut.'; end if;
  n := n + 1;

  -- F. A doua completare e refuzată.
  set local role authenticated;
  r := public.completeaza_comanda_selfawb((select id from public.orders where awb = '9999990000002'),
        jsonb_build_array(jsonb_build_object('id', v_prod.id, 'pret', 1, 'cantitate', 1)));
  reset role;
  if coalesce((r->>'ok')::boolean, false) then raise exception 'VERIFICARE PICATĂ: a doua completare a trecut.'; end if;
  n := n + 1;

  raise exception 'REZULTAT OK: toate cele % verificări au trecut. (Apare ca eroare intenționat: așa baza anulează tot.)', n;
end $$;

rollback;
