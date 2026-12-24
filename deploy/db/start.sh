#!/bin/sh
gosu postgres backup.sh &
exec docker-entrypoint.sh "$@" \
  -c archive_mode=on -c archive_command='pgbackrest --stanza=cet archive-push %p' -c archive_timeout=60 \
  -c max_connections=200 -c shared_buffers="${DB_MEMORY:-1GB}" -c effective_cache_size="${DB_CACHE:-3GB}" -c max_wal_size=4GB \
  -c random_page_cost=1.1 -c wal_compression=on -c log_min_duration_statement=2000 -c log_error_verbosity=terse -c log_parameter_max_length=0 -c log_parameter_max_length_on_error=0
