# comparacion-modelos-ventas Specification

## Purpose
Que el personal vea en «Reportes» cuánto se equivoca cada modelo de
pronóstico de ventas (dos líneas base y dos redes neuronales) medido con el
mismo backtest, cuál gana y por qué, con el aviso de que sobre datos
sintéticos es una demostración técnica; que el equipo pueda reproducir esa
medición sin credenciales y presentarla junto al CNN de salud sin compararlos;
y que un fallo del lado neuronal nunca deje sin reporte.

## Requirements

### Requirement: Entorno aislado de la API
El entrenamiento SHALL vivir en un módulo propio con su entorno virtual y sus
dependencias fijadas, y MUST NOT añadir dependencias a la API ni ser copiado a
su imagen.

#### Scenario: Instalación limpia
- **WHEN** se crea un entorno virtual nuevo y se instalan las dependencias del módulo
- **THEN** `import torch, optuna, numpy, pandas` funciona y `pytest` del módulo se ejecuta

#### Scenario: La API no cambia de dependencias
- **WHEN** se compara la rama del cambio con la base en `services/api/requirements.txt`, `Dockerfile` y `arranque.sh`
- **THEN** el diff de esos tres archivos está vacío y ningún archivo de `services/api/app/` importa `torch`, `optuna` ni el módulo de entrenamiento

#### Scenario: Salidas fuera de git
- **WHEN** una corrida escribe un JSON en `services/ml/salidas/`
- **THEN** `git status` no lo lista como archivo nuevo

### Requirement: Fuente sintética reproducible
Con `--fuente sintetica`, el script SHALL generar 1.826 días del 2021-12-01 al
2026-11-30 con semilla 20261206, estacionalidad semanal y anual, ruido y sin
tendencia, y MUST NOT leer ni escribir Supabase.

#### Scenario: Forma de la serie
- **WHEN** se genera la serie
- **THEN** tiene 1.826 días consecutivos, montos enteros `>= 0`, media diaria entre 100.000 y 200.000, el día de semana de mayor media supera en ≥ 30 % al de menor, el mes calendario de mayor media supera en ≥ 20 % al de menor, y dentro de cada (año, mes, día de semana) no todos los montos son iguales

#### Scenario: Misma semilla, misma serie
- **WHEN** se genera dos veces
- **THEN** las dos series son idénticas día a día y la `serie_huella` es la misma

#### Scenario: Sin red
- **WHEN** se ejecuta `--fuente sintetica` sin acceso a la red y sin variables de entorno de Supabase
- **THEN** la corrida termina con código 0

### Requirement: Ejecución sin credenciales
El script SHALL exigir `--fuente` y, cuando no pueda escribir en Supabase,
SHALL escribir el artefacto de `design.md` 1.2 como JSON local en lugar de
fallar.

#### Scenario: Corrida sintética completa
- **WHEN** se ejecuta `--fuente sintetica` sin variables de entorno
- **THEN** termina con código 0, informa la ruta de un JSON nuevo en `services/ml/salidas/` con `fuente = 'sintetica'`, `corte = '2026-11'`, los 4 modelos en orden y 20 intentos por red en `busqueda`

#### Scenario: Sin fuente
- **WHEN** se ejecuta sin `--fuente` o con un valor distinto de `supabase` y `sintetica`
- **THEN** termina con error de uso y código 2, sin entrenar ni escribir nada

#### Scenario: Ningún secreto en la salida
- **WHEN** se ejecuta con la service role y la sesión en variables de entorno
- **THEN** ni la salida de consola ni el JSON contienen sus valores

### Requirement: Fuente Supabase
Con `--fuente supabase`, el script SHALL leer `ventas_diarias` y
`ventas_mensuales` con la sesión del personal (`SUPABASE_ANON_KEY` +
`SUPABASE_ACCESS_TOKEN`), comprobar el cuadre diario-mensual antes de
entrenar, aplicar la mezcla diaria de `design.md` §2.1 e insertar la fila con
la service role si está disponible, y SHALL terminar con los códigos de
salida de `design.md` §7 D9. La lectura MUST NOT hacerse con la service role:
`es_staff()` mira `app_metadata` del JWT y la service role no lo trae
(`42501`, `design.md` §7 D8).

