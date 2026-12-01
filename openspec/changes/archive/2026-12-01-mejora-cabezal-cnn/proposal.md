# Proposal

## Why

El clasificador `estado_clinico` 0.1.0 (MobileNetV3Small, base congelada) da
F1 macro 0,678 y accuracy 0,718 en test (71 fotos) y 0,665 de F1 macro OOF
(CV de 5 pliegues por serie sobre las 279 fotos de train+val). Su cabezal es
una sola capa lineal sobre el embedding de 576 dimensiones. Hoy **no se sabe**
si un cabezal con capas ocultas clasificaría mejor esas mismas fotos, porque
la búsqueda de hiperparámetros (`busqueda_clinica buscar`) no puede
expresarlo: solo varía LR, dropout, suavizado, pesos de clase y aumento.

Sabremos que el problema está resuelto cuando el equipo pueda correr, sin
tocar código, una parrilla de cabezales sobre la misma partición, leer una
tabla comparativa y obtener de una regla escrita **antes** de correrla un
veredicto: «se adopta la variante X» o «ninguna supera a 0.1.0». Las dos
respuestas son un resultado válido.

### Premisas del encargo que hay que corregir

1. **El cabezal de 0.1.0 no es `Dropout(0,2) + Dense`.** Es `Dropout(0,5) +
   Dense(9, softmax)`, con suavizado de etiquetas 0,1, pesos de clase, Adam
   1e-3, 38 épocas y la temperatura t = 0,745 plegada en los pesos de la
   Dense (`services/api/models/estado_clinico/metadatos.json`,
   `hiperparametros`; FICHA de `kaggle_nail` §11). El 0,2 es el valor de
   `[entrenamiento].dropout`, que usa `comparar`, no la búsqueda clínica. El
   baseline de este cambio es el de 0.1.0, con sus valores reales.
2. **«Validación» aquí no es la partición `val`.** La partición `val` tiene
   ~55 fotos (3 a 9 por clase): elegir con ella es elegir ruido, y el repo ya
   lo descartó (docstring de `busqueda_clinica`). La selección se hace, como
   hoy, con las predicciones fuera de pliegue (OOF) de la CV agrupada por
   serie sobre train+val. Donde el encargo dice «F1 macro de validación», esta
   spec dice «F1 macro OOF».
3. **El test ya no está intacto.** Las 71 fotos de test se leyeron en dos
   lecturas oficiales (2026-11-17, §11 y §12 de la FICHA), una exposición no
   oficial (modo primer plano) y dos pruebas de humo. Una lectura más para
   este cambio sería la tercera oficial. Por eso la tabla comparativa **no
   lleva columnas de test** por variante, aunque el encargo las pedía: poner
   656 filas con su F1 de test delante de quien decide es elegir con test.
   Test se lee, como mucho, una vez y solo para la variante ya adoptada (Q2).
4. **El umbral de adopción de 1 punto está por debajo del ruido.** El error
   estándar del F1 macro OOF con 279 fotos es ~0,03, y dos sorteos de las
   mismas vistas dieron 0,680 y 0,635 (FICHA §12). Con 656 configuraciones,
   la mejor del cribado ganará al baseline por azar casi seguro. La regla de
   adopción solo es honesta si se evalúa con **semillas nuevas, fijadas en
   esta spec antes de correr nada**, y comparando de forma pareada (mismos
   pliegues para baseline y variante). Aun así, 1 punto deja un riesgo real
   de adoptar ruido; se mantiene porque es el umbral pedido y queda en Q3.
5. **«Con y sin early stopping» ya tiene una respuesta en el repo.** La
   búsqueda clínica no usa early stopping por pliegue a propósito: elige la
   época con la curva media de log loss OOF para no decidir cuándo parar con
   el pliegue que se evalúa. Un `EarlyStopping` sobre el pliegue evaluado es
   fuga. Qué significa «sí/no» queda en Q1.
6. **Esto no cambia el servicio.** El `.tflite` sigue con entrada
   (1, 224, 224, 3) y salida (1, 9) en float32, y el embedding que lee el modo
   primer plano (`avg_pool/Mean`) sigue existiendo. Nada se despliega: la API
   en Render sale de `feature/deploy-api-render`, rama protegida.

## What Changes

- **Cabezal configurable** en la búsqueda clínica: cero, una o dos capas
  ocultas `Dense(unidades, activación) + Dropout`, con `capas_ocultas`,
  `unidades`, `activacion`, `dropout` y `early_stopping` como dimensiones de
  la búsqueda en `config.toml`. Con `capas_ocultas = 0` el modelo es,
  parámetro a parámetro y probabilidad a probabilidad, el de 0.1.0.
- **Arnés de experimentos**: corre la parrilla pedida sobre la partición de
  0.1.0, en dos fases (cribado con la semilla de 0.1.0 y confirmación de las
  3 mejores con 3 semillas nuevas), y escribe una tabla comparativa con
  métricas OOF, parámetros, épocas efectivas y semilla.
- **Regla de adopción escrita en esta spec** y aplicada por el código, sin
  test.
- **Plan de actualización con fotos de clientas** (`design.md`): solo plan y
  decisiones pendientes. Ninguna tarea de este cambio recoge, guarda ni
  etiqueta fotos.

## Capabilities

### New Capabilities
- `experimentos-cabezal-clinico`: cabezal con capas ocultas, parrilla de
  experimentos con semillas, tabla comparativa y regla de adopción.

### Modified Capabilities
<!-- entrenamiento-clinico vive en el cambio reporte-clinico-unas, sin archivar: no hay spec en openspec/specs/ que modificar. -->

## Alternativas descartadas

- **Cambiar la base (MobileNetV3Small) en este cambio.** La etapa 1 del
  2026-11-17 comparó 5 bases y las diferencias (≤ 0,055) son del orden del
  error estándar. Sin evidencia nueva, cambiar la base mezcla dos efectos en
  un solo experimento y obliga a rehacer `referencia_primer_plano.json`, que
  depende del nombre del tensor de MobileNetV3.
- **Elegir entre variantes mirando test**, o mostrar test por variante en la
  tabla. Ver premisa 3.
- **Early stopping sobre el pliegue evaluado.** Fuga: la parada se decide con
  las mismas fotos que se miden.
- **Seleccionar con la partición `val` fija.** Ver premisa 2.
- **Fine-tuning de la base dentro de la parrilla.** En 2026-11-17 ganó por
  0,0002, dentro del ruido (`margen_fine_tuning`). La etapa 3 de `buscar`
  sigue existiendo y debe aceptar el cabezal nuevo, pero no se cruza con la
  parrilla.
- **Que `[entrenamiento]` (camino `comparar`, tareas `forma` y `estado`)
  también tenga capas ocultas.** No hay dataset de esas tareas: sería
  configuración sin consumidor.
- **Unidades distintas por capa oculta.** Multiplica la parrilla sin que nadie
  lo haya pedido; con dos capas, ambas usan `unidades`.
- **Reanudar la parrilla tras una interrupción.** Útil si Colab corta, pero no
  pedido; la tabla ya se escribe tras cada corrida, así que lo hecho no se
  pierde.
