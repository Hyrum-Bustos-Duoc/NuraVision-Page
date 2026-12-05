# Spec Delta

## Purpose
Preparación del dataset de capturas de Instagram: qué se ignora en Git, qué se
etiqueta y con qué shape, cómo se prepara el dataset de la CNN de forma, cómo
se agregan las etiquetas en reglas con fotos y cómo se guardan las copias en
un bucket privado que solo la API puede firmar.

## ADDED Requirements

### Requirement: Datos fuera del control de versiones
El repositorio SHALL ignorar la carpeta `datasets/` de la raíz, todo archivo `*.zip` y todo archivo `*.xlsx`, y MUST NOT ignorar los archivos de `services/vision/datasets/`.

#### Scenario: Zips y carpeta de la raíz
- **WHEN** se ejecuta `git check-ignore` sobre `insta-dataset.zip`, `datasets/Nail.zip`, `datasets/cualquier/foto.jpg` y `cualquier/ruta/hoja.xlsx`
- **THEN** los cuatro salen ignorados

#### Scenario: Etiquetas versionables
- **WHEN** se ejecuta `git check-ignore` sobre `services/vision/datasets/README.md` y sobre un archivo de etiquetas nuevo dentro de `services/vision/datasets/`
- **THEN** ninguno sale ignorado

### Requirement: Registro de etiquetas
Cada imagen etiquetada SHALL tener un registro con el shape `EtiquetaImagen` de `design.md`, en un archivo versionado que reúne la muestra y los lotes A y B. Un validador SHALL rechazar el archivo si algún registro viola el shape o sus invariantes, si un sha256 se repite, si aparece un campo extra, si `lote` no es uno de `"muestra"`, `"a"` o `"b"` (constante `LOTES` del validador), si `criterios` no es `"2026-12-01"`, si `etiquetado_por` no es `"claude"` o si `publicable` es `true` en una imagen no apta. Regla única sobre `publicable`: `publicable = true` solo exige `apta = true`; MUST NOT exigir `con_diseno` ni ningún valor de `etiquetado_por`. `bien_hecha` MUST NOT guardarse: se calcula desde `calidad`. Todas las formas de `FormaEtiqueta` SHALL aceptarse, incluidas las clases raras.

#### Scenario: Imagen no apta
- **WHEN** un registro tiene `apta: false` y `motivo_no_apta: "sin_unas_visibles"`
- **THEN** el validador lo acepta solo si `forma`, `diseno` y `calidad` son `null`, `categorias` es `[]` y `publicable` es `false`

#### Scenario: Con diseño sin categoría
- **WHEN** un registro tiene `diseno: "con_diseno"` y `categorias: []`, o 4 categorías, o una categoría repetida
- **THEN** el validador lo rechaza

#### Scenario: Criterios antiguos
- **WHEN** un registro tiene `criterios: "2026-11-17"`
- **THEN** el validador lo rechaza

#### Scenario: Campo extra
- **WHEN** un registro trae `archivo`, `usuario` o `nota`
- **THEN** el validador lo rechaza

#### Scenario: Bien hecha calculada
- **WHEN** los criterios son `true, true, true, true` / `true, false, null, true` / `true, null, true, true`
- **THEN** `bien_hecha` vale `true` / `false` / `null`

#### Scenario: Etiquetado por
- **WHEN** un registro apto tiene `etiquetado_por: "usuario"`, o `etiquetado_por: "claude"` con `publicable: true`
- **THEN** el validador rechaza el primero y acepta el segundo

#### Scenario: Publicable solo exige apta
- **WHEN** un registro tiene `apta: true`, `diseno: "sin_diseno"`, `categorias: []` y `publicable: true`; otro tiene `apta: false` y `publicable: true`
- **THEN** el validador acepta el primero y rechaza el segundo

#### Scenario: Lote
- **WHEN** un registro tiene `lote: "a"`, `"b"` o `"muestra"`; otro tiene `lote: "resto"` o `"A"`
- **THEN** el validador acepta los tres primeros y rechaza los dos últimos

#### Scenario: Conversión de lote, publicable y etiquetado_por
- **WHEN** se valida el archivo versionado tras incorporar la muestra y los lotes A y B
- **THEN** los 100 registros de la muestra tienen `lote: "muestra"`, los del lote A `"a"` y los del lote B `"b"`; ningún registro tiene `"resto"`; toda imagen apta tiene `publicable: true` salvo las retiradas a mano (al menos `32a668eb…`); todos los registros tienen `etiquetado_por: "claude"` (incluidos los 5 de la muestra corregidos en U.3); y la FICHA da el número de retiradas y los conteos por lote, que coinciden con contar `lote` en el archivo