#### Scenario: Sin sesión del personal
- **WHEN** falta `SUPABASE_ANON_KEY` o `SUPABASE_ACCESS_TOKEN`
- **THEN** termina con código 2 antes de entrenar y no escribe fila ni JSON

#### Scenario: Historia insuficiente
- **WHEN** `historico` tiene menos de 36 meses
- **THEN** termina con código 1 y no escribe fila ni JSON

#### Scenario: Lectura fallida o descuadre
- **WHEN** falla la lectura de `ventas_diarias` o `ventas_mensuales`, o la suma mensual de la serie diaria mezclada se aleja del `monto_modelo` del mes más de 1 peso por día del mes
- **THEN** termina con código 3 sin entrenar, nombra los meses descuadrados si los hay, y no escribe fila ni JSON

#### Scenario: Sin service role
- **WHEN** hay sesión pero no service role
- **THEN** escribe el JSON local con `fuente = 'supabase'` y termina con código 0

#### Scenario: Inserción correcta
- **WHEN** la inserción en `entrenamientos_ventas` tiene éxito
- **THEN** termina con código 0 y no escribe JSON local en `services/ml/salidas/`

#### Scenario: Inserción fallida
- **WHEN** la inserción en `entrenamientos_ventas` falla
- **THEN** escribe el JSON local, informa el error y termina con código 4

#### Scenario: Mezcla diaria cuadra con el mes
- **WHEN** se suman por mes los días mezclados
- **THEN** cada suma difiere del `monto_modelo` del mes en a lo sumo 1 peso por día del mes

#### Scenario: Error de torch controlado
- **WHEN** el entrenamiento de una red lanza `RuntimeError` de `torch`
- **THEN** ese entrenamiento queda como fallido de forma controlada (intento `fallido` o modelo en `null`) y la corrida sigue

#### Scenario: Error de programación no se esconde
- **WHEN** el entrenamiento de una red lanza un error de programación (por ejemplo `TypeError` o `KeyError`)
- **THEN** la corrida aborta con ese error y no escribe un artefacto con el modelo en `null`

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
`entrenamientos_ventas` SHALL tener las columnas de `design.md` 1.2 (sin
`fuente`), ser legible solo por sesiones con `es_staff()` y MUST NOT ser
escribible por `anon` ni `authenticated`.

#### Scenario: Personal intenta escribir
- **WHEN** una sesión con `es_staff()` hace `insert`, `update` o `delete` en la tabla
- **THEN** la operación falla y la tabla no cambia

#### Scenario: Profesional sin es_staff lee
- **WHEN** una profesional sin `es_staff` hace `select`
- **THEN** recibe 0 filas aunque la tabla tenga corridas

### Requirement: Huella de la serie
El script y la API SHALL calcular `serie_huella` exactamente según `design.md`
1.4 sobre `historico`.

#### Scenario: Vector fijo
- **WHEN** se calcula la huella del texto `"2023-12,4100000\n2024-01,3900000"`
- **THEN** el script y la API devuelven `8fffdce1afe2f1c56eae5859643bf6f7f8ea38dac91b3d3f5cb49f4660049094`

#### Scenario: Misma serie, misma huella
- **WHEN** el script y la API calculan la huella con los mismos datos de `ventas_mensuales` y el reloj fijado en 2026-12-06 de Chile
- **THEN** ambas son iguales, de 64 caracteres hexadecimales en minúscula

#### Scenario: Un peso de diferencia
- **WHEN** el `monto_modelo` de un solo mes difiere en 1 peso
- **THEN** la huella es distinta

### Requirement: Backtest de origen rodante sin fuga
El script SHALL evaluar los 4 modelos en los orígenes `U−12 … U−6` con
horizonte de 6 meses (42 pares) contra `historico[].monto_modelo`, y MUST NOT
usar en entrenamiento, parada temprana, normalización ni entradas ningún dato
posterior al último día del origen.

