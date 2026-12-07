# Design

## Context

- `crear_pedido` está definida una sola vez, en `0013_tienda.sql`; ninguna
  migración posterior la redefine. Es `security definer`, con `execute` para
  `anon` y `authenticated`, y es la única vía de escritura de `pedidos` y
  `pedido_items` (sin INSERT para nadie).
- Las reglas de dinero tienen un espejo en el dominio del frontend que calcula
  el resumen antes de pagar. Si la función y el espejo difieren, la clienta ve
  un total y se le cobra otro.
- `pedidos` tiene checks que mencionan despacho (`pedidos_direccion_si_despacho`,
  `pedidos_pago_en_estudio_sin_despacho`). Siguen siendo verdaderos para todo
  pedido nuevo con retiro o cita, así que se dejan.
- El contenido de la portada se toma de `contenido_sitio`. Una lista guardada
  reemplaza entera a la lista por defecto (regla de mezcla de contenido), así
  que cambiar el defecto no cambia lo que ya está guardado.
- El servicio Python no lee pedidos: el cambio cruza solo base y frontend.

## Contrato de datos

La forma que viaja entre SQL y TypeScript **no cambia**. Lo que cambia es el
dominio de valores aceptados y devueltos.

| Elemento | Antes | Después |
| --- | --- | --- |
| Firma `crear_pedido(p_items jsonb, p_nombre text, p_email text, p_entrega entrega_pedido, p_metodo_pago metodo_pago_pedido, p_direccion text = null, p_comuna text = null, p_reserva_id bigint = null, p_telefono text = null)` | igual | **igual**, incluidos `p_direccion` y `p_comuna` (se aceptan y se ignoran) |
| Retorno `(pedido_id, codigo, subtotal, costo_envio, descuento, total)` | igual | igual; `costo_envio` siempre `0` en pedidos nuevos |
| `p_entrega` aceptado | `despacho`, `retiro`, `cita` | `retiro`, `cita`. `despacho` → `P0001` «Los productos se retiran en el estudio.» |
| `p_metodo_pago = 'estudio'` | solo retiro o cita | retiro o cita (sin cambio efectivo) |
| `pedidos.direccion`, `pedidos.comuna` en filas nuevas | con despacho | siempre `null` |
| Enum `entrega_pedido` | `despacho, retiro, cita` | igual (lectura histórica) |
| Enum `estado_pedido` | incluye `despachado` | igual; el personal puede seguir usándolo |
| `frontend/src/shared/types/supabase.ts` | — | sin cambios |

En el frontend, el tipo de **lectura** de pedidos sigue admitiendo `despacho`
(panel de pedidos). Lo que la interfaz envía al crear un pedido solo puede ser
`retiro` o `cita`; cómo se exprese eso en los tipos lo decide nv-frontend.

## Goals / Non-Goals

**Goals:**
- Que ningún pedido nuevo pueda tener despacho, venga de la interfaz o de una
  llamada directa con la anon key.
- Que ninguna pantalla pública ofrezca o mencione despacho, salvo Nuria para
  decir que no existe.
- Que los pedidos históricos con despacho sigan legibles y gestionables.

**Non-Goals:**
- Tocar datos existentes (D2).
- Limpiar el contenido ya guardado en `contenido_sitio` (R1).
- Agregar «Entrega en tu cita» a la ficha de producto: hoy no está y nadie lo
  pidió.
- Cambiar los correos de confirmación de reserva (su «envío» es de email, no
  de productos).

## Decisions

1. **Cerrar la puerta en la función, no en la tabla.** `create or replace`
   de `crear_pedido` con la misma firma. Alternativas descartadas en
   `proposal.md` (borrar columnas/enums, check `not valid`, solo interfaz).
   Mantener la firma evita reemitir `revoke`/`grant` sobre una firma nueva y
   deja intacto el cliente generado.
2. **El rechazo de `despacho` ocupa el lugar de la antigua rama de despacho**,
   en la validación de entrega: después de contacto, freno de spam y
   cantidades, y antes de leer precios, bloquear stock o escribir. Con datos
   por lo demás válidos el mensaje siempre es el de despacho; con otros datos
   inválidos puede salir antes el error correspondiente, igual que en 0013.
   Como es `P0001`, el repositorio del frontend ya lo muestra tal cual.
3. **Se quitan de la función las constantes y ramas de despacho** (costo,
   umbral, cobertura, normalización de comuna). Dejar ramas muertas en SQL
   obliga a quien la lea a preguntarse si siguen activas.
4. **El espejo del frontend se ajusta en el mismo cambio**: costo de envío 0
   siempre, sin validación de dirección/comuna. Las reglas de despacho del
   dominio (costo, umbral, comunas, avance de la barra) quedan sin
   consumidores y se borran con sus tests.
5. **La franja de entregas de la portada se adapta a su número de entradas**
   en vez de suponer tres, porque el defecto pasa a dos y el personal puede
   guardar cualquier cantidad.
6. **Orden de despliegue indiferente.** Si la migración llega antes que el
   frontend, quien elija despacho en el bundle viejo ve «Los productos se
   retiran en el estudio.» y no se crea nada. Si el frontend llega antes, nadie
   puede elegir despacho. Ningún orden deja pedidos inválidos.

## Risks / Trade-offs

- **R1 · Contenido guardado con despacho.** Si en producción se guardó
  «Formas de entrega» (o los anuncios) desde el panel, la portada seguirá
  diciendo «Despacho en 24–72 h» aunque el defecto ya no lo diga. →
  Mitigación: nv-qa consulta `contenido_sitio` en solo lectura y reporta; si
  aparece, se quita en Admin → Contenido → Tienda → «Formas de entrega» (o en
  Anuncios). No se edita por SQL.
- **R2 · Pedidos con despacho en curso.** Pueden existir pedidos `pagado`,
  `preparando` o `listo` con despacho cuando se aplique 0029. La función no los
  toca y el personal puede seguir moviéndolos hasta `despachado`/`entregado`.
  → Qué hacer con ellos lo decide la dueña del estudio (D2); consulta en
  `tasks.md`.
- **R3 · Divergencia entre función y espejo.** Si una de las dos partes se
  despliega sin la otra durante mucho tiempo, el resumen podría mostrar un
  costo de envío que la base no cobra (o al revés con el bundle viejo). → Se
  entregan en la misma rama; el total de la confirmación siempre es el que
  devuelve la base.

## Migration Plan

1. Aplicar `0029_tienda_sin_despacho.sql` (solo `create or replace function`
   y `comment on function`).
2. Desplegar el frontend.
3. Revisar R1 y R2.

**Rollback:** volver a ejecutar el bloque `crear_pedido` de
`0013_tienda.sql` (desde `create or replace function public.crear_pedido`
hasta su `grant execute`). No hay datos que restaurar: 0029 no modifica filas.
