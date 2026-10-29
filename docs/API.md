# API REST

FastAPI publica el contrato OpenAPI interactivo en `/docs` y el JSON en `/openapi.json`.

## Convenciones

- Prefijo: `/api`.
- Autenticación: cookie de sesión HttpOnly; las mutaciones exigen `X-CSRF-Token` con el valor de la cookie CSRF.
- Fechas de entrada/salida: ISO 8601 en UTC. La interfaz presenta `America/Buenos_Aires`.
- Cantidades: decimales; el cliente no debe redondear para persistir.
- Errores: `detail` en español con códigos HTTP 401, 403, 409 o 422 según corresponda.
- Idempotencia: entradas, pérdidas, turnos, conteos/ajustes y reversiones requieren `idempotency_key`.

## Grupos

- `/api/auth`: login, sesión actual, logout y cambio de contraseña.
- `/api/users`, `/api/roles`, `/api/permissions`: identidad, roles y permisos individuales.
- `/api/products`, `/api/categories`, `/api/units`, `/api/presentations`: catálogos de productos y sus formas de ingreso o consumo.
- `/api/product-transformations`: procesos configurables, rendimientos esperados y unidades de los productos obtenidos.
- `/api/loss-reasons`: alta, consulta, edición y activación de motivos de pérdida. Las modificaciones requieren `loss_reasons.manage`.
- `/api/stock`: saldos actuales, filtros y estados.
- `/api/entries`, `/api/losses`: operaciones principales.
- `/api/shifts`: apertura, consulta y cierre conciliado de turnos de producción.

Los ítems enviados a `/api/shifts` aceptan `transformation_id`. El cierre acepta `actual_output_quantity`; cuando la transformación exige el resultado real, este valor es obligatorio, queda almacenado junto con la copia histórica del proceso y suma el saldo de `output_product_id` en la misma transacción.
- `/api/movements`: historial y reversiones.
- `/api/counts`: conteos físicos y ajustes explícitos.
- `/api/audit`: eventos auditables.
- `/api/exports`: CSV y XLSX.
- `/api/health/live`, `/api/health/ready`: proceso y conectividad con base de datos.

Los esquemas y ejemplos exactos se mantienen en OpenAPI para evitar duplicación entre documentación y código.

