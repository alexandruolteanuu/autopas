-- ============================================================
-- VERIFICAREA MIGRĂRII 66 — pe PRODUCȚIE, în tranzacție ANULATĂ.
-- Se încheie MEREU cu o eroare: „REZULTAT OK …” sau „VERIFICARE PICATĂ …”.
-- Comenzile și AWB-urile de probă (AP-2099-…, 9999991…) nu rămân în bază.
-- ============================================================
begin;

do $$
declare
  v_admin uuid; o1 bigint; o2 bigint; o3 bigint; v_d bigint; v_l3 bigint; r json; n int := 0;
  v_linii jsonb;
begin
  select id into v_admin from public.profiles where role = 'admin' order by created_at limit 1;
  if v_admin is null then raise exception 'VERIFICARE PICATĂ: nu există niciun profil admin.'; end if;

  insert into public.orders (numar, nume, email, telefon, adresa, oras, judet, curier, plata, subtotal, livrare, total, status, awb, awb_date)
  values ('AP-2099-99991', 'Proba Unu', '', '0700000000', 'x', 'Bistrita', 'Neamt', 'fan', 'ramburs', 100, 0, 100, 'expediata', '9999991000001', '{"ramburs":100}')
  returning id into o1;
  insert into public.orders (numar, nume, email, telefon, adresa, oras, judet, curier, plata, subtotal, livrare, total, status, awb)
  values ('AP-2099-99992', 'Proba Doi', '', '0700000000', 'x', 'Bistrita', 'Neamt', 'fan', 'ramburs', 80, 0, 80, 'expediata', '9999991000002')
  returning id into o2;
  insert into public.orders (numar, nume, email, telefon, adresa, oras, judet, curier, plata, subtotal, livrare, total, status)
  values ('AP-2099-99993', 'Proba Trei', '', '0700000000', 'x', 'Bistrita', 'Neamt', 'fan', 'ramburs', 50, 0, 50, 'expediata')
  returning id into o3;
  v_linii := jsonb_build_array(
    jsonb_build_object('awb', '9999991000001', 'suma', 100, 'comanda_id', o1, 'metoda', 'awb'),
    jsonb_build_object('awb', '9999991000002', 'suma', 90,  'comanda_id', o2, 'metoda', 'awb'),
    jsonb_build_object('awb', '9999991000009', 'suma', 50));

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'email', 'proba@verifica')::text, true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  set local role authenticated;

  -- A. Totalul din antet ≠ suma liniilor → refuzat.
  r := public.importa_decont_fan('{"data_virament":"2099-01-01","total":999,"sursa":"fisier"}'::jsonb, v_linii);
  if coalesce((r->>'ok')::boolean, true) then reset role; raise exception 'VERIFICARE PICATĂ: totalul greșit a trecut.'; end if;
  n := n + 1;

  -- B. Importul: potrivit / diferenta_suma / neasociat.
  r := public.importa_decont_fan('{"data_virament":"2099-01-01","total":240,"nr_colete":3,"sursa":"fisier","nume_fisier":"proba.xls"}'::jsonb, v_linii);
  v_d := (r->>'id')::bigint;
  if not coalesce((r->>'ok')::boolean, false) or coalesce((r->>'existent')::boolean, true) then reset role; raise exception 'VERIFICARE PICATĂ: importul: %', r; end if;
  if (select stare from public.fan_decont_linii where awb = '9999991000001') <> 'potrivit'
     or (select stare from public.fan_decont_linii where awb = '9999991000002') <> 'diferenta_suma'
     or (select stare from public.fan_decont_linii where awb = '9999991000009') <> 'neasociat' then
    reset role; raise exception 'VERIFICARE PICATĂ: stările liniilor nu sunt potrivit / diferenta_suma / neasociat.';
  end if;
  n := n + 1;

  -- C. Reimportul și același virament „din API” nu dublează.
  r := public.importa_decont_fan('{"data_virament":"2099-01-01","total":240,"nr_colete":3,"sursa":"fisier"}'::jsonb, v_linii);
  if not coalesce((r->>'existent')::boolean, false) then reset role; raise exception 'VERIFICARE PICATĂ: reimportul: %', r; end if;
  r := public.importa_decont_fan('{"data_virament":"2099-01-01","sursa":"api"}'::jsonb, v_linii);
  if not coalesce((r->>'existent')::boolean, false) then reset role; raise exception 'VERIFICARE PICATĂ: același virament din API: %', r; end if;
  n := n + 1;

  -- D. Asocierea manuală a liniei neasociate.
  select id into v_l3 from public.fan_decont_linii where awb = '9999991000009';
  r := public.asociaza_linie_decont(v_l3, o3);
  if r->>'stare' is distinct from 'potrivit' then reset role; raise exception 'VERIFICARE PICATĂ: asocierea manuală: %', r; end if;
  n := n + 1;

  -- E. Rezumatul (view) și comenzile marcate încasate.
  if (select potrivite || '/' || diferente || '/' || neasociate from public.fan_decontari_rezumat where id = v_d) <> '2/1/0' then
    reset role; raise exception 'VERIFICARE PICATĂ: rezumatul nu e 2/1/0.';
  end if;
  reset role;
  if (select count(*) from public.orders where id in (o1, o2, o3) and fan_decont_id = v_d and ramburs_incasat_la is not null) <> 3 then
    raise exception 'VERIFICARE PICATĂ: comenzile n-au primit decontul și data încasării.';
  end if;
  n := n + 1;

  -- F. anon nu poate importa.
  set local role anon;
  begin
    r := public.importa_decont_fan('{}'::jsonb, '[]'::jsonb);
    reset role; raise exception 'VERIFICARE PICATĂ: anon a putut chema importul.';
  exception when insufficient_privilege then reset role;
  end;
  n := n + 1;

  raise exception 'REZULTAT OK: toate cele % verificări au trecut. (Apare ca eroare intenționat: așa baza anulează tot.)', n;
end $$;

rollback;
