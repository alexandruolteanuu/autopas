-- ============================================================
-- MIGRAREA 66 — Decontări FAN (ramburs încasat ↔ comenzi ↔ facturi)
--
-- DE CE (cerut de proprietar, 15 decembrie 2026)
-- FAN virează în bancă, o dată, rambursul mai multor colete. Contabila vede o sumă
-- și nu știe ce facturi acoperă. Legătura sigură e AWB-ul (comandă ↔ AWB ↔ factură).
-- Decontul vine din fișierul primit pe e-mail (text cu TAB, „.xls”) sau din API-ul FAN
-- (`GET /reports/bank-transfers`). Ambele trec prin ACELAȘI motor (lib/fan-decont.mjs)
-- și prin ACEEAȘI funcție de aici, `importa_decont_fan`.
--
-- CE FACE
--   1. `fan_decontari` — un virament: data, total, nr. colete, sursa (fisier / api).
--      Unic pe (data, sursă, nr. colete, total): reimportul aceluiași fișier nu dublează.
--   2. `fan_decont_linii` — un colet din virament. AWB-ul e UNIC: același colet nu poate
--      fi încasat de două ori (ex. o dată din fișier și o dată din API).
--   3. Pe comenzi: `ramburs_incasat_la`, `fan_decont_id`.
--   4. `ramburs_asteptat(orders)` — CÂT trebuia să încaseze FAN pentru noi: rambursul
--      declarat pe AWB, altfel piesele (`subtotal − reducere`, ca în Expedieri). SINGURUL
--      loc unde se compară banii: `potrivit` vs `diferenta_suma` se decide doar aici.
--   5. Funcțiile (admin + contabil, `is_facturare()`; importul și de pe server):
--      `importa_decont_fan`, `asociaza_linie_decont`, `ignora_linie_decont`.
--   6. `fan_decontari_rezumat` — contoarele pe stare, dintr-o singură trecere.
--
-- Nu rescrie nicio funcție existentă. Nu șterge nimic. IDEMPOTENTĂ.
-- ============================================================

-- 1–2. TABELELE
create table if not exists public.fan_decontari (
  id             bigint generated always as identity primary key,
  data_virament  date          not null,
  total          numeric(12,2) not null,
  nr_colete      int           not null check (nr_colete >= 0),
  sursa          text          not null check (sursa in ('fisier', 'api')),
  nume_fisier    text,
  creat_de       uuid,
  creat_la       timestamptz   not null default now(),
  constraint fan_decontari_unic unique (data_virament, sursa, nr_colete, total)
);

create table if not exists public.fan_decont_linii (
  id           bigint generated always as identity primary key,
  decont_id    bigint        not null references public.fan_decontari (id) on delete restrict,
  awb          text          not null,
  suma         numeric(12,2) not null,
  destinatar   text,
  localitate   text,
  data_awb     date,
  continut     text,
  centru_cost  text,
  comanda_id   bigint references public.orders (id) on delete restrict,
  stare        text          not null default 'neasociat'
                 check (stare in ('potrivit', 'diferenta_suma', 'neasociat', 'ignorat')),
  metoda       text check (metoda in ('awb', 'referinta', 'manual')),
  observatie   text,
  actualizat_la timestamptz  not null default now(),
  constraint fan_decont_linii_awb_unic unique (awb)
);
create index if not exists fan_decont_linii_decont_idx on public.fan_decont_linii (decont_id);
create index if not exists fan_decont_linii_comanda_idx on public.fan_decont_linii (comanda_id);

-- 3. PE COMENZI
alter table public.orders add column if not exists ramburs_incasat_la timestamptz;
alter table public.orders add column if not exists fan_decont_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orders_fan_decont_fk') then
    alter table public.orders add constraint orders_fan_decont_fk
      foreign key (fan_decont_id) references public.fan_decontari (id) on delete restrict;
  end if;
end $$;

-- RLS: citire doar admin + contabil; scrierea DOAR prin funcțiile de mai jos.
alter table public.fan_decontari enable row level security;
alter table public.fan_decont_linii enable row level security;
drop policy if exists "decontari fan citire" on public.fan_decontari;
create policy "decontari fan citire" on public.fan_decontari for select using (public.is_facturare());
drop policy if exists "decont linii citire" on public.fan_decont_linii;
create policy "decont linii citire" on public.fan_decont_linii for select using (public.is_facturare());


