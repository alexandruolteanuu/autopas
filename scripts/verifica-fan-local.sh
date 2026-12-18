#!/usr/bin/env bash
# ============================================================
# MIGRĂRILE 64–67 (Comandă rapidă + sursele ei, AWB-uri externe, Decontări FAN) — local, în Docker
#
# Pornește un Postgres 17 de unică folosință, cu imitația Supabase din scripts/saga-local/,
# adaugă ce ating migrările (coloanele de AWB / livrare pe comenzi, triggerul de stoc,
# secvența numerelor de comandă, nomenclatorul FAN minim), apoi:
#   1. rulează 64, 65, 66, 67 de DOUĂ ori (idempotență);
#   2. testele de producție verifica-expediere-rapida.sql, verifica-awb-externe.sql,
#      verifica-decontari-fan.sql și verifica-comanda-rapida-surse.sql
#      → „REZULTAT OK”;
#   3. decontul: import, reimport (nu dublează), același virament pe cealaltă cale,
#      potrivirea după AWB, diferența de sumă, asocierea manuală, ignorarea, drepturile.
# La final containerul se șterge. Nu atinge nicio bază reală.
# Folosire: scripts/verifica-fan-local.sh   (cere Docker). Iese cu cod 1 la prima picare.
# ============================================================
set -uo pipefail
cd "$(dirname "$0")/.."

C=pg-fan-local
docker rm -f "$C" >/dev/null 2>&1
docker run -d --name "$C" -e POSTGRES_PASSWORD=local postgres:17 >/dev/null || { echo "Nu pot porni Docker."; exit 1; }
trap 'docker rm -f "$C" >/dev/null 2>&1' EXIT
for _ in $(seq 1 40); do docker exec "$C" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done; sleep 1

