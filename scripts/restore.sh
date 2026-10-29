#!/bin/sh
set -eu
if [ "$#" -ne 1 ]; then echo "Uso: $0 respaldo.sql.gz" >&2; exit 2; fi
file="$1"
photos_file="${file%.sql.gz}.photos.tar.gz"
test -f "$file"
if [ -f "$file.sha256" ]; then (cd "$(dirname "$file")" && sha256sum -c "$(basename "$file").sha256"); fi
if [ -f "$photos_file.sha256" ]; then (cd "$(dirname "$photos_file")" && sha256sum -c "$(basename "$photos_file").sha256"); fi
printf 'La restauración reemplazará los datos. Escriba RESTAURAR: '
read -r confirmation
[ "$confirmation" = "RESTAURAR" ] || { echo 'Cancelada.'; exit 1; }
gzip -dc "$file" | docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
if [ -f "$photos_file" ]; then
  gzip -dc "$photos_file" | docker compose exec -T backend sh -c 'mkdir -p /app/data/movement-photos && tar -xzf - -C /app/data/movement-photos'
fi
echo 'Restauración completada.'
