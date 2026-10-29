# Modelo de inventario

## Fuente de verdad

`stock_movements` es el libro auditable e inmutable. `stock_balances` es una proyección para lectura rápida. Ningún endpoint modifica saldos directamente.

## Cantidades

La cantidad original se multiplica por una copia del factor de presentación vigente al confirmar. Ambos valores y el resultado se guardan en el movimiento. Cambiar una presentación futura nunca altera movimientos históricos.

```text
cantidad_base = cantidad_original × factor_utilizado
stock_posterior = stock_anterior + cantidad_base_firmada
```

ENTRY e INITIAL suman; LOSS resta; ADJUSTMENT puede sumar o restar; REVERSAL aplica exactamente el inverso del movimiento relacionado. PHYSICAL_COUNT conserva el conteo y, si hay diferencia confirmada, genera además un ADJUSTMENT. SHIFT_DISPATCH descuenta lo enviado del stock general y SHIFT_RETURN devuelve el sobrante contado al cierre.

## Configuración operativa de productos

La unidad base sigue siendo la única unidad oficial del saldo. Cada presentación declara:

- factor exacto de conversión;
- si puede utilizarse en ingresos;
- si puede utilizarse para consumo, producción o descarte;
- si la cantidad real debe pesarse en cada ingreso.

Esto permite representar, sin código especial, cajones, bolsas, docenas, mitades, bultos, bidones y piezas de peso variable. El backend rechaza una presentación utilizada fuera del alcance configurado.

Cada producto también define si admite devolución al stock, reutilización y descarte. Las transformaciones configurables conservan materia prima utilizada, nombre del proceso, producto obtenido, unidad del resultado, rendimiento esperado opcional y la obligación de informar el resultado real.

Ejemplo de configuración de matambre:

```text
unidad base: bolsita cruda
presentación: 1 caja = 10 bolsitas
transformación: 20 bolsitas -> aproximadamente 23 kg de matambre cocido
resultado real: obligatorio en cada producción
```

El rendimiento esperado es una referencia. Al configurar la transformación se crea o vincula el producto obtenido con su propia unidad base. Al abrir el turno se guarda una copia del proceso, el producto obtenido, su unidad y el rendimiento esperado proporcional a la cantidad enviada. Al cerrar se conserva el resultado real informado y se crea una entrada auditable en el saldo del producto obtenido. Cambiar la configuración futura no modifica producciones históricas.

## Turnos de producción

La apertura guarda el factor de cada presentación y descuenta la cantidad enviada mediante SHIFT_DISPATCH. En el cierre, por cada producto:

```text
consumido = enviado - sobrante_contado
devuelto_utilizable = sobrante_contado - pérdida
stock_final = stock_antes_del_cierre + sobrante_contado - pérdida
```

El sobrante completo vuelve primero mediante SHIFT_RETURN y la parte inutilizable genera después un LOSS. La apertura y el cierre son transacciones idempotentes. Un cierre incluye todos los productos del turno y no puede editarse ni repetirse con otra clave.

Si el producto tiene una transformación seleccionada, el cierre exige el resultado real cuando así lo indique la configuración. Este resultado queda auditado en `inventory_shift_items` y suma el saldo del producto obtenido dentro de la misma transacción.

## Transacción

1. Validar usuario, permiso, producto y presentación.
2. Insertar o localizar el saldo y bloquear su fila.
3. Rechazar una clave de idempotencia ya utilizada devolviendo el movimiento original.
4. Calcular con `Decimal` y rechazar stock negativo.
5. Insertar movimiento con saldos anterior/posterior y snapshot de presentación.
6. Actualizar saldo.
7. Insertar auditoría.
8. Confirmar toda la unidad de trabajo o revertirla completa.

La restricción única `(business_id, idempotency_key)` complementa el bloqueo. Para pruebas con SQLite se serializa mediante la transacción; en PostgreSQL se usa bloqueo de fila.

## Borrado y corrección

Productos, categorías, unidades y presentaciones se desactivan. Los movimientos confirmados no se editan ni eliminan. Toda corrección posterior es una reversión relacionada, con motivo obligatorio y una sola reversión por movimiento.

