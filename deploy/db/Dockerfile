# PostgreSQL that copies every change to encrypted backup storage (pgBackRest).
FROM postgres:17-alpine
RUN apk add --no-cache pgbackrest jq
COPY start.sh backup.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/start.sh /usr/local/bin/backup.sh && install -d -o postgres -g postgres /var/spool/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest
ENTRYPOINT ["start.sh"]
CMD ["postgres"]
