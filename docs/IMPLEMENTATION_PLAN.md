# Plan de implementación de StockApp

## Etapas

1. Definir el modelo, las invariantes y la frontera transaccional del inventario.
2. Construir la API modular: identidad, permisos, catálogos, inventario, auditoría y exportación.
3. Crear migraciones y datos iniciales idempotentes.
4. Construir la interfaz responsive en español, optimizada para operaciones frecuentes.
5. Incorporar pruebas unitarias, de integración y un recorrido E2E del caso Pollo.
6. Empaquetar con Docker Compose y Nginx, y documentar operación, respaldo y recuperación.
7. Verificar compilación, API, flujos, accesibilidad básica y vistas de escritorio/celular.

## Criterios de aceptación

- El libro de movimientos es inmutable y el saldo es una proyección transaccional.
- Todas las cantidades se calculan con `Decimal`; PostgreSQL utiliza `NUMERIC(20,6)`.
- Cada mutación de stock acepta una clave de idempotencia única por empresa.
- Una fila de saldo se bloquea con `SELECT ... FOR UPDATE` antes de calcular el nuevo saldo.
- Los permisos se validan en el backend y se reflejan en la interfaz.
- Sólo Nginx publica puertos en la configuración de producción.
- Los secretos provienen de variables de entorno y nunca se registran.

## Entregas incrementales

- E1: arquitectura, configuración, autenticación y catálogos.
- E2: entradas, pérdidas, conteos, reversiones, saldos e historial.
- E3: frontend operativo y responsive.
- E4: pruebas, exportaciones, infraestructura y documentación.

