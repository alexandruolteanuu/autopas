-- ============================================================
-- ANULAREA MIGRĂRII 67 (supabase/comanda-rapida-surse.sql) — DOAR LA NEVOIE
-- Pune la loc funcția și lista de surse din migrarea 64. REFUZĂ dacă există deja comenzi
-- cu sursa pieseauto / dezro. Fără `cascade`. Se rulează de proprietar, din SQL Editor.
-- ============================================================
begin;

do $$
begin
  if exists (select 1 from public.orders where sursa in ('pieseauto', 'dezro')) then
    raise exception 'OPRIT: există comenzi cu sursa pieseauto.ro / dez.ro. Anularea le-ar lăsa fără sursă validă; nu se face.';
  end if;
end $$;

do $$
declare v text;
begin
  -- Fără „\r”: SQL Editor-ul de pe Windows salvează funcțiile cu CRLF.
  select md5(replace(prosrc, E'\r', '')) into v from pg_proc
   where oid = to_regprocedure('public.creeaza_comanda_rapida(text,text,jsonb,jsonb,numeric)');
  if v is null then
    raise exception 'OPRIT: creeaza_comanda_rapida nu există — migrarea 64 nu e rulată.';
  end if;
  if v not in ('b1f9126cb7d3652a612a863c4a43d2b8', 'b2f8a726cb71da2917ce242c47a8e033') then
    raise exception 'OPRIT: creeaza_comanda_rapida din bază diferă de versiunea din git (amprenta fără CR: %). Nu se rescrie nimic. Trimite textul funcției (select pg_get_functiondef(''public.creeaza_comanda_rapida(text,text,jsonb,jsonb,numeric)''::regprocedure)) pentru comparare.', v;
  end if;
end $$;

alter table public.orders drop constraint if exists orders_sursa_valori;
alter table public.orders add constraint orders_sursa_valori
  check (sursa in ('site', 'olx', 'telefon', 'facebook', 'altele', 'selfawb'));

create or replace function public.creeaza_comanda_rapida(
  p_cheie     text,
  p_sursa     text,
  p_client    jsonb,
  p_items     jsonb,
  p_transport numeric default null
) returns json
language plpgsql security definer set search_path = public as $fn$
declare
  it         jsonb;
  prod       record;
  v_existent record;
  v_subtotal numeric(10,2) := 0;
  v_pret     numeric(10,2);
  v_cant     int;
  v_numar    text;
  v_id       bigint;
  v_transport numeric(10,2);
  v_autor    text := coalesce(auth.jwt()->>'email', 'echipa');
