-- ============================================================
-- MIGRAREA 61 — NIR: NOTA DE RECEPȚIE ȘI CONSTATARE DE DIFERENȚE (11 decembrie 2026)
-- Planul și jurnalul: docs/nir-saga.md, pasul 1.
--
-- CE ADAUGĂ (totul nou, nimic existent nu se rescrie):
--   · saga_nomenclator — articolele din gestiunea SAGA folosite pe NIR (cod SAGA ca TEXT),
--                        cu cele 31 de rânduri din docs/nir-samples/nomenclator_categorii_saga.csv;
--   · nir_serie        — contorul numărului NIR (un rând; numărul de start se pune din admin);
--   · nir, nir_linii   — NIR-ul și liniile lui;
--   · nir_istoric      — auditul: cine, ce, când (scris automat);
--   · funcțiile nir_salveaza, nir_valideaza, nir_anuleaza, nir_sterge_ciorna, nir_seteaza_serie
--     (doar admin) și paznicii nir_pazeste / nir_linii_pazeste.
--
-- CE ATINGE DIN CE EXISTĂ:
--   · nicio funcție existentă nu e rescrisă, niciun trigger pe tabelele existente;
--   · singura legătură: `nir.vehicul_id → vehicles(id) ON DELETE SET NULL` (ștergerea unei
--     mașini din admin merge ca înainte; NIR-ul păstrează descrierea mașinii copiată în el).
--
-- REGULI:
--   · Numărul NIR se dă abia la VALIDARE, din `nir_serie`, în aceeași tranzacție (`for update`):
--     ciornele abandonate nu lasă goluri, două validări simultane nu primesc același număr.
--   · Valoarea liniei (cantitate × preț, rotunjită la 2 zecimale) și totalul le calculează BAZA,
--     nu browserul. Sumele sunt `numeric` (zecimal exact), niciodată `float`.
--   · După validare conținutul nu se mai schimbă (paznicul); se poate doar anula, cu motiv.
--   · Citesc: admin și contabil (`is_facturare`). Scriu: DOAR adminul, prin funcții.
--
-- Depinde de: `is_admin` (1), `is_staff` (5), `is_facturare` (49), tabela `vehicles` (1).
-- Idempotentă. Pre-verificare: scripts/pre-verifica-nir.sql · Teste: scripts/verifica-nir.sql
-- (tranzacție anulată) și scripts/verifica-nir-local.sh (Docker) · Anulare: scripts/anuleaza-nir.sql
-- ============================================================


-- ------------------------------------------------------------
-- 1. NOMENCLATORUL ARTICOLELOR SAGA PENTRU NIR
--
-- Nu e `saga_articole` (aceea potrivește o categorie de pe SITE cu un cod SAGA, pentru facturi).
-- Aici e lista articolelor din gestiune pe care se fac recepțiile. Codul e TEXT: există și coduri
-- nenumerice (CARENAJE ROTI = CR0921), iar un cod ca 1457070118 nu are voie să devină „1457070118.0”.
-- ------------------------------------------------------------
create table if not exists public.saga_nomenclator (
  id                bigint generated always as identity primary key,
  denumire          text        not null check (btrim(denumire) <> '' and length(denumire) <= 100),
  cod_saga          text        not null unique
                                check (btrim(cod_saga) <> '' and cod_saga = btrim(cod_saga) and length(cod_saga) <= 30),
  um                text        not null default 'BUC' check (btrim(um) <> '' and length(um) <= 10),
  activ             boolean     not null default true,
  ordine            int         not null default 0,
  verificat_la      timestamptz,             -- verificarea prin GetArticol (pasul 4)
  verificat_raspuns jsonb,
  actualizat_la     timestamptz not null default now(),
  actualizat_de     uuid default auth.uid()
);

comment on table public.saga_nomenclator is
  'Articolele din gestiunea SAGA folosite pe NIR (cod SAGA ca text). Editabil din Admin → NIR-uri → Nomenclator.';

alter table public.saga_nomenclator enable row level security;
drop policy if exists "saga_nomenclator citire echipa" on public.saga_nomenclator;
create policy "saga_nomenclator citire echipa" on public.saga_nomenclator for select using (public.is_staff());
drop policy if exists "saga_nomenclator scriere admin" on public.saga_nomenclator;
create policy "saga_nomenclator scriere admin" on public.saga_nomenclator for all
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.saga_nomenclator from anon;

