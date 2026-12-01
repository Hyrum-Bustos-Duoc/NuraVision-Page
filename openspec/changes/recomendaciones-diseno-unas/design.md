# Design

## Context

- `POST /vision/analizar` ya devuelve `forma_predominante`: la forma fiable
  más repetida entre las uñas de la foto, o `null` si no hay ninguna o hay
  empate. Solo `cuadrada`, `redonda` y `ovalada` pueden ser fiables, así que
  `forma_predominante` nunca vale `almendra` ni `stiletto`
  (`services/api/app/vision/unas.py`, `etiquetas-forma.md` §4). `ovalada` es
  el caso principal (decisión del dueño del 2026-12-01).
- El frontend ya tiene un bloque expandible accesible tras un botón
  (`ReporteClinico`, que reutiliza el patrón de `EditorCarrusel`): monta el
  contenido solo al expandir y no persiste nada en el navegador. El bloque de
  recomendaciones reutiliza ese patrón.
- El frontend ya resuelve respuestas rotas del servicio en un único punto
  (`clinicoDe`). Las recomendaciones siguen el mismo criterio.
- El frontend ya carga los servicios activos de Supabase (`useServicios`,
  ordenados por nombre) y ya sabe abrir la reserva con un servicio elegido
  (`useIniciarReserva(servicioId)`: el asistente arranca en la elección de
  profesional y reemplaza el borrador). Los servicios enlazados reutilizan las
  dos cosas.
- `servicios.id` es bigint identity, sin slug. Los datos de producción no
  coinciden con los de las migraciones (0023 lo documenta para productos);
  0021 resuelve `productos.servicio_id` por patrón `ilike` sobre el nombre, sin
  fallar si no hay coincidencia.
- `servicios` ya tiene lectura pública (0002) y gestión por `es_staff()`
  (0010). Una columna nueva hereda las dos sin políticas nuevas.
- El arnés de `services/vision` (`entrenamiento/arnes.py`) ya pasa una carpeta
  de fotos por el análisis real del servicio, en proceso, se niega a leer o
  escribir dentro del repositorio y solo imprime conteos.
- El único bucket versionado (`contenido`, migración 0014) es público y se lee
  por URL pública sin política SELECT. Esa migración advierte que las
  políticas de `storage.objects` se suman por OR y que una política creada
  desde el dashboard sin filtrar por bucket abre cualquier bucket.
- `services/vision` ya usa Pillow para decodificar, corregir el EXIF y
  normalizar imágenes.
- `insta-dataset.zip`: 2.435 capturas, 1.181.532.857 bytes, en la raíz del
  repositorio, ignorado por `*.zip`, sin versionar y sin que ningún código lo
  lea. **Este cambio no lo abrió**: su contenido se conoce cuando la tarea 3.1
  lo recorre.

## Goals / Non-Goals

**Goals**
- Recomendar hasta 3 categorías de diseño a partir de la forma predominante,
  con un respaldo general cuando la forma no sirve.
- Mostrar en cada categoría hasta 3 fotos de inspiración revisadas a mano,
  servidas desde Supabase Storage y retirables sin desplegar.
- Enlazar en cada categoría los servicios activos que la realizan, con acceso
  directo a la reserva.
- Etiquetas reproducibles y auditables, versionadas sin imágenes ni datos de
  terceros.
- Saber cuánto coincide el pipeline de forma con la forma vista a ojo en este
  tipo de fotos.

**Non-Goals**
- Mostrar fotos no revisadas, o cualquier foto al personal desde el panel.
- Detectar el diseño que lleva hoy la clienta.
- Mejorar la fiabilidad de almendra y stiletto.
- Enlazar productos de la tienda.
- Editar las reglas, las fotos publicadas o el mapeo de servicios desde el
  panel de administración.
- Arreglar el bloque «Servicios recomendados» existente (premisa 8 de
  `proposal.md`).

## Rebanadas

Cada una entrega algo usable por sí sola:

