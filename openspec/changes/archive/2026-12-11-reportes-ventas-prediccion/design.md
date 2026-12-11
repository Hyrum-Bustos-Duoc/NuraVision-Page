# Design

Fecha de las decisiones: 2026-12-05. «Hoy», «mes en curso» y «último mes
cerrado» se calculan siempre en `America/Santiago` a partir del reloj del
servidor de la API.

## 1. Contrato de datos (primero, antes que las tareas)

Tres capas, un solo objeto. Si una capa necesita un campo que no está aquí, se
cambia este documento antes de implementarlo.

### 1.1 SQL → API: `public.ventas_mensuales(p_desde date, p_hasta date) returns jsonb`

Mismo patrón que `indicadores_panel` (0022): `security invoker`, `stable`,
`search_path = ''`, `es_staff()` comprobado **antes** de leer nada, `execute`
revocado a `public` y `anon` y concedido a `authenticated`. Devuelve un único
`jsonb` (no un set de filas) para que el corte de 1.000 filas de PostgREST no
trunque la serie sin error.

Errores:

| Caso | Código | hint |
|---|---|---|
| sesión sin `es_staff()` (anon, clienta, profesional) | `42501` | — |
| extremo nulo o `p_desde > p_hasta` | `22023` | `rango_invalido` |

Salida: arreglo, una fila por (mes, tipo, ítem, origen) **con ventas**; los
meses sin ventas no aparecen (los rellena la API).

```json
[
  {
    "mes": "2026-05",
    "tipo": "servicio",
    "item_id": 7,
    "nombre": "Manicure permanente",
    "sintetico": false,
    "unidades": 41,
    "monto": 615000
  }
]
```

| Campo | Tipo | Regla |
|---|---|---|
| `mes` | `text` `YYYY-MM` | mes de la venta en hora de Chile |
| `tipo` | `'servicio' \| 'producto'` | |
| `item_id` | `bigint \| null` | `servicios.id` o `productos.id`; `null` solo para un producto borrado (`pedido_items.producto_id` es `on delete set null`, 0013) |
| `nombre` | `text` | nombre actual del servicio/producto; para producto borrado, la copia de `pedido_items.nombre` |
| `sintetico` | `boolean` | `true` = dato ficticio de este cambio |
| `unidades` | `integer > 0` | |
| `monto` | `integer >= 0` | pesos chilenos enteros |

Qué cuenta como venta **real**:

- **Servicio**: una reserva con `estado <> 'cancelada'` y `fecha` en el rango;
  1 unidad; monto = precio acordado con **exactamente** la expresión de 0022
  (variante numérica válida, si no `precio_base`). Ver Q2.
- **Producto**: un `pedido_items` cuyo pedido está en `pagado`, `preparando`,
  `listo`, `despachado` o `entregado`, con
  `(pedidos.creado_en at time zone 'America/Santiago')::date` en el rango;
  unidades = `cantidad`; monto = `greatest(0, precio_unitario * cantidad -
  descuento)` del ítem (2026-12-06, commit 40b334f: un descuento mayor que el
  subtotal daba monto negativo, que la validación de la API rechaza con 503).
  Se excluyen `pendiente_pago` y `cancelado`. El despacho y el
  descuento a nivel de pedido no son venta de un producto.

Stock y estado de los productos (para «a reponer») los lee la API de
`productos`, que es de lectura pública (0013). No van en esta función.

### 1.2 API → Frontend: `GET /reportes/ventas`

Sin parámetros. Cabecera obligatoria `Authorization: Bearer <access_token de
Supabase>`. Errores con el shape que ya usa la API, `{codigo, detalle}`:

| Caso | HTTP | `codigo` |
|---|---|---|
| falta la cabecera o no es `Bearer <token>`; Supabase responde 401 (token vencido o inválido) | 401 | `sin_sesion` |
| la función responde `42501` | 403 | `sin_permiso` |
| Supabase no responde en 10 s, responde 5xx o falta configuración | 503 | `datos_no_disponibles` |

Respuesta 200. Mismo shape en Pydantic (`services/api`) y en el tipo
TypeScript del front; los nombres de campo son estos, en `snake_case` en
ambos lados:

