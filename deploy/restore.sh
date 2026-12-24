#!/bin/sh
# Brings the database back from the backup storage.
#   sh restore.sh                               the newest state
#   sh restore.sh "2027-01-15 10:30:00+05:30"   as it was at that moment
# On a new server, copy deploy/.env there first, then run this before anything else.
set -eu
cd "$(dirname "$0")"
if [ $# -gt 0 ] && ! printf %s "$1" | grep -Eq '^20[0-9]{2}-[01][0-9]-[0-3][0-9] [0-2][0-9]:[0-5][0-9]:[0-5][0-9][+]05:30$'; then
  echo 'Write the time in Indian time, exactly like this: "2027-01-15 10:30:00+05:30". Nothing was changed.'
  exit 1
fi
echo "This replaces the database on this server with the backup."
printf "Type RESTORE to continue: "
read -r answer
[ "$answer" = RESTORE ] || { echo "Nothing was changed."; exit 1; }
docker compose stop web app db
set -- ${1:+--type=time "--target=$1" --target-action=promote}
docker compose run --rm --no-deps --entrypoint sh db -c 'chown postgres:postgres /var/lib/postgresql/data && chmod 700 /var/lib/postgresql/data && exec gosu postgres pgbackrest --stanza=cet --delta --log-level-console=info "$@" restore' sh "$@"
docker compose up -d --wait db
until [ "$(docker compose exec -T db psql -qAt -U cet_owner -d cet -c 'select pg_is_in_recovery()')" = f ]; do echo "Replaying changes…"; sleep 3; done
docker compose up -d --wait
echo "Done. Open the site and check the newest test before you tell anyone that it is back."
