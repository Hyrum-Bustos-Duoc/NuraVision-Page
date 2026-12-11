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
`jsonb`. **Misma definición de venta real** que `ventas_mensuales`, copiada
expresión por expresión en 0028; si una cambia, cambia la otra:

- reserva con `estado <> 'cancelada'`, día = `reservas.fecha`, monto = precio
  acordado de `detalles_extra.variante.precio` si es número en
  `[0, 99999999.99]`, si no `servicios.precio_base`;
- ítem de pedido con el pedido en `pagado`, `preparando`, `listo`,
  `despachado` o `entregado`, día = `pedidos.creado_en` en hora de Chile,
  monto = `greatest(0, precio_unitario × cantidad − descuento)` **por ítem**;
- venta sintética, día = `ventas_sinteticas.fecha`, monto = `monto`.

`monto` de la salida = `round(sum(...))` por (día, origen): se redondea la
suma del día, no cada ítem.

Salida: una fila por (día, origen) **con ventas**, ascendente por día y, dentro
del día, la real (`sintetico = false`) antes que la sintética. Sin ventas en
el rango: `[]`.

```json
[{ "dia": "2026-11-28", "sintetico": true, "monto": 412000 }]
```

| Campo | Tipo | Regla |
|---|---|---|
| `dia` | `text` `YYYY-MM-DD` | día de la venta en hora de Chile |
| `sintetico` | `boolean` | |
| `monto` | `integer >= 0` | CLP, suma de todos los ítems del día y origen |

Solo la lee el entrenamiento offline con `--fuente supabase`. La API y el
front no la llaman.

### 1.2 Artefacto de una corrida (JSON local y fila de `public.entrenamientos_ventas`)

Una corrida produce **un** artefacto. Con la service role disponible y
`--fuente supabase`, se inserta como fila; en cualquier otro caso se escribe
como JSON local (§6.2). El JSON local tiene exactamente las columnas de la
fila salvo `id`, más `fuente`.

| Columna / clave | Tipo | Regla |
|---|---|---|
| `id` | `bigint` identidad | solo en la fila |
| `entrenado_en` | `timestamptz not null` | fin de la corrida, ISO 8601 con zona (PostgREST la devuelve como `2026-12-07T14:07:48+00:00`); `CHECK (entrenado_en <= now() + interval '1 day')`, para que una fila con fecha futura no quede como «la más reciente» indefinidamente (hallazgo low de 2.2) |
| `semilla` | `integer not null` | 20261206 (§6.1) |
| `version` | `text not null` | contiene la versión de Python, de `torch`, de `optuna` y el commit corto del código ejecutado |
| `corte` | `text not null` `YYYY-MM` | `U` al entrenar; en `sintetica`, siempre `2026-11` |
| `serie_huella` | `text not null` | 64 hex, §1.4 |
| `resultados` | `jsonb not null` | shape de abajo |
| `fuente` | `'supabase' \| 'sintetica'` | **solo en el JSON local**, no es columna (§7, D2) |

```json
{
  "modelos": [
    { "id": "naive_estacional", "mae": 812345, "rmse": 990210, "mape": 6.12,
      "direccion": { "precision": 0.71, "recall": 0.62, "f1": 0.66, "pares": 42 },
      "pronostico": [{ "mes": "2026-12", "monto": 9200000, "monto_min": 8100000, "monto_max": 10300000 }, "…"] },
    { "id": "estadistico", "mae": 640120, "rmse": 801000, "mape": 4.87,
      "direccion": { "precision": 0.75, "recall": 0.70, "f1": 0.72, "pares": 42 } },
    { "id": "lstm", "mae": 701002, "rmse": 870500, "mape": 5.33,
      "direccion": { "precision": 0.60, "recall": 0.55, "f1": 0.57, "pares": 42 },
      "pronostico": ["…6 meses…"] },
    { "id": "tcn", "mae": null, "rmse": null, "mape": null, "direccion": null, "pronostico": [] }
  ],
  "busqueda": {
    "ventana": { "primer_origen": "2024-11", "ultimo_origen": "2025-05", "ultimo_dia": "2025-11-30" },
    "lstm": {
      "elegido": 7,
      "intentos": [
        { "n": 0, "estado": "ok", "mae_interno": 812000,
          "parametros": { "capas": 2, "neuronas": 32, "dropout": 0.12, "lr": 0.0031, "ventana_dias": 56 } },
        { "n": 1, "estado": "fallido", "mae_interno": null, "parametros": { "…": "…" } }
      ]
    },
    "tcn": {
      "elegido": null,
      "intentos": [
        { "n": 0, "estado": "ok", "mae_interno": 905000,
          "parametros": { "kernel": 3, "dilataciones": [1, 2, 4, 8], "canales": 32, "dropout": 0.1, "lr": 0.001 } }
      ]
    }
  }
}
```

