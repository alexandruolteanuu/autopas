-- ============================================================
-- MIGRAREA 62 — NIR → SAGA: COADA, JURNALUL ÎNCERCĂRILOR, CEASUL (11 decembrie 2026)
-- Planul și jurnalul: docs/nir-saga.md. Cere migrarea 61 (nir.sql) și 60 (saga_trezire).
--
-- CE ADAUGĂ:
--   · coloana `saga_trimiteri.nir_ids` — jurnalul comun al apelurilor SAGA știe și de NIR-uri
--     (ADD COLUMN, nimic rescris; apelurile facturilor rămân exact cum sunt);
--   · `nir_incercari` — fiecare încercare de trimitere a unui NIR, scrisă ÎNAINTE de apel;
--   · triggerul `nir_coada` — la VALIDARE, dacă „Saga — NIR” e Activă (trimiterea automată),
--     NIR-ul intră în coadă; altfel rămâne validat și se trimite cu butonul;
--   · `nir_porneste_trimiterea(id)` — butonul „Trimite în SAGA” / „Retrimite” (doar admin);
--   · `nir_saga_ia(id, token)` — lacătul NIR-ului, pentru motor (doar serverul);
--   · `nir_trezire` + `saga_ceas_nir()` + programul pg_cron „saga-coada-nir” (o dată pe minut, DOAR
--     când un NIR e scadent) — cheamă ACEEAȘI rută ca facturile (/api/saga-coada), cu ACELAȘI secret
--     din `saga_trezire`. Nu rescrie `saga_ceas()` și nu atinge programul „saga-coada”.
--
-- CE ATINGE DIN CE EXISTĂ: doar coloana nouă pe `saga_trimiteri`. Nicio funcție existentă rescrisă.
-- Idempotentă. Pre-verificare: scripts/pre-verifica-nir-saga.sql · Test: scripts/verifica-nir-saga.sql
-- · Anulare: scripts/anuleaza-nir-saga.sql
-- ============================================================


-- ------------------------------------------------------------
-- 1. JURNALUL COMUN AL APELURILOR SAGA ȘTIE ȘI DE NIR-URI
-- ------------------------------------------------------------
alter table public.saga_trimiteri add column if not exists nir_ids bigint[];


-- ------------------------------------------------------------
-- 2. ÎNCERCĂRILE DE TRIMITERE ALE NIR-URILOR
--
-- `in_curs` = scrisă înainte de POST și încă fără rezultat. Dacă rămâne așa (serverul a căzut),
-- se socotește „fără răspuns”: SAGA poate să-l fi primit. Un „importat deja” de la SAGA după o
-- asemenea încercare înseamnă că NIR-ul e al nostru, deja acolo.
-- ------------------------------------------------------------
create table if not exists public.nir_incercari (
  id           bigint generated always as identity primary key,
  nir_id       bigint      not null references public.nir (id),
  numar        int,
  fisier       text,
  xml          text,
  trimisa_la   timestamptz not null default now(),
  stare        text        not null default 'in_curs'
               check (stare in ('in_curs', 'raspuns', 'fara_raspuns', 'netrimisa')),
  http_status  int,
  raspuns      text,
  eroare       text,
  terminata_la timestamptz,
  de           uuid
);
create index if not exists nir_incercari_nir_idx on public.nir_incercari (nir_id, id desc);

alter table public.nir_incercari enable row level security;
revoke all on table public.nir_incercari from public, anon, authenticated;
grant select on table public.nir_incercari to authenticated;
grant select, insert, update on table public.nir_incercari to service_role;
drop policy if exists "nir_incercari citire facturare" on public.nir_incercari;
create policy "nir_incercari citire facturare" on public.nir_incercari for select using (public.is_facturare());


-- ------------------------------------------------------------
-- 3. LA VALIDARE: ÎN COADĂ, DACĂ TRIMITEREA AUTOMATĂ E PORNITĂ
--
-- Comutatorul e bifa „Activă” a cardului „Saga — NIR” (settings.integrari.nir.activ), OPRITĂ
-- implicit. Triggerul doar pune data în coadă; trimiterea o face ceasul, în fundal — validarea
-- nu așteaptă după SAGA și nu poate pica din cauza lui.
-- ------------------------------------------------------------
create or replace function public.nir_coada()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'draft' and new.status = 'validat'
     and coalesce((select valoare -> 'nir' ->> 'activ' from public.settings where cheie = 'integrari'), 'false') = 'true' then
    new.saga_reincearca_la := now();
    new.saga_reincercari := 0;
  end if;
  return new;
end;
$$;

drop trigger if exists nir_coada on public.nir;
create trigger nir_coada before update on public.nir
  for each row execute function public.nir_coada();
revoke execute on function public.nir_coada() from public, anon;