| Rebanada | Entrega | Tareas |
|---|---|---|
| R1. Criterio validado | Etiquetas de 100 imágenes validadas por el usuario y el acuerdo pipeline↔ojo medido. El zip fuera del repositorio | U.1, U.3, U.7, 2.1, 3.1–3.3 |
| R2. Recomendación visible | La clienta ve, con las reglas de la muestra, las categorías con su texto, sus fotos desde Supabase y los servicios con enlace a la reserva | U.5, U.6, U.8, U.9, 1.1, 3.4, 3.7, 4.3, 4.4, 5.3, 6.1, 7.1, 8.1–8.5, 9.x |
| R3. Reglas con el dataset completo | Las mismas pantallas con las reglas y las fotos de las ~2.435 imágenes | 3.5, U.4, y de nuevo 3.4, U.5, U.9 |
| R4. Archivo privado | Copias comprimidas de todas las imágenes aptas en el bucket privado | 4.1, 5.1, 3.6, U.10 |

- R2 depende de R1: las fotos y las reglas salen de las etiquetas de la
  muestra. Con 100 imágenes casi todo saldrá `general` y habrá pocas fotos por
  categoría; es esperado y el contrato no cambia al pasar a R3.
- Dentro de R2, las fotos dependen de U.5 (revisión) y U.6 (autorización para
  publicar). Si se retrasan, R2 se entrega sin fotos: `fotos: []` es un valor válido y la UI
  ya lo cubre. Texto y servicios no esperan a U.6.
- R4 no bloquea a ninguna. Espera a R3 porque solo se archivan las aptas.

## Contrato de datos

Es lo primero que se acuerda. Pydantic en `services/api`, la validación de la
agregación en `services/vision`, TypeScript en el dominio de `analisis` y de
`servicios`, y SQL de `servicios` describen los mismos objetos. nv-contracts
los revisa antes (1.1) y después (9.2).

### Identificadores

```
Forma            = "almendra" | "cuadrada" | "ovalada" | "redonda" | "stiletto"   # ya existe
FormaEtiqueta    = Forma | "otra_forma" | "no_determinable"
CategoriaDiseno  = "color_solido" | "francesa" | "degradado" | "glitter"
                 | "cromado" | "arte_a_mano" | "pedreria_3d" | "otro"
CategoriaRecomendable = CategoriaDiseno sin "otro"                                 # 7 valores
MotivoNoApta     = "sin_unas_visibles" | "collage" | "no_es_foto_de_unas" | "duplicada"
Sha256           = string de 64 caracteres [0-9a-f]
```

Definiciones de etiquetado (las aplica quien etiqueta, Claude o el usuario):

| Categoría | Qué cuenta |
|---|---|
| `color_solido` | Un solo color de esmalte por uña, sin decoración. Incluye nude y un color distinto por uña |
| `francesa` | Punta de otro color que la base, incluida la francesa de color y la micro francesa |
| `degradado` | Transición continua entre colores (ombré, baby boomer) |
| `glitter` | Purpurina o brillo en partículas, en toda la uña o en parte |
| `cromado` | Acabado espejo, metálico, perlado o aurora |
| `arte_a_mano` | Dibujos, líneas, flores, patrones, marmolado o animal print. Incluye calcomanías: a ojo no se distinguen de lo pintado |
| `pedreria_3d` | Strass, piedras, relieve o apliques |
| `otro` | Con diseño que no encaja en ninguna. **Nunca se recomienda** |

- `sin_diseno`: uña natural o con brillo transparente, sin color ni
  decoración. Cualquier color es `con_diseno` con al menos `color_solido`.
- Una imagen `con_diseno` lleva entre 1 y 3 categorías, sin repetir.
- `forma`: la forma predominante de las uñas visibles. `otra_forma` para las
  que no son ninguna de las 5 (bailarina/coffin, squoval).
  `no_determinable` si no se ven bien las puntas.
- `motivo_no_apta`: `sin_unas_visibles`, `collage` (varias manos o diseños
  distintos en la misma captura), `no_es_foto_de_unas` (texto, promoción,
  rostro) y `duplicada` (la misma publicación ya está etiquetada con otro
  sha256).
- `publicable`: `true` solo si **el usuario** miró la copia comprimida tal
  como se va a mostrar y no hay en ella ningún rostro (completo o parcial),
  username, `@`, marca de agua, logo, texto con nombre de cuenta ni otra
  persona identificable. Ante la duda, `false`. Claude nunca la pone en
  `true`. No se recorta: una imagen con cualquiera de esos elementos se
  descarta (ver «Alternativas descartadas» en `proposal.md`).

### Registro de etiqueta (uno por imagen, versionado)

