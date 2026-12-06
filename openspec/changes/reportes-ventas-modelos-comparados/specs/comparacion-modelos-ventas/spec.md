# Spec Delta

## Purpose
Que el personal vea en «Reportes» cuánto se equivoca cada modelo de
pronóstico de ventas (dos líneas base y dos redes neuronales) medido con el
mismo backtest, cuál gana y por qué, con el aviso de que sobre datos
sintéticos es una demostración técnica, y que un fallo del lado neuronal
nunca deje sin reporte.

## ADDED Requirements

### Requirement: Ventas diarias solo para el personal
La base SHALL ofrecer `ventas_diarias(p_desde, p_hasta)` con la salida de
`design.md` 1.1, con la misma definición de venta real que `ventas_mensuales`,
y MUST rechazar con `42501` toda sesión sin `es_staff()` antes de leer datos y
con `22023` / `rango_invalido` un rango nulo o invertido.

#### Scenario: Cuadra con las ventas mensuales
- **WHEN** se suman por mes y origen las filas de `ventas_diarias('2023-12-01', '2026-11-30')`
- **THEN** cada suma difiere de la suma de `monto` de `ventas_mensuales` para ese mes y origen en a lo sumo 1 peso por fila mensual

#### Scenario: Clienta con pedidos propios
- **WHEN** una clienta con un pedido pagado en 2026-11 llama con `('2026-11-01', '2026-11-30')`
- **THEN** recibe `42501` y ningún dato

#### Scenario: Día según la hora de Chile
- **WHEN** un pedido pagado tiene `creado_en = '2026-12-01 02:00:00+00'`
- **THEN** cuenta en el día `2026-11-30`

### Requirement: Resultados de entrenamiento de solo lectura
`entrenamientos_ventas` SHALL tener las columnas de `design.md` 1.2, ser
legible solo por sesiones con `es_staff()` y MUST NOT ser escribible por
`anon` ni `authenticated`.

#### Scenario: Personal intenta escribir
- **WHEN** una sesión con `es_staff()` hace `insert`, `update` o `delete` en la tabla
- **THEN** la operación falla y la tabla no cambia

#### Scenario: Profesional sin es_staff lee
- **WHEN** una profesional sin `es_staff` hace `select`
- **THEN** recibe 0 filas aunque la tabla tenga corridas

### Requirement: Huella de la serie
El script y la API SHALL calcular `serie_huella` exactamente según `design.md`
1.4 sobre `historico`.

#### Scenario: Misma serie, misma huella
- **WHEN** el script y la API calculan la huella con los mismos datos de `ventas_mensuales` y el reloj fijado en 2026-12-06 de Chile
- **THEN** ambas son iguales, de 64 caracteres hexadecimales en minúscula

#### Scenario: Un peso de diferencia
- **WHEN** el `monto_modelo` de un solo mes difiere en 1 peso
- **THEN** la huella es distinta

### Requirement: Backtest de origen rodante sin fuga
El script SHALL evaluar los 4 modelos en los orígenes `U−12 … U−6` con
horizonte de 6 meses (42 pares) contra `historico[].monto_modelo`, y MUST NOT
usar en entrenamiento, validación, normalización ni entradas ningún dato
posterior al último día del origen.

#### Scenario: Perturbación posterior al corte
- **WHEN** con la misma semilla se multiplican por 10 todas las ventas diarias posteriores a 2025-11-30 y se repite la predicción desde el origen 2025-11
- **THEN** las predicciones de los 4 modelos para 2025-12 … 2026-05 son idénticas a las de la serie sin perturbar (con ≤ 0,1 % de diferencia relativa en las redes)

#### Scenario: Escalado solo con el pasado
- **WHEN** se inspeccionan los parámetros de normalización usados en el origen 2025-11
- **THEN** son los calculados solo con los días hasta 2025-11-30

