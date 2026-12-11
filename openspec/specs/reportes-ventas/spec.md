# reportes-ventas Specification

## Purpose
Que el personal del estudio vea, en la sección «Ventas y pronóstico» del
Dashboard, las ventas mensuales de
servicios y productos, los mejores y peores meses del año, un pronóstico de 6
meses con rango y los productos a reponer, distinguiendo los datos ficticios
de los reales, y que nadie fuera del personal pueda obtenerlos.

## Requirements

### Requirement: Historia sintética marcada, reproducible y retirable
La base SHALL contener ventas sintéticas diarias del 2023-12-01 al 2026-11-30
sobre los servicios y productos activos, con las propiedades de `design.md`
sección 3, y MUST permitir eliminarlas con una sola sentencia que no toque
ninguna fila real.

#### Scenario: Estacionalidad y crecimiento
- **WHEN** se agregan por mes los datos sintéticos
- **THEN** en cada año dic–nov diciembre es el mes de mayor monto, mayo supera en ≥ 15 % el promedio mensual del año, febrero y julio quedan bajo ese promedio, y cada año suma entre 1,10 y 1,25 veces el anterior

#### Scenario: Fin de semana
- **WHEN** se compara el monto diario promedio sintético de sábado y domingo con el de lunes a viernes en todo el rango
- **THEN** el primero es ≥ 1,3 veces el segundo

#### Scenario: Determinismo
- **WHEN** se genera la historia dos veces en bases vacías equivalentes
- **THEN** las sumas por mes e ítem son idénticas

#### Scenario: Sin efecto en el resto del sistema
- **WHEN** se compara `indicadores_panel('2023-12-01', '2026-11-30')`, el stock de cada producto y el número de filas de `reservas`, `pedidos`, `pedido_items` y `pagos` antes y después de generar la historia
- **THEN** todo es idéntico

#### Scenario: Retiro
- **WHEN** se ejecuta la sentencia de retiro documentada
- **THEN** `ventas_mensuales` no devuelve ninguna fila con `sintetico = true`, el número de filas de `reservas`, `pedidos` y `pedido_items` no cambia, y el endpoint responde `meses_sinteticos = 0`

### Requirement: Ventas mensuales solo para el personal
La base SHALL ofrecer `ventas_mensuales(p_desde, p_hasta)` con la salida de
`design.md` 1.1 y MUST rechazar con `42501` toda sesión sin `es_staff()` antes
de leer datos, y con `22023` / `hint 'rango_invalido'` un rango con extremo
nulo o invertido.

#### Scenario: Clienta con pedidos propios
- **WHEN** una clienta con 2 pedidos pagados en 2026-11 llama con `('2026-11-01', '2026-11-30')`
- **THEN** recibe `42501` y ningún dato, no las filas de sus pedidos

#### Scenario: Sin sesión
- **WHEN** se llama con la anon key sin sesión
- **THEN** falla por permiso y no devuelve datos

#### Scenario: Qué cuenta como venta real
- **WHEN** en 2026-11 hay una reserva confirmada de $20.000, una cancelada de $30.000, un pedido `pagado` con 2 unidades a $8.000 y descuento de ítem $1.000, y un pedido `pendiente_pago`
- **THEN** las filas reales de 2026-11 suman 1 servicio por $20.000 y 2 unidades de producto por $15.000, y nada más

#### Scenario: Mes según la hora de Chile
- **WHEN** un pedido pagado tiene `creado_en = '2026-12-01 02:00:00+00'` (2026-11-30 en Chile)
- **THEN** cuenta en el mes `2026-11`

#### Scenario: Producto borrado
- **WHEN** un ítem vendido apunta a un producto ya eliminado
- **THEN** su fila sale con `item_id = null` y el `nombre` copiado en el pedido

#### Scenario: Más de 1.000 filas
- **WHEN** el rango produce más de 1.000 combinaciones de mes, ítem y origen
- **THEN** la respuesta las contiene todas

### Requirement: Endpoint de reportes solo para el personal
`GET /reportes/ventas` SHALL devolver el objeto `ReporteVentas` de
`design.md` 1.2 solo cuando la cabecera `Authorization` trae el token de una
sesión con `es_staff()`, y MUST NOT usar la service role para leer las ventas.

#### Scenario: Sin cabecera
- **WHEN** se llama sin `Authorization`
- **THEN** responde 401 con `codigo = "sin_sesion"` y sin datos

#### Scenario: Token vencido
- **WHEN** se llama con un token de Supabase vencido
- **THEN** responde 401 con `codigo = "sin_sesion"`

#### Scenario: Profesional sin es_staff
- **WHEN** se llama con el token válido de una profesional sin `es_staff`
- **THEN** responde 403 con `codigo = "sin_permiso"` y sin datos

#### Scenario: Supabase caído
- **WHEN** Supabase no responde en 10 s
- **THEN** responde 503 con `codigo = "datos_no_disponibles"` en menos de 12 s

### Requirement: Serie histórica y mezcla real-sintético
`historico` SHALL cubrir sin huecos hasta 36 meses que terminan en el último
mes cerrado de Chile, separar `monto_real` y `monto_sintetico`, y calcular
`monto_modelo` con la regla de `design.md` 2.1 (peso sintético 0,3).

#### Scenario: Mes sin ventas
- **WHEN** un mes de la ventana no tiene ninguna venta
- **THEN** aparece con los tres montos en 0

#### Scenario: Mes con ambos orígenes
- **WHEN** 2026-11 tiene $1.000.000 real y $2.300.000 sintético y hay ventas reales desde antes
- **THEN** `monto_modelo` de 2026-11 es 1.300.000

