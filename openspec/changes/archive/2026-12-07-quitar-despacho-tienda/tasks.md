# Tasks

Orden por dependencia real: esquema → auditoría → front → QA → archivo. Cada
tarea tiene un solo dueño y toca una sola ruta. El contrato está en
`design.md`; los escenarios, en `specs/`. La verificación la ejecuta nv-qa.

No hay tarea de nv-contracts: ni columnas, ni enums, ni la firma de
`crear_pedido` cambian, así que `frontend/src/shared/types/supabase.ts` queda
igual. Las tareas 1.1 y 2.x no dependen entre sí (ver `design.md`, decisión 6).

## 1. Base de datos

- [x] 1.1 **(nv-supabase)** Migración `0029_tienda_sin_despacho.sql` (la 0028
  ya está tomada en la rama de ventas; si al implementar el número siguiente
  libre es otro, usar ese y avisar). Solo `create or replace function
  public.crear_pedido` con la firma y el retorno exactos del contrato, más
  `comment on function` actualizado y rollback comentado (reejecutar el bloque
  de 0013). No toca tablas, checks, enums, políticas ni privilegios, ni
  modifica filas. Cabecera con el porqué: decisión del 2026-12-07 y las tres
  alternativas descartadas de `proposal.md`.
  Criterios:
  - `crear_pedido(..., p_entrega => 'despacho', ...)` con datos por lo demás
    válidos, con la anon key: error `P0001`, mensaje exacto «Los productos se
    retiran en el estudio.»; `count(*)` de `pedidos` y `pedido_items` y el
    `stock` de los productos pedidos iguales a antes.
  - Con `p_entrega => 'despacho'`, comuna «Viña del Mar» y pago `estudio`
    (datos por lo demás válidos): mismo error de despacho, sin filas.
  - Retiro con subtotal 29.700: retorno y fila con `costo_envio = 0`,
    `total = 29700`, `direccion` y `comuna` nulas aunque se pasen valores.
  - Cita válida con un Kit de 30.000 vinculado al servicio de la cita:
    `costo_envio = 0`, `descuento = 4500`, `total = subtotal - 4500`.
  - Retiro y cita con `p_metodo_pago = 'estudio'`: el pedido se crea.
  - El resto de errores de 0013 (nombre, correo, spam, carrito vacío, líneas,
    cantidades, producto no disponible, stock, cita ajena o pasada) sigue
    respondiendo con su mensaje literal.
  - `has_function_privilege('anon', 'public.crear_pedido(jsonb, text, text,
    public.entrega_pedido, public.metodo_pago_pedido, text, text, bigint,
    text)', 'execute')` sigue siendo `true`; no aparece una segunda sobrecarga
    en `pg_proc`.
  - Un pedido existente con `entrega = 'despacho'` se puede pasar de `listo` a
    `despachado` y de `despachado` a `entregado` con sesión de personal.
  Depende de: nada.
  Hecho (2026-12-07, commit 03e3d4e): `0029_tienda_sin_despacho.sql`, solo
  `create or replace` de `crear_pedido` con la firma de 0013, comentario y
  rollback.

- [x] 1.2 **(nv-rls-auditor)** Auditar 1.1: `security definer` con
  `search_path` fijo; misma firma (no queda una sobrecarga vieja con
  privilegios distintos); ningún camino inserta `despacho`; privilegios de
  `execute` iguales a 0013; nada en la migración escribe filas.
  Criterio: reporte sin hallazgos bloqueantes, o hallazgos devueltos a
  nv-supabase.
  Depende de: 1.1.
  Hecho con veredicto `incomplete` (2026-12-07): el diff de 0029 contra 0013
  solo contiene los cambios previstos (rechazo de despacho, envío en cero,
  dirección y comuna nulas, comentario); sin hallazgos bloqueantes. Queda
  `incomplete` porque no se ejecutó contra una base real: `pg_proc`,
  privilegios y `search_path` efectivos no se comprobaron en ejecución.

## 2. Frontend

- [x] 2.1 **(nv-frontend)** Flujo de compra sin despacho: checkout, resumen,
  confirmación, drawer del carrito, espejo de reglas de dinero y panel de
  pedidos (requisitos «Modos de entrega», «Medios de pago», «Totales en el
  servidor» y «Gestión del estudio» de `specs/pedidos`, y el REMOVED de
  `specs/carrito`). Las reglas de despacho del dominio que queden sin uso se
  borran con sus tests en el mismo diff.
  Criterios:
  - El paso de entrega muestra solo «Retiro en Estudio Nura» y «Entrega en tu
    próxima cita»; no hay campos de dirección ni comuna; sin sesión, el retiro
    viene elegido.
  - Con `prefiereEntregaEnCita` y una cita válida, viene elegida la cita; si la
    cita deja de estar disponible, cae a retiro (nunca a un modo inexistente).
  - Con retiro y con cita, «Pagar en el estudio» está habilitado.
  - El resumen muestra Subtotal, «Descuento combo» solo si es > 0, y Total; no
    hay línea de envío ni de modo de entrega con costo.
  - El espejo de reglas calcula `envio = 0` para retiro y cita, y el total del
    resumen coincide con el que devuelve 1.1 para los casos de sus criterios.
  - Lo que el navegador envía a `crear_pedido` nunca lleva `p_entrega =
    'despacho'` y siempre lleva `p_direccion` y `p_comuna` nulos.
  - El drawer no tiene barra ni texto de despacho gratis, y su pie no menciona
    despacho.
  - Panel de pedidos: un pedido histórico con despacho muestra «Despacho ·
    dirección, comuna» y su costo de envío; un pedido con `costo_envio = 0` no
    muestra texto de envío. El estado `despachado` sigue en el selector.
  - `npx tsc --noEmit -p tsconfig.app.json`, `npm run build`, `npm run lint` y
    `npm test` en verde, salida pegada.
  Depende de: nada (la firma no cambia).
  Hecho (2026-12-07, commit ce7d07b).

