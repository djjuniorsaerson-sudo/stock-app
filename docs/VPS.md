# Instalación y operación en VPS

## Preparación

1. Instale Docker Engine, el complemento Docker Compose y Git en un VPS Linux actualizado.
2. Clone el repositorio en un usuario de servicio sin privilegios de root.
3. Copie `.env.example` a `.env`; genere secretos largos y únicos. Use una contraseña inicial de propietario temporal.
4. Restrinja el firewall a SSH, 80/TCP y 443/TCP. PostgreSQL y FastAPI no publican puertos.
5. Ejecute `docker compose config` para verificar variables y luego `docker compose up -d --build`.
6. Compruebe `docker compose ps`, `/healthz`, `/api/health/ready` e inicie sesión.

Alembic y la inicialización idempotente se ejecutan al arrancar el backend. La inicialización crea una empresa, roles, permisos, unidades, motivos y el propietario sólo si no existen.

## HTTPS

Obtenga un certificado con Certbot en el host o un proxy TLS equivalente. Monte `fullchain.pem` y `privkey.pem` dentro de `infra/certs`, habilite un bloque `listen 443 ssl http2` en Nginx y redirija HTTP a HTTPS. Mantenga `SESSION_COOKIE_SECURE=true`. Renueve el certificado automáticamente y recargue Nginx después de la renovación.

## Actualización

1. Genere y verifique un respaldo.
2. Anote la revisión actual: `git rev-parse HEAD`.
3. Descargue la versión deseada y revise nuevas variables/migraciones.
4. Ejecute `docker compose build --pull` y `docker compose up -d`.
5. Compruebe salud, login y el caso de lectura de stock.

## Rollback

Si el código falla pero la migración es compatible, vuelva a la revisión anotada, reconstruya y levante los servicios. Si hubo una migración destructiva o incompatible, detenga escrituras, restaure el respaldo en una base vacía y despliegue la revisión correspondiente. No ejecute `alembic downgrade` sin haber evaluado pérdida de datos.

## Respaldo y restauración

En Windows use `scripts/backup.ps1` y en Linux `scripts/backup.sh`. Cada ejecución genera el respaldo PostgreSQL y un archivo compañero `*.photos.tar.gz` con las fotos de los movimientos. Ambos conservan su `.sha256` y deben copiarse juntos a almacenamiento fuera del VPS.

Ejemplo cron diario a las 03:15 (adapte rutas y ejecute mediante un script protegido):

```cron
15 3 * * * cd /opt/stockapp && ./scripts/backup.sh >> /var/log/stockapp-backup.log 2>&1
```

Antes de restaurar, detenga el acceso de usuarios. Verifique SHA256, restaure, ejecute `alembic upgrade head`, reinicie el stack y compruebe los totales del historial contra `stock_balances`.

## Monitoreo mínimo

- Alertar si `/healthz` o `/api/health/ready` dejan de responder.
- Revisar espacio del volumen y fecha/tamaño del último respaldo.
- Rotar logs de Docker y conservar auditoría según las políticas del comercio.
- Probar una restauración en un entorno aislado al menos una vez por mes.

