# Design

Fecha de redacción: 2026-12-06. Notación: `U` = `ultimo_mes_cerrado` del
reporte (hoy `2026-11`); `U−k` = k meses antes. Meses y días en hora de
`America/Santiago`, como en `reportes-ventas-prediccion`.

## 1. Contrato de datos (primero, antes que las tareas)

Si una capa necesita un campo que no está aquí, se cambia este documento antes
de implementarlo. Lo que ya define `reportes-ventas-prediccion/design.md` §1
no cambia.

### 1.1 SQL → entrenamiento: `public.ventas_diarias(p_desde date, p_hasta date) returns jsonb`

Mismo patrón y mismos errores que `ventas_mensuales` (0027): `security
invoker`, `stable`, `search_path = ''`, `es_staff()` antes de leer (`42501`),
`22023` / `rango_invalido`, `execute` solo para `authenticated`, un único
`jsonb`. **Misma definición de venta real** que `ventas_mensuales` (incluido
`greatest(0, …)` por ítem de pedido); si una cambia, cambia la otra.

Salida: una fila por (día, origen) **con ventas**, ascendente por día.

```json
[{ "dia": "2026-11-28", "sintetico": true, "monto": 412000 }]
```

| Campo | Tipo | Regla |
|---|---|---|
| `dia` | `text` `YYYY-MM-DD` | día de la venta en hora de Chile |
| `sintetico` | `boolean` | |
| `monto` | `integer >= 0` | CLP, suma de todos los ítems del día y origen |

Solo la lee el entrenamiento offline. La API y el front no la llaman.

### 1.2 Entrenamiento → SQL → API: tabla `public.entrenamientos_ventas`

Una fila por corrida del script. Nunca se actualiza ni se borra una fila
desde la aplicación; la API lee la de `entrenado_en` más reciente.

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `bigint` identidad | |
| `entrenado_en` | `timestamptz not null` | fin de la corrida |
| `semilla` | `integer not null` | 20261206 (§6) |
| `version` | `text not null` | contiene la versión de Python, de `torch` y el commit corto del código ejecutado |
| `corte` | `text not null` `YYYY-MM` | último mes usado; igual a `U` del momento de entrenar |
| `serie_huella` | `text not null` | 64 hex, §1.4 |
| `resultados` | `jsonb not null` | shape de abajo |

```json
{
  "modelos": [
    { "id": "naive_estacional", "mae": 812345, "mape": 6.12,
      "pronostico": [{ "mes": "2026-12", "monto": 9200000, "monto_min": 8100000, "monto_max": 10300000 }, "…"] },
    { "id": "estadistico", "mae": 640120, "mape": 4.87 },
    { "id": "lstm", "mae": 701002, "mape": 5.33, "pronostico": ["…6 meses…"] },
    { "id": "tcn", "mae": null, "mape": null, "pronostico": [] }
  ]
}
```

- Exactamente los 4 `id`, sin repetir. `estadistico` **no** lleva
  `pronostico`: la API usa el que ya calcula (§5).
- `mae`/`mape`/`pronostico` en `null`/`[]` = el modelo falló al entrenar; el
  script lo registra así en lugar de abortar la corrida.
- Seguridad: RLS activa; `select` para `authenticated` con `es_staff()`;
  ningún privilegio de escritura para `anon` ni `authenticated`. Escribe solo
  la service role, desde la máquina de quien ejecuta el script.
- Retiro: la tabla no es referenciada por nadie; vaciarla deja la API en
  degradación (§5), no en error.

### 1.3 API → Frontend: campo nuevo `comparacion` en `GET /reportes/ventas`

`ReporteVentas` gana **un** campo obligatorio. Ningún campo existente cambia
de nombre, tipo ni significado: `pronostico`, `por_item` y `a_reponer` siguen
siendo los del modelo estadístico. Mismo shape en Pydantic y TypeScript,
`snake_case` en ambos.