- `modelos`: exactamente los 4 `id`, sin repetir, en el orden
  `naive_estacional, estadistico, lstm, tcn`. `estadistico` **no** lleva
  `pronostico`: la API usa el que ya calcula (§5).
- `mae`, `rmse`, `mape`, `direccion` en `null` y `pronostico` en `[]` = el
  modelo falló al entrenar (o su búsqueda no dejó ningún intento `ok`); el
  script lo registra así en lugar de abortar la corrida.
- `direccion` (§3.4): `precision`, `recall`, `f1` con 2 decimales en `[0, 1]`
  o `null` según las reglas de división por cero; `pares` = pares evaluados.
- `busqueda.<red>.intentos`: **todos** los intentos, 20 por red, ordenados por
  `n` (0…19). `estado` ∈ `ok | fallido`; `fallido` lleva `mae_interno: null`.
  `elegido` = `n` del intento elegido (§4.2), o `null` si ninguno es `ok`.
- La API valida `modelos` y **ignora** `rmse`, `direccion` y `busqueda` (no
  son parte de 1.3). Una fila sin `busqueda` no es `artefacto_invalido`.
- Seguridad de la tabla: RLS activa; `select` para `authenticated` con
  `es_staff()`; ningún privilegio de escritura para `anon` ni
  `authenticated`. Escribe solo la service role, desde la máquina de quien
  ejecuta el script. 0028 no concede nada a `service_role`: su `insert`
  depende de los privilegios por defecto de Supabase y se comprueba con
  `has_table_privilege('service_role', 'public.entrenamientos_ventas',
  'insert')`. Nunca se actualiza ni se borra una fila desde la
  aplicación; la API lee la de `entrenado_en` más reciente.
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
  | 'artefacto_invalido'    // la fila no cumple el shape de 1.2 en `modelos`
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

`ganador` y `criterio` los calcula la API (§3.5), no el script: depende de qué
modelos sobrevivieron a la validación.

### 1.4 Huella de la serie

`sha256` en hexadecimal minúsculo del texto UTF-8 formado por una línea
`YYYY-MM,monto_modelo` por cada elemento de `historico`, en orden ascendente,
unidas con `\n` y sin salto final. El script y la API la calculan igual, cada
uno con su propio código (el módulo de entrenamiento no comparte código de
huella con la API; §7, D4), y ambos se prueban con este vector fijo:

```
entrada: "2023-12,4100000\n2024-01,3900000"
sha256:  8fffdce1afe2f1c56eae5859643bf6f7f8ea38dac91b3d3f5cb49f4660049094
```

Es lo que garantiza que métricas y pronósticos guardados correspondan a la
serie que el panel muestra.

## 2. Serie de entrenamiento

Dos fuentes, elegidas con `--fuente` al ejecutar. No hay valor por defecto:
sin `--fuente` el script termina con error de uso y no escribe nada.

### 2.1 `--fuente supabase`

- **Lectura**: `ventas_diarias` del primer día de `U−35` al último día de
  `U`, y `ventas_mensuales` para `historico`, con la sesión de una cuenta del
  personal (`SUPABASE_ANON_KEY` + `SUPABASE_ACCESS_TOKEN`, §7 D8); sin ella,
  termina con código 2, antes de entrenar, y no escribe nada. Un día sin
  filas vale 0.
- **Cuadre antes de entrenar** (§7 D10): la suma por mes de la serie diaria
  ya mezclada se compara con `historico[].monto_modelo`; si algún mes se
  aleja más de 1 peso por día del mes (la tolerancia del escenario «Mezcla
  diaria cuadra con el mes»), termina con código 3 sin entrenar y nombra los
  meses descuadrados.
- **Mezcla real/sintético por día**: la regla de
  `reportes-ventas-prediccion/design.md` §2.1 aplicada a cada día según su
  mes (peso 0,3). Es lineal: la suma mensual de la serie diaria mezclada es el
  `monto_modelo` del mes salvo redondeo. La regla de un mes solo depende de
  datos de ese mes o anteriores: no introduce fuga.
