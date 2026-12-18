#!/usr/bin/env bash
# ============================================================
# MIGRAREA 68 (ofertare pieseauto.ro) — local, în Docker. Nu atinge nicio bază reală.
# Pre-verificarea, migrarea de două ori (setările alese rămân), testul de producție (nu lasă nimic),
# 20 de oferte simultane la aceeași cerere → una singură, anularea (refuzul + ștergerea + re-rularea).
# Folosire: scripts/verifica-pa-local.sh   (cere Docker). Iese cu cod 1 la prima picare. ~10 s
# ============================================================
set -uo pipefail
cd "$(dirname "$0")/.."
C=pg-pa-local; T=$(mktemp -d)
docker rm -f "$C" >/dev/null 2>&1
docker run -d --name "$C" -e POSTGRES_PASSWORD=local postgres:17 >/dev/null || { echo "Nu pot porni Docker."; exit 1; }
trap 'docker rm -f "$C" >/dev/null 2>&1; rm -rf "$T"' EXIT
# -h 127.0.0.1: serverul temporar de la inițializare ascultă doar pe socket
for _ in $(seq 80); do docker exec "$C" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break; sleep .5; done
P() { docker exec -i "$C" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
Q() { docker exec "$C" psql -U postgres -tA -c "$1"; }
picat() { echo "PICAT: $*"; exit 1; }
ok()    { echo "ok   $*"; }

P < scripts/saga-local/stub-supabase.sql >/dev/null 2>&1 || picat "imitația Supabase"
P < scripts/saga-local/date-fictive.sql >/dev/null 2>&1 || picat "datele fictive"
P >/dev/null 2>&1 <<'SQL' || picat "imitația pg_cron"
create schema cron;
create table cron.job (jobid serial primary key, jobname text unique, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (n, s, c)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid::bigint $$;
create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname = n returning true $$;
SQL

# pg_cron e doar imitat aici, deci a treia coloană e „NU”
r=$(P -tA < scripts/pre-verifica-pa-ofertare.sql 2>&1); [ "$r" = "da|da|NU|da|0" ] || picat "pre-verificarea: $r"
ok "pre-verificarea"

r=$(P -tA < supabase/pa-ofertare.sql 2>&1) || picat "migrarea 68: $r"
grep -q '^8|8|f|observare|45|20|200|f|1$' <<<"$r" || picat "verificarea finală: $r"
Q "update pa_setari set limita_ora = 7" >/dev/null
r=$(P -tA < supabase/pa-ofertare.sql 2>&1) || picat "migrarea 68, a doua rulare: $r"
grep -q '^8|8|f|observare|45|7|200|f|1$' <<<"$r" || picat "re-rularea a schimbat setările: $r"
ok "migrarea rulată de două ori; setările alese rămân"

r=$(P < scripts/verifica-pa-ofertare.sql 2>&1); grep -q "REZULTAT OK: toate cele 10 " <<<"$r" || picat "testul: $r"
[ "$(Q "select (select count(*) from pa_cereri) + (select count(*) from pa_oferte)")" = 0 ] || picat "testul a lăsat rânduri"
ok "verifica-pa-ofertare.sql — 10 verificări, nimic rămas"

Q "insert into pa_cereri (id, url) values (1, 'x')" >/dev/null
for i in $(seq 20); do Q "insert into pa_oferte (cerere_id, mod) values (1, 'auto')" > "$T/$i" 2>&1 & done; wait
[ "$(Q "select count(*) from pa_oferte")" = 1 ] && [ "$(cat "$T"/* | grep -c pa_oferte_o_singura_pe_cerere)" = 19 ] || picat "oferte simultane: $(cat "$T"/* | head -3)"
ok "20 de oferte simultane la aceeași cerere → una singură"

Q "update pa_oferte set stare = 'trimisa', trimisa_la = now()" >/dev/null
r=$(P < scripts/anuleaza-pa-ofertare.sql 2>&1); grep -q "OPRIT: există oferte" <<<"$r" || picat "anularea nu a refuzat: $r"
Q "delete from pa_oferte" >/dev/null
r=$(P < scripts/anuleaza-pa-ofertare.sql 2>&1) || picat "anularea: $r"
[ "$(Q "select (select count(*) from pg_class where relname like 'pa\_%') + (select count(*) from pg_proc where proname like 'pa\_%') + (select count(*) from cron.job)")" = 0 ] || picat "anularea a lăsat obiecte"
P < supabase/pa-ofertare.sql >/dev/null 2>&1 || picat "re-rularea după anulare"
ok "anularea refuză cu oferte trimise; altfel șterge tot; re-rularea merge"
echo "TOATE VERIFICĂRILE MIGRĂRII 68 AU TRECUT."