```ts
type MotivoFiabilidad =
  | 'historia_insuficiente'   // serie del modelo < 6 meses: sin pronostico
  | 'sin_estacionalidad'      // serie del modelo < 24 meses: sin mejores/peores meses
  | 'historia_real_corta'     // meses_reales < 24
  | 'usa_datos_sinteticos'    // algun mes de la serie tiene datos sinteticos

interface ReporteVentas {
  generado_en: string            // ISO 8601 con offset, hora de Chile
  ultimo_mes_cerrado: string     // 'YYYY-MM', el mes anterior al en curso
  fiabilidad: {
    nivel: 'baja' | 'normal'     // 'normal' solo si motivos esta vacio
    motivos: MotivoFiabilidad[]  // sin repetidos, en el orden de arriba
    meses_reales: number         // desde el primer mes con venta real hasta ultimo_mes_cerrado, inclusive; 0 si no hay
    meses_sinteticos: number     // meses de la serie con algun dato sintetico
  }
  historico: Array<{             // ascendente, sin huecos, max. 36 meses, termina en ultimo_mes_cerrado
    mes: string                  // 'YYYY-MM'
    monto_real: number
    monto_sintetico: number
    monto_modelo: number         // seccion 2.1
  }>
  pronostico: Array<{            // 6 elementos desde el mes en curso, o [] con historia_insuficiente
    mes: string
    monto: number
    monto_min: number            // 0 <= monto_min <= monto <= monto_max
    monto_max: number
  }>
  mejores_meses: Array<{ mes: number; indice: number }>  // 3, indice desc; [] con sin_estacionalidad
  peores_meses: Array<{ mes: number; indice: number }>   // 3, indice asc; [] con sin_estacionalidad
  por_item: Array<{              // ultimos 12 meses cerrados, monto desc, luego nombre
    tipo: 'servicio' | 'producto'
    item_id: number | null
    nombre: string
    unidades: number
    monto: number                // valores del modelo, seccion 2.1
  }>
  a_reponer: Array<{             // faltante desc, luego nombre
    producto_id: number
    nombre: string
    stock: number
    demanda_prevista: number     // unidades enteras para el mes en curso
    faltante: number             // demanda_prevista - stock, > 0
  }>
}
```

Todos los montos son enteros CLP redondeados al peso. `mes` en
`mejores_meses`/`peores_meses` es 1–12; `indice` es la venta relativa al mes
promedio (1,25 = 25 % sobre el promedio), con 2 decimales. Empates: mes
calendario ascendente.

## 2. Comportamiento del cálculo

### 2.1 Mezcla real + sintético (decisión 5)

Sea `primer_mes_real` el primer mes con alguna venta real (cualquier ítem) y
`meses_con_sintetico` los meses con alguna fila sintética. Para cada mes y
cada serie (total o por ítem):

| Situación del mes | `monto_modelo` |
|---|---|
| anterior a `primer_mes_real` | `sintetico` |
| desde `primer_mes_real` y en `meses_con_sintetico` | `round((real + 0,3 * sintetico) / 1,3)` |
| desde `primer_mes_real` y sin sintético | `real` |

Por qué así: en el solapamiento un mes real con 0 ventas de un ítem es
evidencia y debe tirar hacia abajo; fuera de él no hay nada que mezclar. El
peso 0,3 es único y fijo; no se configura.

### 2.2 Modelo

Descomposición multiplicativa clásica sobre `monto_modelo` total de los
meses de `historico`:

- **Tendencia**: recta por mínimos cuadrados sobre el índice del mes.
- **Estacionalidad** (solo con ≥ 24 meses): índice por mes calendario =
  promedio de `valor / tendencia` de ese mes, normalizado para que los 12
  índices promedien 1,0. Con < 24 meses, todos los índices valen 1,0.
- **Pronóstico** del mes `h` (1 = mes en curso): `tendencia(h) * indice(mes)`.
- **Rango del 80 %**: `monto * (1 ± 1,2816 * σ * √h)`, con `σ` la desviación
  estándar de `valor / ajuste − 1` en la historia; `monto_min` se corta en 0.

Es la referencia de implementación; lo que se prueba son las propiedades de la
spec (exactitud con serie sin ruido, rango que crece con el horizonte, etc.).

### 2.3 Productos a reponer

Para cada producto con `activo = true` y `stock` no nulo:
`demanda_prevista = ceil(promedio mensual de unidades_modelo del producto en
los últimos 12 meses cerrados * indice(mes en curso))`. Aparece en
`a_reponer` solo si `stock < demanda_prevista`. Los productos con `stock`
nulo (sin control, 0013) o inactivos no aparecen nunca.

Decisión: el `stock` negativo se recorta a 0 en la API (modelo Pydantic,
commit e434070) y no en SQL, porque la API lee el stock directo de
`productos` y no pasa por `ventas_mensuales`.

### 2.4 Botón «Actualizar» (decisión 4)

