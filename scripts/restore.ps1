param([Parameter(Mandatory=$true)][string]$BackupFile)
$ErrorActionPreference = 'Stop'
$resolved = (Resolve-Path -LiteralPath $BackupFile).Path
if (-not $resolved.EndsWith('.sql.gz')) { throw 'Se esperaba un archivo .sql.gz' }
$photosFile = $resolved.Substring(0, $resolved.Length - '.sql.gz'.Length) + '.photos.tar.gz'
if (Test-Path -LiteralPath "$resolved.sha256") {
  $expected = (Get-Content -LiteralPath "$resolved.sha256").Split(' ')[0]
  $actual = (Get-FileHash -LiteralPath $resolved -Algorithm SHA256).Hash.ToLower()
  if ($expected -ne $actual) { throw 'La suma SHA256 no coincide. No se restauró nada.' }
}
if (Test-Path -LiteralPath "$photosFile.sha256") {
  $expectedPhotos = (Get-Content -LiteralPath "$photosFile.sha256").Split(' ')[0]
  $actualPhotos = (Get-FileHash -LiteralPath $photosFile -Algorithm SHA256).Hash.ToLower()
  if ($expectedPhotos -ne $actualPhotos) { throw 'La suma SHA256 de las fotos no coincide. No se restauró nada.' }
}
Write-Output 'La restauración reemplazará los datos de StockApp. Escriba RESTAURAR para continuar:'
if ((Read-Host) -cne 'RESTAURAR') { throw 'Restauración cancelada.' }
Get-Content -LiteralPath $resolved -Raw -AsByteStream | docker compose exec -T postgres sh -c 'gunzip | psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
if (Test-Path -LiteralPath $photosFile) {
  Get-Content -LiteralPath $photosFile -Raw -AsByteStream | docker compose exec -T backend sh -c 'mkdir -p /app/data/movement-photos && tar -xzf - -C /app/data/movement-photos'
}
Write-Output 'Restauración completada. Ejecute las verificaciones indicadas en docs/VPS.md.'