-- Seed: exact cele 31 de rânduri din CSV (ordinea din XLS-ul contabilei). Un cod existent nu
-- se suprascrie la re-rulare (poate fi deja corectat din admin).
insert into public.saga_nomenclator (denumire, cod_saga, um, ordine) values
  ('ACCESORII AUTO',       '1457070043', 'BUC',  10),
  ('ALTERNATOR',           '1457070047', 'BUC',  20),
  ('ANSAMBLU STERGATOARE', '1457070317', 'BUC',  30),
  ('ARIPA',                '1457070032', 'BUC',  40),
  ('BARA FATA',            '1457070028', 'BUC',  50),
  ('BARA SPATE',           '1457070029', 'BUC',  60),
  ('CALCULATOARE',         '1457070070', 'BUC',  70),
  ('CAPOTA',               '1457070033', 'BUC',  80),
  ('CEASURI BORD',         '1457070360', 'BUC',  90),
  ('CLAPETA ACC',          '1457070059', 'BUC', 100),
  ('COMPRESOR',            '1457070053', 'BUC', 110),
  ('CUTIE VITEZA',         '1457070038', 'BUC', 120),
  ('EGR',                  '1457070118', 'BUC', 130),
  ('ELECTROMOTOR',         '1457070048', 'BUC', 140),
  ('FAR',                  '1457070031', 'BUC', 150),
  ('GALERIE ADMISIE',      '1457070344', 'BUC', 160),
  ('GRILA RADIATOR',       '1457070050', 'BUC', 170),
  ('HAION',                '1457070042', 'BUC', 180),
  ('INJECTOARE',           '1457070062', 'BUC', 190),
  ('JANTE',                '1457070136', 'BUC', 200),
  ('MOTOR',                '1457070037', 'BUC', 210),   -- era 6K08 la rularea pe producție; migrarea 63 îl schimbă
  ('OGLINDA',              '1457070063', 'BUC', 220),
  ('PLANETARE',            '1457070240', 'BUC', 230),
  ('POMPA AUTO',           '1457070044', 'BUC', 240),
  ('SCUT MOTOR',           '1457070045', 'BUC', 250),
  ('SENZORI',              '1457070069', 'BUC', 260),
  ('STOP AUTO',            '1457070036', 'BUC', 270),
  ('TRAGER',               '1457070049', 'BUC', 280),
  ('TURBINA',              '1457070056', 'BUC', 290),
  ('USA AUTO',             '1457070039', 'BUC', 300),
  ('VENTILATOARE',         '1457070075', 'BUC', 310)
on conflict (cod_saga) do nothing;


-- ------------------------------------------------------------
-- 2. CONTORUL NUMĂRULUI NIR
--
-- Un singur rând. `urmator` = numărul pe care îl primește următorul NIR validat; gol până îl
-- pune adminul (ultimul NIR scris de mână + 1). Fără `sequence`: o secvență consumă numărul și
-- la o tranzacție anulată, deci ar lăsa goluri.
-- ------------------------------------------------------------
create table if not exists public.nir_serie (
  unic          boolean primary key default true check (unic),
  urmator       int check (urmator is null or urmator >= 1),
  actualizat_la timestamptz,
  actualizat_de uuid
);
insert into public.nir_serie (unic) values (true) on conflict (unic) do nothing;

alter table public.nir_serie enable row level security;
drop policy if exists "nir_serie citire facturare" on public.nir_serie;
create policy "nir_serie citire facturare" on public.nir_serie for select using (public.is_facturare());
revoke all on public.nir_serie from anon;
revoke insert, update, delete, truncate on public.nir_serie from authenticated;


-- ------------------------------------------------------------
-- 3. NIR-UL ȘI LINIILE LUI
--
-- Stările: draft (ciornă, editabilă, fără număr) → validat (număr, needitabil) →
-- trimis_saga / eroare_saga (pasul 5, trimiterea) ; anulat (cu motiv) din orice stare validată.
-- ------------------------------------------------------------
create table if not exists public.nir (
  id                  bigint generated always as identity primary key,
  numar               int unique,
  data                date        not null default ((now() at time zone 'Europe/Bucharest')::date),
  -- furnizorul (adesea persoană fizică)
  furnizor_nume       text,
  furnizor_cod        text,                       -- CNP sau CIF
  furnizor_adresa     text,
  -- documentul însoțitor
  doc_tip             text check (doc_tip is null or doc_tip in ('contract', 'proces_verbal', 'factura', 'aviz', 'altul')),
  doc_numar           text,
  doc_data            date,
  auto_nr             text,
  delegat             text,
  -- mașina din care provin piesele (opțional). Descrierea, VIN-ul și numărul se COPIAZĂ aici:
  -- NIR-ul e document contabil și rămâne întreg chiar dacă mașina se șterge din admin.
  vehicul_id          bigint references public.vehicles (id) on delete set null,
  vehicul_descriere   text,
  vin                 text,                       -- complet, doar aici (vehicles.vin_masca e public)
  nr_inmatriculare    text,
  pret_achizitie      numeric(12,2) check (pret_achizitie is null or pret_achizitie >= 0),
  -- recepția
  comisie             text[]      not null default '{}',
  primit_gestiune_nume text,
  gestiune            text,
  observatii          text,
  total               numeric(12,2) not null default 0,
  -- starea
  status              text        not null default 'draft'
                      check (status in ('draft', 'validat', 'trimis_saga', 'eroare_saga', 'anulat')),
  motiv_anulare       text,
  -- trimiterea în SAGA (folosite de la pasul 5)
  saga_eroare         text,
  saga_trimis_la      timestamptz,
  saga_reincercari    int         not null default 0,
  saga_reincearca_la  timestamptz,
  saga_lacat_pana     timestamptz,
  saga_lacat_de       uuid,
  -- cine și când
  creat_de            uuid default auth.uid(),
  creat_la            timestamptz not null default now(),
  actualizat_la       timestamptz not null default now(),
  validat_de          uuid,
  validat_la          timestamptz,
  anulat_de           uuid,
  anulat_la           timestamptz,
  constraint nir_numar_dupa_validare check (status = 'draft' or numar is not null),
  constraint nir_ciorna_fara_numar   check (status <> 'draft' or numar is null),
  constraint nir_motiv_anulare       check (status <> 'anulat' or btrim(coalesce(motiv_anulare, '')) <> '')
);

