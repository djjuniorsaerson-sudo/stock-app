param([string]$OutputDirectory = (Join-Path $PSScriptRoot '..\backups'))
$ErrorActionPreference = 'Stop'
$resolvedOutput = [System.IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force -Path $resolvedOutput | Out-Null
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupFile = Join-Path $resolvedOutput "stockapp-$timestamp.sql.gz"
$photosFile = Join-Path $resolvedOutput "stockapp-$timestamp.photos.tar.gz"
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists | gzip -9' > $backupFile
docker compose exec -T backend sh -c 'tar -C /app/data/movement-photos -czf - .' > $photosFile
if ((Get-Item -LiteralPath $backupFile).Length -eq 0) { throw 'El respaldo quedó vacío.' }
if ((Get-Item -LiteralPath $photosFile).Length -eq 0) { throw 'El respaldo de fotos quedó vacío.' }
$hash = (Get-FileHash -LiteralPath $backupFile -Algorithm SHA256).Hash.ToLower()
Set-Content -LiteralPath "$backupFile.sha256" -Value "$hash  $([System.IO.Path]::GetFileName($backupFile))"
$photosHash = (Get-FileHash -LiteralPath $photosFile -Algorithm SHA256).Hash.ToLower()
Set-Content -LiteralPath "$photosFile.sha256" -Value "$photosHash  $([System.IO.Path]::GetFileName($photosFile))"
$retention = if ($env:BACKUP_RETENTION_DAYS) { [int]$env:BACKUP_RETENTION_DAYS } else { 14 }
Get-ChildItem -LiteralPath $resolvedOutput -Filter 'stockapp-*' | Where-Object LastWriteTime -lt (Get-Date).AddDays(-$retention) | Remove-Item -Force
Write-Output "Respaldo verificado: $backupFile y $photosFile"

