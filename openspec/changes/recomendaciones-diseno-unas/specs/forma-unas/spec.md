# Spec Delta

## Purpose
Forma de las uñas de la clienta decidida por una CNN entrenada con las
etiquetas de `instagram_disenos` (muestra + lote A + lote B), con abstención,
exclusión de clases raras por umbral y un campo aditivo en
`POST /vision/analizar`. Ningún fallo de la CNN deja a una clienta sin
resultado ni sin recomendaciones.

## ADDED Requirements

### Requirement: Exclusión de clases raras
El entrenamiento de la CNN de forma y la agregación de reglas SHALL leer un único umbral de `config.toml` (valor inicial 30, con su razón escrita al lado) y SHALL excluir toda forma con menos imágenes aptas que el umbral en el archivo de etiquetas. Una clase excluida MUST NOT estar entre las clases del modelo exportado y MUST tener `recomendaciones: []` en `por_forma`. Ningún nombre de forma SHALL estar codificado en esa regla. Cada proceso SHALL registrar en su salida cada clase excluida con su conteo y el umbral. El validador de etiquetas MUST seguir aceptando todas las formas de `FormaEtiqueta`, incluida `stiletto`.

#### Scenario: Stiletto con 7 fotos
- **WHEN** las etiquetas tienen 7 imágenes aptas `stiletto` y el umbral es 30
- **THEN** las clases del modelo exportado no incluyen `stiletto`, `por_forma.stiletto.recomendaciones` es `[]`, sus imágenes con diseño cuentan en `general`, y la salida de ambos procesos contiene «stiletto», «7» y «30»

#### Scenario: Readmisión por datos
- **WHEN** en etiquetas sintéticas `stiletto` tiene 30 imágenes aptas, sin cambiar código
- **THEN** `stiletto` está entre las clases de entrenamiento y no aparece como excluida

#### Scenario: Umbral distinto
- **WHEN** en etiquetas sintéticas con almendra 568, ovalada 257, redonda 248, cuadrada 141, otra_forma 52 y stiletto 7 aptas se cambia el umbral a 200 en `config.toml`
- **THEN** quedan excluidas exactamente cuadrada, otra_forma y stiletto, sin cambiar código

#### Scenario: El validador no excluye
- **WHEN** se valida un archivo con registros `forma: "stiletto"` correctos
- **THEN** el validador lo acepta

#### Scenario: No se fusiona
- **WHEN** se prepara el dataset con stiletto excluida
- **THEN** ninguna imagen etiquetada `stiletto` aparece en la clase `otra_forma` ni en ninguna otra

### Requirement: Entrenamiento e instalación de la CNN de forma
La CNN de forma SHALL entrenarse con el pipeline existente de `services/vision` sobre las imágenes aptas de muestra, lote A y lote B (o muestra y lote A si se activa la contingencia de `design.md`) con forma en las 5 formas u `otra_forma`, menos las clases raras, excluyendo `no_determinable`. Antes de preparar el dataset, el archivo de etiquetas SHALL pasar el validador oficial. La partición SHALL agrupar casi-duplicados para que no queden en particiones distintas. Test SHALL leerse una sola vez. El modelo exportado SHALL instalarse siempre que cargue: ninguna métrica de test MUST bloquear su instalación ni el análisis. La FICHA SHALL registrar conteos por lote, clase y partición, clases excluidas, el umbral calibrado, precisión y cobertura de las aceptadas en val a 0,50, 0,60, 0,70 y al umbral calibrado, matriz de confusión, precisión y cobertura de test a `confianza_minima_forma`, y que estas métricas no miden fotos de clientas. La exportación SHALL copiar `confianza_minima_forma` de `config.toml` al `metadatos.json` del modelo.

#### Scenario: Sin fuga entre particiones
- **WHEN** dos imágenes pertenecen al mismo grupo de casi-duplicados
- **THEN** están en la misma partición

#### Scenario: Modelo con métricas bajas
- **WHEN** en test la precisión de las aceptadas es 0,60 y la cobertura 0,20
- **THEN** el modelo se exporta igual, con `metadatos.json` completo, y la FICHA registra esos números sin marcar el modelo como no instalable

#### Scenario: No determinable fuera
- **WHEN** se prepara el dataset de entrenamiento
- **THEN** ninguna imagen `no_determinable` ni no apta está en ninguna partición

#### Scenario: Etiquetas que no validan
- **WHEN** el archivo de etiquetas no pasa el validador oficial
- **THEN** la preparación del dataset termina con error y no escribe nada

#### Scenario: Confianza mínima en los metadatos
- **WHEN** `config.toml` tiene `confianza_minima_forma = 0.6` y se exporta el modelo
- **THEN** su `metadatos.json` contiene `confianza_minima_forma: 0.6`; cambiar el valor y regenerar `metadatos.json` no exige reentrenar

### Requirement: Forma en el análisis
`POST /vision/analizar` SHALL añadir `forma_unas` y `modelo_forma` con el shape de `design.md` sin cambiar ningún campo existente. Con estado `ok`, `forma_unas` SHALL calcularse con la CNN sobre la foto entera; con `no_concluyente`, `forma_unas` SHALL ser `null`. La clase más probable SHALL aceptarse como forma solo si su probabilidad es ≥ `confianza_minima_forma` del `metadatos.json` del modelo, y no es `otra_forma` ni está en `clases_no_fiables`. `forma_unas.forma` MUST NOT valer `otra_forma` ni una clase excluida. La foto MUST NOT guardarse.

