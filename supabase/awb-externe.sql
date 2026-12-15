-- ============================================================
-- MIGRAREA 65 — AWB-uri făcute în afara site-ului (plasa de siguranță)
--
-- DE CE (cerut de proprietar, 15 decembrie 2026)
-- Scopul e ca toate coletele să plece din admin (Expediere rapidă, migrarea 64).
-- Dar un AWB făcut tot direct în selfAWB n-ar avea comandă, factură și legătură
-- cu decontul FAN. Seara, un job citește borderoul FAN (`GET /reports/awb`) pe azi
-- și pe ieri și, pentru fiecare AWB necunoscut:
--   · dacă `costCenter` / `content` conține un număr de comandă FĂRĂ AWB -> îl leagă;
--   · altfel -> creează o comandă `sursa = 'selfawb'`, status „de_completat”, fără
--     piese, cu destinatarul și rambursul din borderou. Operatorul îi adaugă piesele
--     (același selector ca la Expediere rapidă), apoi comanda intră în facturare.
--
-- CE FACE
--   1. AWB-ul devine UNIC pe comenzi (index parțial). Așa jobul e idempotent: rulat
--      de zece ori, nu dublează nimic. Pre-verificarea arată dublurile, dacă există.
--   2. `inregistreaza_awb_extern(jsonb)` — doar pentru SERVER (service_role): jobul și
--      butonul „Verifică AWB-urile” trec prin ruta /api/awb-externe, care o cheamă.
--   3. `completeaza_comanda_selfawb(bigint, jsonb)` — echipa adaugă piesele; stocul
--      îl scade triggerul existent, totalul = piesele, statusul devine „confirmata”.
--
-- FACTURAREA: o comandă „de_completat” n-are piese, iar `emite_factura_start` refuză
-- deja o comandă fără piese — nu e nevoie de nicio schimbare în funcțiile SAGA.
-- E-MAIL: comanda se creează cu `email = ''`, deci clientul NU primește un e-mail
-- de „comandă plasată” pentru un colet făcut de mână (coada îl sare: „fără adresă”).
--
-- Nu rescrie nicio funcție existentă. IDEMPOTENTĂ: se poate re-rula oricând.
-- ============================================================

-- 1. AWB UNIC
create unique index if not exists orders_awb_unic on public.orders (awb) where awb is not null;


-- 2. ÎNREGISTRAREA UNUI AWB DIN BORDEROU
-- p: { awb, data (text „YYYY-MM-DD HH:MI:SS”), cost_center, continut, ramburs,
--      colete, greutate, nume, persoana_contact, telefon, judet, localitate, strada }
create or replace function public.inregistreaza_awb_extern(p jsonb)
returns json
language plpgsql security definer set search_path = public as $fn$
declare
  v_awb    text := nullif(regexp_replace(coalesce(p->>'awb', ''), '\D', '', 'g'), '');
  v_ref    text;
  v_o      record;
  v_id     bigint;
  v_numar  text;
  v_data   timestamptz;
  v_ramburs numeric(10,2) := coalesce(nullif(p->>'ramburs', '')::numeric, 0);
  v_awb_date jsonb;
  v_nota   text := '';
