# Proposal

## Why

Tres correcciones a la premisa, antes del problema:

1. **Con historia sintética, el modelo estadístico parte con ventaja
   estructural.** Tanto la historia de 0027 («Semilla determinista») como el
   generador de 5 años de este cambio son, en esencia, nivel × estacionalidad
   × día de semana × ruido: casi exactamente la forma que ajusta la línea base.
   Lo más probable es que una red empate o pierda. **Si gana una red sobre
   datos sintéticos, eso demuestra que el pipeline de comparación funciona, no
   que el modelo prediga ventas reales.** La spec lo convierte en un aviso
   visible, no en una nota al pie.
2. **La regla para declarar ganador y el espacio de búsqueda se fijan antes de
   ver resultados** (esta propuesta, 2026-12-06), y la búsqueda de
   hiperparámetros no ve el tramo del backtest. Ajustar mirando el backtest
   hasta que gane la red es fuga de selección.
3. **La API no entrena ni importa `torch`.** La API corre en Render plan Free
   (512 MB de RAM, comentario del `Dockerfile` de `feature/deploy-api-render`)
   y ya carga MediaPipe, OpenCV y LiteRT. Añadir `torch` arriesga el despliegue
   vivo.

El problema: el proyecto se presenta como trabajo de IA y aprendizaje profundo,
pero «Reportes» (cambio `reportes-ventas-prediccion`) solo tiene un modelo
estadístico, sin ninguna medida de qué tan bien predice. El personal y el
equipo no pueden mostrar hoy **cuánto se equivoca cada modelo, medido de la
misma forma, y cuál se equivoca menos**, ni presentar ese resultado junto al
del CNN de salud sin mezclar dos tareas que no se comparan.

**Cómo sabremos que está resuelto:**

- Sin credenciales, `--fuente sintetica` produce de corrido un artefacto con
  los 4 modelos medidos en el mismo backtest (MAE, RMSE, MAPE y F1 de
  dirección), todas las combinaciones probadas en la búsqueda, y un documento
  con la tabla conjunta ventas + CNN de salud.
- En «Reportes» aparece la tabla de 4 modelos con su MAE y MAPE, el ganador
  marcado, sus pronósticos superpuestos y el aviso de demostración técnica. Si
  el resultado neuronal falta, está obsoleto o es inválido, la sección muestra
  la línea base y el motivo; el endpoint nunca responde 5xx por ello.

## Dependencia

La parte SQL, API y frontend **depende de `reportes-ventas-prediccion`**
(rama `feature/reportes-ventas`, PR #75 a `develop`, sin mergear al
2026-12-06; tarea 0.1). Del módulo de entrenamiento (`services/ml/`) solo
el entorno y el generador sintético (3.1, 3.2) no dependen de 0.1. Desde 3.3
importa la lógica de `services/api/app/services/reportes_ventas.py`, que aún
no está en `develop`: su rama se apila sobre `feature/reportes-ventas` y se
rebasea cuando 0.1 entre a `develop`. La fuente `supabase` (3.8) y el runbook
(3.12) esperan además a la base. El `/opsx:archive` de este cambio sigue
bloqueado por 0.1.

## What Changes

- **Módulo de entrenamiento offline propio (`services/ml/`, ruta propuesta)**,
  fuera de la imagen de la API, con su entorno virtual y dependencias. Dos
  fuentes de datos: `supabase` (historia real + sintética de 0027) y
  `sintetica` (5 años generados, reproducible, sin Supabase).
- **4 modelos** (naive estacional, estadístico actual, LSTM, TCN) evaluados con
  origen rodante sobre la misma serie mensual; las redes, con búsqueda
  aleatoria de hiperparámetros (Optuna) sobre datos anteriores al backtest.
- **Métricas**: MAE (rige), RMSE y MAPE; F1/precisión/recall de «¿sube o baja
  el mes siguiente?» como complemento informativo.
- **Una función SQL de ventas diarias** (solo personal) y **una tabla de
  resultados** (solo lectura para el personal) donde el script guarda la
  corrida.
- **`GET /reportes/ventas` añade `comparacion`**: lee el último resultado, lo
  valida y degrada a la línea base si no sirve. Los campos actuales no cambian.
- **Sección de comparación en «Reportes»**: tabla, insignia del ganador,
  pronósticos superpuestos, aviso y explicación en lenguaje llano.
- **Documento con la tabla conjunta** de ventas y CNN de salud, cada uno con
  sus métricas, sin declarar a uno mejor que el otro.

## Decisiones

Confirmadas por el usuario (al 2026-12-06):

1. Modelos: línea base estadística, naive estacional, LSTM y TCN (PyTorch).
   No CNN de imágenes para ventas.
2. Entrenamiento offline (laptop/Colab). `torch` no entra a Render. La API
   solo lee `entrenamientos_ventas` y degrada a la línea base sin 5xx.
3. Datos diarios con día de la semana y mes, con mucho historial.
4. Búsqueda de hiperparámetros con Optuna (aleatoria), solo con datos
   anteriores al backtest; se guardan todas las combinaciones; se reentrena la
   mejor de cada red para medir.