#### Scenario: Perturbación posterior al corte
- **WHEN** con la misma semilla y la configuración elegida se multiplican por 10 todas las ventas diarias posteriores a 2025-11-30 y se repite la predicción desde el origen 2025-11
- **THEN** las predicciones de los 4 modelos para 2025-12 … 2026-05 son idénticas a las de la serie sin perturbar (con ≤ 0,1 % de diferencia relativa en las redes)

#### Scenario: Escalado solo con el pasado
- **WHEN** se inspeccionan los parámetros de normalización usados en el origen 2025-11
- **THEN** son los calculados solo con los días hasta 2025-11-30

#### Scenario: Ventana con U = 2026-11
- **WHEN** se ejecuta con `historico` de 2023-12 a 2026-11
- **THEN** los orígenes son 2025-11 … 2026-05 y hay 42 pares evaluados por modelo

#### Scenario: Historia corta
- **WHEN** `historico` tiene 30 meses
- **THEN** el script termina con error y no escribe fila ni JSON

#### Scenario: Naive estacional
- **WHEN** desde el origen 2025-11 se predice 2026-02
- **THEN** `naive_estacional` predice el `monto_modelo` de 2025-02

### Requirement: Búsqueda de hiperparámetros sin tocar el backtest
Para cada red, el script SHALL ejecutar 20 intentos de muestreo aleatorio de
Optuna (semilla 20261206) sobre los espacios de `design.md` §4.2, evaluados en
los orígenes internos `U−24 … U−18`; SHALL registrar todos los intentos; SHALL
llevar al backtest solo el intento `ok` de menor `mae_interno` (empate: menor
`n`); y MUST NOT usar ningún dato posterior al último día de `U−12`.

#### Scenario: Ventana de búsqueda
- **WHEN** se ejecuta con `U = 2026-11`
- **THEN** `busqueda.ventana` es `{primer_origen: '2024-11', ultimo_origen: '2025-05', ultimo_dia: '2025-11-30'}`

#### Scenario: Perturbación del tramo de medición
- **WHEN** con la misma semilla se multiplican por 10 todas las ventas diarias posteriores a 2025-11-30
- **THEN** los 20 intentos de cada red tienen los mismos `parametros` y `mae_interno` (≤ 0,1 % relativo) y el mismo `elegido`

#### Scenario: Todos los intentos registrados
- **WHEN** 3 de los 20 intentos de la LSTM producen valores no finitos
- **THEN** `busqueda.lstm.intentos` tiene 20 elementos con `n` de 0 a 19, esos 3 con `estado = 'fallido'` y `mae_interno = null`, y `elegido` apunta a un intento `ok`

#### Scenario: Elección con empate
- **WHEN** los intentos 4 y 9 tienen el mismo `mae_interno` mínimo
- **THEN** `elegido = 4`

#### Scenario: Ningún intento válido
- **WHEN** los 20 intentos de la TCN son `fallido`
- **THEN** `busqueda.tcn.elegido` es `null` y el modelo `tcn` tiene `mae`, `rmse`, `mape` y `direccion` en `null` y `pronostico` vacío, y los demás modelos están completos

#### Scenario: Valores dentro del espacio
- **WHEN** se leen los `parametros` de todos los intentos
- **THEN** cada valor pertenece al conjunto o intervalo de su parámetro en `design.md` §4.2

### Requirement: Métricas y ganador
MAE SHALL regir la selección; RMSE y MAPE SHALL calcularse como
informativas y MAPE SHALL excluir los pares con real 0, según `design.md`
§3.3. Entre los modelos `ok` con MAE, el ganador SHALL ser el primero en el
orden `naive_estacional, estadistico, lstm, tcn` cuyo MAE sea igual al mínimo
o lo supere en estrictamente menos del 1 % del mínimo (§3.5).

#### Scenario: Desempate contra el mínimo
- **WHEN** `naive_estacional` tiene MAE 1.009.000, `estadistico` 1.005.000 y `lstm` 1.000.000
- **THEN** gana `naive_estacional`, porque está a menos del 1 % del mínimo, aunque `estadistico` esté más cerca

#### Scenario: Exactamente el 1 %
- **WHEN** `estadistico` tiene MAE 1.010.000 y `lstm` 1.000.000
- **THEN** gana `lstm`: la diferencia no es estrictamente menor que el 1 % del mínimo