```ts
type IdModelo = 'naive_estacional' | 'estadistico' | 'lstm' | 'tcn'
type MotivoModelo =
  | 'historia_insuficiente' // el estadistico no tiene pronostico (serie < 6 meses)
  | 'sin_resultados'        // la tabla no tiene filas
  | 'lectura_fallida'       // red, 4xx/5xx, plazo agotado al leer la tabla
  | 'obsoleto'              // serie_huella distinta de la serie actual (§5)
  | 'artefacto_invalido'    // la fila no cumple el shape de 1.2
  | 'valores_invalidos'     // este modelo: null, NaN/Inf, negativo, min > monto > max, meses incorrectos

interface ComparacionModelos {
  modelo_ganador: IdModelo
  criterio: 'menor_mae' | 'sin_comparacion'  // sin_comparacion: ningun modelo con mae
  entrenado_en: string | null                // de la fila leida; null si no hay fila valida
  semilla: number | null
  version: string | null
  ventana_backtest: {                        // null si no hay fila valida
    primer_origen: string                    // 'YYYY-MM' = corte - 12
    ultimo_origen: string                    // 'YYYY-MM' = corte - 6
    horizonte_meses: 6
    puntos: number                           // 42 = 7 origenes x 6 meses
  } | null
  modelos: Array<{                           // siempre 4, en el orden de IdModelo
    id: IdModelo
    tipo: 'linea_base' | 'neuronal'          // naive_estacional y estadistico son linea_base
    estado: 'ok' | 'degradado' | 'no_disponible'
    motivo: MotivoModelo | null              // null si y solo si estado = 'ok'
    mae: number | null                       // entero CLP; null = sin backtest vigente
    mape: number | null                      // porcentaje con 2 decimales (4.87 = 4,87 %)
    pronostico: MesPronostico[]              // mismo tipo que el pronostico actual; 6 meses desde el mes en curso, o []
  }>
}
```

`estado`: `ok` = se muestra; `degradado` = había resultado y se descartó
(`obsoleto`, `artefacto_invalido`, `valores_invalidos`); `no_disponible` = no
había nada que leer (`sin_resultados`, `lectura_fallida`,
`historia_insuficiente`). Con `degradado` o `no_disponible`, `mae`, `mape` son
`null` y `pronostico` es `[]`.

`ganador` y `criterio` los calcula la API (§3.4), no el script: depende de qué
modelos sobrevivieron a la validación.

### 1.4 Huella de la serie

`sha256` en hexadecimal minúsculo del texto UTF-8 formado por una línea
`YYYY-MM,monto_modelo` por cada elemento de `historico`, en orden ascendente,
unidas con `\n` y sin salto final. Ejemplo: `"2023-12,4100000\n2024-01,3900000…"`.
El script y la API la calculan igual; es lo que garantiza que métricas y
pronósticos guardados correspondan a la serie que el panel muestra.

## 2. Serie de entrenamiento

- **Fuente**: `ventas_diarias` del primer día de `U−35` al último día de `U`.
  Un día sin filas vale 0.
- **Mezcla real/sintético por día**: la regla de
  `reportes-ventas-prediccion/design.md` §2.1 aplicada a cada día según su
  mes (peso 0,3). Es lineal, así que la suma mensual de la serie diaria
  mezclada es el `monto_modelo` del mes salvo redondeo. La regla de un mes solo
  depende de datos de ese mes o anteriores: no introduce fuga.
- **Verdad del backtest**: `historico[].monto_modelo`, obtenido con
  `ventas_mensuales` y la misma lógica de la API, no con la suma de los días.
  Así la huella coincide al peso.
- **Covariables**: día de la semana y mes calendario de cada día, de entrada y
  del horizonte (son conocidas de antemano). Ninguna otra.

## 3. Backtest y métricas

### 3.1 Orígenes

Origen rodante con ventana de entrenamiento creciente. Orígenes `o` =
`U−12 … U−6` (7; hoy 2025-11 … 2026-05). Para cada `o`, cada modelo se
entrena con datos hasta el último día de `o` y predice los meses `o+1 … o+6`.
Con 36 meses, el origen más corto entrena con 24, el mínimo para que el
estadístico estime estacionalidad. Si `historico` tiene menos de 36 meses, el
script termina con error y no escribe fila.

### 3.2 Sin fuga temporal

Para cada origen `o`, ningún dato posterior al último día de `o` entra en el
entrenamiento, la validación interna (parada temprana incluida), la
normalización ni las entradas del modelo. El escalado (log y estandarización,
o el que se elija) se ajusta solo con días `<= o`. El criterio falsable es la
perturbación de la spec: alterar datos posteriores a `o` no cambia ninguna
predicción hecha desde `o`.