```
EtiquetaImagen {
  sha256: Sha256                 # del archivo original dentro del zip
  lote: "muestra" | "resto"
  apta: boolean
  motivo_no_apta: MotivoNoApta | null      # no null si y solo si apta = false
  forma: FormaEtiqueta | null              # null si y solo si apta = false
  diseno: "con_diseno" | "sin_diseno" | null   # null si y solo si apta = false
  categorias: CategoriaDiseno[]            # 1..3 sin repetir si con_diseno; [] en otro caso
  calidad: {                               # null si y solo si apta = false
    esmalte_parejo: boolean | null         # null = no evaluable; siempre null si sin_diseno
    cuticula_limpia: boolean | null
    bordes_limpios: boolean | null
    forma_simetrica: boolean | null
  } | null
  publicable: boolean                      # NUEVO 2026-12-01; true exige apta = true y diseno = "con_diseno"
  etiquetado_por: "claude" | "usuario"     # "usuario" si el usuario cambió algún campo
  criterios: string                        # fecha AAAA-MM-DD de la versión de estas definiciones; hoy "2026-12-01"
}
```

- **`bien_hecha` no se guarda: se calcula.** `true` si los 4 criterios son
  `true`; `false` si alguno es `false`; `null` en otro caso.
- **Lo que el registro no puede contener:** nombre de archivo, ruta, username,
  texto libre, descripción de personas ni ningún dato de la captura además de
  las etiquetas. Un validador rechaza cualquier campo que no esté en este
  shape.
- No hay registros con criterios `2026-11-17` (3.2 no se había ejecutado el
  2026-12-01), así que `publicable` es obligatorio desde el primer registro.
- El sha256 del zip completo y la lista de los 100 sha256 de la muestra quedan
  en la ficha del dataset.

### Artefacto de reglas (salida de la agregación)

```
ReglasDiseno {
  version: string            # "AAAA-MM-DD+<primeros 12 hex del sha256 del archivo de etiquetas>"
  imagenes: { etiquetadas: int, aptas: int, con_diseno: int, publicables: int }
  categorias: { [c in CategoriaRecomendable]: { nombre: string, descripcion: string } }  # 7, textos no vacíos
  por_forma: { [f in Forma]: { imagenes_con_diseno: int, recomendaciones: Recomendacion[] } }  # las 5 formas, siempre
  general: Recomendacion[]
}

Recomendacion {
  categoria: CategoriaRecomendable
  frecuencia: number             # n(f,c) / N(f), 0..1, 3 decimales
  afinidad: number               # frecuencia / frecuencia general de c, >= 0, 2 decimales
  imagenes: int                  # n(f,c), >= 5
  fotos: Sha256[]                # NUEVO 2026-12-01; 0..3, sin repetir dentro de la misma lista
}
```

Definiciones, con valores fijos (no configurables):

- Cuentan solo las imágenes `apta`, `con_diseno` y con `forma` entre las 5
  clases. `otra_forma` y `no_determinable` cuentan en `general`, no en
  `por_forma`.
- `N(f)` = imágenes que cuentan con forma `f`; `n(f,c)` = de ellas, las que
  incluyen `c`. En `general`, `N` y `n` sobre todas las imágenes que cuentan.
- **Soporte mínimo**: una categoría entra en una lista solo si `n ≥ 5`.
- **Datos suficientes para una forma**: `N(f) ≥ 20`. Con menos, la lista de
  esa forma es `[]`.
- **Ranking**: por `frecuencia` descendente; empate por `afinidad`
  descendente y después por id de categoría. Máximo 3. (Q3)
- Filtro de calidad para el cálculo: ninguno (Q2).
- **Fotos de una recomendación**: candidatas = imágenes que cuentan para esa
  lista (de la forma `f` en `por_forma[f]`; cualquiera en `general`), que
  incluyen la categoría y tienen `publicable = true`. Orden: `bien_hecha`
  `true`, después `null`, después `false`; empate por sha256 ascendente. Se
  recorren las recomendaciones de la lista en orden de ranking y cada una toma
  las 3 primeras candidatas que no haya tomado ya otra recomendación de la
  misma lista. Así una foto con francesa y glitter no sale dos veces en el
  mismo bloque.

### Mapeo categoría → servicio (SQL)