#### Scenario: MAE, RMSE y MAPE
- **WHEN** los reales son 100, 0 y 200 y las predicciones 110, 10 y 180
- **THEN** `mae = 13`, `rmse = 14` y `mape = 10.00` (solo pares 1 y 3)

#### Scenario: Todos los reales en 0
- **WHEN** los 42 reales valen 0
- **THEN** `mape` es `null` y `mae` y `rmse` se calculan igual

#### Scenario: Red mejor por poco
- **WHEN** `estadistico` tiene MAE 1.000.000 y `lstm` 995.000
- **THEN** gana `estadistico` (diferencia < 1 %) y `criterio = 'menor_mae'`

#### Scenario: Red claramente mejor
- **WHEN** `estadistico` tiene MAE 1.000.000 y `tcn` 900.000, y no hay otro menor
- **THEN** gana `tcn`

#### Scenario: RMSE no decide
- **WHEN** `lstm` tiene menor MAE que `estadistico` por más del 1 % pero mayor RMSE
- **THEN** gana `lstm`

### Requirement: Métrica de dirección
El script SHALL calcular precisión, recall y F1 de la clase «sube» sobre los
42 pares según `design.md` §3.4, con las reglas de división por cero de esa
sección, y MUST NOT usarlas para elegir ganador.

#### Scenario: Cálculo
- **WHEN** desde un origen con `real(o) = 100` los reales de `o+1 … o+3` son 120, 110, 130 y los previstos 115, 125, 120
- **THEN** esos 3 pares dan 1 verdadero positivo, 1 falso positivo y 1 falso negativo (`precision = 0.50`, `recall = 0.50`, `f1 = 0.50` si fueran los únicos)

#### Scenario: Empate cuenta como no sube
- **WHEN** `real(o+1) = real(o)`
- **THEN** ese par cuenta como «no sube» real

#### Scenario: Nunca predice subida
- **WHEN** un modelo no predice «sube» en ninguno de los 42 pares
- **THEN** su `precision` y su `f1` son `null` y `recall` es `0.00` si hubo alguna subida real

#### Scenario: F1 no cambia el ganador
- **WHEN** `lstm` tiene mayor F1 que `estadistico` pero MAE mayor
- **THEN** el ganador no es `lstm`

### Requirement: Modelos neuronales
`lstm` y `tcn` SHALL entrenarse con la serie diaria y las covariables de
`design.md` §2.3, con el entrenamiento común de §4.1, predecir los 6 meses en
una sola pasada (directo) y agregarse a mensual. Ninguna predicción MUST
usarse como entrada de otra.

#### Scenario: Horizonte directo
- **WHEN** se predice desde un origen
- **THEN** el modelo se invoca una vez y devuelve un valor por cada día de los 6 meses siguientes

#### Scenario: Entrenamiento fallido
- **WHEN** una red produce valores no finitos al reentrenar la configuración elegida
- **THEN** el artefacto se escribe igual, con `mae`, `rmse`, `mape` y `direccion` en `null` y `pronostico` vacío para esa red, y los demás modelos completos

### Requirement: Reproducibilidad
El script SHALL usar la semilla 20261206 en `random`, `numpy`, `torch`, el
muestreo de Optuna y el generador sintético, con algoritmos deterministas en
CPU y versiones fijadas, y SHALL registrar `semilla` y `version`.

#### Scenario: Dos corridas iguales
- **WHEN** se ejecuta dos veces en la misma máquina, mismas versiones, misma fuente y mismos datos
- **THEN** `elegido` es el mismo por red y MAE, RMSE, MAPE, cada `mae_interno` y cada `monto` previsto difieren en ≤ 0,1 % relativo

#### Scenario: Versión registrada
- **WHEN** se lee el artefacto escrito
- **THEN** `version` contiene la versión de Python, `torch.__version__`, `optuna.__version__` y el commit corto del código

