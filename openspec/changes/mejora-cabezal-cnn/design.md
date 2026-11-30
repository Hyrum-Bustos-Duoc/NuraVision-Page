# Design

Fecha de redacción: 2026-11-30. Rama de trabajo: `feature/cnn-cabezal-experimentos`,
que parte de `feature/cnn-augmentation` (PR #56, sin fusionar en `main` a esta
fecha). Este cambio depende de que el PR #56 se fusione antes.

## Context

- **Modelo instalado 0.1.0** (`services/api/models/estado_clinico/metadatos.json`,
  FICHA de `kaggle_nail` §11): MobileNetV3Small con pesos ImageNet y base
  congelada; cabezal `Dropout(0,5) → Dense(9, softmax)` sobre el embedding de
  576 dimensiones (`pooling="avg"`); Adam 1e-3, suavizado 0,1, pesos de clase,
  0 vistas aumentadas, 38 épocas; temperatura 0,745 plegada en la Dense.
  944.313 parámetros (939.120 de la base + 5.193 del cabezal). F1 macro OOF
  0,66513, log loss OOF 1,0577; test: F1 macro 0,678, accuracy 0,718.
- **Cómo se busca hoy** (`busqueda_clinica buscar`): CV de 5 pliegues
  estratificada y agrupada por serie sobre train+val (279 fotos), embeddings
  de la base cacheados, cabezal entrenado sobre ellos. La época se elige con la
  curva media de log loss OOF (sin early stopping por pliegue). Etapas: 1
  arquitectura × vistas, 2 cabezal, 3 fine-tuning. Test solo se lee en
  `final`, que se niega a correr dos veces sobre la misma salida.