```
servicios.categorias_diseno  text[]  not null  default '{}'
  -- cada elemento ∈ CategoriaRecomendable; un valor fuera de las 7 (incluido "otro") se rechaza
```

- Sin políticas nuevas: hereda «lectura pública de servicios» (0002) y la
  gestión por `es_staff()` (0010).
- Los valores iniciales se cargan en la misma migración resolviendo cada
  servicio por patrón `ilike` sobre el nombre, como 0021, sin fallar si un
  patrón no coincide. La migración termina con una consulta de comprobación
  que lista, por categoría, cuántos servicios activos la realizan; una
  categoría con 0 se informa al usuario. El mapeo concreto es Q6.
- Guardar un servicio desde el panel no toca la columna (el formulario no la
  conoce); editarla es una sentencia SQL revisada.

**TypeScript (`servicios`)**: `Servicio` gana `categoriasDiseno:
CategoriaRecomendable[]`. El mapper descarta los valores desconocidos y los
repetidos, y trata `null` o un valor que no es lista como `[]`.

### Fotos publicadas (Storage)

- Bucket `inspiracion-diseno`: `public = true`, 1 MB por objeto, solo
  `image/jpeg`. **Ninguna política** en `storage.objects` para este bucket:
  la lectura va por URL pública (como `contenido`), y sin política SELECT
  nadie lo lista por la API; sin políticas de escritura solo sube o borra la
  clave de servicio.
- Ruta del objeto: `insta/<sha256>.jpg`. El frontend construye la URL con el
  cliente de Supabase que ya tiene (`getPublicUrl`); la API nunca conoce
  Supabase.
- Cada objeto se sube con `cache-control: max-age=3600`.
- Contenido del bucket = exactamente los sha256 que referencia el artefacto de
  reglas vigente, todos con `publicable = true` en las etiquetas versionadas.
  La subida es una sincronización: sube las que faltan y **borra las que el
  artefacto ya no referencia o ya no son publicables**. Ese borrado es el
  mecanismo de retirada.

### Contrato de respuesta: `RecomendacionesDiseno`

Entrada: solo `forma: Forma | null`, en `GET /recomendaciones/diseno` con
`forma` como parámetro opcional (Q1 = a). **Nunca una imagen, un recorte ni
coordenadas.** Una `forma` que no es una de las 5 responde 400 con
`{codigo: "forma_invalida", detalle}`, el shape de error que ya usa el
servicio.

```
RecomendacionesDiseno {
  estado: "ok" | "sin_datos"
  base: "forma" | "general" | null
  motivo_general: "sin_forma" | "pocos_datos_forma" | null
  forma: Forma | null                     # eco de la entrada
  recomendaciones: RecomendacionPublica[] # 1..3 si ok; [] si sin_datos
  aviso: string                           # no vacío
  version_reglas: string | null           # null si no hay reglas cargadas
}

RecomendacionPublica = Recomendacion + { nombre: string, descripcion: string }   # textos no vacíos; incluye fotos
```

Texto fijo de `aviso`:
«Sugerencias orientativas según los diseños más frecuentes en publicaciones de
uñas. No evalúan el estado de tus uñas ni reemplazan la asesoría de tu
manicurista.»

**Regla de selección** (en este orden):

| Situación | `estado` | `base` | `motivo_general` | `recomendaciones` |
|---|---|---|---|---|
| Sin reglas cargadas, o reglas inválidas | `sin_datos` | `null` | `null` | `[]` |
| `forma` presente y su lista no vacía | `ok` | `forma` | `null` | la lista de esa forma |
| `forma` presente y su lista vacía, `general` no vacía | `ok` | `general` | `pocos_datos_forma` | `general` |
| `forma = null`, `general` no vacía | `ok` | `general` | `sin_forma` | `general` |
| `general` vacía (y no aplica ninguna fila anterior) | `sin_datos` | `null` | `null` | `[]` |

Las fotos viajan con la lista elegida: con `base: general` son las de
`general`, aunque la forma pedida sea `ovalada`.

**TypeScript (espejo, unión discriminada):**