-- ------------------------------------------------------------
-- 4. „TRIMITE ÎN SAGA” / „RETRIMITE” (doar adminul)
--
-- Pornește trimiterea unui NIR validat sau căzut în eroare și dă lacătul cererii (tokenul), ca
-- ea să-l ducă imediat fără să concureze cu ceasul. Un NIR deja în SAGA nu se mai trimite.
-- ------------------------------------------------------------
create or replace function public.nir_porneste_trimiterea(p_id bigint)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v     public.nir%rowtype;
  v_tok uuid := gen_random_uuid();
begin
  if not public.is_admin() then
    raise exception 'Doar administratorul trimite NIR-uri în SAGA.';
  end if;
  select * into v from public.nir where id = p_id for update;
  if v.id is null then raise exception 'NIR-ul cu id % nu există.', p_id; end if;
  if v.status = 'trimis_saga' then
    raise exception 'NIR-ul nr. % e deja în SAGA. Nu se mai trimite din aplicație (corecturile se fac în SAGA).', v.numar;
  end if;
  if v.status not in ('validat', 'eroare_saga') then
    raise exception 'Doar un NIR validat se trimite în SAGA (stare: %).', v.status;
  end if;
  if v.saga_lacat_pana is not null and v.saga_lacat_pana > now() then
    raise exception 'NIR-ul nr. % se trimite chiar acum. Așteptați un minut.', v.numar;
  end if;

  update public.nir
     set status = 'validat', saga_eroare = null, saga_reincercari = 0, saga_reincearca_la = now(),
         saga_lacat_de = v_tok, saga_lacat_pana = now() + interval '2 minutes'
   where id = p_id;
  return json_build_object('ok', true, 'id', p_id, 'numar', v.numar, 'token', v_tok);
end;
$$;
revoke execute on function public.nir_porneste_trimiterea(bigint) from public, anon;
grant execute on function public.nir_porneste_trimiterea(bigint) to authenticated, service_role;


-- ------------------------------------------------------------
-- 5. LACĂTUL NIR-ULUI PENTRU MOTOR (doar serverul)
--
-- Cu tokenul primit la pornire, cererea butonului continuă; fără token (ceasul), se ia doar un
-- NIR validat, în coadă, liber și scadent. Lacătul expiră singur după 2 minute.
-- ------------------------------------------------------------
create or replace function public.nir_saga_ia(p_id bigint, p_token uuid default null)
returns uuid
language sql
security definer
set search_path = public
as $$
  update public.nir
     set saga_lacat_pana = now() + interval '2 minutes', saga_lacat_de = coalesce(p_token, gen_random_uuid())
   where id = p_id and status = 'validat'
     and ((p_token is not null and saga_lacat_de = p_token)
          or ((saga_lacat_pana is null or saga_lacat_pana < now())
              and saga_reincearca_la is not null and saga_reincearca_la <= now()))
  returning saga_lacat_de;
$$;
revoke execute on function public.nir_saga_ia(bigint, uuid) from public, anon, authenticated;
grant execute on function public.nir_saga_ia(bigint, uuid) to service_role;


-- ------------------------------------------------------------
-- 6. CEASUL NIR-URILOR — aceeași rută și același secret ca la facturi (`saga_trezire`)
-- ------------------------------------------------------------
create table if not exists public.nir_trezire (
  unic   boolean     primary key default true check (unic),
  ultima timestamptz not null default '-infinity'
);
insert into public.nir_trezire (unic) values (true) on conflict (unic) do nothing;
alter table public.nir_trezire enable row level security;
revoke all on table public.nir_trezire from public, anon, authenticated;
grant select, update on table public.nir_trezire to service_role;

create or replace function public.saga_ceas_nir()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_url text; v_secret text;
begin
  select webhook_url, webhook_secret into v_url, v_secret from public.saga_trezire where unic and activ;
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then return false; end if;
  if not exists (select 1 from public.nir
                  where status = 'validat' and saga_reincearca_la is not null and saga_reincearca_la <= now()
                    and (saga_lacat_pana is null or saga_lacat_pana < now())) then
    return false;
  end if;
  update public.nir_trezire set ultima = now() where unic and ultima < now() - interval '50 seconds';
  if not found then return false; end if;
  perform net.http_post(
    url := v_url, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-autopas-saga', v_secret),
    timeout_milliseconds := 10000);
  return true;
end;
$$;
revoke execute on function public.saga_ceas_nir() from public, anon, authenticated;
grant execute on function public.saga_ceas_nir() to service_role;

select cron.schedule('saga-coada-nir', '* * * * *', 'select public.saga_ceas_nir()');


-- ============================================================
-- VERIFICAREA FINALĂ (doar citire). Rezultat așteptat: true | true | true | true
-- (coloana nir_ids | tabela nir_incercari | programul pg_cron | anon nu poate porni trimiterea)
-- ============================================================
select
  exists (select 1 from information_schema.columns
           where table_schema = 'public' and table_name = 'saga_trimiteri' and column_name = 'nir_ids') as jurnal,
  to_regclass('public.nir_incercari') is not null as incercari,
  exists (select 1 from cron.job where jobname = 'saga-coada-nir') as ceas,
  not has_function_privilege('anon', 'public.nir_porneste_trimiterea(bigint)', 'execute') as anon_fara_drept;
