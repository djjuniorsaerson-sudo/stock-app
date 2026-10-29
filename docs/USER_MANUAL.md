# Manual breve de uso

## Ingreso

El propietario crea las cuentas; no existe registro público. Ingrese con correo y contraseña. Cierre sesión cuando use un dispositivo compartido.

## Productos y presentaciones

En **Productos**, cree el código, nombre, categoría, unidad base y stock mínimo. Luego configure, solamente cuando corresponda:

- **Cómo ingresa o se usa:** cajones, bolsas, docenas, mitades, bultos, bidones o piezas. El factor expresa cuántas unidades base contiene cada forma, por ejemplo Cajón × 9 o Mitad × 0,5.
- **Alcance:** indique si cada forma puede utilizarse para ingresos, para consumo/venta o para ambos.
- **Peso variable:** actívelo para piezas cuyo peso real cambia, como muzzarella o roquefort.
- **Transformación:** indique materia prima utilizada, producto obtenido, unidad de resultado y rendimiento esperado opcional.
- **Sobrantes:** habilite devolución al stock, reutilización y descarte según el producto.

Para matambre crudo puede utilizar bolsita como unidad base, Caja de 10 bolsitas como presentación y una transformación de 20 bolsitas a aproximadamente 23 kg de matambre cocido. Mantenga activada la opción de pedir el resultado real, porque el rendimiento puede variar.

El rendimiento esperado es orientativo. StockApp crea automáticamente el producto obtenido con su propia unidad. El stock se suma únicamente cuando se confirma el resultado real al cerrar la producción.

## Configurar categorías y pérdidas

En **Configuración** puede crear categorías de productos y motivos de pérdida propios. También puede cambiarles el nombre o desactivarlos. Una opción desactivada deja de aparecer en operaciones nuevas, pero los movimientos históricos conservan el nombre utilizado originalmente.

## Registrar una entrada

Abra **Entrada de mercadería**, seleccione producto y presentación, escriba la cantidad y revise la conversión. La pantalla compara stock actual, entrada y resultado. Opcionalmente use **Sacar foto o elegir imagen** para adjuntar evidencia del ingreso. Pulse **Revisar entrada** y luego **Confirmar operación**.

## Registrar una pérdida

Abra **Pérdida de mercadería**, indique producto, cantidad y motivo. Puede tomar una foto del producto dañado o elegir una imagen existente. El sistema impide superar el stock. Revise el stock resultante y confirme. Una operación confirmada no se edita; un usuario autorizado debe revertirla desde la API/historial. Las fotos adjuntas pueden abrirse desde la columna **Foto** del historial.

## Apertura y cierre de turnos

En **Turnos de producción**, toque directamente el cuadrado del producto. Elija cómo lo envía —individual, cajón, bolsa, mitad u otra forma configurada— y escriba la cantidad. Si el producto se transforma, elija qué va a preparar. StockApp muestra cuánto sale y cuánto queda; luego presenta un resumen antes de confirmar. El nombre y la fecha del turno se completan automáticamente y pueden cambiarse desde **Fecha y nombre del turno**.

Al finalizar pulse **Cerrar y contar**. Para cada producto responda cuánto quedó y cuánto tuvo que tirar. Si hubo descarte, seleccione el motivo. Cuando exista una transformación, la app también pregunta cuánto resultado real obtuvo, por ejemplo cuántos kilos de matambre cocido. Al confirmar, ese resultado se suma al stock del producto cocido y queda disponible para la operación siguiente. Antes de guardar se muestra una explicación sencilla de lo usado, lo devuelto, lo descartado y lo producido.

Ejemplo: de 90 pollos se envían 36, sobran 10 y 2 están secos. El sistema calcula 26 consumidos, 8 devueltos, 2 perdidos y un stock final de 62.

## Conteo físico

Envíe el conteo desde `/api/counts` o la acción de conteo del detalle de stock. Si hay diferencia, StockApp solicita confirmación y observación; conserva el conteo y crea un ajuste explícito.

## Consulta y exportación

**Stock actual** permite buscar, filtrar y ordenar. **Historial** muestra la secuencia con cantidad, factor y saldos anterior/posterior. CSV y XLSX respetan el permiso de exportación.

## Buenas prácticas

- No comparta usuarios.
- Use una referencia de comprobante cuando exista.
- Registre operaciones apenas ocurren.
- Corrija mediante reversión, nunca intentando compensar sin motivo.
- Informe al propietario ante bloqueos o diferencias inesperadas.