- **Verdad del backtest**: `historico[].monto_modelo`, obtenido con la misma
  lógica de la API (§7, D4), no con la suma de los días.

### 2.2 `--fuente sintetica`

- **No lee ni escribe Supabase** y no necesita ninguna credencial. Es el modo
  con el que se demuestra el pipeline de corrido.
- **Historia**: 1.826 días, del 2021-12-01 al 2026-11-30 (5 años), `corte =
  2026-11` fijo sea cual sea la fecha de ejecución. Montos enteros CLP `>= 0`,
  media diaria entre 100.000 y 200.000 (el orden de magnitud de 0027).
- **Forma**: nivel constante × estacionalidad semanal × estacionalidad anual
  × ruido, con semilla 20261206. **Sin tendencia** (nadie la pidió; revisable).
  Criterios observables: el día de semana de mayor media supera en ≥ 30 % al
  de menor media; el mes calendario de mayor media supera en ≥ 20 % al de
  menor; dentro de cada (año, mes, día de semana) no todos los montos son
  iguales.
- Todo se trata como `sintetico = true`: `historico` y `monto_modelo` salen de
  pasar esas filas, agregadas por mes, por la misma lógica de la API (§7, D4),
  que antes de la primera venta real usa solo el sintético.
- **Riesgo declarado**: el generador tiene la forma que ajusta el estadístico
  (proposal, punto 1). Que gane el estadístico es lo esperable; que gane una
  red solo demuestra que el pipeline funciona.

### 2.3 Común a ambas fuentes

- **Covariables**: día de la semana y mes calendario de cada día, de entrada y
  del horizonte (conocidas de antemano). Ninguna otra.
- **`historico`** tiene como mucho 36 meses porque la lógica de la API lo
  limita así (`MAX_MESES`); las redes, en cambio, ven toda la historia diaria
  `<=` origen. Es una asimetría deliberada: el `estadistico` medido es el que
  sirve la API, no uno mejorado para el backtest.
- Si `historico` tiene menos de 36 meses, el script termina con código 1
  (§7 D9) y no escribe nada.

## 3. Backtest y métricas

### 3.1 Orígenes

Origen rodante con ventana de entrenamiento creciente. Orígenes `o` =
`U−12 … U−6` (7; hoy 2025-11 … 2026-05). Para cada `o`, cada modelo se
entrena con datos hasta el último día de `o` (con la configuración elegida en
§4.2 para las redes) y predice los meses `o+1 … o+6`: 42 pares por modelo.
Para el `estadistico`, «entrenar hasta `o`» es ejecutar la lógica de la API con
las filas `<= o` y el reloj en el primer instante de `o+1`.

### 3.2 Sin fuga temporal

Para cada origen `o`, ningún dato posterior al último día de `o` entra en el
entrenamiento, la parada temprana, la normalización ni las entradas del
modelo. El escalado se ajusta solo con días `<= o`. La búsqueda de §4.2 no ve
ningún día posterior al último día de `U−12`. Criterio falsable: la
perturbación de la spec (multiplicar por 10 los datos posteriores al corte)
no cambia ninguna predicción, ningún `mae_interno` ni el intento elegido.

### 3.3 Métricas de error

Sobre los 42 pares (origen, mes), comparando el monto mensual previsto con
`monto_modelo` real:

- **MAE** = media de `|real − previsto|`, en CLP, redondeada al peso. **Rige.**
- **RMSE** = raíz de la media de `(real − previsto)²`, redondeada al peso.
  Informativa: penaliza los errores grandes; no decide.
- **MAPE** = media de `|real − previsto| / real × 100` **sobre los pares con
  `real > 0`**, 2 decimales; `null` si ninguno cumple. Se excluyen los ceros y
  no se usa sMAPE porque no se explica en una frase a la administradora y es
  asimétrico. Informativa, no decide.

### 3.4 Métrica de dirección (complementaria, no decide)

Pregunta: «¿el mes siguiente sube respecto del anterior?». Para cada par
(`o`, `h`) con `h` = 1…6, con `anterior_real = real(o+h−1)` y
`anterior_prev = real(o)` si `h = 1`, o `previsto(o+h−1)` si `h > 1`:

- `real_sube = real(o+h) > anterior_real`
- `prev_sube = previsto(o+h) > anterior_prev`

