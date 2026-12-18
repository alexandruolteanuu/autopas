-- ============================================================
-- MIGRAREA 68 — Ofertare la cererile de piese de pe pieseauto.ro (tabelele)
--
-- Planul: docs/pieseauto-ofertare.md. Extensia de Chrome citește cererile din contul firmei și le trimite
-- site-ului; site-ul le potrivește cu stocul; ofertele pleacă tot prin extensie, la ritmul din `pa_setari`.
--
-- CE FACE (doar obiecte noi; nu atinge comenzile, piesele, e-mailurile sau vreo funcție existentă)
--   pa_dispozitive   — calculatoarele cu extensia; doar amprenta tokenului, niciodată tokenul
--   pa_setari        — un singur rând: OPRIT, mod „observare”, 45 s / 20 pe oră / 200 pe zi
--   pa_cereri        — cererea (id = numărul ei de pe pieseauto.ro). Verificat pe paginile salvate: piesele
--                      cerute separat pentru aceeași mașină sunt cereri DIFERITE, legate prin `grup_id`
--   pa_cereri_piese  — piesele desfăcute din textul unei cereri („far dreapta, capotă, trager” = 3 rânduri)
--   pa_potriviri     — piesa noastră propusă pentru o piesă cerută: scor, motive, decizie
--   pa_oferte        — CEL MULT UNA pe cerere, orice s-ar întâmpla (unic pe cerere_id); se reîncearcă
--                      același rând, nu se face altul
--   pa_oferte_linii  — piesele din ofertă („Adaugă încă o piesă”); unic pe ofertă + piesă
--   pa_jurnal        — ce s-a întâmplat. NU se scriu în el VIN-ul sau localitatea
--   pa_sterge_date_personale() + programul zilnic — după 90 de zile: VIN, oraș, județ și copia brută
--
-- DREPTURI: echipa citește; dispozitivele le vede doar adminul. Din browser se scrie DOAR `pa_setari`,
-- doar de admin. Restul îl scrie numai serverul (service_role), după ce verifică tokenul sau omul.
-- IDEMPOTENTĂ. O re-rulare nu schimbă setările alese.
-- ============================================================

create table if not exists public.pa_dispozitive (
  id                bigint generated always as identity primary key,
  nume              text        not null check (btrim(nume) <> ''),
  token_hash        text        not null unique,
  stare             text        not null default 'activ' check (stare in ('activ', 'oprit', 'alerta', 'revocat')),
  stare_detalii     text,
  versiune_extensie text,
  ultima_activitate timestamptz,
  creat_de          uuid,
  creat_la          timestamptz not null default now(),
  revocat_la        timestamptz
);

create table if not exists public.pa_setari (
  unic                  boolean primary key default true check (unic),
  pornit                boolean not null default false,      -- comutatorul de oprire
  mod                   text    not null default 'observare' check (mod in ('observare', 'un_click', 'automat')),
  verificare_secunde    int     not null default 120 check (verificare_secunde >= 120),
  pauza_min_secunde     int     not null default 45  check (pauza_min_secunde >= 45),
  limita_ora            int     not null default 20  check (limita_ora between 0 and 80),
  limita_zi             int     not null default 200 check (limita_zi between 0 and 1000),
  prag                  numeric(5,2) not null default 100 check (prag between 0 and 100),  -- scorul minim pentru „automat”
  ignora_marci_lipsa    boolean not null default false,      -- decizia proprietarului: OPRIT implicit
  email_alerte          text,                                -- gol = încă nealeasă
  actualizat_la         timestamptz not null default now()
);
insert into public.pa_setari (unic) values (true) on conflict (unic) do nothing;