create index if not exists nir_status_idx on public.nir (status);
create index if not exists nir_data_idx on public.nir (data desc);

create table if not exists public.nir_linii (
  id                  bigint generated always as identity primary key,
  nir_id              bigint      not null references public.nir (id) on delete cascade,
  nr_crt              int         not null check (nr_crt >= 1),
  nomenclator_id      bigint      references public.saga_nomenclator (id) on delete restrict,
  -- copiate din nomenclator la salvare: NIR-ul nu se schimbă dacă nomenclatorul se corectează
  denumire            text        not null check (btrim(denumire) <> ''),
  cod_saga            text        not null check (btrim(cod_saga) <> ''),
  um                  text        not null default 'BUC',
  cant_document       numeric(12,3) check (cant_document is null or cant_document >= 0),
  cant_receptionata   numeric(12,3) not null check (cant_receptionata > 0),
  pret                numeric(12,4) not null check (pret >= 0),
  valoare             numeric(12,2) not null check (valoare >= 0),
  -- coloanele tipizatului care azi rămân goale (de confirmat cu contabila)
  adaos_unitar        numeric(12,2),
  adaos_total         numeric(12,2),
  tva_unitar          numeric(12,2),
  tva_total           numeric(12,2),
  pret_vanzare_unitar numeric(12,2),
  pret_vanzare_total  numeric(12,2),
  observatii          text,                       -- piesa concretă: „far stânga Ford Mondeo 2012”
  unique (nir_id, nr_crt)
);

create index if not exists nir_linii_nir_idx on public.nir_linii (nir_id);

comment on table public.nir is 'NIR-urile (nota de recepție și constatare de diferențe). Scrise doar prin funcțiile nir_*.';
comment on column public.nir_linii.cant_document is 'Cantitatea din documentul însoțitor; diferența față de cea recepționată = constatarea de diferențe.';

-- Auditul: un rând la fiecare schimbare a NIR-ului (trigger) și la fiecare salvare a liniilor
-- (din nir_salveaza). Fără cheie străină: istoricul rămâne și după ștergerea unei ciorne.
create table if not exists public.nir_istoric (
  id        bigint generated always as identity primary key,
  nir_id    bigint,
  numar     int,
  actiune   text        not null,
  de        uuid,
  de_email  text,
  la        timestamptz not null default now(),
  inainte   jsonb,
  dupa      jsonb
);
create index if not exists nir_istoric_nir_idx on public.nir_istoric (nir_id, la desc);

alter table public.nir enable row level security;
alter table public.nir_linii enable row level security;
alter table public.nir_istoric enable row level security;
drop policy if exists "nir citire facturare" on public.nir;
create policy "nir citire facturare" on public.nir for select using (public.is_facturare());
drop policy if exists "nir_linii citire facturare" on public.nir_linii;
create policy "nir_linii citire facturare" on public.nir_linii for select using (public.is_facturare());
drop policy if exists "nir_istoric citire facturare" on public.nir_istoric;
create policy "nir_istoric citire facturare" on public.nir_istoric for select using (public.is_facturare());
revoke all on public.nir, public.nir_linii, public.nir_istoric from anon;
revoke insert, update, delete, truncate on public.nir, public.nir_linii, public.nir_istoric from authenticated;


