-- ============================================================
-- VERIFICAREA MIGRĂRII 64 — pe PRODUCȚIE, în tranzacție ANULATĂ.
-- Se încheie MEREU cu o eroare: „REZULTAT OK …” sau „VERIFICARE PICATĂ …”.
-- Nu rămâne nimic în bază (nici comanda de probă, nici stocul scăzut).
-- ============================================================
begin;

do $$
declare
  v_admin uuid;
  v_prod  record;
  v_loc   record;
  r       json;
  r2      json;
  n       int := 0;
begin
  select id into v_admin from public.profiles where role = 'admin' order by created_at limit 1;
  if v_admin is null then raise exception 'VERIFICARE PICATĂ: nu există niciun profil admin.'; end if;
  select id, stoc into v_prod from public.products where stoc > 0 order by id limit 1;
  if v_prod.id is null then raise exception 'VERIFICARE PICATĂ: nicio piesă pe stoc pentru probă.'; end if;
  select judet, localitate into v_loc from public.fan_localitati where judet = 'Neamt' order by localitate limit 1;

  -- A. Un anonim NU poate chema funcția.
  set local role anon;
  begin
    r := public.creeaza_comanda_rapida('proba-anon', 'olx', '{}'::jsonb, '[]'::jsonb, null);
    reset role;
    raise exception 'VERIFICARE PICATĂ: anon a putut chema creeaza_comanda_rapida';
  exception when insufficient_privilege then reset role;
  end;
  n := n + 1;

  -- B. Adminul creează o comandă.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'email', 'proba@verifica')::text, true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  set local role authenticated;
  r := public.creeaza_comanda_rapida('proba-verifica-64', 'olx',
        jsonb_build_object('nume', 'Proba Verificare', 'telefon', '0700000000', 'adresa', 'Str. Proba nr. 1',
                           'oras', v_loc.localitate, 'judet', 'Neamț'),
        jsonb_build_array(jsonb_build_object('id', v_prod.id, 'pret', 123.45, 'cantitate', 1)), 25);
  -- C. Aceeași cheie => aceeași comandă, nu una nouă.
  r2 := public.creeaza_comanda_rapida('proba-verifica-64', 'olx', '{}'::jsonb, '[]'::jsonb, null);
  reset role;
  if not coalesce((r->>'ok')::boolean, false) then raise exception 'VERIFICARE PICATĂ: comanda nu s-a creat: %', r->>'mesaj'; end if;
  n := n + 1;
  if (r2->>'id') is distinct from (r->>'id') or not coalesce((r2->>'existenta')::boolean, false) then
    raise exception 'VERIFICARE PICATĂ: a doua cerere cu aceeași cheie a dat altă comandă: %', r2;
  end if;
  n := n + 1;

  -- D. Totalul = piesele (transportul NU intră), status confirmată, sursa olx, livrare stabilită.
  if not exists (select 1 from public.orders where id = (r->>'id')::bigint
                   and total = 123.45 and subtotal = 123.45 and livrare = 25 and status = 'confirmata'
                   and sursa = 'olx' and livrare_stabilit_la is not null and numar like 'AP-%') then
    raise exception 'VERIFICARE PICATĂ: comanda nu are totalul / statusul / sursa așteptate.';
  end if;
  n := n + 1;

  -- E. Stocul a scăzut (triggerul existent).
  if (select stoc from public.products where id = v_prod.id) <> v_prod.stoc - 1 then
    raise exception 'VERIFICARE PICATĂ: stocul nu a scăzut.';
  end if;
  n := n + 1;

  -- F. O localitate care nu e la FAN e refuzată.
  set local role authenticated;
  r := public.creeaza_comanda_rapida('proba-verifica-64-b', 'olx',
        jsonb_build_object('nume', 'X', 'telefon', '0700000000', 'adresa', 'Y', 'oras', 'Localitate Inexistenta', 'judet', 'Neamt'),
        jsonb_build_array(jsonb_build_object('id', v_prod.id, 'pret', 1, 'cantitate', 1)), null);
  reset role;
  if coalesce((r->>'ok')::boolean, false) then raise exception 'VERIFICARE PICATĂ: a acceptat o localitate inexistentă.'; end if;
  n := n + 1;

  -- G. Căutarea după telefon găsește comanda de probă, oricum e scris numărul.
  set local role authenticated;
  if not exists (select 1 from public.client_dupa_telefon('+40 700 000 000') where nume = 'Proba Verificare') then
    reset role; raise exception 'VERIFICARE PICATĂ: client_dupa_telefon nu găsește comanda de probă.';
  end if;
  reset role;
  n := n + 1;

  raise exception 'REZULTAT OK: toate cele % verificări au trecut. (Apare ca eroare intenționat: așa baza anulează tot.)', n;
end $$;

rollback;
