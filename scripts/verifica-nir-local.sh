#!/usr/bin/env bash
# ============================================================
# VERIFICĂRILE NIR CARE NU SE POT FACE PE PRODUCȚIE — local, în Docker
#
# Pornește un Postgres 17 de unică folosință, îl îmbracă în imitația minimă a Supabase
# (scripts/saga-local/stub-supabase.sql + date-fictive.sql + tabela `vehicles`), aplică
# migrările 47–49 (de la 49 vine `is_facturare`) și migrarea 61 (NIR), apoi:
#   1. migrarea 61 rulată de DOUĂ ori (idempotență) + verificarea ei finală;
#   2. testul de producție scripts/verifica-nir.sql → „REZULTAT OK”;
#   3. CONCURENȚA: 20 de validări pornite simultan → 20 de numere distincte și consecutive
#      (897–916), contorul exact după ele (917);
#   4. același NIR validat de două ori simultan → un singur număr consumat;
#   5. MIGRAREA 62 (coada NIR → SAGA), cu imitații minime pentru pg_cron / pg_net: rulată de două
#      ori, testul de producție scripts/verifica-nir-saga.sql, 20 de lacăte cerute simultan pe
#      același NIR → exact unul, ceasul (trezește doar când e ceva scadent, cel mult o dată la 50 s),
#      anularea 62 (refuză cu încercări în jurnal) și re-rularea;
#   6. anularea migrării 61 refuză cât există NIR-uri validate; pe o bază fără ele șterge tot,
#      iar re-rularea migrării o reface.
# La final containerul se șterge. Nu atinge nicio bază reală.
#
# Folosire: scripts/verifica-nir-local.sh   (cere Docker)
# Iese cu cod 1 la prima verificare picată.
# ============================================================
set -uo pipefail
cd "$(dirname "$0")/.."

C=pg-nir-local
T="$(mktemp -d)"
docker rm -f "$C" >/dev/null 2>&1
docker run -d --name "$C" -e POSTGRES_PASSWORD=local postgres:17 >/dev/null || { echo "Nu pot porni Docker."; exit 1; }
trap 'docker rm -f "$C" >/dev/null 2>&1; rm -rf "$T"' EXIT
for _ in $(seq 1 40); do docker exec "$C" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done; sleep 1