begin
  if v_awb is null then
    return json_build_object('ok', false, 'mesaj', 'AWB lipsă.');
  end if;
  -- Două rulări în paralel (ceasul + butonul) pe același AWB se așteaptă aici.
  perform pg_advisory_xact_lock(hashtext('awb_extern:' || v_awb));

  -- a) AWB-ul e deja pe o comandă (generat din admin, scris de mână, legat ieri) -> nimic.
  --    Și comenzile ascunse („șterse”) contează: AWB-ul lor nu se recreează.
  select id, numar into v_o from orders where awb = v_awb;
  if found then
    return json_build_object('ok', true, 'rezultat', 'exista', 'id', v_o.id, 'numar', v_o.numar);
  end if;

  begin v_data := (p->>'data')::timestamp at time zone 'Europe/Bucharest';
  exception when others then v_data := now(); end;
  v_awb_date := jsonb_build_object(
    'colete', nullif(p->>'colete', '')::numeric, 'greutate', nullif(p->>'greutate', '')::numeric,
    'ramburs', v_ramburs, 'sursa', 'borderou FAN',
    'continut', nullif(p->>'continut', ''), 'cost_center', nullif(p->>'cost_center', ''),
    'destinatar', jsonb_build_object('telefon', p->>'telefon', 'judet', p->>'judet',
                                     'localitate', p->>'localitate', 'strada', p->>'strada'));

  -- b) Numărul comenzii scris în centrul de cost sau în conținut.
  v_ref := substring(coalesce(p->>'cost_center', '') || ' ' || coalesce(p->>'continut', '') from 'AP-\d{4}-\d{5}');
  if v_ref is not null then
    select id, numar, awb, status into v_o from orders where numar = v_ref and sters_la is null for update;
    if found and v_o.awb is null and v_o.status <> 'anulata' then
      update orders set awb = v_awb, awb_generat_la = v_data, awb_date = v_awb_date where id = v_o.id;
      insert into order_events (order_id, tip, mesaj, autor)
      values (v_o.id, 'awb', 'AWB ' || v_awb || ' făcut în afara site-ului (selfAWB), legat automat din borderoul FAN după referința „' || v_ref || '” · ramburs ' || v_ramburs || ' lei', 'sistem');
      return json_build_object('ok', true, 'rezultat', 'legat', 'id', v_o.id, 'numar', v_o.numar);
    end if;
    if found then
      v_nota := ' Referința „' || v_ref || '” din borderou trimite la o comandă care ' ||
                case when v_o.status = 'anulata' then 'e anulată' else 'are deja AWB-ul ' || v_o.awb end || '.';
    end if;
  end if;

  -- c) Comandă nouă, „de completat”, fără piese.
  v_numar := 'AP-' || to_char(now(), 'YYYY') || '-' ||
             lpad(nextval('public.nr_comanda_seq')::text, 5, '0');
  insert into orders (numar, tip_client, nume, email, telefon, adresa, oras, judet,
                      curier, plata, subtotal, livrare, total, status, gdpr,
                      awb, awb_generat_la, awb_date, livrare_stabilit_la, livrare_nota, sursa)
  values (v_numar, 'pf',
          coalesce(nullif(trim(p->>'nume'), ''), 'Destinatar necunoscut'),
          '', coalesce(trim(p->>'telefon'), ''),
          coalesce(trim(p->>'strada'), ''), coalesce(trim(p->>'localitate'), ''), coalesce(trim(p->>'judet'), ''),
          'fan', 'ramburs', 0, 0, 0, 'de_completat', false,
          v_awb, v_data, v_awb_date, now(),
          'AWB făcut în afara site-ului (selfAWB); transportul îl plătește destinatarul la FAN.',
          'selfawb')
  returning id into v_id;
  insert into order_events (order_id, tip, mesaj, autor)
  values (v_id, 'nota', 'Comandă creată automat din borderoul FAN: AWB ' || v_awb ||
          ' făcut în afara site-ului, ramburs ' || v_ramburs || ' lei. Completează piesele.' || v_nota, 'sistem');
  return json_build_object('ok', true, 'rezultat', 'creat', 'id', v_id, 'numar', v_numar);
end; $fn$;

revoke execute on function public.inregistreaza_awb_extern(jsonb) from public;
revoke execute on function public.inregistreaza_awb_extern(jsonb) from anon;
revoke execute on function public.inregistreaza_awb_extern(jsonb) from authenticated;
grant  execute on function public.inregistreaza_awb_extern(jsonb) to service_role;


-- 3. COMPLETAREA PIESELOR
-- p_items: [ { id, pret, cantitate } ] — prețul îl scrie operatorul (ca la Expediere rapidă).
create or replace function public.completeaza_comanda_selfawb(p_order_id bigint, p_items jsonb)
returns json
language plpgsql security definer set search_path = public as $fn$
declare
  o          record;
  it         jsonb;
  prod       record;
  v_cant     int;
  v_pret     numeric(10,2);
  v_subtotal numeric(10,2) := 0;
  v_ramburs  numeric(10,2);
