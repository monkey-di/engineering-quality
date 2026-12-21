#!/bin/sh
# В одноразовом контейнере нет доступа к Docker и базе стенда.
set -eu
umask 077
dir=$(mktemp -d)
cleanup() {
 if test -s "$dir/data/postmaster.pid"; then pg_ctl -D "$dir/data" -m fast -w stop; fi
 rm -rf -- "$dir"
}
trap cleanup EXIT
postgres --version | grep -E '^postgres \(PostgreSQL\) 17\.'
openssl rand -hex 32 >"$dir/temporary"
initdb -U temporary -D "$dir/data" --locale=C.UTF-8 --auth=scram-sha-256 --pwfile="$dir/temporary" >/dev/null
pg_ctl -D "$dir/data" -o "-h 127.0.0.1 -k $dir -c jit=off" -l "$dir/postgres.log" -w start
unset PGHOST PGPORT PGSERVICE PGPASSWORD
export DATABASE_URL="postgres://temporary:$(cat "$dir/temporary")@127.0.0.1:5432/postgres"
"$@"