- [x] 2.2 **(nv-frontend)** Textos informativos sin despacho: ficha de
  producto, contenido por defecto y franja de «Formas de entrega» de la
  portada, Nuria y link de Ayuda del pie (requisitos de `specs/tienda` y
  `specs/nuria`).
  Criterios:
  - La ficha de cualquier producto no contiene «Despacho» ni montos de envío y
    conserva «Retiro en Estudio Nura».
  - Con `contenido_sitio` vacío, la portada muestra en la franja exactamente
    «Retiro en el estudio» y «Entrega en tu cita»; ningún texto de la portada
    contiene «Despacho».
  - Con 2 entradas a 1280 px, la franja no deja una celda vacía; con 3 sigue
    igual que hoy.
  - «Restaurar original» en Admin → Contenido deja la franja con las 2 entradas
    nuevas.
  - Nuria responde a «¿hacen despacho a Viña?» con el texto exacto de
    `specs/nuria`; ningún chip contiene «despacho».
  - El pie muestra «Retiro y entrega» en Ayuda; pulsarlo envía «¿Cómo funcionan
    el retiro y la entrega?» y obtiene esa misma respuesta.
  - Mismos cuatro comandos de 2.1 en verde, salida pegada.
  Depende de: nada.
  Hecho (2026-12-07, commits ce7d07b y 1e6600e, este último corrige Nuria:
  retiro de uñas y otras formas de preguntar por despacho).

## 3. Verificación

- [x] 3.1 **(nv-qa)** Verificar todos los escenarios de `specs/` y los
  criterios de 1.1, 2.1 y 2.2. Los de SQL se ejecutan contra una base local o
  de pruebas, nunca contra producción.
  Criterios adicionales:
  - `grep -rni despacho frontend/src` solo devuelve: el enum generado en
    `shared/types/supabase.ts`; la lectura de pedidos históricos (tipo de
    lectura, etiqueta del modo y la condición que muestra dirección en el
    panel); la palabra clave y el texto de la respuesta de Nuria; y tests que
    comprueban su ausencia. Cualquier otro hallazgo es fallo.
  - R1, en solo lectura sobre producción:
    `select s.key from contenido_sitio c, jsonb_each(c.datos) s where s.value::text ilike '%despach%';`
    (`'%despach%'` y no `'%despacho%'`: así también encuentra «Despachamos»,
    «despachado», etc.)
    Reportar el resultado; si es `true`, indicar en qué campo y que se quita
    desde Admin → Contenido.
  - R2, en solo lectura sobre producción:
    `select estado, count(*) from pedidos where entrega = 'despacho' group by estado;`
    Reportar el resultado para que decida la dueña del estudio (D2).
  - Recorrido e2e: tienda → ficha → carrito → checkout con retiro y pago en el
    estudio → confirmación con el total devuelto por la base.
  Depende de: 1.2, 2.1, 2.2.
  Hecho (2026-12-07): nv-qa `pass` sobre escenarios y criterios de 1.1, 2.1 y
  2.2; tests de QA en el commit 8ce325e. R1 y R2 no se ejecutaron (requieren
  producción): quedan como acciones pendientes del usuario, abajo.

## Pendiente del usuario en producción (fuera del archivo del cambio)

- [ ] R1 Ejecutar en solo lectura
  `select s.key from contenido_sitio c, jsonb_each(c.datos) s where s.value::text ilike '%despach%';`
  Si devuelve claves, quitar ese texto desde Admin → Contenido (el contenido
  guardado tiene prioridad sobre el texto por defecto ya corregido).
- [ ] R2 Ejecutar en solo lectura
  `select estado, count(*) from pedidos where entrega = 'despacho' group by estado;`
  Si hay pedidos con despacho no entregados ni cancelados, decide la dueña del
  estudio (D2) cómo cerrarlos; el panel los sigue mostrando y permite
  `despachado` → `entregado`.
- [ ] Orden de despliegue: publicar el front primero, o junto con 0029.
  Nunca 0029 antes que el front: un front viejo seguiría ofreciendo despacho y
  la base lo rechazaría con «Los productos se retiran en el estudio.».

## 4. Cierre

- [x] 4.1 **(nv-pm)** Archivar el cambio con `/opsx:archive` y, en el mismo
  paso, actualizar el `Purpose` de `openspec/specs/carrito/spec.md` y
  `openspec/specs/pedidos/spec.md`, que hoy mencionan el despacho.
  Criterio: en `openspec/specs`, toda mención de despacho afirma su ausencia,
  su rechazo o la lectura de pedidos históricos; ningún requisito lo ofrece.
  Depende de: 3.1.
  Hecho (2026-12-07): `Purpose` de `carrito` y `pedidos` actualizados; cambio
  validado con `--strict` y archivado.