5. Módulo propio fuera de `services/api/app/` y `services/api/scripts/`;
   ruta propuesta `services/ml/`, dueño nv-fastapi, confirma nv-tech-lead.
   Solo se comunica con el resto por la tabla de Supabase (monolito modular).
6. Obsolescencia por huella sha256 de la serie, no por días.
7. F1/precisión/recall de dirección como métrica complementaria; MAE decide.
8. Tabla de presentación conjunta con el CNN de salud, leyendo sus métricas
   ya documentadas, sin declarar ganador entre tareas distintas.

Valores por defecto fijados el 2026-12-06 para poder ejecutar de corrido
(**revisables**; detalle en `design.md` §7): dos fuentes de datos con
semilla 20261206; escritura con service role por variable de entorno o, sin
ella, JSON local ignorado por git; runbook para la corrida mensual manual; 20
intentos por red; espacios de búsqueda de `design.md` §4.2.

## Descartado y por qué (2026-12-06)

- **`torch` en la API de Render**: 512 MB de RAM, imagen pesada, arranque en
  frío más lento, y cualquier cambio de imagen pasa por la rama protegida.
- **Exportar a ONNX o reimplementar la inferencia dentro de la API**: la API
  no necesita inferir; con el pronóstico ya guardado no hay nada que ejecutar.
- **Servicio de inferencia o entrenamiento separado (worker, otro contenedor)**:
  un segundo despliegue y un coste fijo para una tarea manual y mensual.
  Queda como futuro, fuera de alcance.
- **Reentrenar al pulsar «Actualizar»**: horas de CPU (la búsqueda incluida),
  resultados que cambian entre clics, y exige `torch` en la API.
- **Edge Function de Supabase**: Deno/TypeScript, sin `torch`; límites de
  tiempo y memoria inferiores a un entrenamiento.
- **Guardar resultados como archivo en la imagen o en git**: cada
  reentrenamiento obligaría a redesplegar la API por la rama protegida.
- **Guardar los pesos en la base**: nadie los lee.
- **CNN de imágenes para ventas**: la serie es 1D; la TCN ya es la
  convolución adecuada (decisión 1 del usuario).
- **Entrenar con los 36 puntos mensuales**: cualquier red con más parámetros
  que puntos memoriza.
- **Datos semanales**: las semanas no encajan en meses y se pierde el patrón
  por día de semana.
- **Hiperparámetros fijos sin búsqueda** (versión anterior de esta propuesta,
  2026-12-06): se descartaba la búsqueda porque buscar sobre el mismo backtest
  sobreajusta la selección. **Lo que cambió**: la búsqueda ahora usa solo días
  hasta el último día de `U−12` con sus propios orígenes internos (`design.md`
  §4.2), así que el backtest queda intacto hasta la medición final. Mismo
  principio que la parrilla del CNN clínico, que eligió sin test
  (`archive/2026-12-01-mejora-cabezal-cnn`).
- **Búsqueda en rejilla o bayesiana (TPE)**: la rejilla multiplica intentos
  con 5 ejes; TPE concentra intentos según resultados previos y es más difícil
  de explicar y auditar. El usuario eligió aleatoria.
- **Elegir entre las 3 mejores configuraciones con el backtest**: es
  seleccionar con el tramo de medición. Pasa solo la mejor de cada red.
- **Reimplementar el modelo estadístico dentro de `services/ml/`**: dos
  copias que divergen; se importa el de la API (`design.md` §7, D4).
- **Columna `fuente` en `entrenamientos_ventas`**: el modo `sintetica` no toca
  Supabase, así que toda fila tendría `fuente = 'supabase'`; una columna
  constante no informa nada. `fuente` va en el artefacto JSON y en el
  documento de la tabla conjunta (`design.md` §7, D2).
- **Declarar si gana la red de ventas o el CNN de salud**: regresión de series
  y clasificación de imágenes no comparten métrica ni datos.
- **GRU, Transformer/TFT, N-BEATS, Prophet, ARIMA**: ver `design.md` §4.
- **Umbral de obsolescencia en días**: ver `design.md` §5.

## Fuera de alcance

- Servicio de inferencia separado, reentrenamiento programado o desde el
  panel. La corrida mensual es manual y queda en el runbook.
- Pronóstico neuronal por ítem y uso neuronal en `a_reponer` o `por_item`.
- RMSE y F1 de dirección en la API o en el panel: viven en el artefacto y en
  el documento; nadie pidió verlas en «Reportes» y crecer el contrato no
  aporta a la decisión, que la toma el MAE.
- Varias semillas con métricas promediadas (riesgo en `design.md` §8).
- Cambiar el modelo estadístico, la mezcla real/sintético o la fiabilidad.
- Volver a medir el CNN de salud.

## Impacto

`services/ml/` (nuevo, ruta a confirmar en 1.1), `supabase/migrations/`
(función + tabla), `services/api/app/` (lectura y degradación),
`frontend/src/` (sección y tipos), `.claude/agents/_SHARED.md` §9 (dueño de la
ruta nueva). Este cambio no toca el `Dockerfile` ni `arranque.sh` ni añade
dependencias a `services/api/requirements.txt`; el despliegue de la API pasa
por `feature/deploy-api-render`, que exige consentimiento explícito del
usuario.