### 3.3 Métricas

Sobre los 42 pares (origen, mes), comparando el monto mensual previsto con
`monto_modelo` real:

- **MAE** = media de `|real − previsto|`, en CLP, redondeada al peso. **Rige.**
- **MAPE** = media de `|real − previsto| / real × 100` **sobre los pares con
  `real > 0`**, 2 decimales; `null` si ninguno cumple. Se excluyen los ceros y
  no se usa sMAPE porque sMAPE no se explica en una frase a la administradora
  y es asimétrico. Con totales mensuales de millones, un mes en 0 es
  excepcional; MAPE es informativo, no decide.

### 3.4 Ganador

Entre los modelos con `estado = ok` y `mae` no nulo, gana el de menor MAE.
**Desempate**: si la diferencia con el siguiente es menor que el 1 % del MAE
menor, gana el más simple en el orden `naive_estacional < estadistico < lstm <
tcn`. Una red tiene que mejorar a la línea base en al menos 1 % para ganar.
Sin ningún modelo con MAE: `modelo_ganador = 'estadistico'`, `criterio =
'sin_comparacion'`. Regla fijada el 2026-12-06, antes de cualquier corrida.

### 3.5 Pronóstico final y rango

Tras el backtest, cada modelo se reentrena con todo hasta `U` y predice
`U+1 … U+6`. Rango del 80 % para `naive_estacional`, `lstm` y `tcn`: con
`σ_h` = desviación estándar poblacional de `real / previsto − 1` en el mes `h`
de los 7 orígenes, `monto_min = max(0, monto·(1 − 1,2816·σ_h))`, `monto_max =
monto·(1 + 1,2816·σ_h)`. El estadístico conserva su rango actual.

## 4. Modelos (Q4)

| `id` | Tipo | Qué es |
|---|---|---|
| `naive_estacional` | línea base | `previsto(o+h) = real(o+h−12)` |
| `estadistico` | línea base | el modelo actual de la API, el **mismo código**, ajustado con los meses `<= o` |
| `lstm` | neuronal | red recurrente LSTM sobre una ventana de días pasados + covariables |
| `tcn` | neuronal | CNN 1D causal con dilataciones sobre la misma entrada |

- **Horizonte directo, no recursivo**: una pasada produce los días de los 6
  meses (hasta 184) y se suman por mes. Ninguna predicción se usa como
  entrada de otra. Recursivo sobre ~180 pasos acumularía el error de cada día.
- La ventana de entrada, la arquitectura y los hiperparámetros quedan fijados
  en el código **antes** de la primera corrida y no se ajustan mirando el
  backtest. Mismos datos, covariables y orígenes para ambas redes.
- CPU. No se exige GPU en ningún paso.

## 5. Lectura y degradación en la API

La API lee la última fila de `entrenamientos_ventas` con el JWT del personal,
**después** de las dos lecturas actuales y dentro del mismo plazo total de
10 s. Nada de esta lectura produce 4xx/5xx: cualquier fallo degrada.

| Caso | `naive_estacional`, `lstm`, `tcn` | `estadistico` |
|---|---|---|
| fila válida, huella igual | `ok` con valores guardados, salvo el modelo con `valores_invalidos` | `ok`, MAE/MAPE guardados, pronóstico en vivo |
| tabla vacía | `no_disponible` / `sin_resultados` | `ok`, métricas `null`, pronóstico en vivo |
| red, HTTP de error, sin plazo restante | `no_disponible` / `lectura_fallida` | ídem |
| huella distinta | `degradado` / `obsoleto` | ídem |
| fila sin el shape de 1.2 | `degradado` / `artefacto_invalido` | ídem |
| estadístico sin pronóstico (`historia_insuficiente`) | según la fila | `no_disponible` / `historia_insuficiente` |

**Obsolescencia por huella, no por días.** El usuario pidió un umbral en días;
se descarta porque un resultado de 2 días ya es incorrecto si el mes cambió (el
horizonte se desplaza) y uno de 20 días sigue siendo exacto si la serie no
cambió. La huella cubre los dos casos: el día 1 de cada mes la serie se corre y
el resultado caduca; también caduca si se corrige una venta de un mes cerrado.
Equivalente en fechas: un resultado con `corte = 2026-11` deja de valer el
2027-01-01 a las 00:00 de Chile, como muy tarde.