Clase positiva: `sube`. Un empate cuenta como «no sube». Sobre los 42 pares:
`precision = VP / (VP + FP)`, `null` si el modelo nunca predijo `sube`;
`recall = VP / (VP + FN)`, `null` si nunca subió de verdad; `f1 = 2·P·R /
(P + R)`, `null` si P o R son `null`, `0` si ambos son 0. 2 decimales.

Con 42 pares, una diferencia de F1 de un par equivale a ~0,02-0,05: se
reporta, no se usa para elegir.

### 3.5 Ganador

Entre los modelos con `estado = ok` y `mae` no nulo, sea `menor` el MAE
mínimo. Gana **el primero**, en el orden de simplicidad `naive_estacional,
estadistico, lstm, tcn`, cuyo MAE cumpla `mae = menor` o `mae − menor < 0,01 ×
menor`. Consecuencias que el texto anterior dejaba ambiguas:

- Se compara cada modelo con el **mínimo**, no con «el siguiente»: con
  `naive_estacional` 1.009.000, `estadistico` 1.005.000 y `lstm` 1.000.000
  gana `naive_estacional`.
- La desigualdad es **estricta**: un modelo a exactamente el 1 % del mínimo no
  entra en el desempate y gana el de MAE mínimo. Una red tiene que mejorar al
  más simple en al menos el 1 % del MAE de la red para ganar.
- Con `menor = 0` solo empatan los de MAE 0, y gana el más simple de ellos.

Mismo cálculo en `services/api/app/services/comparacion_modelos.py`
(`_ganador`) y en `services/ml/ventas_ml/backtest.py` (`ganador`).
Sin ningún modelo con MAE: `modelo_ganador = 'estadistico'`, `criterio =
'sin_comparacion'`. Regla fijada el 2026-12-06, antes de cualquier corrida.
La aplica la API (1.3) y, con los mismos números, el documento de la tabla
conjunta (§8).

### 3.6 Pronóstico final y rango

Tras el backtest, cada modelo se reentrena con todo hasta `U` (las redes con
su configuración elegida) y predice `U+1 … U+6`. Rango del 80 % para
`naive_estacional`, `lstm` y `tcn`: con `σ_h` = desviación estándar
poblacional de `real / previsto − 1` en el mes `h` de los 7 orígenes,
`monto_min = max(0, monto·(1 − 1,2816·σ_h))`, `monto_max =
monto·(1 + 1,2816·σ_h)`. El estadístico conserva su rango actual.

## 4. Modelos

| `id` | Tipo | Qué es |
|---|---|---|
| `naive_estacional` | línea base | `previsto(o+h) = real(o+h−12)` |
| `estadistico` | línea base | el modelo actual de la API, el **mismo código** (§7, D4) |
| `lstm` | neuronal | red recurrente LSTM sobre una ventana de días pasados + covariables |
| `tcn` | neuronal | CNN 1D causal con dilataciones sobre una ventana de 91 días + covariables |

Descartados: **GRU** (misma familia que LSTM); **Transformer/TFT/Informer**
(necesitan mucha más historia que 1.826 días); **N-BEATS** (válido, pero una
tercera red multiplica búsqueda y entrenamientos sin que nadie la pidiera);
**Prophet/ARIMA** (no neuronales y nadie los pidió); **CNN de imágenes**
(decisión 1 del usuario).

### 4.1 Entrenamiento común de las redes

- **Horizonte directo, no recursivo**: una pasada produce un valor por día de
  los 6 meses siguientes (hasta 184) y se suman por mes. Ninguna predicción se
  usa como entrada de otra.
- Mismos datos, covariables y orígenes para ambas redes. CPU; no se exige GPU.
- Fijos (no se buscan): Adam, lote 32, pérdida MSE sobre la serie escalada,
  máximo 200 épocas, parada temprana con paciencia 10 sobre el último 10 % de
  las muestras de entrenamiento en orden temporal (todas con objetivo `<= o`),
  restaurando la mejor época.
- Si con la historia disponible una configuración no tiene muestras de
  entrenamiento en algún origen, o produce valores no finitos, ese
  entrenamiento falla de forma controlada (intento `fallido` en la búsqueda;
  `null` en `modelos` en el backtest).

### 4.2 Búsqueda de hiperparámetros

- **Muestreo aleatorio de Optuna** con semilla 20261206, **20 intentos por
  red** (revisable). Cada intento se evalúa con la misma mecánica que el
  backtest, desplazada 12 meses atrás: orígenes internos `U−24 … U−18` (hoy
  2024-11 … 2025-05), horizonte 6 meses, 42 pares, `mae_interno` = MAE de
  §3.3 sobre esos pares. Ningún dato posterior al último día de `U−12` (hoy
  2025-11-30) entra en la búsqueda.