P() { docker exec -i "$C" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
Q() { docker exec "$C" psql -U postgres -tA -c "$1"; }
picat() { echo "PICAT: $*"; exit 1; }
ok()    { echo "ok   $*"; }
ADMIN=11111111-1111-1111-1111-111111111111
ca_admin() {
  docker exec -i "$C" psql -U postgres -tA -q 2>&1 <<SQL | grep -v '^{"sub\|^CONTEXT\|^$\|^SET\|^ *set_config'
select set_config('request.jwt.claims', '{"sub":"$ADMIN","role":"authenticated","email":"admin@test.local"}', false);
set role authenticated;
$1
SQL
}

P < scripts/saga-local/stub-supabase.sql >/dev/null 2>&1 || picat "imitația Supabase"
P < scripts/saga-local/date-fictive.sql >/dev/null 2>&1 || picat "datele fictive"
P < supabase/saga-facturi.sql >/dev/null 2>&1 || { P < supabase/saga-calcul.sql >/dev/null 2>&1; P < supabase/saga-export.sql >/dev/null 2>&1; P < supabase/saga-facturi.sql >/dev/null 2>&1 || picat "migrarea 49 (is_facturare)"; }
P >/dev/null <<'SQL' || picat "completările locale"
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') $$;
grant execute on function auth.role() to anon, authenticated, service_role;
alter table orders add column if not exists awb text, add column if not exists awb_generat_la timestamptz,
  add column if not exists awb_date jsonb, add column if not exists sters_la timestamptz,
  add column if not exists observatii text, add column if not exists livrare_baza numeric(10,2),
  add column if not exists livrare_stabilit_la timestamptz, add column if not exists livrare_nota text;
alter table products add column if not exists nume text not null default 'Piesa de proba',
  add column if not exists pret_lei numeric(10,2) not null default 100;
update products set stoc = 3;
create sequence if not exists public.nr_comanda_seq start 50000;
create table if not exists fan_localitati (judet text, localitate text, primary key (judet, localitate));
insert into fan_localitati values ('Neamt', 'Bistrita'), ('Neamt', 'Roman') on conflict do nothing;
create or replace function public.scade_stocul() returns trigger language plpgsql security definer set search_path = public as $$
begin update products set stoc = greatest(stoc - new.cantitate, 0) where id = new.product_id; return new; end; $$;
drop trigger if exists tr_scade_stocul on order_items;
create trigger tr_scade_stocul after insert on order_items for each row execute procedure public.scade_stocul();
SQL
ok "imitația Supabase + completările"

for runda in 1 2; do
  for m in expediere-rapida awb-externe decontari-fan comanda-rapida-surse; do
    P < "supabase/$m.sql" >/dev/null 2>&1 || { P < "supabase/$m.sql" 2>&1 | tail -5; picat "migrarea $m (runda $runda)"; }
  done
done
ok "migrările 64, 65, 66, 67 rulate de două ori"

for t in verifica-expediere-rapida verifica-awb-externe verifica-decontari-fan verifica-comanda-rapida-surse; do
  out=$(P < "scripts/$t.sql" 2>&1)
  echo "$out" | grep -q "REZULTAT OK" || { echo "$out" | tail -5; picat "$t"; }
  ok "$t → REZULTAT OK"
done

# ---------- 67: anularea și garda ----------
P < scripts/pre-verifica-comanda-rapida-surse.sql 2>&1 | grep -q "67 deja rulată" || picat "pre-verificarea 67 nu recunoaște funcția"
P < scripts/anuleaza-comanda-rapida-surse.sql >/dev/null 2>&1 || picat "anularea 67"
P < scripts/pre-verifica-comanda-rapida-surse.sql 2>&1 | grep -q "ca în git (64)" || picat "anularea 67 n-a pus la loc funcția din 64"
P >/dev/null 2>&1 <<'SQL'
create or replace function public.creeaza_comanda_rapida(p_cheie text, p_sursa text, p_client jsonb, p_items jsonb, p_transport numeric default null)
returns json language plpgsql as $x$ begin return null; end $x$;
SQL
out=$(P < supabase/comanda-rapida-surse.sql 2>&1)
echo "$out" | grep -q "OPRIT" || picat "garda 67 a rescris o funcție necunoscută"
P < supabase/expediere-rapida.sql >/dev/null 2>&1 && P < supabase/comanda-rapida-surse.sql >/dev/null 2>&1 || picat "67 după garda de amprentă"
ok "67: anularea pune la loc 64, garda oprește o funcție necunoscută"

# ---------- DECONTUL ----------
O1=$(Q "insert into orders (numar,nume,email,telefon,adresa,oras,judet,subtotal,livrare,total,awb,awb_date) values ('AP-2026-90001','Ion Pop','','07','x','Roman','Neamt',100,0,100,'7000000000001','{\"ramburs\":100}') returning id" | head -1)
O2=$(Q "insert into orders (numar,nume,email,telefon,adresa,oras,judet,subtotal,livrare,total,awb) values ('AP-2026-90002','Ana Ene','','07','x','Roman','Neamt',80,0,80,'7000000000002') returning id" | head -1)
O3=$(Q "insert into orders (numar,nume,email,telefon,adresa,oras,judet,subtotal,livrare,total) values ('AP-2026-90003','Dan Gol','','07','x','Roman','Neamt',50,0,50) returning id" | head -1)
LINII="[{\"awb\":\"7000000000001\",\"suma\":100,\"comanda_id\":$O1,\"metoda\":\"awb\"},{\"awb\":\"7000000000002\",\"suma\":90,\"comanda_id\":$O2,\"metoda\":\"awb\"},{\"awb\":\"7000000000009\",\"suma\":50}]"
ANTET='{"data_virament":"2026-12-14","total":240,"nr_colete":3,"sursa":"fisier","nume_fisier":"proba.xls"}'

r=$(ca_admin "select public.importa_decont_fan('{\"data_virament\":\"2026-12-14\",\"total\":999,\"sursa\":\"fisier\"}'::jsonb, '$LINII'::jsonb);")
echo "$r" | grep -q '"ok" : false' || picat "un total greșit în antet trebuia refuzat: $r"
ok "totalul antetului ≠ suma liniilor → refuzat"

r=$(ca_admin "select public.importa_decont_fan('$ANTET'::jsonb, '$LINII'::jsonb);")
echo "$r" | grep -q '"existent" : false' || picat "importul: $r"
D=$(Q "select id from fan_decontari limit 1")
[ "$(Q "select stare from fan_decont_linii where awb='7000000000001'")" = "potrivit" ] || picat "linia 1 trebuia „potrivit”"
[ "$(Q "select stare from fan_decont_linii where awb='7000000000002'")" = "diferenta_suma" ] || picat "linia 2 trebuia „diferenta_suma”"
[ "$(Q "select stare from fan_decont_linii where awb='7000000000009'")" = "neasociat" ] || picat "linia 3 trebuia „neasociat”"
[ "$(Q "select fan_decont_id from orders where id=$O1")" = "$D" ] || picat "comanda 1 n-a primit decontul"
[ -n "$(Q "select ramburs_incasat_la from orders where id=$O1")" ] || picat "comanda 1 n-a primit ramburs_incasat_la"
ok "importul: potrivit / diferenta_suma / neasociat, comanda marcată încasată"

r=$(ca_admin "select public.importa_decont_fan('$ANTET'::jsonb, '$LINII'::jsonb);")
echo "$r" | grep -q '"existent" : true' || picat "reimportul: $r"
r=$(ca_admin "select public.importa_decont_fan('{\"data_virament\":\"2026-12-14\",\"sursa\":\"api\"}'::jsonb, '$LINII'::jsonb);")
echo "$r" | grep -q '"existent" : true' || picat "același virament din API: $r"
[ "$(Q "select count(*) from fan_decontari")" = "1" ] || picat "decontul s-a dublat"
ok "reimportul și același virament din API nu dublează"

L3=$(Q "select id from fan_decont_linii where awb='7000000000009'")
r=$(ca_admin "select public.asociaza_linie_decont($L3, $O3);")
echo "$r" | grep -q '"stare" : "potrivit"' || picat "asocierea manuală: $r"
r=$(ca_admin "select public.ignora_linie_decont($L3, 'proba');")
echo "$r" | grep -q '"ok" : false' || picat "o linie legată nu se ignoră: $r"
ok "asocierea manuală → potrivit; linia legată nu se poate ignora"

[ "$(Q "select potrivite||'/'||diferente||'/'||neasociate||'/'||suma_linii from fan_decontari_rezumat where id=$D")" = "2/1/0/240.00" ] \
  || picat "rezumatul: $(Q "select * from fan_decontari_rezumat")"
ok "rezumatul: 2 potrivite, 1 diferență, 0 neasociate, 240,00 lei"

r=$(docker exec -i "$C" psql -U postgres -tA -q 2>&1 <<SQL
select set_config('request.jwt.claims', '{"sub":"$(Q "select id from profiles where role='operator' limit 1")","role":"authenticated"}', false);
set role authenticated;
select public.importa_decont_fan('{"data_virament":"2026-12-15","sursa":"fisier"}'::jsonb, '[{"awb":"1","suma":1}]'::jsonb);
select count(*) from fan_decontari;
SQL
)
echo "$r" | grep -q '"ok" : false' || picat "operatorul n-are voie să importe: $r"
echo "$r" | tail -1 | grep -q '^0$' || picat "operatorul n-are voie să citească decontările: $r"
r=$(docker exec -i "$C" psql -U postgres -tA -q -c "set role anon; select public.importa_decont_fan('{}'::jsonb,'[]'::jsonb);" 2>&1)
echo "$r" | grep -qi "permission denied" || picat "anon a putut chema importul: $r"
ok "drepturile: operatorul și anon nu importă, operatorul nu citește"

echo "REZULTAT OK: toate verificările locale au trecut."