create table if not exists public.pa_cereri (
  id               bigint      primary key check (id > 0),   -- numărul cererii pe pieseauto.ro
  url              text        not null,
  grup_id          text,                                     -- același la toate cererile unui grup
  titlu            text,                                     -- în listă e tăiat la 100 de caractere; întreg, pe pagina cererii
  descriere        text,                                     -- observația cumpărătorului („Cod motor SH”)
  masina_text      text,                                     -- mașina, exact cum e scrisă la ei
  categorie_pieseauto text,                                  -- una pe cerere („Aripă față”)
  marca            text,
  model            text,
  an               int,
  motorizare       text,
  caroserie        text,
  vin              text,
  judet            text,
  oras             text,
  tip_dorit        text,                                     -- textul lor („Caut doar piese din dezmembrări”)
  nr_oferte        int         not null default 0 check (nr_oferte >= 0),
  stare_noastra    text        not null default 'noua'
                   check (stare_noastra in ('noua', 'de_revizuit', 'ofertata', 'ignorata', 'eroare')),
  raw_json         jsonb,
  prima_vazuta_la  timestamptz not null default now(),
  ultima_vazuta_la timestamptz not null default now(),
  detalii_la       timestamptz,                              -- când s-a citit pagina cererii (null = doar din listă)
  date_sterse_la   timestamptz                               -- când s-au șters VIN-ul și localitatea
);
create index if not exists pa_cereri_stare_idx on public.pa_cereri (stare_noastra, prima_vazuta_la desc);
create index if not exists pa_cereri_grup_idx on public.pa_cereri (grup_id);
create index if not exists pa_cereri_vazuta_idx on public.pa_cereri (prima_vazuta_la desc);

create table if not exists public.pa_cereri_piese (
  id                  bigint generated always as identity primary key,
  cerere_id           bigint not null references public.pa_cereri (id) on delete cascade,
  text                text   not null check (btrim(text) <> ''),
  constraint pa_cereri_piese_unic unique (cerere_id, text)
);

create table if not exists public.pa_potriviri (
  id              bigint generated always as identity primary key,
  cerere_piesa_id bigint       not null references public.pa_cereri_piese (id) on delete cascade,
  product_id      bigint       not null references public.products (id) on delete cascade,
  scor            numeric(5,2) not null check (scor between 0 and 100),
  motive          jsonb        not null default '[]'::jsonb,
  decizie         text         not null check (decizie in ('auto', 'revizuire', 'respins')),
  creat_la        timestamptz  not null default now(),
  constraint pa_potriviri_unic unique (cerere_piesa_id, product_id)
);
create index if not exists pa_potriviri_produs_idx on public.pa_potriviri (product_id);

-- `restrict`: o cerere la care am ofertat nu se poate șterge (am uita că am ofertat).
create table if not exists public.pa_oferte (
  id             bigint generated always as identity primary key,
  cerere_id      bigint      not null references public.pa_cereri (id) on delete restrict,
  mod            text        not null check (mod in ('auto', 'manual')),
  -- in_coada → preluata (extensia lucrează) → trimisa → confirmata. „de_verificat” = s-a apăsat „Adaugă
  -- oferta”, dar confirmarea nu s-a văzut: NU se reîncearcă singură.
  stare          text        not null default 'in_coada'
                 check (stare in ('in_coada', 'preluata', 'trimisa', 'confirmata', 'de_verificat', 'esuata', 'anulata')),
  incercari      int         not null default 0 check (incercari >= 0),
  eroare         text,
  dispozitiv_id  bigint references public.pa_dispozitive (id) on delete set null,
  creat_de       uuid,
  creat_la       timestamptz not null default now(),
  preluata_la    timestamptz,
  trimisa_la     timestamptz,
  confirmata_la  timestamptz,
  constraint pa_oferte_o_singura_pe_cerere unique (cerere_id)
);
create index if not exists pa_oferte_stare_idx on public.pa_oferte (stare, creat_la);
create index if not exists pa_oferte_trimisa_idx on public.pa_oferte (trimisa_la);

-- Titlul și prețul sunt cele din momentul ofertei; piesa ștearsă mai târziu nu strică istoricul.
create table if not exists public.pa_oferte_linii (
  id                 bigint generated always as identity primary key,
  oferta_id          bigint        not null references public.pa_oferte (id) on delete cascade,
  cerere_piesa_id    bigint references public.pa_cereri_piese (id) on delete set null,
  product_id         bigint references public.products (id) on delete set null,
  titlu              text          not null,
  pret               numeric(10,2) not null check (pret > 0),
  anunt_pieseauto_id text,                                   -- null = ofertă fără anunț (titlu + preț)
  constraint pa_oferte_linii_unic unique (oferta_id, product_id)
);
create index if not exists pa_oferte_linii_produs_idx on public.pa_oferte_linii (product_id);