### Requirement: Preparación del dataset de forma
La preparación SHALL leer el zip y el archivo de etiquetas y SHALL escribir, en un directorio nuevo y vacío fuera del repositorio, las imágenes aptas con `forma` entrenable en el layout que ya espera el pipeline, nombradas por sha256. MUST negarse a escribir dentro del repositorio o en un directorio no vacío, MUST rechazar entradas del zip con ruta absoluta o con `..`, MUST comprobar el tamaño descomprimido declarado antes de escribir y MUST NOT ejecutar nada del zip. Un sha256 del archivo de etiquetas que no esté en el zip SHALL hacer fallar la preparación.

#### Scenario: Directorio dentro del repo
- **WHEN** el destino está dentro del repositorio o ya contiene archivos
- **THEN** la preparación termina con error y no escribe nada

#### Scenario: Entrada peligrosa
- **WHEN** el zip (sintético) contiene una entrada `../fuera.jpg` o `/tmp/x.jpg`
- **THEN** esa entrada no se escribe y aparece contada como rechazada en el resumen, sin su nombre

#### Scenario: Etiqueta sin imagen
- **WHEN** el archivo de etiquetas tiene un sha256 que ninguna entrada del zip produce
- **THEN** la preparación termina con error y lo cuenta, sin escribir el dataset

#### Scenario: Duplicados exactos
- **WHEN** dos entradas del zip tienen el mismo sha256
- **THEN** se escribe una sola imagen

### Requirement: Agregación en reglas
La agregación SHALL producir, a partir del archivo de etiquetas, un artefacto `ReglasDiseno` según `design.md` (qué imágenes cuentan, exclusión de clases raras, `n ≥ 5`, `N(f) ≥ 20`, ranking, máximo 3, sin `otro`) con hasta 6 fotos por recomendación según la selección de fotos de `design.md`. El artefacto SHALL escribirse en `services/api/app/vision/reglas_diseno.json` (única ruta que llega a la imagen de Render sin tocar el `Dockerfile`). El resultado SHALL ser el mismo byte a byte para el mismo archivo de etiquetas y el mismo umbral, y MUST NOT contener fecha de generación ni otro dato del reloj. `version` SHALL ser `"<criterios>+<primeros 12 hex del sha256 del archivo de etiquetas>"` (p. ej. `"2026-12-01+3fa9c01b2d4e"`). El ranking SHALL calcularse sobre `n/N` y afinidad exactos, redondeando solo al escribir, con desempate final por `categoria` ascendente. `nombre` y `descripcion` SHALL cumplir el tipo `Texto` existente de la API.

#### Scenario: Soporte mínimo
- **WHEN** en etiquetas sintéticas `cuadrada` tiene 35 imágenes con diseño y `pedreria_3d` aparece en 4
- **THEN** `pedreria_3d` no está en la lista de `cuadrada`

#### Scenario: Forma con pocas imágenes con diseño
- **WHEN** `redonda` tiene 40 imágenes aptas (no es rara) pero solo 19 con diseño, todas con `francesa`
- **THEN** la lista de `redonda` es `[]` y esas 19 cuentan en `general`

#### Scenario: Otro y formas fuera de clase
- **WHEN** 30 imágenes tienen solo la categoría `otro` y 10 tienen `forma: otra_forma`
- **THEN** `otro` no aparece en ninguna lista y las 10 cuentan en `general` pero no en `por_forma`

#### Scenario: Ranking y empate
- **WHEN** en `ovalada` `francesa` y `glitter` tienen la misma frecuencia y `glitter` mayor afinidad
- **THEN** `glitter` va antes que `francesa`

#### Scenario: Empate total y valores exactos
- **WHEN** en `ovalada` `glitter` y `francesa` tienen la misma `n` y la misma afinidad exacta; y en `cuadrada` `degradado` y `cromado` tienen la misma `n` y afinidades exactas 1,244 y 1,236 (ambas 1,24 al redondear a 2 decimales)
- **THEN** en `ovalada` `francesa` va antes que `glitter` (orden de `categoria`); en `cuadrada` `degradado` va antes que `cromado` aunque las dos se escriban con `afinidad: 1.24` (con valores redondeados el desempate por `categoria` las invertiría)