- **Espacios** (fijados el 2026-12-06, antes de cualquier corrida):

| Red | Parámetro | Valores |
|---|---|---|
| LSTM | `capas` | {1, 2} |
| LSTM | `neuronas` | {16, 32, 64} |
| LSTM | `dropout` | uniforme [0,0; 0,3] |
| LSTM | `lr` | log-uniforme [1e-4; 1e-2] |
| LSTM | `ventana_dias` | {28, 56, 91} |
| TCN | `kernel` | {2, 3, 5} |
| TCN | `dilataciones` | {[1, 2, 4, 8], [1, 2, 4, 8, 16]} |
| TCN | `canales` | {16, 32, 64} |
| TCN | `dropout` | uniforme [0,0; 0,3] |
| TCN | `lr` | log-uniforme [1e-4; 1e-2] |

  La TCN usa ventana fija de 91 días (el máximo de la LSTM) para que ambas
  redes vean el mismo pasado como máximo; si su campo receptivo es mayor, el
  exceso es relleno causal.
- **Elección**: por red, el intento `ok` de menor `mae_interno`; empate → el de
  menor `n`. Solo ese pasa al backtest de §3.1. No se miran las métricas del
  backtest para elegir ni se reabre la búsqueda tras verlas.
- **Registro**: todos los intentos, `ok` o `fallido`, quedan en
  `resultados.busqueda` (1.2).
- Con 36 meses de historia (fuente `supabase` hoy), el primer origen interno
  entrena con 12 meses: la búsqueda es débil y se declara así en el runbook.
  Con la sintética entrena con 36.

## 5. Lectura y degradación en la API

La API lee la última fila de `entrenamientos_ventas` con el JWT del personal,
**después** de las dos lecturas actuales y dentro del mismo plazo total de
10 s. Nada de esta lectura produce 4xx/5xx: cualquier fallo degrada. La API no
importa `torch` ni `optuna` ni código de `services/ml/`.

| Caso | `naive_estacional`, `lstm`, `tcn` | `estadistico` |
|---|---|---|
| fila válida, huella igual | `ok` con valores guardados, salvo el modelo con `valores_invalidos` | `ok`, MAE/MAPE guardados, pronóstico en vivo |
| tabla vacía | `no_disponible` / `sin_resultados` | `ok`, métricas `null`, pronóstico en vivo |
| red, HTTP de error, sin plazo restante | `no_disponible` / `lectura_fallida` | ídem |
| huella distinta | `degradado` / `obsoleto` | ídem |
| fila sin el shape de 1.2 en `modelos` | `degradado` / `artefacto_invalido` | ídem |
| estadístico sin pronóstico (`historia_insuficiente`) | según la fila | `no_disponible` / `historia_insuficiente` |

**Obsolescencia por huella, no por días** (decisión 6 del usuario). Un
resultado de 2 días ya es incorrecto si el mes cambió y uno de 20 días sigue
siendo exacto si la serie no cambió. La huella cubre los dos casos: el día 1
de cada mes la serie se corre y el resultado caduca; también caduca si se
corrige una venta de un mes cerrado. Un resultado con `corte = 2026-11` deja
de valer el 2027-01-01 a las 00:00 de Chile, como muy tarde.

**Botón «Actualizar»**: sigue haciendo exactamente una petición al endpoint,
que vuelve a leer la tabla. **No entrena**. Reentrenar es ejecutar el script
según el runbook; la pantalla muestra `entrenado_en`.

## 6. Reproducibilidad, salida y credenciales

### 6.1 Reproducibilidad

- Semilla única `20261206` para `random`, `numpy`, `torch`, el muestreo de
  Optuna y el generador sintético; algoritmos deterministas de `torch`; CPU.
- Entorno virtual propio de `services/ml/` con versiones fijadas (`torch` CPU,
  `optuna`, `numpy`, `pandas`, más lo que exija importar la lógica de la API,
  §7 D4), separado de `services/api/requirements.txt` (precedente:
  `services/vision/` separa entrenamiento de inferencia).
- Dos corridas en la misma máquina, mismas versiones, misma fuente y misma
  semilla dan el mismo `elegido` por red y MAE, RMSE, MAPE, `mae_interno` y
  cada `monto` previsto con diferencia relativa ≤ 0,1 %. Entre máquinas
  distintas no se garantiza; `version` lo deja registrado.