#### Scenario: Ventana con U = 2026-11
- **WHEN** se ejecuta con `historico` de 2023-12 a 2026-11
- **THEN** los orígenes son 2025-11 … 2026-05 y hay 42 pares evaluados por modelo

#### Scenario: Historia corta
- **WHEN** `historico` tiene 30 meses
- **THEN** el script termina con error y no escribe fila

#### Scenario: Naive estacional
- **WHEN** desde el origen 2025-11 se predice 2026-02
- **THEN** `naive_estacional` predice el `monto_modelo` de 2025-02

### Requirement: Métricas y ganador
MAE SHALL regir la selección y MAPE SHALL excluir los pares con real 0, según
`design.md` §3.3. El ganador SHALL ser el de menor MAE entre los modelos `ok`,
con el desempate del 1 % a favor del más simple (§3.4).

#### Scenario: MAE y MAPE
- **WHEN** los reales son 100, 0 y 200 y las predicciones 110, 10 y 180
- **THEN** `mae = 13` y `mape = 10.00` (solo pares 1 y 3)

#### Scenario: Todos los reales en 0
- **WHEN** los 42 reales valen 0
- **THEN** `mape` es `null` y `mae` se calcula igual

#### Scenario: Red mejor por poco
- **WHEN** `estadistico` tiene MAE 1.000.000 y `lstm` 995.000
- **THEN** gana `estadistico` (diferencia < 1 %) y `criterio = 'menor_mae'`

#### Scenario: Red claramente mejor
- **WHEN** `estadistico` tiene MAE 1.000.000 y `tcn` 900.000, y no hay otro menor
- **THEN** gana `tcn`

### Requirement: Modelos neuronales
`lstm` y `tcn` SHALL entrenarse con la serie diaria mezclada y las
covariables de `design.md` §2, predecir los 6 meses en una sola pasada
(directo) y agregarse a mensual. Ninguna predicción MUST usarse como entrada
de otra.

#### Scenario: Horizonte directo
- **WHEN** se predice desde un origen
- **THEN** el modelo se invoca una vez y devuelve un valor por cada día de los 6 meses siguientes

#### Scenario: Entrenamiento fallido
- **WHEN** una red produce valores no finitos al entrenar
- **THEN** la fila se escribe igual, con `mae`, `mape` en `null` y `pronostico` vacío para esa red, y los demás modelos completos

### Requirement: Reproducibilidad
El script SHALL usar la semilla 20261206 en `random`, `numpy` y `torch`, con
algoritmos deterministas en CPU y versiones fijadas, y SHALL registrar
`semilla` y `version` en la fila.

#### Scenario: Dos corridas iguales
- **WHEN** se ejecuta dos veces en la misma máquina, mismas versiones y mismos datos
- **THEN** MAE, MAPE y cada `monto` previsto difieren en ≤ 0,1 % relativo

#### Scenario: Versión registrada
- **WHEN** se lee la fila escrita
- **THEN** `version` contiene la versión de Python, `torch.__version__` de la corrida y el commit corto del código

### Requirement: Comparación en el endpoint
`GET /reportes/ventas` SHALL añadir `comparacion` con el shape de `design.md`
1.3 y MUST NOT cambiar el nombre, tipo ni valor de ningún campo existente. La
API MUST NOT importar `torch` ni añadir dependencias a la imagen.

#### Scenario: Campos actuales intactos
- **WHEN** se pide el reporte con y sin filas en `entrenamientos_ventas`
- **THEN** todos los campos distintos de `comparacion` son idénticos entre ambas respuestas y a los de antes del cambio

#### Scenario: Fila vigente
- **WHEN** la última fila tiene la huella actual y los 4 modelos válidos
- **THEN** `modelos` tiene 4 elementos en el orden `naive_estacional, estadistico, lstm, tcn`, todos `ok`, y el `pronostico` de `estadistico` es igual al `pronostico` de primer nivel