begin
  if not is_staff() then
    return json_build_object('ok', false, 'mesaj', 'Doar echipa poate crea comenzi din admin.');
  end if;
  if coalesce(trim(p_cheie), '') = '' or length(p_cheie) > 100 then
    return json_build_object('ok', false, 'mesaj', 'Lipsește cheia cererii. Reîncarcă pagina.');
  end if;

  -- Două cereri cu aceeași cheie (dublu-clic) se așteaptă una pe alta aici;
  -- a doua găsește comanda primei și o întoarce.
  perform pg_advisory_xact_lock(hashtext('comanda_rapida:' || p_cheie));
  select id, numar, awb into v_existent from orders where cheie_idempotenta = p_cheie;
  if found then
    return json_build_object('ok', true, 'existenta', true,
      'id', v_existent.id, 'numar', v_existent.numar, 'awb', v_existent.awb);
  end if;

  if p_sursa is null or p_sursa not in ('olx', 'telefon', 'facebook', 'altele') then
    return json_build_object('ok', false, 'mesaj', 'Sursa comenzii trebuie să fie OLX, Telefon, Facebook sau Altele.');
  end if;
  if coalesce(trim(p_client->>'nume'), '') = ''
     or coalesce(trim(p_client->>'telefon'), '') = ''
     or coalesce(trim(p_client->>'adresa'), '') = ''
     or coalesce(trim(p_client->>'oras'), '') = ''
     or coalesce(trim(p_client->>'judet'), '') = '' then
    return json_build_object('ok', false, 'mesaj', 'Completează numele, telefonul, adresa, localitatea și județul.');
  end if;
  if char_length(coalesce(trim(p_client->>'observatii'), '')) > 1000 then
    return json_build_object('ok', false, 'mesaj', 'Observațiile pot avea cel mult 1.000 de caractere.');
  end if;
  -- Localitatea trebuie să fie din nomenclatorul FAN (altfel AWB-ul pică).
  -- Comparația e fără diacritice, ca în lib/fancourier.ts (`faraDiacritice`).
  if exists (select 1 from fan_localitati limit 1) and not exists (
    select 1 from fan_localitati
     where text_cautare(judet) = text_cautare(trim(p_client->>'judet'))
       and text_cautare(localitate) = text_cautare(trim(p_client->>'oras'))
  ) then
    return json_build_object('ok', false, 'mesaj',
      'Localitatea „' || trim(p_client->>'oras') || '” nu există la FAN în județul ' || trim(p_client->>'judet') || '. Alege-o din listă.');
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return json_build_object('ok', false, 'mesaj', 'Adaugă cel puțin o piesă.');
  end if;
  if jsonb_array_length(p_items) > 50 then
    return json_build_object('ok', false, 'mesaj', 'Prea multe piese într-o singură comandă.');
  end if;

  v_transport := case when p_transport is null then null else round(p_transport, 2) end;
  if v_transport is not null and v_transport < 0 then
    return json_build_object('ok', false, 'mesaj', 'Transportul nu poate fi negativ.');
  end if;

  -- Piesele, în ordinea id-urilor (aceeași ordine de blocare ca la site: fără blocaje reciproce).
  for it in select e.value from jsonb_array_elements(p_items) e
            order by (e.value->>'id')::bigint loop
    v_cant := coalesce((it->>'cantitate')::int, 1);
    v_pret := (it->>'pret')::numeric;
    if v_cant < 1 then
      return json_build_object('ok', false, 'mesaj', 'Cantitatea trebuie să fie cel puțin 1.');
    end if;
    if v_pret is null or v_pret < 0 then
      return json_build_object('ok', false, 'mesaj', 'Prețul unei piese lipsește sau e negativ.');
    end if;
    select id, nume, stoc into prod from products where id = (it->>'id')::bigint for update;
    if not found then
      return json_build_object('ok', false, 'mesaj', 'O piesă aleasă nu mai există. Caut-o din nou.');
    end if;
    if prod.stoc < v_cant then
      return json_build_object('ok', false, 'mesaj',
        'Piesa „' || prod.nume || '” nu mai e pe stoc (s-a vândut între timp). Scoate-o din listă.');
    end if;
    v_subtotal := v_subtotal + round(v_pret, 2) * v_cant;
  end loop;

  v_numar := 'AP-' || to_char(now(), 'YYYY') || '-' ||
             lpad(nextval('public.nr_comanda_seq')::text, 5, '0');

  insert into orders (numar, tip_client, nume, email, telefon, adresa, oras, judet,
                      curier, plata, subtotal, livrare, total, status, gdpr, observatii,
                      livrare_baza, livrare_stabilit_la, livrare_nota, sursa, cheie_idempotenta)
  values (v_numar, 'pf',
          trim(p_client->>'nume'), coalesce(trim(p_client->>'email'), ''), trim(p_client->>'telefon'),
          trim(p_client->>'adresa'), trim(p_client->>'oras'), trim(p_client->>'judet'),
          'fan', 'ramburs', v_subtotal, coalesce(v_transport, 0), v_subtotal, 'confirmata', false,
          nullif(trim(coalesce(p_client->>'observatii', '')), ''),
          v_transport, now(),
          'Expediere rapidă: transportul îl plătește destinatarul la FAN.',
          p_sursa, p_cheie)
  returning id into v_id;

  for it in select e.value from jsonb_array_elements(p_items) e
            order by (e.value->>'id')::bigint loop
    select id, nume into prod from products where id = (it->>'id')::bigint;
    insert into order_items (order_id, product_id, nume, pret, cantitate)
    values (v_id, prod.id, prod.nume, round((it->>'pret')::numeric, 2), coalesce((it->>'cantitate')::int, 1));
  end loop;

  insert into order_events (order_id, tip, mesaj, autor)
  values (v_id, 'nota', 'Comandă creată din Expediere rapidă (sursa: ' || p_sursa || '), confirmată direct · piese ' ||
          trim(to_char(v_subtotal, 'FM999999990.00')) || ' lei' ||
          coalesce(' · transport ' || trim(to_char(v_transport, 'FM999999990.00')) || ' lei (îl încasează FAN)', ''),
          v_autor);

  return json_build_object('ok', true, 'existenta', false, 'id', v_id, 'numar', v_numar, 'total', v_subtotal);
end; $fn$;

commit;