#### Scenario: Forma reconocida
- **WHEN** el clasificador (simulado) da `ovalada` con 0,91 y `confianza_minima_forma` es 0,60
- **THEN** `forma_unas` es `{estado: "ok", motivo: null, forma: "ovalada", confianza: 0.91}`

#### Scenario: En el límite
- **WHEN** el clasificador da `cuadrada` con exactamente 0,60 y el mínimo es 0,60
- **THEN** `forma_unas.estado` es `ok` con `forma: "cuadrada"`

#### Scenario: Confianza baja
- **WHEN** la clase más probable queda en 0,59 con mínimo 0,60
- **THEN** `forma_unas` es `no_concluyente` con `confianza_baja`, `forma: null` y `confianza: null`

#### Scenario: Otra forma
- **WHEN** la clase predicha es `otra_forma` con confianza sobre el mínimo
- **THEN** `forma_unas` es `no_concluyente` con `motivo: "otra_forma"`

#### Scenario: Análisis no concluyente
- **WHEN** el análisis responde `no_concluyente` con `sin_mano`
- **THEN** `forma_unas` es `null` y el clasificador de forma no se ejecuta

#### Scenario: Invariantes
- **WHEN** se intenta construir `forma_unas` `ok` con `forma: null`, `no_concluyente` con `forma` o `ok` con `motivo`
- **THEN** la validación rechaza cada una

### Requirement: Garantía de resultado ante fallos de la CNN de forma
Ningún estado ni fallo del modelo de forma SHALL impedir que la API arranque, MUST producir un 5xx en `POST /vision/analizar` para una entrada válida, ni SHALL cambiar `estado`, uñas o reporte clínico respecto de un análisis sin CNN de forma. Un modelo ausente, que no carga, sin `confianza_minima_forma` en sus metadatos o con clases que no casan SHALL dar `forma_unas` `no_concluyente/modelo_no_entrenado` y `modelo_forma: null`. Una excepción al clasificar, una salida con NaN o que no es una distribución de probabilidad, o una clasificación de más de 2 s SHALL dar `no_concluyente/clasificacion_fallida`. `GET /salud` SHALL responder 200 sin marcar el servicio como no sano por el modelo de forma, informando solo si está cargado.

#### Scenario: Sin modelo
- **WHEN** el directorio del modelo de forma no existe
- **THEN** la API arranca, `POST /vision/analizar` con una foto válida responde 200 con `forma_unas.motivo = "modelo_no_entrenado"` y `modelo_forma: null`, y los tests actuales del análisis siguen pasando sin cambios

#### Scenario: Modelo corrupto o metadatos incompletos
- **WHEN** el `.tflite` de forma está truncado, o su `metadatos.json` no trae `confianza_minima_forma`
- **THEN** la API arranca, registra el motivo una vez en el log, y cada análisis `ok` trae `forma_unas.motivo = "modelo_no_entrenado"`

#### Scenario: El clasificador lanza una excepción
- **WHEN** el clasificador (simulado) lanza `RuntimeError` o `ValueError` en cada llamada
- **THEN** `POST /vision/analizar` responde 200 con `forma_unas.motivo = "clasificacion_fallida"` y el mismo `estado`, uñas y reporte clínico que con el modelo ausente

#### Scenario: Salida ilegible
- **WHEN** el clasificador devuelve un vector con NaN, o probabilidades que no suman 1 dentro de 0,01
- **THEN** la respuesta es 200 con `forma_unas.motivo = "clasificacion_fallida"`

#### Scenario: Clasificador lento
- **WHEN** el clasificador tarda 5 s
- **THEN** la respuesta llega en menos de 5 s con `forma_unas.motivo = "clasificacion_fallida"` y el resto del análisis completo

#### Scenario: Ninguna entrada válida termina en 5xx por la forma
- **WHEN** se envía cada foto de la suite actual de `POST /vision/analizar` con el modelo de forma ausente, lanzando excepción, devolviendo NaN y tardando 5 s
- **THEN** ninguna respuesta es 5xx y cada una tiene el mismo `estado` que con el modelo de forma correcto

#### Scenario: Recomendaciones generales con el modelo roto
- **WHEN** con el modelo de forma lanzando excepción se analiza una foto con resultado `ok` y se piden después las recomendaciones como lo hace la UI
- **THEN** `GET /recomendaciones/diseno` sin `forma` responde 200 con `estado: "ok"`, `base: "general"`, `motivo_general: "sin_forma"` y entre 1 y 3 recomendaciones, usando el artefacto de reglas versionado

#### Scenario: Salud independiente de la forma
- **WHEN** el modelo de forma está ausente o no carga
- **THEN** `GET /salud` responde 200, no marca el servicio como no sano e informa que el modelo de forma no está cargado; el modelo clínico se informa igual que hoy

### Requirement: Forma mostrada a la clienta
La pantalla de resultado SHALL mostrar la forma de `forma_unas` cuando es `ok` y, en cualquier otro caso (incluido un `forma_unas` ausente o roto), el texto de que no pudimos reconocerla con seguridad. MUST NOT mostrar la forma geométrica por uña, la marca «estimación poco fiable» ni la explicación del contorno.

#### Scenario: Forma por CNN
- **WHEN** el resultado trae `forma_unas.forma = "almendra"` y `forma_predominante: null`
- **THEN** el resumen dice almendra y ninguna uña muestra una etiqueta de forma

#### Scenario: Respuesta sin el campo
- **WHEN** el resultado `ok` no trae `forma_unas` (API antigua)
- **THEN** el resumen dice que no pudimos reconocer la forma y la pantalla no falla
