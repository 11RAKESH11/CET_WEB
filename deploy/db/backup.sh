#!/bin/sh
# Makes a full backup every Sunday and a smaller one on other days, between 2 and 5 am in India.
# In between, PostgreSQL itself sends every change. Writes the state for the System page.

sql() { psql -qAt -h /var/run/postgresql -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"; }
until pg_isready -q -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"; do sleep 2; done
until pgbackrest --stanza=cet stanza-create; do echo "backup: the storage did not answer, trying again"; sleep 30; done

while true; do
  now=$(date +%s)
  hour=$(TZ=IST-5:30 date +%H)
  # Fails when the storage cannot be reached. The tool itself then says that there are no backups (2 = truly none yet).
  latest() { pgbackrest --stanza=cet --output=json --log-level-console=error info | jq -er '.[0] | select(.status.code == 0 or .status.code == 2) | [.backup[]?.timestamp.stop] | max // 0'; }
  if last=$(latest); then
    age=$((now - last))
    if [ "$age" -gt 93600 ] || { [ "$age" -gt 72000 ] && [ "$hour" -ge 2 ] && [ "$hour" -lt 5 ]; }; then
      type=diff
      [ "$(TZ=IST-5:30 date +%u)" = 7 ] && type=full
      pgbackrest --stanza=cet --type=$type backup || echo "backup: FAILED"
      last=$(latest) || last=0
    fi
    [ "$last" -gt 0 ] && at="to_timestamp($last)" || at="null"
  else
    at=""
  fi
  free=$(df -P /var/lib/postgresql/data | awk 'NR==2 { sub("%", "", $5); print 100 - $5 }')
  # Changes that have waited over 10 minutes to be sent mean that the storage cannot be reached.
  sql -c "insert into backup_status (id, last_backup_at, archiving, disk_free_percent, checked_at)
    select 1, ${at:-null}, not exists (select 1 from pg_ls_archive_statusdir() where name like '%.ready' and modification < now() - interval '10 minutes'), $free, now()
    on conflict (id) do update set last_backup_at = ${at:-backup_status.last_backup_at}, archiving = excluded.archiving, disk_free_percent = excluded.disk_free_percent, checked_at = now()" 2>/dev/null \
    || echo "backup: the state could not be saved (normal before the first migration)"
  sleep "${BACKUP_CHECK_SECONDS:-300}"
done