-- ------------------------------------------------------------
-- 4. PAZNICII — garantat în bază, nu în interfață
-- ------------------------------------------------------------
create or replace function public.nir_pazeste()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  -- singurele coloane care se mai pot schimba după validare
  stare_coloane constant text[] := array['status', 'motiv_anulare', 'anulat_de', 'anulat_la',
    'saga_eroare', 'saga_trimis_la', 'saga_reincercari', 'saga_reincearca_la',
    'saga_lacat_pana', 'saga_lacat_de', 'actualizat_la'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'NIR-ul nr. % e validat (stare: %) — nu se mai șterge. Se anulează, cu motiv.', old.numar, old.status;
    end if;
    return old;
  end if;

  if new.id <> old.id then
    raise exception 'Id-ul unui NIR nu se schimbă.';
  end if;
  if old.numar is not null and new.numar is distinct from old.numar then
    raise exception 'Numărul NIR-ului % nu se mai schimbă.', old.numar;
  end if;

  if old.status = 'draft' then
    if new.status not in ('draft', 'validat') then
      raise exception 'O ciornă de NIR doar se validează (sau se șterge), nu trece direct în „%”.', new.status;
    end if;
  else
    -- `vehicul_id` poate doar să devină gol: e ștergerea mașinii din admin (ON DELETE SET NULL);
    -- descrierea, VIN-ul și numărul rămân copiate în NIR.
    if new.vehicul_id is distinct from old.vehicul_id and new.vehicul_id is not null then
      raise exception 'NIR-ul nr. % e validat: mașina lui nu se mai schimbă.', old.numar;
    end if;
    if (to_jsonb(new) - stare_coloane - 'vehicul_id') is distinct from (to_jsonb(old) - stare_coloane - 'vehicul_id') then
      raise exception 'NIR-ul nr. % e validat: conținutul lui nu se mai modifică. Se anulează și se face altul.', old.numar;
    end if;
    if old.status = 'anulat' and new.status <> 'anulat' then
      raise exception 'NIR-ul nr. % e anulat; anularea nu se mai retrage.', old.numar;
    end if;
    if new.status = 'draft' then
      raise exception 'NIR-ul nr. % e validat; nu mai redevine ciornă.', old.numar;
    end if;
  end if;

  new.actualizat_la := now();
  return new;
end;
$$;

drop trigger if exists nir_pazeste on public.nir;
create trigger nir_pazeste before update or delete on public.nir
  for each row execute function public.nir_pazeste();

-- Liniile se scriu doar cât NIR-ul e ciornă. Părinte negăsit = ștergerea în cascadă a unei ciorne.
create or replace function public.nir_linii_pazeste()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_stare text;
  v_id    bigint := case when tg_op = 'DELETE' then old.nir_id else new.nir_id end;
begin
  if tg_op = 'UPDATE' and new.nir_id <> old.nir_id then
    raise exception 'O linie de NIR nu se mută pe alt NIR.';
  end if;
  select n.status into v_stare from public.nir n where n.id = v_id;
  if v_stare is not null and v_stare <> 'draft' then
    raise exception 'NIR-ul e validat (stare: %): liniile lui nu se mai modifică.', v_stare;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists nir_linii_pazeste on public.nir_linii;
create trigger nir_linii_pazeste before insert or update or delete on public.nir_linii
  for each row execute function public.nir_linii_pazeste();

-- Auditul automat al antetului. Mișcările lacătului de trimitere nu se notează (zgomot).
create or replace function public.nir_noteaza()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  zgomot constant text[] := array['saga_lacat_pana', 'saga_lacat_de', 'actualizat_la'];
  v_act  text;
begin
  if tg_op = 'INSERT' then
    v_act := 'creare';
  elsif tg_op = 'DELETE' then
    v_act := 'stergere';
  elsif new.status is distinct from old.status then
    v_act := old.status || ' → ' || new.status;
  elsif (to_jsonb(new) - zgomot) is distinct from (to_jsonb(old) - zgomot) then
    v_act := 'modificare';
  else
    return null;
  end if;

  insert into public.nir_istoric (nir_id, numar, actiune, de, de_email, inainte, dupa)
  values (coalesce(new.id, old.id), coalesce(new.numar, old.numar), v_act,
          auth.uid(), auth.jwt() ->> 'email',
          case when tg_op = 'INSERT' then null else to_jsonb(old) end,
          case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  return null;
end;
$$;

drop trigger if exists nir_noteaza on public.nir;
create trigger nir_noteaza after insert or update or delete on public.nir
  for each row execute function public.nir_noteaza();

revoke execute on function public.nir_pazeste() from public, anon;
revoke execute on function public.nir_linii_pazeste() from public, anon;
revoke execute on function public.nir_noteaza() from public, anon;


-- ------------------------------------------------------------
-- 5. AJUTOARE DE CITIRE A DATELOR TRIMISE DIN BROWSER (mesaje clare, în română)
-- ------------------------------------------------------------
-- Text: fără spații la capete, gol → null, refuzat dacă e prea lung.
create or replace function public.nir_text(p_val text, p_max int, p_camp text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare v text := nullif(btrim(coalesce(p_val, '')), '');
begin
  if v is not null and length(v) > p_max then
    raise exception 'Câmpul „%” e prea lung (cel mult % caractere).', p_camp, p_max;
  end if;
  return v;
end;
$$;

-- Număr: acceptă virgula zecimală; gol → null; refuză orice nu e număr.
create or replace function public.nir_numar(p_val text, p_camp text)
returns numeric
language plpgsql
immutable
set search_path = public
as $$
declare v text := replace(btrim(coalesce(p_val, '')), ',', '.');
begin
  if v = '' then return null; end if;
  if v !~ '^-?[0-9]{1,10}(\.[0-9]{1,4})?$' then
    raise exception 'Câmpul „%”: „%” nu e un număr valid (cel mult 4 zecimale).', p_camp, p_val;
  end if;
  return v::numeric;
end;
$$;

-- Dată în forma AAAA-LL-ZZ; gol → null.
create or replace function public.nir_data(p_val text, p_camp text)
returns date
language plpgsql
immutable
set search_path = public
as $$
declare v text := btrim(coalesce(p_val, ''));
begin
  if v = '' then return null; end if;
  if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Câmpul „%”: data „%” nu e în forma AAAA-LL-ZZ.', p_camp, p_val;
  end if;
  begin
    return v::date;
  exception when others then
    raise exception 'Câmpul „%”: data „%” nu există.', p_camp, p_val;
  end;
end;
$$;

revoke execute on function public.nir_text(text, int, text) from public, anon;
revoke execute on function public.nir_numar(text, text) from public, anon;
revoke execute on function public.nir_data(text, text) from public, anon;


-- ------------------------------------------------------------
-- 6. SALVAREA CIORNEI
--
-- p = { id?, data, furnizor_nume, furnizor_cod, furnizor_adresa, doc_tip, doc_numar, doc_data,
--       auto_nr, delegat, vehicul_id, vehicul_descriere, vin, nr_inmatriculare, pret_achizitie,
--       comisie: [text], primit_gestiune_nume, gestiune, observatii,
--       linii: [{ nomenclator_id, cant_document, cant_receptionata, pret, observatii,
--                 adaos_unitar, adaos_total, tva_unitar, tva_total,
--                 pret_vanzare_unitar, pret_vanzare_total }] }
-- Fără id = NIR nou. Liniile se înlocuiesc în întregime. Valoarea și totalul le calculează baza.
-- ------------------------------------------------------------
create or replace function public.nir_salveaza(p jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id      bigint := nullif(btrim(coalesce(p ->> 'id', '')), '')::bigint;
  v_stare   text;
  v_veh     bigint := nullif(btrim(coalesce(p ->> 'vehicul_id', '')), '')::bigint;
  v_doc_tip text := public.nir_text(p ->> 'doc_tip', 20, 'Tipul documentului');
  v_comisie text[] := '{}';
  v_c       jsonb;
  v_linii   jsonb := coalesce(p -> 'linii', '[]'::jsonb);
  v_l       jsonb;
  v_nr      int := 0;
  v_nom     public.saga_nomenclator%rowtype;
  v_cant    numeric;
  v_cdoc    numeric;
  v_pret    numeric;
  v_inainte jsonb;
  v_dupa    jsonb;
begin
  if not public.is_admin() then
    raise exception 'Doar administratorul poate salva un NIR.';
  end if;
  if jsonb_typeof(v_linii) <> 'array' then
    raise exception 'Liniile NIR-ului trebuie trimise ca listă.';
  end if;
  if jsonb_array_length(v_linii) > 200 then
    raise exception 'Un NIR poate avea cel mult 200 de linii.';
  end if;
  if v_doc_tip is not null and v_doc_tip not in ('contract', 'proces_verbal', 'factura', 'aviz', 'altul') then
    raise exception 'Tipul documentului „%” nu e cunoscut.', v_doc_tip;
  end if;
  if v_veh is not null and not exists (select 1 from public.vehicles where id = v_veh) then
    raise exception 'Mașina aleasă (id %) nu mai există.', v_veh;
  end if;
  if jsonb_typeof(coalesce(p -> 'comisie', '[]'::jsonb)) = 'array' then
    for v_c in select * from jsonb_array_elements(coalesce(p -> 'comisie', '[]'::jsonb)) loop
      if public.nir_text(v_c #>> '{}', 100, 'Comisia de recepție') is not null then
        v_comisie := v_comisie || public.nir_text(v_c #>> '{}', 100, 'Comisia de recepție');
      end if;
    end loop;
  end if;
  if array_length(v_comisie, 1) > 5 then
    raise exception 'Comisia de recepție are cel mult 5 membri.';
  end if;

  if v_id is null then
    insert into public.nir (data) values (coalesce(public.nir_data(p ->> 'data', 'Data'),
                                                   (now() at time zone 'Europe/Bucharest')::date))
    returning id into v_id;
  else
    select status into v_stare from public.nir where id = v_id for update;
    if v_stare is null then
      raise exception 'NIR-ul cu id % nu există.', v_id;
    end if;
    if v_stare <> 'draft' then
      raise exception 'NIR-ul e validat (stare: %): nu se mai modifică.', v_stare;
    end if;
    select coalesce(jsonb_agg(to_jsonb(l) - 'id' - 'nir_id' order by l.nr_crt), '[]'::jsonb)
      into v_inainte from public.nir_linii l where l.nir_id = v_id;
  end if;

  update public.nir set
    data                 = coalesce(public.nir_data(p ->> 'data', 'Data'), data),
    furnizor_nume        = public.nir_text(p ->> 'furnizor_nume', 200, 'Furnizorul'),
    furnizor_cod         = public.nir_text(p ->> 'furnizor_cod', 20, 'CNP / CIF furnizor'),
    furnizor_adresa      = public.nir_text(p ->> 'furnizor_adresa', 300, 'Adresa furnizorului'),
    doc_tip              = v_doc_tip,
    doc_numar            = public.nir_text(p ->> 'doc_numar', 50, 'Numărul documentului'),
    doc_data             = public.nir_data(p ->> 'doc_data', 'Data documentului'),
    auto_nr              = public.nir_text(p ->> 'auto_nr', 20, 'Auto nr.'),
    delegat              = public.nir_text(p ->> 'delegat', 100, 'Delegat'),
    vehicul_id           = v_veh,
    vehicul_descriere    = public.nir_text(p ->> 'vehicul_descriere', 200, 'Mașina'),
    vin                  = upper(public.nir_text(p ->> 'vin', 17, 'VIN')),
    nr_inmatriculare     = upper(public.nir_text(p ->> 'nr_inmatriculare', 15, 'Nr. de înmatriculare')),
    pret_achizitie       = public.nir_numar(p ->> 'pret_achizitie', 'Prețul de achiziție'),
    comisie              = v_comisie,
    primit_gestiune_nume = public.nir_text(p ->> 'primit_gestiune_nume', 100, 'Primit în gestiune'),
    gestiune             = public.nir_text(p ->> 'gestiune', 50, 'Gestiunea'),
    observatii           = public.nir_text(p ->> 'observatii', 1000, 'Observații')
  where id = v_id;

  delete from public.nir_linii where nir_id = v_id;

  for v_l in select * from jsonb_array_elements(v_linii) loop
    v_nr := v_nr + 1;
    select * into v_nom from public.saga_nomenclator
     where id = nullif(btrim(coalesce(v_l ->> 'nomenclator_id', '')), '')::bigint;
    if v_nom.id is null then
      raise exception 'Linia %: alegeți articolul din nomenclator.', v_nr;
    end if;
    v_cant := public.nir_numar(v_l ->> 'cant_receptionata', 'Cantitate recepționată, linia ' || v_nr);
    v_cdoc := public.nir_numar(v_l ->> 'cant_document', 'Cantitate din document, linia ' || v_nr);
    v_pret := public.nir_numar(v_l ->> 'pret', 'Preț, linia ' || v_nr);
    if v_cant is null or v_cant <= 0 then
      raise exception 'Linia % (%): cantitatea recepționată trebuie să fie mai mare decât 0.', v_nr, v_nom.denumire;
    end if;
    if v_cdoc is not null and v_cdoc < 0 then
      raise exception 'Linia % (%): cantitatea din document nu poate fi negativă.', v_nr, v_nom.denumire;
    end if;
    if v_pret is null or v_pret < 0 then
      raise exception 'Linia % (%): prețul trebuie să fie 0 sau mai mare.', v_nr, v_nom.denumire;
    end if;
    if round(v_cant, 3) <> v_cant then
      raise exception 'Linia % (%): cantitatea are cel mult 3 zecimale.', v_nr, v_nom.denumire;
    end if;

    insert into public.nir_linii (nir_id, nr_crt, nomenclator_id, denumire, cod_saga, um,
      cant_document, cant_receptionata, pret, valoare,
      adaos_unitar, adaos_total, tva_unitar, tva_total, pret_vanzare_unitar, pret_vanzare_total, observatii)
    values (v_id, v_nr, v_nom.id, v_nom.denumire, v_nom.cod_saga, v_nom.um,
      v_cdoc, v_cant, v_pret, round(v_cant * v_pret, 2),
      round(public.nir_numar(v_l ->> 'adaos_unitar', 'Adaos unitar, linia ' || v_nr), 2),
      round(public.nir_numar(v_l ->> 'adaos_total', 'Adaos total, linia ' || v_nr), 2),
      round(public.nir_numar(v_l ->> 'tva_unitar', 'TVA unitar, linia ' || v_nr), 2),
      round(public.nir_numar(v_l ->> 'tva_total', 'TVA total, linia ' || v_nr), 2),
      round(public.nir_numar(v_l ->> 'pret_vanzare_unitar', 'Preț vânzare unitar, linia ' || v_nr), 2),
      round(public.nir_numar(v_l ->> 'pret_vanzare_total', 'Preț vânzare total, linia ' || v_nr), 2),
      public.nir_text(v_l ->> 'observatii', 300, 'Observații, linia ' || v_nr));
  end loop;

  update public.nir
     set total = coalesce((select sum(valoare) from public.nir_linii where nir_id = v_id), 0)
   where id = v_id;

  select coalesce(jsonb_agg(to_jsonb(l) - 'id' - 'nir_id' order by l.nr_crt), '[]'::jsonb)
    into v_dupa from public.nir_linii l where l.nir_id = v_id;
  if v_inainte is distinct from v_dupa then
    insert into public.nir_istoric (nir_id, actiune, de, de_email, inainte, dupa)
    values (v_id, 'linii', auth.uid(), auth.jwt() ->> 'email', v_inainte, v_dupa);
  end if;

  return json_build_object('ok', true, 'id', v_id,
    'total', (select total from public.nir where id = v_id), 'linii', v_nr);
end;
$$;

comment on function public.nir_salveaza(jsonb) is
  'Creează sau actualizează o ciornă de NIR (antet + linii). Valoarea și totalul le calculează baza. Doar admin.';


-- ------------------------------------------------------------
-- 7. VALIDAREA: verificările + numărul următor, într-o singură tranzacție
-- ------------------------------------------------------------
create or replace function public.nir_valideaza(p_id bigint)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v       public.nir%rowtype;
  v_nr    int;
  v_linii int;
  v_suma  numeric;
  v_rau   text;
begin
  if not public.is_admin() then
    raise exception 'Doar administratorul poate valida un NIR.';
  end if;

  select * into v from public.nir where id = p_id for update;
  if v.id is null then
    raise exception 'NIR-ul cu id % nu există.', p_id;
  end if;
  if v.status <> 'draft' then
    raise exception 'NIR-ul e deja validat (nr. %, stare: %).', v.numar, v.status;
  end if;

  -- Verificările de conținut
  if btrim(coalesce(v.furnizor_nume, '')) = '' then
    raise exception 'Completați furnizorul (numele) înainte de validare.';
  end if;
  select count(*), coalesce(sum(valoare), 0) into v_linii, v_suma from public.nir_linii where nir_id = p_id;
  if v_linii = 0 then
    raise exception 'NIR-ul nu are nicio linie.';
  end if;
  select string_agg(nr_crt::text, ', ' order by nr_crt) into v_rau from public.nir_linii
   where nir_id = p_id and (btrim(cod_saga) = '' or cant_receptionata <= 0 or pret < 0
                            or valoare <> round(cant_receptionata * pret, 2));
  if v_rau is not null then
    raise exception 'Liniile % nu sunt complete (cod SAGA, cantitate > 0, preț ≥ 0).', v_rau;
  end if;
  if v.total <> v_suma then
    raise exception 'Totalul NIR-ului (%) nu e egal cu suma liniilor (%). Salvați din nou ciorna.', v.total, v_suma;
  end if;

  -- Numărul: rândul contorului e blocat până la sfârșitul tranzacției; o a doua validare
  -- simultană așteaptă aici, apoi primește numărul următor.
  select urmator into v_nr from public.nir_serie where unic for update;
  if v_nr is null then
    raise exception 'Numărul NIR de start nu e setat. Puneți-l din Admin → NIR-uri (numărul următor).';
  end if;
  if exists (select 1 from public.nir where numar = v_nr) then
    raise exception 'Numărul NIR % e deja folosit. Corectați numărul următor.', v_nr;
  end if;

  update public.nir
     set numar = v_nr, status = 'validat', validat_de = auth.uid(), validat_la = now()
   where id = p_id;
  update public.nir_serie set urmator = v_nr + 1 where unic;

  return json_build_object('ok', true, 'id', p_id, 'numar', v_nr);
end;
$$;

comment on function public.nir_valideaza(bigint) is
  'Validează o ciornă: verifică conținutul și îi dă numărul următor, fără goluri. Doar admin.';


-- ------------------------------------------------------------
-- 8. ANULAREA (cu motiv) ȘI ȘTERGEREA CIORNEI
-- ------------------------------------------------------------
create or replace function public.nir_anuleaza(p_id bigint, p_motiv text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v       public.nir%rowtype;
  v_motiv text := btrim(coalesce(p_motiv, ''));
begin
  if not public.is_admin() then
    raise exception 'Doar administratorul poate anula un NIR.';
  end if;
  if length(v_motiv) < 3 or length(v_motiv) > 500 then
    raise exception 'Scrieți motivul anulării (între 3 și 500 de caractere).';
  end if;
  select * into v from public.nir where id = p_id for update;
  if v.id is null then
    raise exception 'NIR-ul cu id % nu există.', p_id;
  end if;
  if v.status = 'draft' then
    raise exception 'O ciornă nu se anulează, se șterge.';
  end if;
  if v.status = 'anulat' then
    raise exception 'NIR-ul nr. % e deja anulat.', v.numar;
  end if;
  if v.saga_lacat_pana is not null and v.saga_lacat_pana > now() then
    raise exception 'NIR-ul nr. % se trimite chiar acum în SAGA. Încercați din nou peste un minut.', v.numar;
  end if;

  update public.nir
     set status = 'anulat', motiv_anulare = v_motiv, anulat_de = auth.uid(), anulat_la = now(),
         saga_reincearca_la = null
   where id = p_id;

  return json_build_object('ok', true, 'id', p_id, 'numar', v.numar, 'era_in_saga', v.status = 'trimis_saga');
end;
$$;

comment on function public.nir_anuleaza(bigint, text) is
  'Anulează un NIR validat, cu motiv. Numărul rămâne consumat. Un NIR deja în SAGA se șterge și acolo, de contabilă. Doar admin.';

create or replace function public.nir_sterge_ciorna(p_id bigint)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare v_stare text;
begin
  if not public.is_admin() then
    raise exception 'Doar administratorul poate șterge o ciornă de NIR.';
  end if;
  select status into v_stare from public.nir where id = p_id for update;
  if v_stare is null then
    raise exception 'NIR-ul cu id % nu există.', p_id;
  end if;
  if v_stare <> 'draft' then
    raise exception 'Doar ciornele se șterg; un NIR validat se anulează.';
  end if;
  delete from public.nir where id = p_id;
  return json_build_object('ok', true, 'id', p_id);
end;
$$;


-- ------------------------------------------------------------
-- 9. NUMĂRUL URMĂTOR (din admin): refuză un număr deja folosit
-- ------------------------------------------------------------
create or replace function public.nir_seteaza_serie(p_urmator int)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max   int;
  v_vechi int;
begin
  if not public.is_admin() then
    raise exception 'Doar administratorul poate seta numărul NIR.';
  end if;
  if p_urmator is null or p_urmator < 1 or p_urmator > 99999999 then
    raise exception 'Numărul următor trebuie să fie între 1 și 99999999.';
  end if;

  -- Blochează contorul: o validare în curs se termină întâi.
  select urmator into v_vechi from public.nir_serie where unic for update;
  select max(numar) into v_max from public.nir;
  if v_max is not null and p_urmator <= v_max then
    raise exception 'Numărul % e deja folosit: ultimul NIR din aplicație are numărul %. Numărul următor trebuie să fie cel puțin %.',
      p_urmator, v_max, v_max + 1;
  end if;

  update public.nir_serie set urmator = p_urmator, actualizat_la = now(), actualizat_de = auth.uid() where unic;
  insert into public.nir_istoric (nir_id, actiune, de, de_email, inainte, dupa)
  values (null, 'numar_urmator', auth.uid(), auth.jwt() ->> 'email',
          jsonb_build_object('urmator', v_vechi), jsonb_build_object('urmator', p_urmator));

  return json_build_object('ok', true, 'urmator', p_urmator);
end;
$$;

comment on function public.nir_seteaza_serie(int) is
  'Pune numărul pe care îl primește următorul NIR validat. Refuză un număr deja folosit. Doar admin.';


-- Drepturile: funcțiile publice doar pentru utilizatorii logați (verifică ele însele rolul admin).
revoke execute on function public.nir_salveaza(jsonb) from public, anon;
revoke execute on function public.nir_valideaza(bigint) from public, anon;
revoke execute on function public.nir_anuleaza(bigint, text) from public, anon;
revoke execute on function public.nir_sterge_ciorna(bigint) from public, anon;
revoke execute on function public.nir_seteaza_serie(int) from public, anon;
grant execute on function public.nir_salveaza(jsonb) to authenticated, service_role;
grant execute on function public.nir_valideaza(bigint) to authenticated, service_role;
grant execute on function public.nir_anuleaza(bigint, text) to authenticated, service_role;
grant execute on function public.nir_sterge_ciorna(bigint) to authenticated, service_role;
grant execute on function public.nir_seteaza_serie(int) to authenticated, service_role;


-- ------------------------------------------------------------
-- VERIFICAREA FINALĂ (doar citire). Rezultat așteptat la prima rulare:
--   31 | 1457070037 | 1457070118 | true | true   (pe producție, la 11 dec. 2026, MOTOR era încă 6K08)
-- (articole în nomenclator | codul MOTOR | codul EGR, fără „.0” | contorul există | anon nu vede NIR-urile)
-- ------------------------------------------------------------
select
  (select count(*) from public.saga_nomenclator) as articole,
  (select cod_saga from public.saga_nomenclator where denumire = 'MOTOR') as cod_motor,
  (select cod_saga from public.saga_nomenclator where denumire = 'EGR') as cod_egr,
  exists (select 1 from public.nir_serie where unic) as contor,
  not has_table_privilege('anon', 'public.nir', 'select') as anon_fara_acces;