### 6.2 Salida y credenciales

- **Escritura a Supabase** solo con `--fuente supabase` y la service role en
  una variable de entorno. Nunca en el repo, en argumentos de línea de
  comandos ni en logs.
- **Sin service role** (o con `--fuente sintetica`): el script escribe el
  artefacto como JSON en `services/ml/salidas/`, que git ignora, informa la
  ruta y termina con código 0. No falla por falta de credenciales de escritura.
- Si la inserción en Supabase falla, escribe el JSON local, informa el error y
  termina con código 4: el resultado no se pierde y el fallo no pasa
  desapercibido.
- Si la inserción tiene éxito, **no** escribe JSON local (§7 D13).
- Códigos de salida completos en §7 D9.

### 6.3 Runbook

Un documento corto en el módulo dice quién ejecuta el script cada mes (tras el
cierre de mes, para que la huella vuelva a coincidir), con qué variables de
entorno (solo nombres), cuánto tarda la corrida medida en una máquina de
referencia, cómo comprobar que la fila llegó, y el aviso de la búsqueda débil
con 36 meses. La automatización queda fuera de alcance.

## 7. Decisiones (2026-12-06)

Del usuario, confirmadas: Q1 offline; Q2 diaria con calendario; Q4 LSTM + TCN
con las dos líneas base; Q5 módulo propio, propuesta `services/ml/` con dueño
nv-fastapi, **confirmada por nv-tech-lead el 2026-12-06** (tarea 1.1); Q3 se
resuelve como **monolito modular**: `services/ml/` solo se comunica en
ejecución con el resto por `entrenamientos_ventas`; el endpoint sigue en la
API actual y el front lo llama como hoy.

Valores por defecto fijados por el orquestador y por nv-pm el 2026-12-06,
**revisables**:

- **D1. Dos fuentes** (`supabase`, `sintetica`), §2. Sin valor por defecto
  para `--fuente`, para que nadie entrene con sintético creyendo que es real.
- **D2. `fuente` no es columna de la tabla.** El orquestador pidió que la
  tabla registre la fuente; como `sintetica` no toca Supabase, toda fila
  tendría `'supabase'`. `fuente` vive en el JSON local y en el documento de §8.
  Si algún día `sintetica` escribe en la base, se añade la columna entonces.
- **D3. Escritura** con service role por variable de entorno; sin ella, JSON
  local (§6.2).
- **D4. Reutilizar la lógica de la API importándola**, no copiándola: el
  `estadistico` y `historico[].monto_modelo` salen de la función pública de
  cálculo del reporte de `services/api/app/`. Es una dependencia de código en
  tiempo de entrenamiento, no comunicación en ejecución, así que no rompe el
  monolito modular de Q3. Esa función vive en
  `services/api/app/services/reportes_ventas.py`, que llega con 0.1 y aún no
  está en `develop`: la rama de `services/ml/` se apila sobre
  `feature/reportes-ventas` y se rebasea cuando 0.1 entre. Alternativa descartada: copiar el modelo en
  `services/ml/` con un test de paridad (dos copias que divergen al primer
  ajuste del estadístico). La huella, en cambio, se implementa en cada lado
  (es una fórmula de una línea fijada con un vector de prueba, §1.4) para no
  depender de código que llega con la tarea 4.1.
- **D5. Corrida mensual manual** documentada en el runbook (§6.3).
- **D6. 20 intentos por red y los espacios de §4.2.**
- **D7. Generador sintético sin tendencia**, §2.2.

Fijadas al implementar 3.8 (2026-12-07):

- **D8. Lee con la sesión del personal, escribe con la service role.** La
  lectura usa `SUPABASE_ANON_KEY` + `SUPABASE_ACCESS_TOKEN` (JWT de una
  cuenta del personal, vida ~60 min); la inserción usa la service role.
  Motivo: `ventas_diarias` y `ventas_mensuales` llaman a `es_staff()`, que
  mira `app_metadata` del JWT; el JWT de la service role no lo trae y la
  lectura falla con `42501`. Descartado: leer con la service role (exigiría
  tocar `es_staff()` o las funciones para dejar pasar a `service_role`,
  ampliando quién lee ventas para ahorrar una variable de entorno).
  Consecuencia: el token caduca; la lectura va al principio de la corrida,
  así que basta con que sea válido al arrancar.
