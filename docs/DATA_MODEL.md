# Modelo de datos

La primera versión crea una única fila en `businesses`; todas las entidades operativas conservan `business_id` para aislar el dominio sin exponer multitenencia.

- Identidad: `businesses`, `users`, `roles`, `permissions`, `user_roles`, `user_permissions`, `sessions`.
- Catálogos: `categories`, `measurement_units`, `products`, `product_presentations`, `product_transformations`, `loss_reasons`.
- Inventario: `stock_balances`, `stock_movements`, `physical_counts`, `inventory_shifts`, `inventory_shift_items`.
- Trazabilidad: `audit_logs`.

Las claves primarias públicas son UUID. Los índices cubren búsquedas por empresa, fecha, producto y tipo. Las cantidades son `NUMERIC(20,6)` y las fechas son `TIMESTAMPTZ` en UTC.

`product_presentations` distingue formas habilitadas para ingreso y para consumo, además de piezas con cantidad o peso variable. `product_transformations` guarda rendimientos configurables de materia prima a producto obtenido. `products` conserva las reglas de devolución, reutilización y descarte.

`product_transformations.output_product_id` vincula la materia prima con el producto que se incorpora al stock. `inventory_shift_items` guarda una copia de la transformación utilizada, el resultado esperado proporcional y el resultado real informado al cierre. Así, el historial de producción no cambia si después se modifica el rendimiento configurado.