- **Aumento** (PR #56): `[aumento]` de `config.toml` con volteo, rotación,
  zoom, traslación, brillo y contraste; en la búsqueda, «aumento sí» es
  `vistas = 8` (ocho copias aumentadas precalculadas) y «no» es `vistas = 0`.
  `robustez` elige después, para la cabeza ganadora, entre `ninguno`,
  `geometrico` y `degradacion`, con la regla de seguridad
  `precision_minima_por_conjunto = 0,85`.
- **Lo que el servicio asume del modelo** (`services/api/app/vision/clinico.py`):
  entrada (1, 224, 224, 3) y salida (1, 9) float32, ejecutado con
  `ai-edge-litert` 2.3.0; un tensor de embedding cuyo nombre termina en
  `/avg_pool/Mean` para el modo primer plano; `referencia_primer_plano.json`
  ligado al sha256 del `.tflite`. Un cabezal con capas ocultas no cambia nada
  de eso, salvo que la referencia de primer plano se regenera con cada modelo
  nuevo (ya era así).
- **Test gastado en parte**: dos lecturas oficiales, una exposición no oficial
  y dos pruebas de humo (FICHA §11 y §12).

## Contrato de datos

Este cambio no toca el contrato HTTP ni lo que `clinico.cargar` lee del
`metadatos.json`. Lo que sí se acuerda aquí es lo que viaja entre
`config.toml`, la búsqueda, el arnés y el modelo exportado.

### `config.toml`, sección `[busqueda_clinica]`

Claves nuevas o ampliadas. Todas son listas: cada valor es una dimensión de la
parrilla.

| Clave | Valor de este cambio | Valor que reproduce 0.1.0 | Validación al cargar |
|---|---|---|---|
| `capas_ocultas` | `[0, 1, 2]` | `0` | enteros ≥ 0 |
| `unidades` | `[64, 128, 256, 512]` | no aplica con 0 capas | enteros > 0 |
| `activacion` | `["relu", "gelu", "swish", "elu", "tanh"]` | no aplica con 0 capas | cada valor en el conjunto cerrado de 5 de esta columna |
| `dropout` | `[0.2, 0.3, 0.4, 0.5]` (hoy `[0.2, 0.5]`) | `0.5` | 0 ≤ d < 1 |
| `early_stopping` | `[true, false]` | `true` (Q1) | booleanos |
| `vistas` | `[0, 8]` (ya existe; es «aumento no/sí») | `0` | ya validada |
| `semillas_confirmacion` | `[20261201, 20261202, 20261203]` | — | 3 enteros distintos entre sí y distintos de `semilla` |
| `margen_cabezal` | `0.01` | — | 0 ≤ m < 1 |

Una clave desconocida o un valor fuera de rango hace fallar la carga con un
mensaje que nombra la clave (mismo criterio que `[aumento]` desde el commit
`7980857`). La parrilla fija `lr`, `suavizado` y `pesos_clase` en los
valores de 0.1.0 (`1e-3`, `0.1`, `true`). No en el primer valor de cada
lista: el primero de `suavizado` es `0.0`, y con él el baseline no
reproduciría 0.1.0.

### Forma del cabezal

```
embedding (576)
  → Dropout(dropout)
  → [ Dense(unidades, activacion) → Dropout(dropout) ] × capas_ocultas
  → Dense(9, softmax)
```

Con `capas_ocultas = 0` es exactamente el cabezal de 0.1.0. Con dos capas,
ambas usan las mismas `unidades` y `activacion`. La temperatura se sigue
plegando solo en la última Dense.

Parámetros totales = 939.120 + Σ capas. Ejemplos: 0 capas → 944.313;
1 capa de 128 → 939.120 + (576·128 + 128) + (128·9 + 9) = 1.014.137.

### Fila de la tabla comparativa

Una fila por (configuración, semilla). La versión legible por máquina lleva
estas claves; la legible para personas, las mismas columnas.

```text
fase              "cribado" | "confirmacion"
config_id         texto estable derivado de los hiperparámetros (igual en las dos fases)
es_baseline       bool   (capas_ocultas=0, dropout=0.5, vistas=0, early_stopping=true)
capas_ocultas     int
unidades          int | null      (null si capas_ocultas = 0)
activacion        str | null      (null si capas_ocultas = 0)
dropout           float
early_stopping    bool
vistas            int             (0 = sin aumento, 8 = con aumento)
semilla           int             (semilla de entrenamiento y de pliegues)
repeticion        int             (0 en cribado; 0..2 en confirmación)
parametros        int             (modelo completo, base incluida)
epocas            int             (épocas efectivas del modelo evaluado)
accuracy, precision_macro, recall_macro, f1_macro, log_loss   float (OOF)
recall_por_clase  {clase: float}  (las 9 clases, OOF)
segundos          float
```

La cabecera de la tabla lleva la huella de la partición, el `[aumento]` de
`config.toml` y la fecha. **No hay columnas de test.**

### `metadatos.json` del modelo exportado

`hiperparametros` suma `capas_ocultas`, `unidades`, `activacion` y
`early_stopping`. Ninguna clave que `clinico.cargar` lee cambia de nombre ni
de forma.

## Decisiones

### D1. Dos fases: cribado y confirmación

- **Cribado**: toda la parrilla con la semilla de 0.1.0 (`20261027`) y sus
  mismos pliegues. Sin la dimensión `early_stopping` (Q1 pendiente):
  1 × 4 × 2 (0 capas: dropout × vistas) + 2 × 5 × 4 × 4 × 2 (1–2 capas:
  capas × activación × unidades × dropout × vistas) = **328
  configuraciones**, 1.640 entrenamientos de cabezal. Con la dimensión, 656
  y 3.280. El arnés imprime ese número antes de empezar. Con 0 capas,
  `unidades` y `activacion` no se cruzan: no se repite la misma red con
  otro nombre.
- **Confirmación**: las 3 configuraciones de mayor F1 macro OOF del cribado
  (empate: menor log loss), sin contar el baseline, más el baseline, con
  cada una de las 3 `semillas_confirmacion`. 12 corridas de CV.

Por qué: el máximo de 328 estimaciones ruidosas está sesgado hacia arriba
(premisa 4 de la proposal). Medir de nuevo con semillas que no participaron
en elegir es la forma barata de quitar ese sesgo.

### D2. Qué cambia una semilla y qué no

La semilla de entrenamiento cambia la inicialización, el orden de los lotes,
el sorteo de las vistas aumentadas y la asignación de los pliegues de CV.
**No cambia la partición train+val / test**: esa sigue saliendo de `semilla`
(`20261027`) y su huella debe ser `b91057db…` en todas las filas. Dentro de
una semilla, baseline y variantes comparten pliegues y sorteos: la comparación
es pareada.

Por qué los pliegues cambian con la semilla: el ruido que domina con 279
fotos es qué fotos caen en cada pliegue, no la inicialización. Una
confirmación que fije los pliegues mediría solo la parte pequeña del ruido.

### D3. Regla de adopción (sin test)

Una variante V se adopta si y solo si, en la fase de confirmación:

1. Para **cada una** de las 3 semillas: `F1_OOF(V) − F1_OOF(baseline) ≥ margen_cabezal` (0,01).
2. Para cada clase de `revision_profesional` (las 7 señales), la media de su
   recall OOF en las 3 semillas no es menor que la del baseline (Q3).
3. Si varias cumplen 1 y 2, gana la de mayor F1 OOF medio; empate, la de menos
   parámetros.
4. La variante ganadora pasa por `robustez` y el aumento que esa regla elige
   tiene `peor_precision ≥ precision_minima_por_conjunto` (0,85). Si no,
   no se adopta: un cabezal que afirma con más error en fotos malas deshace la
   ronda 2.

Si ninguna cumple, el resultado es «ninguna supera a 0.1.0», 0.1.0 sigue
siendo el modelo de referencia y se documenta igual.

### D4. Test

Test no participa en D3. Si se adopta una variante y Q2 se resuelve en «a»,
`final` la mide **una vez** (tercera lectura oficial, declarada en la FICHA).
Ese resultado solo puede **vetar** la promoción por M1–M4 (`design.md` de
`reporte-clinico-unas`), nunca elegir otra variante. Si se veta, no se prueba
la segunda de la lista.

### D5. Early stopping (pendiente de Q1)

La lectura recomendada es Q1 = a: `true` es lo de hoy (época = mínimo de la
curva media de log loss OOF), `false` entrena siempre `epocas_max_cabeza`
(60) épocas. Hasta que Q1 se resuelva, toda corrida usa `true` y la columna
`early_stopping` lo dice.

## Plan de actualización con fotos de clientas

**Nada de esta sección se implementa en este cambio.** Es el plan que un
cambio posterior tendrá que especificar en detalle, y las decisiones que el
dueño debe tomar antes. Hoy la app **no guarda** ninguna foto subida
(`reporte-clinico-unas`, tabla de privacidad) y este plan no cambia eso: las
fotos se recogen fuera de la app, a mano.

### P1. Consentimiento y licencia

- Consentimiento escrito, separado del uso del análisis: autoriza a usar la
  foto para **entrenar y evaluar** el clasificador del salón y nada más.
- Revocable. Al revocar, la foto sale del conjunto y del siguiente
  entrenamiento; el texto del consentimiento debe decir que un modelo ya
  entrenado no se puede «desentrenar».
- Solo mayores de edad.
- La foto es de la clienta; el consentimiento es la licencia. Sin él, la foto
  no entra.
- Antes de recoger la primera foto: revisión legal (Q5). La Ley 21.719 entraría
  en vigencia el 2026-12-01 (fecha sin verificar, ver `reporte-clinico-unas`).

### P2. Qué se guarda, dónde, cuánto, quién, cómo se borra

| Qué | Dónde | Cuánto tiempo | Quién lo lee | Cómo se borra |
|---|---|---|---|---|
| Foto original | Fuera del repo, en el almacenamiento que fije Q4 | Hasta revocación o la fecha de Q4, lo primero | Dueño y profesional que etiqueta | Borrado manual, registrado con fecha |
| Recortes de uña generados | Igual que la foto | Igual que la foto | Igual | Se borran con la foto |
| Tabla `archivo → id seudónimo de clienta` | Separada de las fotos, fuera del repo | Igual que la foto | Solo el dueño | Igual |
| Etiquetas (clase, profesional, fecha) | Junto a las fotos | Igual que la foto | Equipo | Igual |
| Modelos y tablas de métricas (sin imágenes) | Carpeta de artefactos, fuera del repo | Mientras el modelo esté en uso | Equipo | Borrado manual |

Ningún nombre de archivo contiene datos de la clienta. La consola y las tablas
muestran conteos, nunca nombres de archivo (README de `services/vision` §7).

### P3. Etiquetado

- Cada foto la etiqueta una profesional de la salud (Q6) con uno de los 9 ids
  de `estado_clinico`, y se registra quién, su profesión y la fecha.
- Si la profesional no puede asignar clase con seguridad, la foto queda **sin
  etiqueta** y no entra; no se fuerza a `otra`.
- El entrenamiento usa el **recorte que produce el servicio** (el mismo
  análisis que usa el arnés), no un recorte manual: así entrenamiento e
  inferencia ven la misma imagen.

### P4. Partición y test congelado de clientas

- Serie = clienta: todas las fotos de una misma clienta van a la misma
  partición. Es más estricto que la serie por uña de `Nail.zip` y evita que el
  modelo reconozca la mano en vez de la señal.
- **Test de clientas congelado**: se elige por clienta **antes** del primer
  entrenamiento que use fotos de clientas, se registra su huella y su fecha, y
  nunca entra en la CV. Las clientas nuevas van al pool de train+val. Un test
  nuevo es una versión nueva con fecha; solo se comparan modelos medidos con la
  misma versión del test.
- El test de 71 fotos de `Nail.zip` se mantiene como referencia, no como
  árbitro: ya está gastado.

### P5. Cuántas fotos

- Para que una clase deje de ser «no fiable»: ≥ 20 fotos en train+val
  (`minimo_fotos_clase`, mismo criterio que hoy).
- Para informar métricas por clase en el test de clientas: ≥ 50 fotos de esa
  clase (README de `services/vision` §1: por debajo, son anécdotas). Por
  debajo, solo se informan las métricas agregadas y H1–H3.
- Es probable que casi todas las fotos de clientas sean `sin_senales`. Si las
  señales nunca llegan a esos mínimos, el plan sirve para medir falsas alarmas
  (H2), no para mejorar el reconocimiento de señales.

### P6. Cuándo reentrenar y qué

- **Disparadores**: una clase de `clases_no_fiables` alcanza 20 fotos en
  train+val, o el arnés sobre el test de clientas da H1 > 0 o H2 > 10 % con el
  modelo instalado.
- **Por defecto, solo el cabezal** sobre la base congelada: es el camino
  actual, barato y reproducible.
- **Fine-tuning de la base**: se prueba en cada reentrenamiento con la etapa
  3 existente y solo se adopta si supera `margen_fine_tuning` (0,01 de F1 OOF).
- **Cambiar de base**: solo si la etapa 1 con el pool ampliado da otra base
  por encima de MobileNetV3Small por ≥ 0,03 de F1 OOF (el error estándar
  medido) y el dueño lo aprueba; obliga a revisar el tensor de primer plano.

### P7. Versionado, comparación, promoción y rollback

- Un modelo con otra función (cabezal, datos o base distintos) sube de versión
  menor: el primero que salga de este plan o de este cambio es **0.2.0**, y
  `metadatos.json` lo dice. 0.1.0 queda como referencia.
- **Umbrales**: `umbral_no_concluyente`, `umbral_sin_senales` y
  `umbral_alguna_senal` se recalibran con las OOF del pool ampliado, como hoy
  (`precision_objetivo` 0,90), nunca con el test de clientas. La precisión de
  las aceptadas en las OOF del subconjunto de clientas se informa aparte y
  debe ser ≥ 0,90.
- **Comparación**: el modelo instalado y el candidato pasan por el arnés con
  el **mismo** test de clientas congelado, con las reglas del servicio.
- **Criterio de promoción** (todos): H1 = 0; H2 ≤ 10 %; H3 = 0; falsos
  `sin_senales` del candidato ≤ los del instalado; precisión de las
  aceptadas ≥ 0,90; F1 macro del candidato ≥ el del instalado.
- **Instalar** exige `modelo.tflite`, `etiquetas.json`, `metadatos.json` y una
  `referencia_primer_plano.json` regenerada para el sha256 nuevo; sin ella el
  modo primer plano se apaga sin error visible.
- **Rollback**: se archivan, fuera del repo y con su sha256, los cuatro
  archivos del modelo instalado antes de cambiarlo. Restaurarlos y reiniciar
  el servicio devuelve `/salud` a la versión anterior y el arnés reproduce sus
  métricas. Disparador: H3 > 0 en producción o métricas del arnés en el
  entorno instalado distintas de las medidas antes de promover.
- **Despliegue**: fuera de este cambio y de este plan. La API de Render sale
  de `feature/deploy-api-render`; llevar un modelo allí exige trabajarlo en
  otra rama y el consentimiento explícito del dueño, nombrando esa rama.

## Risks / Trade-offs

- **Adoptar ruido.** 1 punto de F1 está por debajo del error estándar (~0,03).
  La confirmación pareada con semillas nuevas lo reduce, no lo elimina.
- **La regla de recall estricta puede vetarlo todo.** Con 15–42 fotos por
  clase en train+val, un acierto menos baja el recall 2–7 puntos. «Ninguna
  variante se adopta» es un resultado probable y válido.
- **Activaciones que no exporten.** Una activación que el conversor TFLite no
  baje a operaciones nativas no corre en `ai-edge-litert` del servicio. Se
  comprueba antes de la parrilla (T1) y, si falla, sale de la parrilla con su
  motivo escrito.
- **Coste de la parrilla.** 1.640 entrenamientos de cabezal (3.280 con Q1),
  más el cálculo de embeddings aumentados por semilla. No se estima tiempo:
  depende del entorno. Una interrupción conserva las filas ya escritas.
- **Tercera lectura de test.** Si Q2 = a, se declara; su F1 no se lee como
  mejora (FICHA §12 ya mostró una subida de 0,678 a 0,750 que contradecía la
  CV).
- **Versión 0.2.0 ambigua.** El candidato de la ronda 2 (FICHA §12) nunca se
  versionó ni se instaló. Si alguien lo instala antes, 0.2.0 debe ser uno solo.

## Open Questions

| # | Pregunta | Opciones | Recomendación | Bloquea |
|---|---|---|---|---|
| Q1 | **RESUELTA 2026-11-30: a.** ¿Qué significa `early_stopping`? | a) `true` = época por la curva media de log loss OOF (lo de hoy); `false` = siempre `epocas_max_cabeza` (60) · b) `true` = `EarlyStopping` de Keras por pliegue sobre una sub-partición interna agrupada por serie del pliegue de entrenamiento (paciencia 5); `false` = 60 épocas · c) `EarlyStopping` sobre el pliegue evaluado | a: no resta fotos al entrenamiento, da una sola época para `final` y ya está validada. c es fuga y queda descartada | T3 |
| Q2 | **RESUELTA 2026-11-30: a.** ¿Se lee test para la variante adoptada? | a) Una vez, con `final`, declarada como tercera lectura, solo como veto M1–M4 · b) No; la promoción espera al test de clientas | a | U.3 |
| Q3 | ¿La regla de recall por clase es estricta? | a) Estricta: la media no baja nada · b) Tolera bajar 1/n (una foto) por clase | a: perder una señal es el fallo más caro del producto | Nada: T4 implementa a; b es un cambio de una línea |
| Q4 | ¿Dónde se guardan las fotos de clientas y hasta cuándo? | a) Drive del proyecto fuera del repo, hasta revocación o 2027-11-30 · b) Otra ubicación o plazo | a: es la ubicación que ya usa el README §7 | Recogida de fotos (cambio futuro) |
| Q5 | ¿Revisión legal antes de recoger fotos? | a) Sí, antes de la primera foto · b) No | a: dato de salud y biométrico, ley con entrada en vigor el 2026-12-01 sin verificar | Recogida de fotos (cambio futuro) |
| Q6 | ¿Quién etiqueta? | a) Profesional de la salud (podología o dermatología), con nombre y fecha · b) Manicurista del salón | a: las clases son señales clínicas; una etiqueta no clínica invalida el test | Etiquetado (cambio futuro) |