begin
  if not is_staff() then
    return json_build_object('ok', false, 'mesaj', 'Doar echipa poate completa comenzi.');
  end if;
  select * into o from orders where id = p_order_id and sters_la is null for update;
  if not found then return json_build_object('ok', false, 'mesaj', 'Comanda nu există.'); end if;
  if o.status <> 'de_completat' then
    return json_build_object('ok', false, 'mesaj', 'Comanda nu mai e „de completat” (status: ' || o.status || '). Reîncarcă pagina.');
  end if;
  if exists (select 1 from order_items where order_id = o.id) then
    return json_build_object('ok', false, 'mesaj', 'Comanda are deja piese. Reîncarcă pagina.');
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return json_build_object('ok', false, 'mesaj', 'Adaugă cel puțin o piesă.');
  end if;
  if jsonb_array_length(p_items) > 50 then
    return json_build_object('ok', false, 'mesaj', 'Prea multe piese.');
  end if;

  for it in select e.value from jsonb_array_elements(p_items) e order by (e.value->>'id')::bigint loop
    v_cant := coalesce((it->>'cantitate')::int, 1);
    v_pret := (it->>'pret')::numeric;
    if v_cant < 1 then return json_build_object('ok', false, 'mesaj', 'Cantitatea trebuie să fie cel puțin 1.'); end if;
    if v_pret is null or v_pret < 0 then return json_build_object('ok', false, 'mesaj', 'Prețul unei piese lipsește sau e negativ.'); end if;
    select id, nume, stoc into prod from products where id = (it->>'id')::bigint for update;
    if not found then return json_build_object('ok', false, 'mesaj', 'O piesă aleasă nu mai există.'); end if;
    if prod.stoc < v_cant then
      return json_build_object('ok', false, 'mesaj', 'Piesa „' || prod.nume || '” nu mai e pe stoc. Scoate-o din listă.');
    end if;
    v_subtotal := v_subtotal + round(v_pret, 2) * v_cant;
  end loop;

  for it in select e.value from jsonb_array_elements(p_items) e order by (e.value->>'id')::bigint loop
    select id, nume into prod from products where id = (it->>'id')::bigint;
    insert into order_items (order_id, product_id, nume, pret, cantitate)
    values (o.id, prod.id, prod.nume, round((it->>'pret')::numeric, 2), coalesce((it->>'cantitate')::int, 1));
  end loop;

  update orders set subtotal = v_subtotal, total = v_subtotal, status = 'confirmata' where id = o.id;
  v_ramburs := nullif(o.awb_date->>'ramburs', '')::numeric;
  insert into order_events (order_id, tip, mesaj, autor)
  values (o.id, 'nota', 'Piese completate: ' || trim(to_char(v_subtotal, 'FM999999990.00')) || ' lei' ||
          case when v_ramburs is not null and abs(v_ramburs - v_subtotal) > 0.009
               then ' · ATENȚIE: rambursul de pe AWB e ' || trim(to_char(v_ramburs, 'FM999999990.00')) || ' lei' else '' end,
          coalesce(auth.jwt()->>'email', 'echipa'));
  return json_build_object('ok', true, 'total', v_subtotal, 'ramburs', v_ramburs);
end; $fn$;

revoke execute on function public.completeaza_comanda_selfawb(bigint, jsonb) from public;
revoke execute on function public.completeaza_comanda_selfawb(bigint, jsonb) from anon;
grant  execute on function public.completeaza_comanda_selfawb(bigint, jsonb) to authenticated;


-- 4. CE A IEȘIT (rezultat așteptat: 3 rânduri, toate „da")
select 'index orders_awb_unic' as ce, case when to_regclass('public.orders_awb_unic') is not null then 'da' else 'NU' end as exista
union all
select 'functia inregistreaza_awb_extern', case when to_regprocedure('public.inregistreaza_awb_extern(jsonb)') is not null then 'da' else 'NU' end
union all
select 'functia completeaza_comanda_selfawb', case when to_regprocedure('public.completeaza_comanda_selfawb(bigint,jsonb)') is not null then 'da' else 'NU' end;
