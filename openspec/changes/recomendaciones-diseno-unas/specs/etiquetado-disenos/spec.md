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
Cada imagen etiquetada SHALL tener un registro con el shape `EtiquetaImagen` de `design.md`, en un archivo versionado que reúne la muestra y los lotes A y B. Un validador SHALL rechazar el archivo si algún registro viola el shape o sus invariantes, si un sha256 se repite, si aparece un campo extra, si `criterios` no es `"2026-12-01"`, si `etiquetado_por` no es `"claude"` o si `publicable` es `true` en una imagen no apta. `publicable = true` MUST NOT exigir ningún valor de `etiquetado_por`. `bien_hecha` MUST NOT guardarse: se calcula desde `calidad`. Todas las formas de `FormaEtiqueta` SHALL aceptarse, incluidas las clases raras.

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

#### Scenario: Conversión de publicable y etiquetado_por
- **WHEN** se valida el archivo versionado tras incorporar la muestra y los lotes A y B
- **THEN** toda imagen apta tiene `publicable: true` salvo las retiradas a mano (al menos `32a668eb…`), todos los registros tienen `etiquetado_por: "claude"` (incluidos los 5 de la muestra corregidos en U.3), y la FICHA da el número de retiradas y los conteos por lote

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
La agregación SHALL producir, a partir del archivo de etiquetas, un artefacto `ReglasDiseno` según `design.md` (qué imágenes cuentan, exclusión de clases raras, `n ≥ 5`, `N(f) ≥ 20`, ranking, máximo 3, sin `otro`) con hasta 6 fotos por recomendación según la selección de fotos de `design.md`. El resultado SHALL ser el mismo byte a byte para el mismo archivo de etiquetas y el mismo umbral. `version` SHALL incluir los primeros 12 hex del sha256 del archivo de etiquetas.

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
Las migraciones SHALL crear un bucket `referencias-diseno` privado, con límite de 1 MB por objeto y solo `image/jpeg`. Ninguna política SHALL permitir a `anon` ni a `authenticated` (incluido el personal) listar, leer, firmar URL, subir, reemplazar ni borrar objetos de ese bucket; solo la clave de servicio, que se salta la RLS, firma. La migración SHALL tener rollback.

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
La subida SHALL considerar solo las imágenes `apta: true` y `publicable: true`, SHALL convertir cada una a JPEG de calidad 80 con el lado mayor ≤ 1080 px, corrigiendo la orientación EXIF y sin ningún metadato (EXIF, XMP, GPS), y SHALL subirla como `insta/<sha256>.jpg`. Antes de subir nada SHALL calcular el total y MUST abortar sin subir ninguna si supera 500 MB. Volver a ejecutarla MUST NOT volver a subir objetos que ya existen. La clave de servicio SHALL leerse de una variable de entorno y MUST NOT aparecer en la salida ni en logs.

#### Scenario: Sin metadatos
- **WHEN** se sube una imagen con EXIF y GPS
- **THEN** la copia descargada no tiene EXIF, XMP ni GPS, y su lado mayor es ≤ 1080 px

#### Scenario: Tope superado
- **WHEN** el total calculado de las copias es 501 MB
- **THEN** la subida termina con error antes de enviar el primer objeto

#### Scenario: Reejecución
- **WHEN** se ejecuta la subida dos veces seguidas
- **THEN** la segunda no sube ningún objeto y el número de objetos del bucket no cambia

#### Scenario: Fotos del artefacto presentes
- **WHEN** termina la subida y se cargan las reglas vigentes
- **THEN** todo sha256 de cualquier lista `fotos` existe en el bucket