create table if not exists public.pa_jurnal (
  id            bigint generated always as identity primary key,
  eveniment     text        not null,
  detalii       jsonb,
  cerere_id     bigint references public.pa_cereri (id) on delete set null,
  dispozitiv_id bigint references public.pa_dispozitive (id) on delete set null,
  la            timestamptz not null default now()
);
create index if not exists pa_jurnal_la_idx on public.pa_jurnal (la desc);

-- ------------------------------------------------------------
-- DREPTURILE
-- ------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['pa_dispozitive','pa_setari','pa_cereri','pa_cereri_piese','pa_potriviri','pa_oferte','pa_oferte_linii','pa_jurnal'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists "pa citire" on public.%I', t);
    execute format('create policy "pa citire" on public.%I for select to authenticated using (public.%s())',
                   t, case when t = 'pa_dispozitive' then 'is_admin' else 'is_staff' end);
  end loop;
end $$;
grant update on public.pa_setari to authenticated;
drop policy if exists "pa setari scriere" on public.pa_setari;
create policy "pa setari scriere" on public.pa_setari for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ------------------------------------------------------------
-- VIN-UL ȘI LOCALITATEA: 90 DE ZILE (decizia proprietarului, 18 decembrie 2026)
-- ------------------------------------------------------------
-- `raw_json` e copia brută a paginii, deci le conține și el: pleacă odată cu ele.
create or replace function public.pa_sterge_date_personale()
returns int language plpgsql security definer set search_path = public as $fn$
declare n int;
begin
  update pa_cereri set vin = null, oras = null, judet = null, raw_json = null, date_sterse_la = now()
   where date_sterse_la is null and prima_vazuta_la < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end; $fn$;
revoke execute on function public.pa_sterge_date_personale() from public;
revoke execute on function public.pa_sterge_date_personale() from anon;
revoke execute on function public.pa_sterge_date_personale() from authenticated;
grant  execute on function public.pa_sterge_date_personale() to service_role;

-- O cerere veche, recitită de extensie, nu readuce datele șterse.
create or replace function public.pa_cereri_fara_date_sterse()
returns trigger language plpgsql set search_path = public as $fn$
begin
  if old.date_sterse_la is not null then
    new.vin := null; new.oras := null; new.judet := null; new.raw_json := null;
    new.date_sterse_la := old.date_sterse_la;
  end if;
  new.prima_vazuta_la := old.prima_vazuta_la;                -- de la ea se numără cele 90 de zile
  return new;
end; $fn$;
revoke execute on function public.pa_cereri_fara_date_sterse() from public;
revoke execute on function public.pa_cereri_fara_date_sterse() from anon;
drop trigger if exists pa_cereri_date_sterse on public.pa_cereri;
create trigger pa_cereri_date_sterse before update on public.pa_cereri
  for each row execute function public.pa_cereri_fara_date_sterse();

-- Zilnic, la 02:20 UTC. Același nume = programul se înlocuiește, nu se dublează.
select cron.schedule('pa-date-personale', '20 2 * * *', 'select public.pa_sterge_date_personale();');

-- ------------------------------------------------------------
-- VERIFICAREA FINALĂ (doar citire). Rezultat așteptat la prima rulare:
--   8 | 8 | false | observare | 45 | 20 | 200 | false | 1
-- ------------------------------------------------------------
select
  (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind = 'r' and c.relname like 'pa\_%') as tabele,
  (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind = 'r' and c.relname like 'pa\_%' and c.relrowsecurity) as cu_rls,
  s.pornit, s.mod, s.pauza_min_secunde as pauza, s.limita_ora as pe_ora, s.limita_zi as pe_zi, s.ignora_marci_lipsa as ignora,
  (select count(*) from cron.job where jobname = 'pa-date-personale') as program_zilnic
from public.pa_setari s;