#### Scenario: Ventana informada
- **WHEN** la fila vigente tiene `corte = '2026-11'`
- **THEN** `ventana_backtest` es `{primer_origen: '2025-11', ultimo_origen: '2026-05', horizonte_meses: 6, puntos: 42}`

### Requirement: Degradación sin errores
Ningún problema con `entrenamientos_ventas` SHALL producir una respuesta 4xx o
5xx; la API SHALL degradar según `design.md` §5 y `modelo_ganador` SHALL caer
en `estadistico` cuando ningún modelo tenga MAE.

#### Scenario: Tabla vacía
- **WHEN** la tabla no tiene filas
- **THEN** responde 200, `lstm`, `tcn` y `naive_estacional` en `no_disponible` / `sin_resultados`, `estadistico` en `ok` con métricas `null`, ganador `estadistico` y `criterio = 'sin_comparacion'`

#### Scenario: Resultado de otro mes
- **WHEN** la última fila tiene `corte = '2026-11'` y se pide el reporte el 2027-01-01 a las 00:00 de Chile
- **THEN** los modelos guardados salen `degradado` / `obsoleto` y el ganador es `estadistico`

#### Scenario: Mismo mes, a las 23:59
- **WHEN** esa misma fila se lee el 2026-12-31 a las 23:59 de Chile sin cambios en ventas de meses cerrados
- **THEN** los modelos salen `ok`

#### Scenario: Una red con NaN
- **WHEN** el `mae` de `tcn` en la fila es `"NaN"` o su `pronostico` tiene `monto_min > monto`
- **THEN** solo `tcn` sale `degradado` / `valores_invalidos` y el ganador se elige entre los otros tres

#### Scenario: Fila corrupta
- **WHEN** `resultados` no tiene la clave `modelos` o le falta un `id`
- **THEN** los tres modelos guardados salen `degradado` / `artefacto_invalido` y la respuesta es 200

#### Scenario: Lectura lenta
- **WHEN** las dos lecturas actuales responden y la de la tabla no responde
- **THEN** la respuesta llega en menos de 12 s con 200 y los modelos guardados en `no_disponible` / `lectura_fallida`

### Requirement: Comparación en el panel
La sección «Reportes» SHALL mostrar una tabla con los 4 modelos (estado, MAE,
MAPE), la insignia del ganador, los pronósticos `ok` superpuestos en el
gráfico existente, `entrenado_en`, una explicación en lenguaje llano del
backtest y, mientras `fiabilidad.motivos` incluya `usa_datos_sinteticos`, un
aviso de que ganar sobre datos sintéticos demuestra el método y no el
rendimiento con ventas reales.

#### Scenario: Aviso de demostración
- **WHEN** `motivos` incluye `usa_datos_sinteticos`
- **THEN** la comparación muestra el aviso, visible sin desplegar nada, con el texto que dice que el modelo pudo aprender la fórmula que generó los datos

#### Scenario: Ganador marcado
- **WHEN** `modelo_ganador = 'tcn'`
- **THEN** solo la fila de TCN lleva la insignia de ganador

#### Scenario: Modelo no disponible
- **WHEN** `lstm` está `degradado` / `obsoleto`
- **THEN** su fila muestra el motivo en lenguaje llano, sin métricas, y su línea no aparece en el gráfico

#### Scenario: Sin comparación
- **WHEN** `criterio = 'sin_comparacion'`
- **THEN** la sección dice que no hay comparación vigente y muestra el pronóstico estadístico, sin insignia de ganador

#### Scenario: Comparación malformada
- **WHEN** la respuesta trae el resto del reporte válido pero `comparacion` no cumple el contrato
- **THEN** el resto del reporte se muestra y solo el bloque de comparación muestra error

#### Scenario: Actualizar no reentrena
- **WHEN** el personal pulsa «Actualizar»
- **THEN** se hace exactamente una petición a `GET /reportes/ventas` y ninguna a otro endpoint