-- 4. CÂT TREBUIA ÎNCASAT
create or replace function public.ramburs_asteptat(o public.orders)
returns numeric language sql stable set search_path = public as $fn$
  select round(coalesce(nullif(o.awb_date->>'ramburs', '')::numeric,
                        o.subtotal - coalesce(o.discount_valoare, 0)), 2);
$fn$;
revoke execute on function public.ramburs_asteptat(public.orders) from public;
revoke execute on function public.ramburs_asteptat(public.orders) from anon;
grant  execute on function public.ramburs_asteptat(public.orders) to authenticated, service_role;

-- Leagă o linie de o comandă și decide starea (folosită de import și de asocierea manuală).
-- Internă: fără drept de execuție pentru nimeni din afară.
create or replace function public.decont_leaga_linie(p_linie_id bigint, p_order_id bigint, p_metoda text)
returns text language plpgsql security definer set search_path = public as $fn$
declare
  l public.fan_decont_linii%rowtype; o public.orders%rowtype; v_asteptat numeric; v_stare text; v_obs text := null;
begin
  select * into l from fan_decont_linii where id = p_linie_id for update;
  select * into o from orders where id = p_order_id for update;
  if not found then return 'neasociat'; end if;
  v_asteptat := ramburs_asteptat(o);
  v_stare := case when abs(v_asteptat - l.suma) <= 0.009 then 'potrivit' else 'diferenta_suma' end;
  if v_stare = 'diferenta_suma' then
    v_obs := 'FAN a încasat ' || trim(to_char(l.suma, 'FM999999990.00')) || ' lei, comanda așteaptă ' ||
             trim(to_char(v_asteptat, 'FM999999990.00')) || ' lei.';
  end if;
  if o.fan_decont_id is not null and o.fan_decont_id <> l.decont_id then
    v_obs := concat_ws(' ', v_obs, 'Comanda era deja încasată în decontul #' || o.fan_decont_id || '.');
  end if;
  update fan_decont_linii set comanda_id = o.id, stare = v_stare, metoda = p_metoda,
         observatie = v_obs, actualizat_la = now() where id = l.id;
  update orders set ramburs_incasat_la = coalesce(ramburs_incasat_la,
           (select data_virament from fan_decontari where id = l.decont_id)::timestamptz),
         fan_decont_id = coalesce(fan_decont_id, l.decont_id)
   where id = o.id;
  insert into order_events (order_id, tip, mesaj, autor)
  values (o.id, 'nota', 'Ramburs încasat de FAN: ' || trim(to_char(l.suma, 'FM999999990.00')) || ' lei, AWB ' || l.awb ||
          ', decontul #' || l.decont_id || coalesce(' · ' || v_obs, ''), coalesce(auth.jwt()->>'email', 'sistem'));
  return v_stare;
end; $fn$;
revoke execute on function public.decont_leaga_linie(bigint, bigint, text) from public;
revoke execute on function public.decont_leaga_linie(bigint, bigint, text) from anon;
revoke execute on function public.decont_leaga_linie(bigint, bigint, text) from authenticated;


-- 5a. IMPORTUL
-- p_antet: { data_virament: "YYYY-MM-DD", total, nr_colete, sursa, nume_fisier }
-- p_linii: [ { awb, suma, destinatar, localitate, data_awb, continut, centru_cost,
--              comanda_id (găsit de motor: după AWB / după „AP-…”), metoda } ]
-- Totalul și numărul de colete se RECALCULEAZĂ din linii; dacă diferă de antet, refuză
-- (fișier tăiat, rânduri pierdute) — totalul decontului trebuie să fie suma din bancă.
create or replace function public.importa_decont_fan(p_antet jsonb, p_linii jsonb)
returns json language plpgsql security definer set search_path = public as $fn$
declare
  v_id bigint; v_existent bigint; v_total numeric(12,2); v_nr int; v_deja int;
  v_data date; v_sursa text := p_antet->>'sursa';
  x jsonb; v_linie bigint; v_comanda bigint;