```ts
type RecomendacionesDiseno =
  | { estado: 'ok'; base: 'forma'; motivo_general: null; forma: Forma; recomendaciones: RecomendacionPublica[]; aviso: string; version_reglas: string }
  | { estado: 'ok'; base: 'general'; motivo_general: 'sin_forma' | 'pocos_datos_forma'; forma: Forma | null; recomendaciones: RecomendacionPublica[]; aviso: string; version_reglas: string }
  | { estado: 'sin_datos'; base: null; motivo_general: null; forma: Forma | null; recomendaciones: []; aviso: string; version_reglas: string | null }
```

**Resolución en el frontend (un único punto, como `clinicoDe`):** una
respuesta con `estado` desconocido, un `ok` sin recomendaciones, o cualquier
recomendación sin `nombre` o `descripcion` de texto no vacío se trata entera
como `sin_datos`. Un `aviso` vacío o que no es texto se reemplaza por el texto
fijo. Un `motivo_general` desconocido usa el texto genérico de «general».
`fotos` ausente o que no es lista vale `[]`; un elemento que no es un sha256
válido se descarta (sin descartar la recomendación); como mucho se usan los 3
primeros. La UI no lee `frecuencia`, `afinidad` ni `imagenes`.

**Vista por categoría (solo frontend, no viaja):**

```
CategoriaVista {
  categoria: CategoriaRecomendable
  nombre: string
  descripcion: string
  fotos: string[]                       # URL públicas de inspiracion-diseno, 0..3
  servicios: { id: string, nombre: string }[]   # activos con la categoría en categorias_diseno, por nombre e id, 0..3
}
```

## Decisions

1. **La recomendación usa `forma_predominante`, y nada más del análisis.**
2. **Se carga al pulsar el botón, no durante el análisis.** Quien no pulsa no
   genera la petición de recomendaciones, ni la de servicios, ni ninguna
   descarga de fotos.
3. **Respaldo general en vez de bloque vacío**, diciendo siempre en cuál de
   los dos casos estamos. Se descartó pedirle a la clienta que elija su forma.
4. **Valores fijos**: hasta 3 recomendaciones, `n ≥ 5`, `N(f) ≥ 20`, hasta 3
   fotos por recomendación, hasta 3 servicios por categoría, muestra de 100
   con semilla `20261117`, copias de lado mayor ≤ 1080 px, JPEG calidad 80,
   1 MB por objeto, `max-age=3600`, tope de 500 MB para el bucket privado.
   Cambiar uno es un diff revisado de esta spec, no una opción.
5. **Etiquetas con clave sha256 y sin texto libre.**
6. **Reemplazada el 2026-12-01 por las decisiones 9 y 10.** Decía: «ninguna
   imagen se muestra; el bucket es privado y sin políticas». El bucket privado
   sigue existiendo (R4) con esa regla; las fotos que se muestran van a otro
   bucket.
7. **Duplicados exactos.** Dos archivos con el mismo sha256 son una sola
   imagen. Los casi-duplicados se marcan `duplicada` a ojo.
8. **La comparación con el pipeline reutiliza el arnés.**
9. **Riesgo de derechos de terceros: asumido por el dueño (Hyrum Bustos,
   2026-12-01).** Mostrar capturas de Instagram de otras manicuristas puede
   infringir sus derechos de autor y de imagen; ninguna mitigación de abajo lo
   elimina. Lo que sí se exige, y se comprueba:
   - **Revisión humana**: solo se publica una imagen con `publicable = true`,
     que solo pone el usuario tras mirar la copia final. Sin recorte.
   - **Minimización**: el bucket público contiene solo las elegidas por la
     agregación (máximo 84) y nunca una imagen con `publicable = false`.
   - **Sin metadatos**: copias sin EXIF, XMP ni GPS.
   - **Aviso de inspiración** junto a las fotos, con el canal de retirada.
   - **Retirada sin despliegue**: borrar el objeto deja de servirlo en ≤ 1 h
     (caché de 3600 s); la UI oculta la foto que no carga. Después se marca
     `publicable = false`, se regenera el artefacto y la siguiente
     sincronización no la vuelve a subir.
   - **Autorización ampliada** (U.6) antes de la primera subida al bucket
     público.
   - **Canal de retirada**: el aviso de inspiración da el correo de contacto
     del sitio (el que ya se edita en Panel → Contenido). Atender la solicitud
     es borrar el objeto con la clave de servicio; el plazo no se fija en esta
     spec porque nadie lo pidió.