#### Scenario: Determinismo
- **WHEN** se ejecuta la agregación dos veces, en días distintos, con el mismo archivo de etiquetas y el mismo umbral
- **THEN** los dos archivos son idénticos byte a byte y `version` empieza por `"2026-12-01+"` seguido de 12 hex en minúsculas

#### Scenario: Fotos elegidas
- **WHEN** `francesa` en `ovalada` tiene 9 candidatas publicables, 4 con `bien_hecha = true`
- **THEN** su lista `fotos` tiene 6 sha256: primero las 4 `bien_hecha = true` en orden ascendente, después 2 de las siguientes en el orden de `design.md`

#### Scenario: Sin repetir en una lista
- **WHEN** una imagen ovalada lleva `francesa` y `glitter` y ambas están en la lista de `ovalada`
- **THEN** su sha256 aparece en las fotos de una sola de las dos (la de mejor ranking)

#### Scenario: Retirada
- **WHEN** una imagen tiene `publicable: false`
- **THEN** cuenta en las frecuencias y su sha256 no aparece en ninguna lista `fotos`

### Requirement: Bucket privado de referencias
Las migraciones SHALL crear (migración `0026_bucket_referencias_diseno.sql`, escrita el 2026-12-04) un bucket `referencias-diseno` privado, con límite de 1 MB por objeto y solo `image/jpeg`. Ninguna política SHALL permitir a `anon` ni a `authenticated` (incluido el personal) listar, leer, firmar URL, subir, reemplazar ni borrar objetos de ese bucket; solo la clave de servicio, que se salta la RLS, firma. La migración SHALL tener rollback.

#### Scenario: Cliente anónimo
- **WHEN** con la clave anónima se lista el bucket, se descarga `insta/<sha256>.jpg` o se pide una URL firmada
- **THEN** las tres operaciones fallan o devuelven una lista vacía

#### Scenario: Personal autenticado
- **WHEN** una cuenta con `es_staff()` verdadero intenta las mismas operaciones y además subir un archivo
- **THEN** todas fallan

#### Scenario: URL firmada por la clave de servicio
- **WHEN** con la clave de servicio se firma `insta/<sha256>.jpg` de un objeto existente por 3600 s
- **THEN** la URL descarga la imagen sin autenticación hasta que caduca, y después responde error

#### Scenario: Objeto grande o de otro tipo
- **WHEN** con la clave de servicio se sube un JPEG de 1,5 MB o un PNG
- **THEN** Storage lo rechaza

### Requirement: Copias comprimidas
La subida SHALL considerar solo los sha256 que aparecen en alguna lista `fotos` del artefacto de reglas vigente (como mucho 108; todos son aptos y publicables por construcción), no todas las aptas (decisión 17 de `design.md`). SHALL convertir cada una a JPEG de calidad 80 con el lado mayor ≤ 1080 px, corrigiendo la orientación EXIF y sin ningún metadato (EXIF, XMP, GPS), y SHALL subirla como `insta/<sha256>.jpg` con cabecera `Content-Type: image/jpeg` explícita (el bucket solo admite `image/jpeg` y Storage responde 415 sin ella). Antes de subir nada SHALL calcular el total y MUST abortar sin subir ninguna si supera 500 MB. Volver a ejecutarla MUST NOT volver a subir objetos que ya existen. La clave de servicio SHALL leerse de una variable de entorno y MUST NOT aparecer en la salida ni en logs.

#### Scenario: Sin metadatos
- **WHEN** se sube una imagen con EXIF y GPS
- **THEN** la copia descargada no tiene EXIF, XMP ni GPS, y su lado mayor es ≤ 1080 px

#### Scenario: Tope superado
- **WHEN** el total calculado de las copias es 501 MB
- **THEN** la subida termina con error antes de enviar el primer objeto

#### Scenario: Reejecución
- **WHEN** se ejecuta la subida dos veces seguidas
- **THEN** la segunda no sube ningún objeto y el número de objetos del bucket no cambia

#### Scenario: Solo las fotos del artefacto
- **WHEN** las etiquetas (sintéticas) tienen 50 imágenes aptas y publicables y el artefacto usa 12 sha256 distintos en sus listas `fotos`
- **THEN** la subida envía exactamente esos 12 objetos, cada uno con `Content-Type: image/jpeg`

#### Scenario: Fotos del artefacto presentes
- **WHEN** termina la subida y se cargan las reglas vigentes
- **THEN** todo sha256 de cualquier lista `fotos` existe en el bucket
