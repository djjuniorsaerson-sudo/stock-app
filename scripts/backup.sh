#!/bin/sh
set -eu
output_dir="${1:-./backups}"
mkdir -p "$output_dir"
timestamp="$(date -u +%Y%m%d-%H%M%S)"
file="$output_dir/stockapp-$timestamp.sql.gz"
photos_file="$output_dir/stockapp-$timestamp.photos.tar.gz"
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' | gzip -9 > "$file"
docker compose exec -T backend sh -c 'tar -C /app/data/movement-photos -czf - .' > "$photos_file"
test -s "$file"
test -s "$photos_file"
sha256sum "$file" > "$file.sha256"
sha256sum "$photos_file" > "$photos_file.sha256"
find "$output_dir" -type f -name 'stockapp-*' -mtime "+${BACKUP_RETENTION_DAYS:-14}" -delete
echo "Respaldo verificado: $file y $photos_file"