begin
  if not (public.is_facturare() or coalesce(auth.role(), '') = 'service_role') then
    return json_build_object('ok', false, 'mesaj', 'Doar administratorul sau contabilul pot importa decontări.');
  end if;
  if v_sursa is null or v_sursa not in ('fisier', 'api') then
    return json_build_object('ok', false, 'mesaj', 'Sursa decontului trebuie să fie „fisier” sau „api”.');
  end if;
  begin v_data := (p_antet->>'data_virament')::date;
  exception when others then return json_build_object('ok', false, 'mesaj', 'Data viramentului lipsește sau e greșită.'); end;
  if v_data is null then return json_build_object('ok', false, 'mesaj', 'Data viramentului lipsește.'); end if;
  if p_linii is null or jsonb_typeof(p_linii) <> 'array' or jsonb_array_length(p_linii) = 0 then
    return json_build_object('ok', false, 'mesaj', 'Decontul nu are niciun colet.');
  end if;

  select round(sum((e->>'suma')::numeric), 2), count(*) into v_total, v_nr from jsonb_array_elements(p_linii) e;
  if p_antet ? 'total' and abs(v_total - (p_antet->>'total')::numeric) > 0.009 then
    return json_build_object('ok', false, 'mesaj', 'Totalul liniilor (' || v_total || ') nu e egal cu totalul decontului (' || (p_antet->>'total') || '). Fișierul pare incomplet.');
  end if;

  perform pg_advisory_xact_lock(hashtext('decont_fan:' || v_data || ':' || v_sursa || ':' || v_nr || ':' || v_total));
  select id into v_existent from fan_decontari
   where data_virament = v_data and sursa = v_sursa and nr_colete = v_nr and total = v_total;
  if found then
    return json_build_object('ok', true, 'existent', true, 'id', v_existent);
  end if;
  -- Același virament adus pe CEALALTĂ cale (fișier după API sau invers): toate AWB-urile există deja.
  select count(*) into v_deja from fan_decont_linii where awb in (select e->>'awb' from jsonb_array_elements(p_linii) e);
  if v_deja = v_nr then
    select decont_id into v_existent from fan_decont_linii where awb = (p_linii->0->>'awb');
    return json_build_object('ok', true, 'existent', true, 'id', v_existent,
      'mesaj', 'Toate coletele sunt deja în decontul #' || v_existent || '.');
  end if;
  if v_deja > 0 then
    return json_build_object('ok', false, 'mesaj', v_deja || ' din ' || v_nr ||
      ' AWB-uri sunt deja în alt decont. Verifică decontările existente înainte de import.');
  end if;

  insert into fan_decontari (data_virament, total, nr_colete, sursa, nume_fisier, creat_de)
  values (v_data, v_total, v_nr, v_sursa, nullif(p_antet->>'nume_fisier', ''), auth.uid())
  returning id into v_id;

  for x in select e from jsonb_array_elements(p_linii) e loop
    insert into fan_decont_linii (decont_id, awb, suma, destinatar, localitate, data_awb, continut, centru_cost)
    values (v_id, x->>'awb', round((x->>'suma')::numeric, 2), nullif(x->>'destinatar', ''), nullif(x->>'localitate', ''),
            nullif(x->>'data_awb', '')::date, nullif(x->>'continut', ''), nullif(x->>'centru_cost', ''))
    returning id into v_linie;
    v_comanda := nullif(x->>'comanda_id', '')::bigint;
    if v_comanda is not null and exists (select 1 from orders where id = v_comanda and sters_la is null) then
      perform decont_leaga_linie(v_linie, v_comanda, coalesce(nullif(x->>'metoda', ''), 'awb'));
    end if;
  end loop;

  return json_build_object('ok', true, 'existent', false, 'id', v_id);
end; $fn$;
revoke execute on function public.importa_decont_fan(jsonb, jsonb) from public;
revoke execute on function public.importa_decont_fan(jsonb, jsonb) from anon;
grant  execute on function public.importa_decont_fan(jsonb, jsonb) to authenticated, service_role;