10. **Bucket público aparte en vez de URLs firmadas.** Ver «Alternativas
    descartadas» en `proposal.md`. Resumen: el público es cualquier visitante
    anónimo, así que firmar no restringe a quién se muestra; sí obligaría a
    una política SELECT para `anon` (sumada por OR, la advertencia de 0014) o
    a un secreto nuevo en la API. Un bucket público sin políticas no añade
    ninguna política a `storage.objects`; el riesgo que queda es una política
    ya existente del dashboard que permita escribir en cualquier bucket, y eso
    lo comprueba la auditoría 5.3 contra el proyecto real.
11. **El mapeo categoría→servicio vive en `servicios`, no en el JSON de
    reglas.** Q1 eligió JSON para las reglas porque son una estadística
    derivada de etiquetas versionadas. El mapeo es lo contrario: una decisión
    editorial del estudio sobre filas que nacen, se renombran y se desactivan
    desde el panel, con ids que difieren entre entornos. Una columna en la
    fila sigue al servicio en todo eso; es justo el caso para el que se anotó
    `preparacion-modelo.md` §7.7. No añade políticas y un servicio inactivo
    desaparece solo, porque `useServicios` ya filtra por `activo`.
12. **El enlace va a la reserva con el servicio elegido**, con el
    `useIniciarReserva` existente. Un servicio con variantes hace su pregunta
    en el asistente, como desde la ficha del servicio.
13. **El zip sale del directorio del repositorio** (U.7). La extracción y el
    arnés reciben su ruta como argumento.

## Política de datos

| Qué | Dónde | Quién lo lee | Retención | Cómo se borra |
|---|---|---|---|---|
| `insta-dataset.zip` | Fuera del directorio del repositorio (U.7) | Quien tiene la copia local | Q4 | Borrando el archivo |
| Muestra extraída (100) y resto extraído | Directorio nuevo fuera del repo | Usuario; Claude durante el etiquetado | Q4 | Borrando el directorio |
| Imágenes enviadas a Claude para etiquetar | Servicio de IA externo, según su política | El proveedor | La del proveedor | No depende del estudio: por eso se exige autorización escrita (U.1) |
| Etiquetas (sha256 + etiquetas + `publicable`) | Versionadas en `services/vision/datasets` | Cualquiera con acceso al repo | Mientras se usen las reglas | Commit que las borra |
| Resultados por imagen de la comparación | Fuera del repo | Usuario | Q4 | Borrando la carpeta |
| Conteos agregados de la comparación | Ficha del dataset, versionada | Repo | Permanente | No contienen datos de nadie |
| Fotos publicadas (≤ 84) | Bucket público `inspiracion-diseno` | **Cualquier visitante con la URL** | Sin fecha (Q7) | Sincronización tras `publicable = false`, o vaciando el bucket y aplicando el rollback |
| Copias de todas las aptas | Bucket privado `referencias-diseno` (R4) | Solo la clave de servicio | Q4 | Vaciando el bucket y aplicando el rollback |
| Artefacto de reglas (con sha256 de las fotos) | Repo, cargado por la API | Público (números, textos de categorías, sha256) | Mientras se use | Reemplazándolo |
| `servicios.categorias_diseno` | Supabase | Público, como el resto del catálogo | Mientras exista el servicio | SQL revisado o borrando el servicio |
| Petición de recomendaciones | Navegador → servicio | Servicio | No se registra en logs más que la forma | — |

El dataset no contiene datos biométricos de clientas. Puede contener rostros
y usernames de terceros: por eso solo sale al bucket público lo que pasó la
revisión humana.

## Casos límite

| Caso | Comportamiento |
|---|---|
| Análisis con `forma_predominante = null` (almendra/stiletto no fiables, empate, sin contorno) | Botón visible; `base: general`, `motivo_general: sin_forma`; fotos de `general` |
| Análisis no concluyente | No hay pantalla de resultado: ni botón ni peticiones |
| Forma con menos de 20 imágenes, o sin categorías con soporte | `base: general`, `motivo_general: pocos_datos_forma` |
| Recomendación sin fotos publicables | `fotos: []`; la categoría se muestra sin fotos y sin hueco |
| Ninguna foto en todo el bloque | No se muestra el aviso de inspiración |
| Objeto borrado (retirada o fin de retención) o bucket caído | La foto que no carga desaparece sin icono roto; la categoría sigue |
| Categoría sin servicios activos mapeados | Se muestra sin línea de servicios |
| Error al cargar el catálogo de servicios | Las categorías y fotos se muestran sin servicios; no hay mensaje de error extra |
| Servicio desactivado desde el panel | Deja de aparecer en la siguiente carga, sin tocar el mapeo |
| Sin artefacto de reglas, o artefacto inválido | `sin_datos`; el resto del análisis intacto |
| Servicio caído o error de red al pulsar | Mensaje de error y «Reintentar» dentro del bloque |
| Nueva foto con la petición en curso o el bloque abierto | El bloque se cierra, la respuesta en curso se descarta |