No hay modelo guardado: cada `GET` recalcula todo. Abrir la sección pide el
reporte; «Actualizar» lo vuelve a pedir y la pantalla muestra `generado_en`.
Mientras la petición está en curso, el botón queda deshabilitado (una sola
petición a la vez).

## 3. Historia sintética

Rango: **2023-12-01 a 2026-11-30**, 36 meses cerrados al 2026-12-05.
Ítems: los servicios y productos con `activo = true` al generar.
Monto = unidades × precio vigente al generar (`precio_base` del servicio,
`precio` del producto): no simula inflación.

Propiedades exigidas (se comprueban con consultas sobre los datos generados):

- **Determinista**: semilla fija; generar dos veces da exactamente las mismas
  sumas por mes e ítem.
- **Crecimiento**: el total de cada año dic–nov está entre 1,10 y 1,25 veces
  el del año anterior.
- **Estacionalidad**: en cada uno de los 3 años, diciembre es el mes de mayor
  monto; mayo supera en ≥ 15 % el promedio mensual de su año; febrero y julio
  quedan bajo ese promedio.
- **Fin de semana**: el monto diario promedio de sábados y domingos es
  ≥ 1,3 veces el de lunes a viernes, sobre todo el rango.
- **Ruido**: la `σ` de la sección 2.2 calculada solo sobre el sintético está
  entre 0,03 y 0,15.
- **Volumen** (supuesto, ver Q3): noviembre de 2026 ronda 250 atenciones de
  servicios y 120 unidades de productos (±30 %).
- **Sin efectos laterales**: generarla no cambia stock, no crea pagos, no
  dispara correos ni confirmaciones y no altera ningún número de
  `indicadores_panel` ni ningún listado del panel o del sitio.
- **Retirable**: una sentencia documentada en la migración elimina todo lo
  sintético; después, el conteo de `reservas`, `pedidos`, `pedido_items` y
  `productos` es idéntico al de antes y el endpoint reporta
  `meses_sinteticos = 0`.

## 4. Dónde viven los sintéticos (pregunta abierta Q1)

El usuario decidió «base real + flag `sintetico`». Hay dos lecturas:

- **A. Columna `sintetico` en `reservas`, `pedidos` (y sus ítems).** Literal.
  Coste: decenas de miles de reservas y pedidos falsos con nombre, correo,
  código y profesional, que **todo** lector existente tendría que filtrar:
  `indicadores_panel`, panel de reservas, pedidos, clientes, agenda semanal
  del profesional (2026-12, `30d66b9`), «mis reservas». Un filtro olvidado
  muestra 3 años de reservas falsas como reales. Además los INSERT pasan por
  los triggers de 0019 y por los checks de 0013.
- **B. Tabla propia de ventas sintéticas en la misma base** (recomendada).
  Una fila por día e ítem vendido; `sintetico` aparece en el contrato de 1.1,
  no como columna de las tablas operativas. Ningún lector existente cambia;
  retirarla es vaciar una tabla; la RLS es «solo personal lee, nadie escribe
  desde el navegador».

El contrato de la sección 1 es idéntico en ambas; solo cambian la tarea de
esquema y, en A, aparece una tarea de filtrado por cada lector listado.

## 5. Seguridad

- Solo personal: lo garantiza la base (`es_staff()` en la función y RLS de la
  tabla sintética), no la API ni la UI. La sección «Reportes» además solo
  aparece dentro del panel, que ya exige personal.
- La API **no** usa `SUPABASE_SERVICE_ROLE_KEY` para este endpoint: reenvía
  el JWT recibido. Si para llamar a PostgREST necesita la clave pública del
  proyecto, se añade como variable de entorno en Render (tarea de nv-devops);
  nunca se escribe en el código.
- El reporte no contiene datos personales: solo meses, ítems y montos.

## 6. Riesgos conocidos

- **Pedidos y reservas de prueba en producción** cuentan como reales y
  arrastran el pronóstico. No se limpian en este cambio.
- **Caída al final del sintético**: si las ventas reales de 2026-12 en
  adelante son mucho menores que el sintético calibrado, la tendencia bajará.
  Es el comportamiento correcto del modelo, pero sorprenderá; el aviso de
  fiabilidad lo cubre.
- **Arranque en frío de Render**: la primera petición puede tardar decenas de
  segundos; la UI muestra «cargando» hasta 60 s y solo entonces el error con
  reintento.
- **Despliegue**: llevar el endpoint a Render exige pasar por
  `feature/deploy-api-render` con consentimiento explícito del usuario.
- **`main.py` convierte todo `RequestValidationError` en `imagen_invalida`**:
  por eso el endpoint no declara parámetros validados por FastAPI.