**Botón «Actualizar»**: sigue haciendo exactamente una petición al endpoint,
que vuelve a leer la tabla. **No entrena**. Reentrenar es ejecutar el script a
mano; la pantalla muestra `entrenado_en` para que se sepa de cuándo es.

## 6. Reproducibilidad

- Semilla única `20261206` para `random`, `numpy` y `torch`; algoritmos
  deterministas de `torch` activados; CPU.
- Versiones fijadas en un archivo de dependencias propio del entrenamiento,
  separado de `services/api/requirements.txt` (precedente: `services/vision/`
  separa entrenamiento de inferencia).
- Dos corridas en la misma máquina con las mismas versiones y la misma
  semilla dan MAE, MAPE y cada `monto` previsto iguales con diferencia
  relativa ≤ 0,1 %. Entre máquinas distintas no se garantiza; `version` lo
  deja registrado.

## 7. Decisiones abiertas (2026-12-06)

- **Q1. Dónde se entrena.** a) offline con script, resultados en la tabla de
  §1.2, la API solo lee; b) `torch` en la API de Render. **Recomendación: a)**.
  b) añade cientos de MB a una imagen en un plan de 512 MB y obliga a tocar el
  despliegue protegido. Bloquea todo el cambio.
- **Q2. Granularidad.** a) diaria + calendario, agregada a mensual; b)
  semanal. **Recomendación: a)** (motivos en `proposal.md`, «Descartado»).
  Bloquea 2.1 (función) y 3.x.
- **Q3. Arquitectura nueva del usuario (desconocida).** **No dependen** de ella:
  el contrato de §1, la huella, la mezcla diaria, el backtest, las métricas,
  la regla del ganador y el entrenamiento offline (tareas 3.1 y 3.2 sobre
  datos de prueba). **Dependen**: dónde vive el endpoint y cómo lee de Supabase
  (4.1), cómo llama el front a la API (6.1), dónde vive el script si cambia la
  estructura de `services/` (Q5) y el despliegue (7.1). Si la arquitectura nueva
  saca a Supabase o cambia la forma de autenticar, también 2.1. **Recomendación:**
  empezar solo por lo independiente y releer este diseño cuando se conozca.
- **Q4. Modelos.** **Recomendación: LSTM + TCN** más las dos líneas base. Uno
  recurrente y uno convolucional: dos familias distintas que se pueden
  explicar. Descartados: **GRU** (misma familia que LSTM, una fila más sin
  información nueva); **Transformer/TFT/Informer** (necesitan mucho más que
  ~1.100 días); **N-BEATS** (válido, pero una tercera red multiplica los
  entrenamientos sin que nadie lo pidiera); **Prophet/ARIMA** (descartados en
  `reportes-ventas-prediccion` por dependencias en Render; aquí ese motivo ya
  no aplica, pero no son neuronales y nadie los pidió).
- **Q5. Dueño y ruta del entrenamiento offline.** Debe vivir **fuera** de
  `services/api/app/` y de `services/api/scripts/` (el `Dockerfile` copia
  ambos a la imagen) y fuera de `services/api/requirements.txt`. La tabla de
  dueños de `_SHARED.md` §9 no cubre esa ruta. **Recomendación: nv-fastapi**,
  porque necesita importar el modelo estadístico de `services/api/app/` sin
  duplicarlo y ya es el dueño del Python de reportes; nv-vision queda fuera
  porque es dueño de inferencia de imagen. Lo decide nv-tech-lead (tarea 1.1).

## 8. Riesgos

- **El estadístico probablemente gana** (proposal, punto 1). No se ajusta nada
  para cambiarlo; el resultado se muestra tal cual.
- **Una sola semilla**: con 42 pares y una red, otra semilla podría invertir un
  margen pequeño. El desempate del 1 % lo reduce, no lo elimina.
- **Caducidad mensual**: desde el 2027-01-01 las redes salen `obsoleto` hasta
  que alguien ejecute el script. Es la degradación prevista, no un fallo.
- **Dos credenciales en la máquina de quien entrena** (sesión del personal para
  leer, service role para escribir). Nunca en el repo ni en logs.
- **Despliegue**: la API cambia y su despliegue exige consentimiento explícito
  sobre `feature/deploy-api-render`.