P()  { docker exec -i "$C" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
Q()  { docker exec "$C" psql -U postgres -tA -c "$1"; }
picat() { echo "PICAT: $*"; exit 1; }
ok()    { echo "ok   $*"; }

ADMIN=11111111-1111-1111-1111-111111111111
# Rulează SQL „ca” adminul fictiv logat (rolul authenticated, ca în aplicație).
ca_admin() {
  docker exec -i "$C" psql -U postgres -tA -q 2>&1 <<SQL | grep -v '^{"sub\|^CONTEXT\|^$\|^SET'
select set_config('request.jwt.claims', '{"sub":"$ADMIN","role":"authenticated","email":"admin@test.local"}', false);
set role authenticated;
$1
SQL
}

P < scripts/saga-local/stub-supabase.sql >/dev/null 2>&1 || picat "imitația Supabase"
P < scripts/saga-local/date-fictive.sql >/dev/null 2>&1 || picat "datele fictive"
# `vehicles` cu coloanele folosite de NIR și de test (structura din schema.sql + pagini-masini.sql)
P >/dev/null 2>&1 <<'SQL' || picat "tabela vehicles"
create table vehicles (id bigint generated always as identity primary key, slug text unique not null, nume text not null,
  an int, vin_masca text, cost_achizitie numeric(10,2), publicat boolean not null default true);
SQL
for m in saga-calcul saga-export saga-facturi saga-api; do
  P < "supabase/$m.sql" >/dev/null 2>&1 || picat "migrarea $m"
done
ok "imitația Supabase + migrările 47–49 și 52"

# 1. Migrarea 61, de două ori
P < supabase/nir.sql > "$T/m1.out" 2>&1 || picat "migrarea 61: $(grep -m1 'ERROR' "$T/m1.out")"
r=$(P -tA < supabase/nir.sql 2>&1) || picat "migrarea 61, a doua rulare (idempotență): $r"
grep -q '^31|1457070037|1457070118|t|t$' <<<"$r" || picat "verificarea finală a migrării 61: am „$r”, aștept 31|1457070037|1457070118|t|t"
ok "migrarea 61 rulată de două ori; verificarea finală 31 | 1457070037 | 1457070118 | true | true"

# 2. Testul de producție
r="$(P < scripts/verifica-nir.sql 2>&1)"
grep -q "REZULTAT OK" <<<"$r" || picat "verifica-nir.sql: $(grep -m1 -o 'VERIFICARE PICATĂ.*\|ERROR:.*' <<<"$r")"
ok "verifica-nir.sql — $(grep -o 'toate cele [0-9]* verificări' <<<"$r")"
[ "$(Q "select count(*) from nir")" = 0 ] || picat "verifica-nir.sql a lăsat NIR-uri în bază"
ok "verifica-nir.sql nu a lăsat nimic în bază"

# 3. Concurența: 20 de ciorne, apoi 20 de validări simultane
A=$(Q "select id from saga_nomenclator order by ordine limit 1")
for g in $(seq 1 20); do
  ca_admin "select nir_salveaza('{\"furnizor_nume\":\"Furnizor $g\",\"linii\":[{\"nomenclator_id\":$A,\"cant_receptionata\":\"1\",\"pret\":\"$g\"}]}'::jsonb);" >/dev/null
done
[ "$(Q "select count(*) from nir where status='draft'")" = 20 ] || picat "nu s-au creat cele 20 de ciorne"
ca_admin "select nir_seteaza_serie(897);" | grep -q '"ok" : true' || picat "setarea numărului 897"
for id in $(Q "select id from nir order by id"); do ca_admin "select nir_valideaza($id);" > "$T/v-$id.out" & done; wait
reusite=$(cat "$T"/v-*.out | grep -c '"ok" : true')
[ "$reusite" = 20 ] || picat "concurență: $reusite din 20 de validări reușite ($(grep -h -m1 ERROR "$T"/v-*.out | head -1))"
r=$(Q "select count(distinct numar), min(numar), max(numar), (select urmator from nir_serie) from nir where status='validat'")
[ "$r" = "20|897|916|917" ] || picat "concurență: numerele nu sunt 897–916 fără goluri (am: $r)"
ok "concurență: 20 de validări simultane → numerele 897–916, fără goluri, contorul 917"

# 4. Același NIR validat de două ori simultan
ID=$(ca_admin "select nir_salveaza('{\"furnizor_nume\":\"Dublu\",\"linii\":[{\"nomenclator_id\":$A,\"cant_receptionata\":\"1\",\"pret\":\"5\"}]}'::jsonb) ->> 'id';")
ca_admin "select nir_valideaza($ID);" > "$T/d1.out" & ca_admin "select nir_valideaza($ID);" > "$T/d2.out"; wait
reusite=$(cat "$T"/d[12].out | grep -c '"ok" : true')
r=$(Q "select numar, (select urmator from nir_serie) from nir where id = $ID")
[ "$reusite" = 1 ] && [ "$r" = "917|918" ] || picat "același NIR validat simultan: $reusite reușite, număr|contor = $r (aștept 1 reușită, 917|918)"
ok "același NIR validat de două ori simultan → o singură validare, un singur număr (917)"

# 5. Migrarea 62 — imitațiile pg_cron / pg_net și `saga_trezire` (din migrarea 60)
P >/dev/null 2>&1 <<'SQL' || picat "imitațiile pg_cron / pg_net"
create schema cron;
create table cron.job (jobid serial primary key, jobname text unique, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (n, s, c)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid::bigint $$;
create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname = n returning true $$;
create schema net;
create table net.cereri (id serial primary key, url text, headers jsonb);
create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as $$
  insert into net.cereri (url, headers) values (url, headers) returning id::bigint $$;
create table public.saga_trezire (unic boolean primary key default true check (unic), activ boolean not null default true,
  webhook_url text not null default 'https://exemplu.test/api/saga-coada',
  webhook_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  ultima timestamptz not null default '-infinity');
insert into public.saga_trezire (unic) values (true);
SQL
P < supabase/nir-saga.sql > "$T/m2.out" 2>&1 || picat "migrarea 62: $(grep -m1 'ERROR' "$T/m2.out")"
r=$(P -tA < supabase/nir-saga.sql 2>&1) || picat "migrarea 62, a doua rulare (idempotență): $r"
grep -q '^t|t|t|t$' <<<"$r" || picat "verificarea finală a migrării 62: am „$r”, aștept t|t|t|t"
[ "$(Q "select count(*) from cron.job where jobname='saga-coada-nir'")" = 1 ] || picat "programul pg_cron dublat la re-rulare"
ok "migrarea 62 rulată de două ori; verificarea finală true | true | true | true; un singur program pg_cron"

r="$(P < scripts/verifica-nir-saga.sql 2>&1)"
grep -q "REZULTAT OK" <<<"$r" || picat "verifica-nir-saga.sql: $(grep -m1 -o 'VERIFICARE PICATĂ.*\|ERROR:.*' <<<"$r")"
ok "verifica-nir-saga.sql — $(grep -o 'toate cele [0-9]* verificări' <<<"$r")"

# Lacătul motorului: 20 de cereri simultane pe același NIR scadent → exact una îl primește
ID=$(Q "select id from nir where status='validat' order by id limit 1")
Q "update nir set saga_reincearca_la = now() - interval '1 minute', saga_lacat_pana = null, saga_lacat_de = null where id = $ID" >/dev/null
for g in $(seq 1 20); do Q "select nir_saga_ia($ID, null)" > "$T/l-$g.out" & done; wait
reusite=$(cat "$T"/l-*.out | grep -c '[0-9a-f]\{8\}-')
[ "$reusite" = 1 ] || picat "lacătul NIR: $reusite din 20 de cereri simultane l-au primit (trebuia exact 1)"
ok "lacătul NIR: 20 de cereri simultane → exact una îl primește"

# Ceasul: nimic scadent (NIR-ul e blocat) → nu trezește; lacăt expirat → trezește o dată; a doua oară în 50 s → nu
[ "$(Q "select saga_ceas_nir()")" = f ] || picat "ceasul a trezit ruta deși NIR-ul era blocat"
Q "update nir set saga_lacat_pana = now() - interval '1 second' where id = $ID" >/dev/null
[ "$(Q "select saga_ceas_nir()")" = t ] || picat "ceasul nu a trezit ruta pentru un NIR scadent"
[ "$(Q "select saga_ceas_nir()")" = f ] || picat "ceasul a trezit ruta de două ori în 50 de secunde"
r=$(Q "select count(*), bool_and(url = 'https://exemplu.test/api/saga-coada' and headers ? 'x-autopas-saga') from net.cereri")
[ "$r" = "1|t" ] || picat "ceasul: cererile trimise nu sunt cele așteptate ($r)"
Q "update nir set saga_reincearca_la = null, saga_lacat_pana = null, saga_lacat_de = null where id = $ID" >/dev/null
ok "ceasul NIR: trezește doar când e ceva scadent, cel mult o dată la 50 s, pe adresa și cu secretul facturilor"

# Anularea 62: refuză cu încercări în jurnal; fără ele șterge tot; re-rularea o reface
Q "insert into nir_incercari (nir_id, numar) values ($ID, 1)" >/dev/null
r="$(P < scripts/anuleaza-nir-saga.sql 2>&1)"
grep -q "OPRIT: există încercări" <<<"$r" || picat "anularea migrării 62 nu a refuzat cu încercări în jurnal"
Q "delete from nir_incercari" >/dev/null
P < scripts/anuleaza-nir-saga.sql >/dev/null 2>&1 || picat "anularea migrării 62"
[ "$(Q "select to_regclass('public.nir_incercari') is null and to_regprocedure('public.saga_ceas_nir()') is null and not exists (select 1 from cron.job where jobname='saga-coada-nir') and not exists (select 1 from information_schema.columns where table_name='saga_trimiteri' and column_name='nir_ids')")" = t ] \
  || picat "anularea migrării 62 a lăsat obiecte"
P < supabase/nir-saga.sql >/dev/null 2>&1 || picat "re-rularea migrării 62 după anulare"
P < scripts/anuleaza-nir-saga.sql >/dev/null 2>&1 || picat "a doua anulare a migrării 62"
ok "anularea migrării 62 refuză cu încercări în jurnal; altfel șterge tot; re-rularea o reface"

# 6. Anularea migrării
r="$(P < scripts/anuleaza-nir.sql 2>&1)"   # psql iese cu eroare: refuzul e chiar rezultatul așteptat
grep -q "OPRIT: există NIR-uri validate" <<<"$r" || picat "anularea migrării 61 nu a refuzat cu NIR-uri validate"
[ "$(Q "select count(*) from nir")" = 21 ] || picat "anularea refuzată a șters totuși NIR-uri"
ok "anularea migrării 61 refuză cât există NIR-uri validate"
Q "alter table nir disable trigger nir_pazeste; delete from nir; alter table nir enable trigger nir_pazeste" >/dev/null
P < scripts/anuleaza-nir.sql >/dev/null 2>&1 || picat "anularea migrării 61 pe o bază fără NIR-uri validate"
[ "$(Q "select to_regclass('public.nir') is null and to_regclass('public.saga_nomenclator') is null and to_regprocedure('public.nir_salveaza(jsonb)') is null")" = t ] \
  || picat "anularea migrării 61 a lăsat obiecte"
P < supabase/nir.sql >/dev/null 2>&1 || picat "re-rularea migrării 61 după anulare"
[ "$(Q "select count(*) from saga_nomenclator")" = 31 ] || picat "re-rularea după anulare nu a refăcut nomenclatorul"
ok "anularea migrării 61 șterge tot; re-rularea o reface"

echo "TOATE VERIFICĂRILE NIR LOCALE AU TRECUT."
