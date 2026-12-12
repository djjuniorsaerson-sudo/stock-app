# Probar StockApp con Portainer

La forma recomendada es desplegar el repositorio como un **Stack desde Git**. Así Portainer puede construir el frontend y el backend utilizando sus respectivos Dockerfile.

## Crear el Stack

1. Suba los cambios de StockApp al repositorio Git.
2. En Portainer abra **Stacks** y elija **Add stack**.
3. Escriba `stockapp-pruebas` como nombre.
4. Seleccione **Repository**.
5. Use la URL del repositorio y la rama que contiene estos archivos.
6. En **Compose path** escriba `docker-compose.portainer.yml`.
7. Active la autenticación del repositorio si éste es privado.

## Variables del Stack

Agregue estas variables en la sección **Environment variables** de Portainer:

| Variable | Ejemplo para pruebas | Observación |
| --- | --- | --- |
| `POSTGRES_DB` | `stockapp` | Nombre de la base. |
| `POSTGRES_USER` | `stockapp` | Usuario interno de PostgreSQL. |
| `POSTGRES_PASSWORD` | `CAMBIAR_clave_larga_aleatoria` | Use letras y números para evitar tener que codificar una URL. |
| `APP_SECRET_KEY` | `CAMBIAR_secreto_aleatorio_de_64_caracteres` | Debe ser largo, aleatorio y diferente de la contraseña. |
| `OWNER_EMAIL` | `propietario@su-dominio.com` | Correo del primer propietario. |
| `OWNER_NAME` | `Propietario` | Nombre visible. |
| `OWNER_PASSWORD` | `CAMBIAR_clave_inicial_segura` | Contraseña inicial del propietario. |
| `BUSINESS_NAME` | `Mi comercio` | Nombre del comercio. |
| `STOCKAPP_HTTP_PORT` | `8088` | Puerto público temporal para las pruebas. |
| `SESSION_COOKIE_SECURE` | `false` | Use `false` sólo mientras accede por HTTP. |

No coloque contraseñas reales dentro del archivo Compose ni las suba al repositorio.

## Abrir y comprobar

Después de pulsar **Deploy the stack**, espere a que los cuatro contenedores estén saludables. Abra:

- Aplicación: `http://IP_DEL_SERVIDOR:8088`
- Estado de Nginx: `http://IP_DEL_SERVIDOR:8088/healthz`
- Estado del backend: `http://IP_DEL_SERVIDOR:8088/api/health/ready`
- OpenAPI: `http://IP_DEL_SERVIDOR:8088/docs`

Inicie sesión con `OWNER_EMAIL` y `OWNER_PASSWORD`. PostgreSQL y el backend no publican puertos; solamente Nginx queda accesible.

## HTTPS definitivo

Para producción, coloque StockApp detrás del proxy HTTPS que ya use el servidor (por ejemplo Nginx Proxy Manager, Traefik o Caddy), apunte el dominio al puerto interno/publicado del Stack y cambie:

```text
SESSION_COOKIE_SECURE=true
```

No mantenga `SESSION_COOKIE_SECURE=false` cuando el sitio ya funcione mediante HTTPS.

## Actualizar

Suba los cambios a Git y, dentro del Stack, elija **Pull and redeploy**. Antes de actualizar una instalación con información real, genere un respaldo de PostgreSQL y del volumen de fotos.

## Datos persistentes

El Stack crea dos volúmenes:

- `postgres_data`: base de datos.
- `movement_photos`: fotos de entradas y pérdidas.

No elimine esos volúmenes al recrear o actualizar el Stack. La opción **Remove stack** puede ofrecer eliminarlos; déjela desmarcada si quiere conservar los datos.