- **D9. Códigos de salida.** `0` bien (fila insertada, o JSON local cuando
  no hay service role o la fuente es `sintetica`); `1` historia insuficiente
  (§2.3); `2` error de uso o faltan variables de entorno; `3` falla la
  lectura o el cuadre diario-mensual (D10), sin entrenar; `4` falla el
  INSERT (queda el JSON local, §6.2). Motivo: el runbook y quien lo ejecute
  distinguen «no se entrenó» (1–3, repetir es barato) de «se entrenó y no
  llegó» (4, no repetir ~1 h 45 min: subir el JSON).
- **D10. Cuadre diario-mensual antes de entrenar.** Si las dos funciones
  dejan de coincidir (por ejemplo, alguien cambia la definición de venta en
  una y no en la otra, §1.1), las redes entrenarían con una serie y se
  medirían contra otra. Comprobarlo cuesta dos lecturas ya hechas; no
  comprobarlo cuesta una corrida larga con métricas sin sentido.
- **D11. Con `--fuente supabase` el documento de la tabla conjunta se
  escribe en `services/ml/salidas/`** (ignorada por git), no en `docs/`.
  Motivo: contendría cifras de ventas reales del salón y no deben quedar
  versionadas. El documento versionado en `docs/` (§8) solo se genera desde
  la fuente `sintetica`.
- **D12. Un `RuntimeError` de `torch` es un fallo controlado**
  (`EntrenamientoFallido`: intento `fallido` o modelo en `null`, §4.1). Un
  error de programación (`TypeError`, `KeyError`, etc.) **sigue subiendo a
  propósito** y aborta la corrida: convertirlo en `null` escondería un bug
  como si fuera una red que no converge.
- **D13. INSERT con éxito no escribe JSON local.** La fila es la fuente de
  verdad; un JSON duplicado en la máquina de quien entrena sería otra copia
  de cifras reales sin uso.

## 8. Tabla conjunta con el CNN de salud

Un documento markdown generado a partir de un artefacto de corrida, con dos
bloques separados. Solo se versiona el generado con `--fuente sintetica`; con
`--fuente supabase` se escribe en `services/ml/salidas/` (§7 D11). Estado al
2026-12-07: la copia versionada es de una corrida sintética anterior con
`version` `6fd1355+cambios` (no reproducible) y debe regenerarse con el árbol
limpio (~1 h 46 min).

- **Ventas (regresión de series)**: los 4 modelos con MAE, RMSE, MAPE y
  precisión/recall/F1 de dirección; ganador según §3.5; `fuente`, `corte`,
  `semilla`, `version`, número de días y el aviso de §2.2 si la fuente es
  sintética.
- **Salud (clasificación de imágenes)**: las métricas ya documentadas en
  `services/vision/docs/` (`modelo-forma.md`, `parrilla-cabezal.md` /
  `.json`, `experimentos-cabeza.md` / `.json`), cada cifra con el archivo y la
  sección de donde sale y los avisos que la fuente le adjunta («no es un
  diagnóstico médico», datos web). No se vuelven a medir. No se citan como
  métrica las columnas de test que `experimentos-cabeza.md` declara no
  oficiales.

El documento dice explícitamente que las dos tareas no son comparables
(métricas, datos y tipo de salida distintos) y no contiene ninguna frase ni
columna que declare a una mejor que la otra.

## 9. Riesgos

- **El estadístico probablemente gana**, sobre todo con la fuente sintética
  (proposal, punto 1). No se ajusta nada para cambiarlo.
- **Una sola semilla**: con 42 pares, otra semilla podría invertir un margen
  pequeño. El desempate del 1 % lo reduce, no lo elimina.
- **Búsqueda débil con 36 meses** (fuente `supabase`): el primer origen
  interno entrena con 12 meses (§4.2).
- **Duración**: 20 intentos × 7 orígenes × 2 redes, más el backtest, en CPU.
  Medida el 2026-12-10 con `--fuente supabase`: 6653 s (~1 h 51 min), §10.
- **Caducidad mensual**: desde el 2027-01-01 las redes salen `obsoleto` hasta
  que alguien ejecute el script. Es la degradación prevista, no un fallo.
- **Dependencia de código ml → API** (D4): un cambio en la función de cálculo
  del reporte cambia el `estadistico` del backtest. Es el comportamiento
  buscado, pero obliga a reentrenar tras ese cambio.