-- 5b. ASOCIEREA MANUALĂ (propunere confirmată cu un clic sau căutare manuală)
create or replace function public.asociaza_linie_decont(p_linie_id bigint, p_order_id bigint)
returns json language plpgsql security definer set search_path = public as $fn$
declare l record; v_stare text;
begin
  if not public.is_facturare() then return json_build_object('ok', false, 'mesaj', 'Doar administratorul sau contabilul.'); end if;
  select * into l from fan_decont_linii where id = p_linie_id for update;
  if not found then return json_build_object('ok', false, 'mesaj', 'Linia nu există.'); end if;
  if l.comanda_id is not null then return json_build_object('ok', false, 'mesaj', 'Linia e deja legată de o comandă.'); end if;
  if not exists (select 1 from orders where id = p_order_id and sters_la is null) then
    return json_build_object('ok', false, 'mesaj', 'Comanda nu există.');
  end if;
  v_stare := decont_leaga_linie(p_linie_id, p_order_id, 'manual');
  return json_build_object('ok', true, 'stare', v_stare);
end; $fn$;
revoke execute on function public.asociaza_linie_decont(bigint, bigint) from public;
revoke execute on function public.asociaza_linie_decont(bigint, bigint) from anon;
grant  execute on function public.asociaza_linie_decont(bigint, bigint) to authenticated;

-- 5c. IGNORAREA (ex. un colet care nu e o vânzare: retur, probă) — cu motiv; reversibilă.
create or replace function public.ignora_linie_decont(p_linie_id bigint, p_motiv text, p_ignora boolean default true)
returns json language plpgsql security definer set search_path = public as $fn$
declare l record;
begin
  if not public.is_facturare() then return json_build_object('ok', false, 'mesaj', 'Doar administratorul sau contabilul.'); end if;
  select * into l from fan_decont_linii where id = p_linie_id for update;
  if not found then return json_build_object('ok', false, 'mesaj', 'Linia nu există.'); end if;
  if l.comanda_id is not null then return json_build_object('ok', false, 'mesaj', 'Linia e legată de o comandă; nu se ignoră.'); end if;
  if p_ignora and coalesce(trim(p_motiv), '') = '' then return json_build_object('ok', false, 'mesaj', 'Scrie motivul.'); end if;
  update fan_decont_linii set stare = case when p_ignora then 'ignorat' else 'neasociat' end,
         observatie = case when p_ignora then trim(p_motiv) else null end, actualizat_la = now()
   where id = l.id;
  return json_build_object('ok', true);
end; $fn$;
revoke execute on function public.ignora_linie_decont(bigint, text, boolean) from public;
revoke execute on function public.ignora_linie_decont(bigint, text, boolean) from anon;
grant  execute on function public.ignora_linie_decont(bigint, text, boolean) to authenticated;


-- 6. REZUMATUL (o singură trecere peste linii)
create or replace view public.fan_decontari_rezumat with (security_invoker = true) as
  select d.id, d.data_virament, d.total, d.nr_colete, d.sursa, d.nume_fisier, d.creat_la,
         coalesce(s.suma_linii, 0)      as suma_linii,
         coalesce(s.potrivite, 0)       as potrivite,
         coalesce(s.diferente, 0)       as diferente,
         coalesce(s.neasociate, 0)      as neasociate,
         coalesce(s.ignorate, 0)        as ignorate
    from public.fan_decontari d
    left join (
      select decont_id, sum(suma) as suma_linii,
             count(*) filter (where stare = 'potrivit')       as potrivite,
             count(*) filter (where stare = 'diferenta_suma') as diferente,
             count(*) filter (where stare = 'neasociat')      as neasociate,
             count(*) filter (where stare = 'ignorat')        as ignorate
        from public.fan_decont_linii group by decont_id
    ) s on s.decont_id = d.id;
grant select on public.fan_decontari_rezumat to authenticated;


-- 7. CE A IEȘIT (rezultat așteptat: 5 rânduri, toate „da")
select 'tabela fan_decontari' as ce, case when to_regclass('public.fan_decontari') is not null then 'da' else 'NU' end as exista
union all select 'tabela fan_decont_linii', case when to_regclass('public.fan_decont_linii') is not null then 'da' else 'NU' end
union all select 'coloana orders.ramburs_incasat_la', case when exists (select 1 from information_schema.columns where table_name = 'orders' and column_name = 'ramburs_incasat_la') then 'da' else 'NU' end
union all select 'functia importa_decont_fan', case when to_regprocedure('public.importa_decont_fan(jsonb,jsonb)') is not null then 'da' else 'NU' end
union all select 'view fan_decontari_rezumat', case when to_regclass('public.fan_decontari_rezumat') is not null then 'da' else 'NU' end;
