# Proposal

## Why

El estudio no despacha productos: desde el 2026-12-07 la decisión es que solo
se compra para retirar en el estudio o para recibir en una cita. Hoy el sitio
ofrece y cobra un «Despacho a domicilio» ($3.990, gratis desde $40.000, solo
Viña del Mar y Valparaíso) en la portada, el carrito, el checkout, la ficha de
producto, Nuria y el pie de página, y la función `crear_pedido` lo acepta. Una
clienta puede pagar hoy un despacho que nadie va a hacer.

Quitarlo solo de la interfaz no basta: `crear_pedido` se puede llamar con la
anon key, así que la base seguiría creando pedidos con despacho.

## What Changes

- **Base**: migración aditiva `0029_tienda_sin_despacho.sql` (la 0028 ya está
  ocupada en la rama de ventas) que reemplaza `crear_pedido` con la **misma
  firma**. Con `p_entrega = 'despacho'` rechaza con `P0001` y el mensaje
  «Los productos se retiran en el estudio.» sin crear filas. Ya no hay costo de
  envío ni validación de cobertura: todo pedido nuevo queda con
  `costo_envio = 0` y `total = subtotal - descuento`.
- **Checkout**: solo «Retiro en el estudio» (por defecto) y «Entrega en tu
  cita». Sin campos de dirección ni comuna. «Pagar en el estudio» disponible
  con ambos modos. El resumen deja de mostrar una línea de costo de entrega.
- **Carrito**: **BREAKING (spec)** se elimina la barra de «despacho gratis».
- **Ficha de producto**: sin la fila «Despacho a domicilio».
- **Portada**: el contenido por defecto de «Formas de entrega» ya no incluye
  despacho.
- **Nuria y pie de página**: la respuesta sobre entregas describe solo retiro y
  cita; el link de Ayuda deja de llamarse «Despachos y retiros».
- **Panel de pedidos**: sigue mostrando dirección, comuna, costo de envío y el
  estado `despachado` de los pedidos anteriores (solo lectura histórica).
- `supabase/README.md` actualizado con la decisión.

## Decisiones tomadas (defaults revisables)

Se tomaron el 2026-12-07 para poder avanzar. Cualquiera puede revisarse sin
rehacer el resto del cambio.

- **D1** · Se mantiene «Entrega en tu cita» como segundo modo, con sus reglas
  actuales (sesión + reserva propia futura no cancelada) y el descuento combo.
- **D2** · Si existen pedidos con despacho aún no entregados, qué hacer con
  ellos lo decide la dueña del estudio. Este cambio **no modifica datos**.
- **D3** · El panel de pedidos sigue mostrando dirección, comuna, costo de
  envío y estado `despachado` de pedidos históricos.
- **D4** · No se borran columnas (`direccion`, `comuna`, `costo_envio`) ni
  valores de enum (`despacho`, `despachado`). La migración es solo un
  `create or replace function`.

## Alternativas descartadas

- **Borrar columnas y valores de enum.** Destructivo e irreversible: pierde la
  dirección de los pedidos ya despachados, obliga a recrear tipos usados por
  `pedidos`, y rompe el reporte de ventas de `0027_ventas_sinteticas_reportes.sql`
  (línea 337), que cuenta los pedidos en estado `despachado`.
- **`check (entrega <> 'despacho') not valid` en `pedidos`.** Un check
  `not valid` no revisa filas viejas al crearse, pero Postgres lo evalúa en
  cada `UPDATE` de la fila. Cambiar el estado de un pedido histórico con
  despacho (p. ej. a `entregado`) fallaría. Además la única vía de inserción ya
  es la función.
- **Quitarlo solo en la interfaz.** `crear_pedido` tiene `execute` para `anon`:
  cualquiera con la anon key seguiría creando pedidos con despacho y cobro de
  envío.
- **Ocultar el modo con un flag de configuración.** Nadie pidió volver al
  despacho; un flag sin segundo valor usado es superficie que mantener.

## Capabilities

### New Capabilities
<!-- Ninguna. -->

### Modified Capabilities
- `pedidos`: modos de entrega, medios de pago, totales en el servidor y gestión
  de pedidos históricos.
- `carrito`: se elimina el requisito «Barra de despacho gratis».
- `tienda`: el detalle de producto ya no informa despacho; se especifica la
  franja «Formas de entrega» de la portada.
- `nuria`: respuesta sobre entregas y link de Ayuda del pie.

## Impact

- Base: `supabase/migrations/0029_tienda_sin_despacho.sql` (nueva). Sin cambios
  de tablas, tipos, políticas ni privilegios.
- Frontend: módulos `pedidos`, `carrito`, `tienda`, `nuria`, `contenido`,
  portada y pie de página. Las reglas de despacho del dominio quedan sin uso y
  se borran.
- Tipos generados (`frontend/src/shared/types/supabase.ts`): sin cambios, el
  enum conserva `despacho`.
- Servicio Python: no lee ni escribe pedidos; sin impacto.
- Contenido guardado: si `contenido_sitio` ya tiene «Formas de entrega» o
  anuncios editados con despacho, siguen apareciendo hasta que se editen en
  Admin → Contenido (riesgo R1 en `design.md`).
