-- ============================================================
-- VERIFICAREA MIGRĂRII 67 — pe PRODUCȚIE, în tranzacție ANULATĂ.
-- Se încheie MEREU cu o eroare: „REZULTAT OK …” sau „VERIFICARE PICATĂ …”.
-- Nu rămâne nimic în bază (nici comenzile de probă, nici stocul scăzut).
-- ============================================================
begin;

do $$
declare
  v_admin uuid;
  v_prod  record;
  v_loc   record;
  v_sursa text;
  r       json;
  n       int := 0;
begin
  select id into v_admin from public.profiles where role = 'admin' order by created_at limit 1;
  if v_admin is null then raise exception 'VERIFICARE PICATĂ: nu există niciun profil admin.'; end if;
  select id, stoc into v_prod from public.products where stoc > 0 order by stoc desc, id limit 1;
  if v_prod.id is null then raise exception 'VERIFICARE PICATĂ: nicio piesă pe stoc pentru probă.'; end if;
  select judet, localitate into v_loc from public.fan_localitati where judet = 'Neamt' order by localitate limit 1;

  -- A. Anonimul tot nu poate chema funcția (drepturile au rămas după rescriere).
  if has_function_privilege('anon', 'public.creeaza_comanda_rapida(text,text,jsonb,jsonb,numeric)', 'execute') then
    raise exception 'VERIFICARE PICATĂ: anon poate chema creeaza_comanda_rapida.';
  end if;
  n := n + 1;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'email', 'proba@verifica')::text, true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- B. Fiecare sursă nouă trece, cu totalul = piesele și stocul scăzut. Stocul se pune la
  --    loc între probe (totul se anulează oricum la final).
  foreach v_sursa in array array['pieseauto', 'dezro', 'olx'] loop
    set local role authenticated;
    r := public.creeaza_comanda_rapida('proba-verifica-67-' || v_sursa, v_sursa,
          jsonb_build_object('nume', 'Proba Verificare', 'telefon', '0700000000', 'adresa', 'Str. Proba nr. 1',
                             'oras', v_loc.localitate, 'judet', 'Neamt'),
          jsonb_build_array(jsonb_build_object('id', v_prod.id, 'pret', 50, 'cantitate', 1)), 25);
    reset role;
    if not coalesce((r->>'ok')::boolean, false) then
      raise exception 'VERIFICARE PICATĂ: sursa % e refuzată: %', v_sursa, r->>'mesaj';
    end if;
    if not exists (select 1 from public.orders where id = (r->>'id')::bigint and sursa = v_sursa
                     and total = 50 and status = 'confirmata' and awb is null) then
      raise exception 'VERIFICARE PICATĂ: comanda cu sursa % nu arată cum trebuie.', v_sursa;
    end if;
    if (select stoc from public.products where id = v_prod.id) <> v_prod.stoc - 1 then
      raise exception 'VERIFICARE PICATĂ: stocul nu a scăzut la sursa %.', v_sursa;
    end if;
    update public.products set stoc = v_prod.stoc where id = v_prod.id;
    n := n + 1;
  end loop;

  -- C. O sursă inventată e refuzată în continuare.
  set local role authenticated;
  r := public.creeaza_comanda_rapida('proba-verifica-67-x', 'inventata', '{}'::jsonb, '[]'::jsonb, null);
  reset role;
  if coalesce((r->>'ok')::boolean, false) then raise exception 'VERIFICARE PICATĂ: a acceptat o sursă inventată.'; end if;
  n := n + 1;

  raise exception 'REZULTAT OK: toate cele % verificări au trecut. (Apare ca eroare intenționat: așa baza anulează tot.)', n;
end $$;

rollback;