## Risks / Trade-offs

- **Derechos de terceros (riesgo asumido, decisión 9).** Una autora puede
  reconocer su trabajo y reclamar. La retirada lo acota en el tiempo, no lo
  evita.
- **Fotos de otra forma en el respaldo general.** Con `base: general`, una
  clienta de uñas ovaladas puede ver fotos de stiletto. La línea de base dice
  que son «en general»; si U.4 lo ve confuso, la salida es filtrar las fotos de
  `general` por forma, con su diff de esta spec.
- **Retención (Q7, resuelta el 2026-12-01).** Las fotos publicadas no tienen
  fecha de borrado: quedan disponibles de forma indefinida. Q4 sigue vigente
  para el zip, las extracciones, los resultados por imagen y el bucket
  privado. Se retiran solo con `publicable = false` o a petición de un
  titular.
- **Sesgo de Instagram.** La afinidad dice «qué se publica con esta forma», no
  «qué te queda bien». El aviso lo dice.
- **Recomendaciones iguales para todas las formas.** U.4 lo revisa; Q3 es la
  salida.
- **`ovalada` puede no llegar a 20 imágenes**, ni siquiera con el dataset
  completo. Entonces el caso principal sale `general`. U.4 lo informa con el
  conteo.
- **Mapeo por nombre en la migración.** Si los nombres de producción no
  coinciden con los patrones, una categoría queda sin servicios; la consulta
  de comprobación lo muestra y se corrige con SQL.
- **Políticas de `storage.objects` creadas desde el dashboard** sin filtrar
  por bucket permitirían escribir en el bucket público y servir a las clientas
  una imagen ajena. La auditoría 5.3 lo comprueba contra el proyecto real.
- **Cuota de 1 GB compartida.** Público ≤ 84 MB, privado ≤ 500 MB, más
  `contenido`. El uso real lo confirma el usuario en el dashboard.

## Open Questions

| # | Pregunta | Opciones | Recomendación | Bloquea |
|---|---|---|---|---|
| Q1 | Respondida el 2026-11-17: **a** (JSON versionado, `GET /recomendaciones/diseno`). El mapeo de servicios no es parte de Q1 (decisión 11) | — | — | — |
| Q2 | Respondida: **a** (todas las `con_diseno` aptas) | — | — | — |
| Q3 | Respondida: **a** (frecuencia, empate por afinidad) | — | — | — |
| Q4 | Respondida: **a**, retención hasta el 2026-12-18 salvo renovación escrita. Excepción: las fotos publicadas (Q7) | — | — | — |
| Q5 | Respondida: **a** (≥ 85/100) | — | — | — |
| Q6 | ¿Qué servicios realizan cada categoría? (abierta el 2026-12-01, decide el estudio) | a) **Borrador** sobre los servicios de uñas que nombra 0015: `color_solido` → Esmaltado Tradicional, Esmaltado Permanente · `francesa`, `degradado`, `glitter`, `cromado` → Esmaltado Permanente, Esculpido de Uñas · `arte_a_mano`, `pedreria_3d` → Esculpido de Uñas · b) Otro mapeo que dé el estudio | a como punto de partida, **corregido por el estudio**: el borrador lo escribió nv-pm a partir de los nombres, no del trabajo real del estudio (p. ej., si hace nail art sobre esmaltado permanente) | 4.4 (solo los valores iniciales; la columna no espera) |
| Q7 | Respondida el 2026-12-01 por el dueño: **a, sin fecha de borrado**. Las fotos publicadas permanecen disponibles siempre; Q4 aplica al resto de copias y se retiran solo con `publicable = false` | — | — | — |