#### Scenario: Mes anterior a la primera venta real
- **WHEN** 2025-03 tiene $1.800.000 sintético y la primera venta real es de 2026-09
- **THEN** `monto_modelo` de 2025-03 es 1.800.000

#### Scenario: Corte del mes en curso
- **WHEN** se pide el reporte el 2026-12-05 en Chile
- **THEN** `ultimo_mes_cerrado` es `2026-11`, `historico` termina en `2026-11` y el primer mes de `pronostico` es `2026-12`

### Requirement: Pronóstico con rango y mejores meses
`pronostico` SHALL tener 6 meses desde el mes en curso, con
`0 <= monto_min <= monto <= monto_max` y un ancho relativo que no decrece con
el horizonte. `mejores_meses` y `peores_meses` SHALL listar 3 meses
calendario por índice estacional.

#### Scenario: Serie sin ruido
- **WHEN** la serie del modelo son 36 meses generados exactamente como tendencia lineal × índices estacionales fijos
- **THEN** cada `monto` del pronóstico difiere < 1 % del valor generador y `monto_max - monto_min` es < 1 % de `monto`

#### Scenario: Rango creciente
- **WHEN** la serie tiene ruido
- **THEN** `(monto_max - monto_min) / monto` del mes 6 es ≥ al del mes 1

#### Scenario: Diciembre como mejor mes
- **WHEN** la serie es la historia sintética completa
- **THEN** `mejores_meses[0].mes` es 12 y `peores_meses` no contiene 12 ni 5

#### Scenario: Historia corta
- **WHEN** la serie del modelo tiene 10 meses
- **THEN** `pronostico` tiene 6 meses, `mejores_meses` y `peores_meses` están vacíos y `motivos` incluye `sin_estacionalidad`

#### Scenario: Historia insuficiente
- **WHEN** la serie del modelo tiene 4 meses
- **THEN** `pronostico` está vacío y `motivos` incluye `historia_insuficiente`

### Requirement: Aviso de fiabilidad
`fiabilidad.nivel` SHALL ser `normal` solo si `motivos` está vacío, y la UI
MUST mostrar un aviso visible con los motivos en lenguaje llano mientras sea
`baja`.

#### Scenario: Estado al 2026-12-05
- **WHEN** hay 36 meses sintéticos y ventas reales desde 2026-09
- **THEN** `nivel` es `baja`, `motivos` contiene `historia_real_corta` y `usa_datos_sinteticos`, y `meses_reales` es 3

#### Scenario: Historia real suficiente sin sintéticos
- **WHEN** hay 24 meses reales y los sintéticos se retiraron
- **THEN** `nivel` es `normal` y `motivos` está vacío

### Requirement: Productos a reponer
`a_reponer` SHALL listar los productos activos con stock controlado cuya
demanda prevista del mes en curso (`design.md` 2.3) supera su stock.

#### Scenario: Stock insuficiente
- **WHEN** un producto activo tiene `stock = 3` y vendió en promedio 10 unidades al mes en los últimos 12 meses cerrados, con índice 1,0 en el mes en curso
- **THEN** aparece con `demanda_prevista = 10` y `faltante = 7`

#### Scenario: Sin control de stock o inactivo
- **WHEN** un producto tiene `stock = null` o `activo = false`
- **THEN** no aparece en `a_reponer` aunque se venda mucho

#### Scenario: Stock suficiente
- **WHEN** `stock` es igual a `demanda_prevista`
- **THEN** no aparece

### Requirement: Sección «Ventas y pronóstico» en el Dashboard
El Dashboard del panel admin (`/admin`) SHALL tener una sección «Ventas y
pronóstico» que muestra el gráfico de `historico` con `pronostico` y su rango,
los mejores y peores meses, `por_item` y `a_reponer`, distinguiendo
visualmente lo sintético, con estados de carga, error con reintento y vacío, y
un botón «Actualizar». La sección MUST cargar y fallar por su cuenta: su espera
o su error no bloquean ni vacían las demás secciones del Dashboard.

#### Scenario: Datos sintéticos distinguibles
- **WHEN** `historico` tiene meses con `monto_sintetico > 0`
- **THEN** la parte sintética se ve distinta de la real y lleva la leyenda «Datos de demostración»

#### Scenario: Actualizar
- **WHEN** el personal pulsa «Actualizar»
- **THEN** se hace exactamente una petición nueva a `GET /reportes/ventas` y ninguna a otro endpoint, el botón queda deshabilitado hasta la respuesta y la hora mostrada pasa a ser el nuevo `generado_en`

#### Scenario: Error y reintento
- **WHEN** el endpoint responde 503 o la red falla
- **THEN** la sección muestra un mensaje y un botón «Reintentar», y las secciones Resumen, Reservas recientes y Análisis por período siguen mostrando sus datos

#### Scenario: Sin permiso
- **WHEN** el endpoint responde 403
- **THEN** la sección muestra que es solo para el personal, sin botón de reintentar

#### Scenario: Arranque lento de la API
- **WHEN** la respuesta tarda 40 s
- **THEN** la sección sigue en «cargando» y luego pinta el reporte, sin mostrar error antes, y las demás secciones ya están pintadas durante la espera

#### Scenario: API sin respuesta
- **WHEN** la respuesta no llega en 60 s
- **THEN** se cancela la petición y la sección muestra el error con reintento

#### Scenario: Nada que reponer
- **WHEN** `a_reponer` está vacío
- **THEN** el bloque muestra un estado vacío explícito, no desaparece

#### Scenario: Ruta antigua
- **WHEN** el personal abre `/admin/reportes`
- **THEN** llega a `/admin` y ve la sección «Ventas y pronóstico»