### Requirement: Tabla conjunta con el CNN de salud
El módulo SHALL generar un documento con un bloque de ventas (las métricas de
`design.md` §8 de una corrida) y un bloque de salud con las métricas ya
documentadas en `services/vision/docs/`, cada una con su fuente, y MUST NOT
declarar a uno mejor que el otro ni volver a medir el CNN.

#### Scenario: Cifras del CNN trazables
- **WHEN** se toma cualquier cifra del bloque de salud
- **THEN** aparece literalmente en el archivo y la sección de `services/vision/docs/` que el documento cita junto a ella

#### Scenario: Sin ranking entre tareas
- **WHEN** se leen las tablas del documento
- **THEN** ninguna tabla contiene a la vez un modelo de ventas y uno del CNN, y el documento dice que las dos tareas no son comparables

#### Scenario: Test no oficial excluido
- **WHEN** se buscan en el documento las cifras de las columnas de test de `experimentos-cabeza.md`
- **THEN** no aparece ninguna

#### Scenario: Aviso sintético
- **WHEN** el artefacto usado tiene `fuente = 'sintetica'`
- **THEN** el bloque de ventas lleva el aviso de que ganar sobre datos sintéticos demuestra el método y no el rendimiento con ventas reales

#### Scenario: Cifras reales fuera de git
- **WHEN** se genera el documento desde una corrida `--fuente supabase`
- **THEN** se escribe en `services/ml/salidas/` y `git status` no muestra ningún archivo nuevo ni modificado en `docs/`

### Requirement: Runbook ejecutable
El módulo SHALL tener un runbook que permita a otra persona ejecutar la
corrida mensual con `--fuente supabase` sin preguntar nada.

#### Scenario: Seguir el runbook al pie de la letra
- **WHEN** nv-qa sigue solo el runbook en una máquina con las variables de entorno que nombra
- **THEN** obtiene una fila nueva en `entrenamientos_ventas` cuya `serie_huella` coincide con la de la API ese día

#### Scenario: Contenido mínimo
- **WHEN** se lee el runbook
- **THEN** nombra las variables de entorno sin valores, el momento del mes en que se ejecuta, el tiempo medido de una corrida con la máquina en que se midió, y el aviso de búsqueda débil con 36 meses

### Requirement: Comparación en el endpoint
`GET /reportes/ventas` SHALL añadir `comparacion` con el shape de `design.md`
1.3 y MUST NOT cambiar el nombre, tipo ni valor de ningún campo existente. La
API MUST NOT importar `torch`, `optuna` ni el módulo de entrenamiento, ni
añadir dependencias a la imagen.

#### Scenario: Campos actuales intactos
- **WHEN** se pide el reporte con y sin filas en `entrenamientos_ventas`
- **THEN** todos los campos distintos de `comparacion` son idénticos entre ambas respuestas y a los de antes del cambio

#### Scenario: Fila vigente
- **WHEN** la última fila tiene la huella actual y los 4 modelos válidos
- **THEN** `modelos` tiene 4 elementos en el orden `naive_estacional, estadistico, lstm, tcn`, todos `ok`, y el `pronostico` de `estadistico` es igual al `pronostico` de primer nivel

#### Scenario: Ventana informada
- **WHEN** la fila vigente tiene `corte = '2026-11'`
- **THEN** `ventana_backtest` es `{primer_origen: '2025-11', ultimo_origen: '2026-05', horizonte_meses: 6, puntos: 42}`

#### Scenario: Campos extra ignorados
- **WHEN** la fila vigente no tiene `busqueda` ni `rmse` ni `direccion`
- **THEN** los modelos válidos salen `ok` y la respuesta no incluye esos campos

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

#### Scenario: API sin campo `comparacion`
- **WHEN** la respuesta trae el resto del reporte válido y no trae la clave `comparacion` (API anterior al despliegue de este cambio)
- **THEN** el panel oculta el bloque de comparación, sin mensaje de error, y muestra el resto del reporte. Es una tolerancia deliberada del front aunque el contrato (`design.md` 1.3) declare el campo obligatorio

#### Scenario: Actualizar no reentrena
- **WHEN** el personal pulsa «Actualizar»
- **THEN** se hace exactamente una petición a `GET /reportes/ventas` y ninguna a otro endpoint