- **Dos credenciales en la máquina de quien entrena** (sesión del personal
  para leer, service role para escribir). Nunca en el repo ni en logs.
- **Despliegue**: la API cambia y su despliegue exige consentimiento
  explícito sobre `feature/deploy-api-render`. Comprobado el 2026-12-07: esa
  rama, la que Render despliega (último commit `c3896f0`, del 2026-12-05), no
  contiene `GET /reportes/ventas` en absoluto (ni el endpoint de
  `reportes-ventas-prediccion` ni `comparacion`). La tarea 7.1 lleva ambos
  cambios a la vez y solo se ejecuta con consentimiento del usuario que nombre
  esa rama.

## 10. Primera corrida real (2026-12-10)

Anotada el 2026-12-11 (tarea 9.2) desde el artefacto local de la corrida,
que no se versiona (§7 D11).

| Campo | Valor |
|---|---|
| `entrenado_en` | 2026-12-10T21:34:12-03:00 |
| `fuente` | `supabase` (serie mezclada real/sintética, §2.1; mayormente sintética) |
| `semilla` | 20261206 |
| `version` | `python 3.14.4; torch 2.15.0; optuna 5.1.0; ebb9ccd` |
| `corte` | 2026-11 |
| `serie_huella` | `aaf54e7f…946b` |
| Duración | 6653 s (~1 h 51 min) |

**Resultados del backtest** (42 pares; ordenados por MAE, CLP):

| Modelo | MAE | RMSE | MAPE | Dirección P / R / F1 |
|---|---|---|---|---|
| `estadistico` | **851.188** | 1.773.641 | 39,27 % | 0,84 / 1,00 / 0,91 |
| `tcn` | 1.208.005 | 1.899.235 | 44,97 % | 0,70 / 1,00 / 0,82 |
| `lstm` | 1.338.650 | 1.811.538 | 44,41 % | 0,70 / 1,00 / 0,82 |
| `naive_estacional` | 1.389.178 | 1.766.044 | 43,52 % | 0,84 / 1,00 / 0,91 |

**Ganador (§3.5): `estadistico`**, sin desempate: la siguiente (TCN) queda
un 42 % por encima de su MAE. Por MAPE el orden cambia: `estadistico`
39,27 %, `naive_estacional` 43,52 %, `lstm` 44,41 %, `tcn` 44,97 %.

**Configuración elegida de cada red** (búsqueda de §4.2, ventana de orígenes
2024-11 a 2025-05, último día 2025-11-30; 20 de 20 intentos `ok` en cada
red):

- **LSTM**: intento 0, `mae_interno` 838.899. `capas` 2, `neuronas` 32,
  `dropout` 0,205, `lr` 3,15e-4, `ventana_dias` 91.
- **TCN**: intento 1, `mae_interno` 769.430. `kernel` 5, `dilataciones`
  [1, 2, 4, 8, 16], `canales` 16, `dropout` 0,292, `lr` 3,73e-4.

**Inserción.** La fila llegó a `entrenamientos_ventas` con un reintento
manual: el primer INSERT del script falló con 401 porque la clave
`service_role` configurada era incorrecta (código de salida 4, §7 D9, con el
JSON local guardado). Ese mismo JSON se insertó después a mano, una sola
vez: hay **una** fila para esta corrida y sus cifras son las del artefacto,
sin reentrenar.

**Lectura honesta.**

- Con una serie mayormente sintética gana el `estadistico`, como anticipaba
  §9. El componente sintético (migración 0027) se genera como tendencia ×
  estacionalidad mensual × día de semana, que es exactamente la forma que
  ajusta el estadístico. El resultado demuestra que el pipeline completo
  funciona contra el Supabase real; **no** es evidencia de que una red sea
  peor que el estadístico con ventas reales del salón.
- Entre las redes, la TCN supera a la LSTM y al `naive_estacional` en MAE
  (la métrica que decide, §3.5), aunque es la peor de las cuatro en MAPE;
  la LSTM supera por poco al `naive_estacional` en MAE y queda por detrás en
  MAPE y RMSE.
- Una sola semilla (§9): con 42 pares, los márgenes entre TCN, LSTM y
  `naive_estacional` (entre el 4 % y el 15 % del MAE) podrían cambiar con
  otra semilla. El margen del `estadistico` (42 % sobre la TCN) es menos
  probable que cambie.
- La métrica de dirección no discrimina aquí: recall 1,00 en los cuatro.
