# Design

Versión del 2026-12-03 (Opción A), revisada el mismo día con las respuestas
del dueño a Q6–Q10. Sustituye a la del 2026-11-17 y a la del PR #59
(2026-12-01; **cerrado sin fusionar el 2026-12-03**, Q8). Lo que se conserva
de cada una está dicho en su sitio; lo que se revierte está en «Alternativas
descartadas» de `proposal.md`.

## Context

- `POST /vision/analizar` devuelve `forma_predominante`: la forma fiable más
  repetida según una **regla geométrica** sobre la máscara del segmentador.
  Solo `cuadrada`, `redonda` y `ovalada` pueden ser fiables, así que nunca vale
  `almendra` ni `stiletto` (`services/api/app/vision/unas.py`,
  `etiquetas-forma.md` §4).
- **El clasificador CNN de forma ya está programado y nunca se entrenó.**
  `preparacion-modelo.md` §6: «Clasificador de `forma` y `estado` … Código
  listo y con tests. Falta el dataset con las clases del producto».
  `services/vision/config.toml` ya declara `[tareas.forma]` con las 5 formas.
  El mismo pipeline entrenó `estado_clinico` y ya resuelve: umbral calibrado a
  `precision_objetivo = 0.90`, clases no fiables por debajo de
  `minimo_fotos_clase = 20`, exportación a `.tflite` con `metadatos.json` y
  carga opcional en el servicio (si falta el modelo, el servicio arranca).
  Este cambio **le da el dataset**; no escribe otro entrenador.
- `entrenamiento/casi_duplicados.py` ya agrupa casi-duplicados para que no
  queden repartidos entre particiones.
- Dataset `instagram_disenos`: 2.425 imágenes distintas por sha256 (FICHA,
  rama `feature/etiquetado-muestra-disenos`). Estado al 2026-12-03:

  | Lote | Imágenes | Estado |
  |---|---|---|
  | `muestra` | 100 | Etiquetada por Claude; revisada por el dueño (U.3, 2026-12-02: 95 confirmadas, 5 corregidas) |
  | A | 1.200 | Etiquetado por Claude y validado según el dueño. **No está en el repositorio** |
  | B (Oscar) | 1.125 | Etiquetado por Claude; Oscar lo entrega el 2026-12-03. Entra al entrenamiento (Q10) |

  `etiquetado_por` vale `"claude"` en los tres lotes (dueño, 2026-12-03). En
  la rama `feature/etiquetado-muestra-disenos`, los 5 registros corregidos en
  U.3 llevan `"usuario"`, el validador tiene `LOTES = ("muestra", "resto")`
  y exige `apta`, `con_diseno` y `etiquetado_por = "usuario"` para
  `publicable = true`; las tres cosas se corrigen en 2.1.

  Formas del lote A: almendra 539, redonda 227, ovalada 226, cuadrada 125,
  otra_forma 51, no_determinable 21, stiletto 7. Con la muestra (almendra 29,
  ovalada 31, redonda 21, cuadrada 16, stiletto 0, otra_forma 1,
  no_determinable 1) suman almendra 568, ovalada 257, redonda 248, cuadrada
  141, otra_forma 52, no_determinable 22, **stiletto 7**. Los conteos con el
  lote B se registran en la FICHA en 2.1; los de esta sección son anteriores.
- El frontend ya tiene un bloque expandible accesible (`ReporteClinico`, con
  el patrón de `EditorCarrusel`) y un único punto que resuelve respuestas
  rotas (`clinicoDe`). Las recomendaciones y la galería reutilizan ambos
  patrones.
- Storage: `contenido` (0014) es público. En esta rama la numeración es
  0024 = `encuadre_imagenes`, 0025 = bucket `datasets` (privado,
  sin políticas) y **0026 = `referencias-diseno`**, ya escrita por
  nv-supabase el 2026-12-04 (tarea 5.1; privado, sin políticas, 1 MB, solo
  `image/jpeg`). La advertencia de 0014 sigue vigente: las políticas de
  `storage.objects` se suman por OR.
- La API en vivo se despliega en Render desde `feature/deploy-api-render`
  (rama protegida, `CLAUDE.md`). Los modelos no van en la imagen: `arranque.sh`
  baja un `modelos.tar.gz` desde `URL_MODELOS`. Plan con 512 MB de RAM. La API
  **no tiene hoy ninguna clave de Supabase**.

## Goals / Non-Goals

**Goals**
- La forma de las uñas de la clienta sale de una CNN entrenada con las
  etiquetas de `instagram_disenos`, con abstención cuando no es fiable.
- **Ningún fallo de la CNN de forma deja a una clienta sin resultado ni sin
  recomendaciones** (dueño, 2026-12-03, Q6). Toda foto con análisis `ok`
  termina en recomendaciones: por forma si la CNN es fiable, generales en
  cualquier otro caso. Ver «Garantía de resultado».
- El resultado principal del análisis son recomendaciones de diseño: hasta 3
  categorías con fotos de ejemplo del dataset. El reporte clínico pasa a
  secundario.
- Las fotos se sirven desde un bucket privado mediante URLs firmadas que
  emite la API.
- Llegar a la defensa del **2026-12-11** con R1–R3 funcionando en la API
  desplegada y en el frontend.

**Non-Goals**
- Clasificar el diseño que lleva la clienta (ver `proposal.md`).
- Recomendar por similitud visual (Opción B, diferida).
- Enlazar categorías con servicios del catálogo (PR #59, diferido).
- Editar reglas o retirar fotos desde el panel.
- Cambiar el modelo o el reporte clínico.
- Elegir la forma a mano.

## Calendario y rebanadas

Fecha fija: **defensa el 2026-12-11**. Las tres rebanadas son para la
defensa. Cada una entrega algo usable sola, en este orden:

| Rebanada | Qué ve la clienta | Tareas |
|---|---|---|
| R1. Forma por CNN | Su forma de uñas, dicha por la CNN, o «no pudimos reconocerla» | 1.1, 2.1, 2.2, 2.3, 3.1, 6.1, 6.3, 7.1, U.6, U.9 |
| R2. Diseños como resultado principal | Hasta 3 categorías arriba del resultado, sin fotos | 2.4, 4.1, 6.2, 6.4, 7.2, U.4 |
| R3. Fotos firmadas | En cada categoría, fotos de ejemplo (2 visibles, el resto expandible) | 5.1, 5.2, 2.5, 4.2, 6.5, 6.6, 7.3, 1.2, U.5 |

El lote B **no es una rebanada aparte** (Q10, 2026-12-03): entra en 2.1 y
con él se entrena la CNN (2.3) y se agregan las reglas (2.4). La antigua R4
desaparece. El umbral de clase rara se evalúa directamente sobre muestra + A
+ B.

R2 no espera a R1: con `forma_unas` ausente la recomendación sale `general`.
R3 no bloquea a R2: sin fotos, las categorías se muestran igual. Las tres
rebanadas llegan a la clienta solo cuando la API se fusiona en
`feature/deploy-api-render`, que exige el consentimiento explícito del dueño
en ese turno (U.7).

**Calendario (fechas objetivo, no plazos estimados del trabajo):**

| Fecha | Hito | Tareas |
|---|---|---|
| 2026-12-03 | Oscar entrega el lote B. PR #59 cerrado | — |
| 2026-12-04 | Contrato aprobado; muestra + A + B incorporados y pasan el validador oficial; migración del bucket | 1.1, U.9, 2.1, 5.1 |
| 2026-12-05 | Dataset de forma preparado; reglas agregadas; auditoría del bucket | 2.2, 2.4, 5.2 |
| 2026-12-06 | CNN entrenada y exportada; test leído una vez y registrado en la FICHA | 2.3 |
| 2026-12-07 | Revisión de reglas; copias subidas; API y frontend completos contra modelo y reglas reales | U.4, 2.5, U.5, 3.1, 4.1, 4.2, 6.x |
| 2026-12-08 | QA de R1–R3 | 7.1, 7.2, 7.3, 1.2 |
| 2026-12-09 | Despliegue: fusión en la rama protegida, tar de modelos, variables de Render | U.6, U.7 |
| 2026-12-10 | Comprobación en producción con fotos de la demo; margen para corregir | 7.3 (RAM, producción) |
| 2026-12-11 | Defensa | — |

**Contingencia si el lote B se retrasa o no pasa el validador.** Fecha de
corte: **2026-12-04 a las 23:59** (hora de Chile). Si a esa hora el archivo
con el lote B no pasa el validador oficial, 2.2–2.4 se ejecutan con muestra +
lote A, que ya están validados, y el lote B se incorpora y se reentrena
después del 2026-12-11. La contingencia **nunca deja sin análisis ni sin
recomendaciones**: cambia con qué datos se entrena, no si se entrena ni si se
instala. Por qué esa fecha: 2.3 necesita el 2026-12-06 para dejar el
2026-12-09 libre para desplegar; un día de corrimiento cabe, dos no.

Registros sueltos del lote B que no pasen el validador no activan la
contingencia: se corrigen o se dejan fuera del archivo, y la FICHA cuenta
cuántos y por qué motivo. El validador **nunca se relaja** para que un lote
pase.

**Contingencia si la CNN no está lista el 2026-12-09.** Se despliega sin
modelo de forma: `forma_unas` sale `no_concluyente/modelo_no_entrenado` y
todas reciben recomendaciones generales con fotos. El modelo se añade al tar
en cuanto exista, sin tocar código.

## Contrato de datos

Es lo primero que se acuerda (tarea 1.1). Pydantic en `services/api`, la
validación de `services/vision` y TypeScript en `frontend/src/modules/analisis`
describen los mismos objetos. **No hay tabla nueva**: el único SQL es el
bucket, así que `supabase.ts` no cambia.

### Identificadores

```
Forma            = "almendra" | "cuadrada" | "ovalada" | "redonda" | "stiletto"   # ya existe
FormaEtiqueta    = Forma | "otra_forma" | "no_determinable"
CategoriaDiseno  = "color_solido" | "francesa" | "degradado" | "glitter"
                 | "cromado" | "arte_a_mano" | "pedreria_3d" | "otro"
MotivoNoApta     = "sin_unas_visibles" | "collage" | "no_es_foto_de_unas" | "duplicada"
```

`CategoriaDiseno` tiene aquí 8 valores porque `otro` es una etiqueta válida.
El tipo de `Recomendacion.categoria` y de las claves de
`ReglasDiseno.categorias` es **«`CategoriaDiseno` sin `otro`»** (7 valores).
En TypeScript ese tipo de 7 valores se llama `CategoriaDiseno`; en Pydantic,
`CategoriaRecomendable`. Es el mismo conjunto con dos nombres
(aclarado el 2026-12-04 tras la revisión 1.2 de nv-contracts).

Las definiciones de categoría, `sin_diseno`, `forma` y `motivo_no_apta` no
cambian respecto del 2026-11-17, más las 7 interpretaciones de la FICHA §5
aplicadas en la muestra y validadas en U.3. Su versión es **`2026-12-01`**.

| Categoría | Qué cuenta |
|---|---|
| `color_solido` | Un solo color de esmalte por uña, sin decoración. Incluye nude y un color distinto por uña |
| `francesa` | Punta de otro color que la base, incluida la francesa de color y la micro francesa |
| `degradado` | Transición continua entre colores (ombré, baby boomer) |
| `glitter` | Purpurina o brillo en partículas, en toda la uña o en parte |
| `cromado` | Acabado espejo, metálico, perlado o aurora |
| `arte_a_mano` | Dibujos, líneas, flores, patrones, marmolado o animal print. Incluye calcomanías |
| `pedreria_3d` | Strass, piedras, relieve o apliques |
| `otro` | Con diseño que no encaja en ninguna. **Nunca se recomienda** |

### Registro de etiqueta (uno por imagen, versionado)

```
EtiquetaImagen {
  sha256: string                 # 64 hex en minúsculas, del archivo original dentro del zip
  lote: "muestra" | "a" | "b"    # constante LOTES del validador (antes "muestra" | "resto")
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
  publicable: boolean                      # false = esta foto no se muestra nunca. false si apta = false
  etiquetado_por: "claude"                 # único valor válido (dueño, 2026-12-03): muestra, A y B; revisar o corregir no lo cambia
  criterios: "2026-12-01"                  # versión de las definiciones; único valor válido hoy
}
```

- **`publicable` cambia de sentido el 2026-12-03.** En el PR #59 era «revisada
  a mano y apta para publicar» y valía `false` en todas. Ahora es una
  **exclusión**: por defecto `true` en toda imagen apta; el equipo la pone en
  `false` para retirar una foto. **Regla única del validador sobre
  `publicable`:** `publicable = true` solo exige `apta = true`; no exige
  `con_diseno` ni ningún valor de `etiquetado_por`. Una imagen apta
  `sin_diseno` puede ser publicable (no sale en ninguna lista `fotos` porque
  no tiene categorías, pero el registro es válido). Una imagen no apta exige
  `publicable = false`. Los 100 registros de la muestra se convierten una vez
  (`true` en las aptas, salvo `32a668eb…`, que muestra la interfaz de
  Instagram con fotos de perfil y queda en `false`). Desaparece la regla del
  PR #59 «`publicable = true` exige `apta`, `con_diseno` y
  `etiquetado_por = usuario`».
- **`lote` pasa a `"muestra" | "a" | "b"` (2026-12-04, nv-contracts).** Antes
  era `"muestra" | "resto"`, que no distinguía A de B y obligaba a sacar de
  fuera del archivo los conteos por lote que pide la FICHA. La constante
  `LOTES` del validador cambia a esos tres valores; la conversión de 2.1
  reescribe `lote` en la misma pasada que `publicable` y `etiquetado_por`
  (la muestra conserva `"muestra"`; A y B, que hoy no están en el repo,
  entran ya con `"a"` y `"b"`).
- **`etiquetado_por` vale siempre `"claude"`** (dueño, 2026-12-03). Los 5
  registros de la muestra corregidos en U.3, hoy con `"usuario"`, pasan a
  `"claude"` en la misma conversión. Quién revisó qué queda en la FICHA, no en
  el registro.
- **`bien_hecha` no se guarda: se calcula.** `true` si los 4 criterios son
  `true`; `false` si alguno es `false`; `null` en otro caso.
- **Lo que el registro no puede contener:** nombre de archivo, ruta, username,
  texto libre ni descripción de personas. El validador rechaza cualquier campo
  fuera del shape.

### Forma en el análisis (`POST /vision/analizar`, cambio aditivo)

`ResultadoAnalisis` gana dos campos. `forma_predominante`, `forma`,
`forma_fiable` y `contorno` de cada uña **no cambian ni se quitan**: siguen en
el contrato para no romper consumidores; el frontend deja de mostrarlos.

```
FormaUnas {
  estado: "ok" | "no_concluyente"
  motivo: "modelo_no_entrenado"     # no hay clasificador de forma cargado (ausente o falló al cargar)
        | "confianza_baja"          # bajo confianza_minima_forma de config.toml
        | "clase_no_fiable"         # la clase predicha está en clases_no_fiables del modelo (red de seguridad)
        | "otra_forma"              # la clase predicha es otra_forma (bailarina, squoval)
        | "clasificacion_fallida"   # excepción, tiempo agotado (> 2 s) o salida ilegible al clasificar
        | null                      # null si y solo si estado = ok
  forma: Forma | null               # no null si y solo si estado = ok
  confianza: number | null          # probabilidad bruta 0..1, 3 decimales; no null si y solo si ok
}

ResultadoAnalisis {
  ...campos actuales...
  forma_unas: FormaUnas | null = None     # Python: FormaUnas | None = None
  modelo_forma: Modelo | null = None      # Python: Modelo | None = None
}
```

Ambos campos son **aditivos y con valor por defecto `None`**, para que los
tests actuales que construyen `ResultadoAnalisis` sin ellos pasen sin cambios.

- **Invariantes que impone Pydantic** (el modelo rechaza lo contrario):
  1. si `ResultadoAnalisis.estado = "no_concluyente"`, `forma_unas` MUST ser
     `null`;
  2. si `forma_unas` no es `null`, `modelo_forma` es `null` **si y solo si**
     `forma_unas.motivo = "modelo_no_entrenado"`.

  La segunda solo se evalúa con `forma_unas` presente, y eso solo ocurre en
  un `ok`; en `no_concluyente` no se comprueba, de modo que `modelo_forma`
  puede venir no null. Lo que Pydantic **no** impone es que un `ok` traiga
  siempre `forma_unas` no null: lo garantiza `analizar()` y lo cubre un test
  propio de 3.1. Así un `ResultadoAnalisis` `ok` construido a mano sin
  `forma_unas` (test antiguo) sigue siendo válido.
- **`modelo_forma`** informa del modelo de forma cargado, sea cual sea el
  `estado` del análisis (también en `no_concluyente`), con el mismo `Modelo`
  que ya informa el clínico, alimentado por `model.name` y `model.version` de
  los metadatos del modelo de forma.
- **No confundir los dos «null»:** `forma_unas: null` (el campo entero) solo
  ocurre en un análisis `no_concluyente`; no es un valor de
  `FormaUnas.estado`, que solo puede ser `ok` o `no_concluyente`.

**Precedencia de motivos** (al clasificar, en este orden; gana el primero que
aplique):

1. Salida con NaN, que no suma 1 ± 0,01, excepción al clasificar o más de
   2 s → `clasificacion_fallida`.
2. Clase ganadora `otra_forma` → `otra_forma`, con cualquier confianza
   (también por debajo del mínimo).
3. `round(p, 3) < confianza_minima_forma` → `confianza_baja`.
4. Clase ganadora en `clases_no_fiables` → `clase_no_fiable`.
5. En otro caso → `ok` con `confianza = round(p, 3)`.

Se compara el valor **redondeado a 3 decimales**, el mismo que viaja en
`confianza`. Así una `p` en float32 que vale 0,6999999 frente a un mínimo
de 0,7 no sale `confianza_baja` con una `confianza` publicada de 0,700, y
cliente y servicio ven la misma cifra que decidió. `modelo_no_entrenado` no
entra en la precedencia: se decide al cargar, antes de clasificar.

TypeScript (espejo):

```ts
type FormaUnas =
  | { estado: 'ok'; motivo: null; forma: Forma; confianza: number }
  | { estado: 'no_concluyente'; motivo: 'modelo_no_entrenado' | 'confianza_baja' | 'clase_no_fiable' | 'otra_forma' | 'clasificacion_fallida'; forma: null; confianza: null }

// en ResultadoAnalisis (opcionales: una API antigua no los manda)
forma_unas?: FormaUnas | null
modelo_forma?: Modelo | null
```

En el frontend, `forma_unas` es **válido solo si** `estado = 'ok'`,
`motivo = null`, `forma` es una de las 5 formas y `confianza` es un número
entre 0 y 1 (mismo criterio que `clinicoDe`). Cualquier otra cosa (ausente,
`null`, `no_concluyente` con cualquier motivo, o un objeto roto) se trata
como sin forma. `otra_forma` nunca viaja como `forma`.

### Artefacto de reglas (salida de la agregación)

**Ubicación:** `services/api/app/vision/reglas_diseno.json`, versionado. Lo
escribe la agregación (2.4, nv-vision); lo lee la API (4.1, nv-fastapi) desde
una constante `RUTA_REGLAS_DISENO` en `main.py`. Tiene que estar bajo
`services/api/app/` porque el `Dockerfile` de Render solo copia `app/`,
`scripts/` y `arranque.sh`, y ese `Dockerfile` no se puede tocar (rama
protegida, `CLAUDE.md`). **Descartado:** dejarlo en `services/vision/` o
bajarlo con `modelos.tar.gz`: lo primero no llega a la imagen; lo segundo
haría que la recomendación general dependiera de que el dueño suba el tar,
y rompe la garantía de que `general` siempre existe en el despliegue.

```
ReglasDiseno {
  version: string            # "<criterios>+<primeros 12 hex del sha256 del archivo de etiquetas>", p. ej. "2026-12-01+3fa9c01b2d4e"
  imagenes: { etiquetadas: int, aptas: int, con_diseno: int }
  categorias: { [c in CategoriaDiseno sin "otro"]: { nombre: Texto, descripcion: Texto } }  # 7
  por_forma: { [f in Forma]: { imagenes_con_diseno: int, recomendaciones: Recomendacion[] } }  # las 5 formas, siempre
  general: Recomendacion[]
}

Recomendacion {
  categoria: CategoriaDiseno sin "otro"   # TS: CategoriaDiseno (7); Python: CategoriaRecomendable
  frecuencia: number             # n(f,c) / N(f), 0..1, 3 decimales
  afinidad: number               # frecuencia / frecuencia general de c, >= 0, 2 decimales
  imagenes: int                  # n(f,c), >= 5
  fotos: string[]                # 0..6 sha256, sin repetir dentro de la misma lista
}
```

- `version` no lleva fecha de generación ni nada que dependa del reloj: el
  mismo archivo de etiquetas con el mismo umbral produce el artefacto **byte a
  byte idéntico**. `<criterios>` es el valor de `criterios` de las etiquetas
  (`2026-12-01`). La API solo exige que `version` sea texto no vacío; el
  frontend no la lee.
- `nombre` y `descripcion` usan el tipo `Texto` que ya existe en
  `services/api/app/vision/esquemas.py` (recorte con `ESPACIOS_JS`, no vacío
  tras recortar); en el frontend se validan con el `esTexto` existente. No se
  crea un segundo tipo de texto.

Definiciones de la estadística (sin cambios, valores fijos):

- Cuentan solo las imágenes `apta`, `con_diseno` y con `forma` entre las 5
  clases. `otra_forma` y `no_determinable` cuentan en `general`, no en
  `por_forma`.
- `N(f)` = imágenes que cuentan con forma `f`; `n(f,c)` = de ellas, las que
  incluyen `c`. En `general`, sobre todas las que cuentan.
- Una forma excluida por rara (menos de `umbral` imágenes aptas, ver
  «Limpieza de clases raras») tiene `recomendaciones: []`, sigue presente en
  `por_forma` con su `imagenes_con_diseno`, y sus imágenes cuentan en
  `general`.
- Soporte mínimo `n ≥ 5`; datos suficientes `N(f) ≥ 20`; ranking por
  `frecuencia` descendente, empate por `afinidad` descendente y después por
  `categoria` ascendente (orden de texto del identificador); máximo 3;
  `bien_hecha` no filtra (Q2 = a, Q3 = a).
- El ranking se calcula sobre los **valores exactos** (la fracción `n/N` y
  la afinidad sin redondear). El redondeo (3 decimales en `frecuencia`, 2 en
  `afinidad`) se aplica solo al escribir el artefacto. Así dos categorías que
  redondeadas empatan pero exactas no, conservan su orden real.

**Selección de fotos** (nueva, determinista):

- Candidatas de `c` en la lista de `f`: imágenes que cuentan para `f` (en
  `general`, para cualquier forma), que incluyen `c` y con `publicable = true`.
- Orden: `bien_hecha = true` primero, después `null`, después `false`; dentro
  de cada grupo, sha256 ascendente.
- Se recorren las recomendaciones de la lista en orden de ranking; cada una
  toma hasta **6** candidatas que no haya tomado ya otra recomendación de la
  misma lista. Una foto puede repetirse entre listas distintas (la de una
  forma y `general`), nunca dentro de la misma.

### Contrato de respuesta: `GET /recomendaciones/diseno`

Entrada: solo `forma` como parámetro de consulta opcional. **Nunca una
imagen, un recorte ni coordenadas.** Otros parámetros se ignoran.

**Validación de `forma` (a mano, no por el tipo):** el parámetro se declara
como `forma: str | None = None` y se compara contra las 5 formas,
**exacto y sensible a mayúsculas**. Es inválido: cualquier valor que no sea
una de las 5 (`bailarina`, `otra_forma`, `CUADRADA`), `forma=` vacío y
`forma` repetido (`?forma=ovalada&forma=cuadrada`, aunque ambos valgan).
Inválido responde **400** `{"codigo": "forma_invalida", "detalle": "<texto>"}`.
Por qué a mano: si se declarara `forma: Forma`, FastAPI lanzaría
`RequestValidationError`, y el manejador global de `main.py` (líneas 76–82)
convierte todo `RequestValidationError` en
`{"codigo": "imagen_invalida", "detalle": "Falta el archivo en el campo 'foto'."}`,
que es falso para este endpoint. **Descartado:** cambiar ese manejador
global, porque afecta a `POST /vision/analizar` y a sus tests.

`"forma_invalida"` se añade al `Literal` de `ErrorApi.codigo` en
`services/api/app/vision/esquemas.py`, en lugar de crear un modelo de error
paralelo. Ese archivo es ruta de nv-vision; la edición la hace la tarea 4.1
(nv-fastapi) con visto bueno explícito de nv-vision, registrado en su
entrega. **Descartado:** un `ErrorRecomendaciones` aparte, que dejaría dos
shapes `{codigo, detalle}` que pueden divergir.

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

RecomendacionPublica = Recomendacion sin "fotos" + {
  nombre: string, descripcion: string     # textos no vacíos
  fotos: FotoDiseno[]                     # 0..6, en el orden del artefacto
}

FotoDiseno {
  sha256: string                          # 64 hex; identifica la foto, nunca un nombre de archivo
  url: string                             # URL firmada https, válida 3600 s desde que se emite
}
```

Texto fijo de `aviso`:
«Sugerencias orientativas según los diseños más frecuentes en publicaciones de
uñas. Las fotos son ejemplos de esos diseños. No evalúan el estado de tus
uñas ni reemplazan la asesoría de tu manicurista.» (Decisión 18, 2026-12-05.)

**Regla de selección** (sin cambios, en este orden):

| Situación | `estado` | `base` | `motivo_general` | `recomendaciones` |
|---|---|---|---|---|
| Sin reglas cargadas, o reglas inválidas | `sin_datos` | `null` | `null` | `[]` |
| `forma` presente y su lista no vacía | `ok` | `forma` | `null` | la lista de esa forma |
| `forma` presente y su lista vacía, `general` no vacía | `ok` | `general` | `pocos_datos_forma` | `general` |
| `forma` ausente, `general` no vacía | `ok` | `general` | `sin_forma` | `general` |
| `general` vacía (y no aplica ninguna fila anterior) | `sin_datos` | `null` | `null` | `[]` |

### Firma de las fotos (mecanismo)

- **Dónde están:** bucket **privado** `referencias-diseno`, objeto
  `insta/<sha256>.jpg`, sin ninguna política para `anon` ni `authenticated`.
  Nadie puede listar, leer ni firmar desde el navegador.
- **Quién firma:** la API, en `GET /recomendaciones/diseno`, con la clave de
  servicio de Supabase. URL del proyecto y clave viven solo en variables de
  entorno de la API (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`), configuradas
  a mano en Render (U.7). La clave nunca aparece en respuestas, logs, el
  repositorio ni el frontend.
- **Qué firma:** solo los sha256 de las recomendaciones que va a devolver,
  tomados del artefacto cargado. El endpoint no recibe ninguna ruta ni sha256
  del cliente: firmar un objeto arbitrario es imposible por construcción.
- **Cómo:** una sola petición de firma por lote a Storage por cada respuesta,
  con caducidad fija de **3600 s** y tiempo de espera de **3 s**. La `url`
  de cada foto es `SUPABASE_URL + "/storage/v1" + signedURL`, con el
  `signedURL` que devuelve Storage para ese objeto.
- **Si falla:** sin variables de entorno, `SUPABASE_URL` que no empieza por
  `https://`, error de Storage, tiempo agotado o
  respuesta ilegible, todas las `fotos` salen `[]` y el motivo va al log (sin
  la clave ni las URLs). Un objeto que Storage no encuentra se omite y el
  resto sigue. Nunca produce un 5xx ni cambia `estado`, `base` ni
  `recomendaciones`.
- **Retirar una foto sin desplegar:** borrar su objeto del bucket. Deja de firmarse en
  la siguiente petición y las URLs ya emitidas caducan en ≤ 3600 s. La retirada
  definitiva es `publicable: false` y regenerar el artefacto.

Qué compran las URLs firmadas frente a un bucket público, dicho sin adornos:
**no restringen quién ve la foto** (cualquiera que abra la página recibe
URLs válidas). Sí impiden listar el bucket, evitan enlaces permanentes que se
puedan indexar o incrustar fuera y permiten retirar sin desplegar. El precio
es un secreto con acceso total a Supabase en Render (riesgos).

**TypeScript (espejo, unión discriminada):**

```ts
type FotoDiseno = { sha256: string; url: string }
type RecomendacionPublica = { categoria: CategoriaDiseno; frecuencia: number; afinidad: number; imagenes: number; nombre: string; descripcion: string; fotos: FotoDiseno[] }
type RecomendacionesDiseno =
  | { estado: 'ok'; base: 'forma'; motivo_general: null; forma: Forma; recomendaciones: RecomendacionPublica[]; aviso: string; version_reglas: string }
  | { estado: 'ok'; base: 'general'; motivo_general: 'sin_forma' | 'pocos_datos_forma'; forma: Forma | null; recomendaciones: RecomendacionPublica[]; aviso: string; version_reglas: string }
  | { estado: 'sin_datos'; base: null; motivo_general: null; forma: Forma | null; recomendaciones: []; aviso: string; version_reglas: string | null }
```

**Petición en el frontend:** tiempo de espera de **10 s**; pasado ese tiempo
cuenta como error de red (estado de error con «Reintentar»).

**Resolución en el frontend (un único punto, como `clinicoDe`), en este
orden:**

1. **Respuesta no 2xx** (cualquiera: 400 `forma_invalida`, 404 de una API
   antigua sin el endpoint, 5xx), error de red o tiempo agotado → estado de
   **error** con «Reintentar». No es `sin_datos`.
2. **200 cuyo cuerpo no es JSON, o es JSON pero no un objeto** (lista,
   número, `null`) → `sin_datos`.
3. `estado` desconocido, un `ok` sin recomendaciones, o una recomendación sin
   `nombre` o `descripcion` válidos según `esTexto` (solo espacios cuenta
   como vacío) → toda la respuesta es `sin_datos`.
4. `ok` con **más de 3** recomendaciones → se usan las 3 primeras, en el
   orden recibido.
5. **Línea de base:** `base: "forma"` con una `forma` que no es una de las 5,
   o `motivo_general: "pocos_datos_forma"` con `forma` `null` o que no es
   una de las 5, o
   `motivo_general` desconocido → línea genérica de «general» («Estos son los
   diseños más frecuentes en general.»).
6. `aviso` vacío o no texto → el texto fijo.
7. **Fotos de cada recomendación** (una foto rota no rompe la
   recomendación): `fotos` ausente o no lista equivale a `[]`; **primero** se
   descartan las inválidas (sha256 que no casa con `^[0-9a-f]{64}$`, `url` que
   no empieza por `https://`) y las repetidas dentro de la misma
   recomendación (se queda la primera); **después** se recorta a las 6
   primeras.

La UI no lee `frecuencia`, `afinidad`, `imagenes` ni `version_reglas`.

## Clasificador de forma (CNN)

**Datos de entrenamiento.** Las imágenes con `apta = true` y `forma` en
{las 5 formas, `otra_forma`}. Se excluyen `no_determinable` (no es una forma)
y las no aptas. Clases del modelo: las 5 formas más `otra_forma`, **menos las
clases raras** (siguiente párrafo).

**Limpieza de clases raras (decisión del dueño, 2026-12-03).** Una forma con
menos de **`umbral` = 30** imágenes aptas en el archivo de etiquetas es una
**clase rara** y se excluye: no entra al entrenamiento (sus imágenes se
descartan, no se reasignan) y no tiene recomendaciones propias en la
agregación. Con muestra + A era solo `stiletto` (7); con el lote B se
recuenta en 2.1. El dueño la llamó «outlier»; en rigor no es un valor
atípico sino una clase con muestra insuficiente.
- La regla es un umbral **en `config.toml`** (`[tareas.forma].umbral_clase_rara
  = 30`), con su razón escrita al lado, leído por el entrenamiento de forma y
  por la agregación. **Ningún nombre de
  clase codificado a mano**: si el lote B sube stiletto a 30, entra sola.
  Pedida por el dueño porque se evalúa sobre datos que aún cambian (lote B).
- Por qué 30: con la partición 70/15/15 deja ~25 fotos en train+val, por
  encima del `minimo_fotos_clase = 20` que el pipeline ya exige para nombrar
  una clase. Con 20, una clase entraría al modelo con ~17 en train+val y el
  pipeline la marcaría no fiable: se entrenaría para nunca decirla. La forma
  más pequeña que queda, `otra_forma` (52), está holgada.
- El validador de etiquetas **sigue aceptando `stiletto`**: el contrato de
  `EtiquetaImagen` no cambia; las etiquetas son el dato, la exclusión es una
  decisión de modelado.
- El entrenamiento y la agregación registran en su salida (log y resumen
  pasado a la FICHA) cada clase excluida con su conteo y el umbral.
- Las imágenes de una clase excluida **siguen contando en `general`**: son
  diseños válidos; lo que falta es muestra para afirmar la forma.

**Configuración en `config.toml` (sección `[tareas.forma]`).**
- `umbral_clase_rara = 30` y `confianza_minima_forma = 0.6`, cada uno con su
  razón al lado.
- **Trampa:** `etiquetas_diseno.py:22` define
  `FORMAS = tuple(tarea(cargar_config(), "forma")["clases"])`, y de ahí sale
  el tipo `Forma` del validador. Si `otra_forma` se añadiera a
  `[tareas.forma].clases`, `Forma` pasaría a tener 6 valores y el validador
  aceptaría `otra_forma` donde el contrato pide una de las 5. Por eso
  `[tareas.forma].clases` **sigue siendo exactamente las 5 formas**, y las
  clases de entrenamiento (las 5 + `otra_forma`, antes de excluir raras) van
  en una **clave aparte** de la misma sección. El nombre lo elige nv-vision;
  el comportamiento exigido es que `FORMAS` siga valiendo las 5.

**Modelo exportado.** Vive en `models/forma/` (variable de entorno
`VISION_FORMA` para cambiar la ruta, como el clínico), con los mismos tres
archivos que exporta el pipeline para el clínico:
- `modelo.tflite`: la red exportada.
- `etiquetas.json`: las clases del modelo, `{"0": clase, "1": clase, …}`
  por índice de salida. De aquí se leen las clases (y sobre ellas se decide
  si «no casan»); `metadatos.json` no trae clases.
- `metadatos.json`: lo que sigue.
- `tarea: "forma"`; `model.name` y `model.version` alimentan `modelo_forma`.
- `confianza_minima_forma` obligatorio (ver más abajo).
- `clases_no_fiables`: objeto `{clase: motivo}`, **opcional**; si falta,
  equivale a `{}`.
- **«Clases que no casan»** (el modelo cuenta como no cargado,
  `modelo_no_entrenado`): etiquetas de clase repetidas, alguna fuera de
  {las 5 formas, `otra_forma`}, menos de 2 clases, o ninguna de las 5 formas.
  **No se exige** que esté `otra_forma` (un modelo sin ella es válido).

**Partición.** 70/15/15 de `config.toml`, agrupando casi-duplicados con
`casi_duplicados.py` para que dos fotos del mismo carrusel no queden en
particiones distintas. Test se lee **una sola vez**, para **informar** (Q6),
y su resultado queda en la FICHA. No decide nada.

**Abstención** (decide entre recomendar «por forma» o «en general», nunca
entre analizar o no):
- la clase más probable se acepta como forma si su probabilidad redondeada a
  3 decimales es ≥ **`confianza_minima_forma`**; si no,
  `no_concluyente/confianza_baja`. El orden entre motivos es la
  «Precedencia de motivos» del contrato. Ver «Confianza mínima» más abajo;
- el umbral calibrado del pipeline para `precision_objetivo = 0.90` se sigue
  calculando en val y se registra en la FICHA, pero **no se usa en el
  servicio**: si la calibración no alcanza 0,90 en ninguna confianza, el
  pipeline no da umbral, y con él toda clienta saldría `general` sin que
  nadie lo haya decidido;
- una clase excluida por rara no está en el modelo: **no se puede predecir**.
  Ninguna clienta recibe `stiletto` como forma mientras tenga menos de 30;
  la de uñas stiletto recibe la forma que la CNN vea más cercana con
  confianza suficiente o, si no la hay, `no_concluyente` y el respaldo
  general;
- una clase del modelo con menos de `minimo_fotos_clase = 20` fotos en
  train+val sigue siendo **no fiable** (`no_concluyente/clase_no_fiable`). Con
  el umbral de 30 no debería ocurrir; queda como red de seguridad del
  pipeline existente;
- `otra_forma` nunca sale como forma: es `no_concluyente/otra_forma`. Mismo
  precedente que la clase `otra` del clínico.

**Entrada en el servicio.** La foto entera, con la misma normalización que en
el entrenamiento (`cargar_imagen` y el lado de 224), en `mano_completa` y en
`primer_plano`. Solo se ejecuta si el análisis es `ok`: una foto sin mano ni
primer plano sigue saliendo `no_concluyente` sin pantalla de resultado, igual
que hoy.

**Instalación (Q6, decisión del dueño, 2026-12-03).** El modelo de forma
**se instala siempre** que 2.3 produzca un `.tflite` que cargue. Las métricas
de test (precisión de las aceptadas y cobertura a `confianza_minima_forma`,
matriz de confusión) **se reportan en la FICHA y no bloquean** la
instalación ni el análisis. Un modelo malo produce más recomendaciones
generales o una forma equivocada, nunca una pantalla sin resultado.

**Confianza mínima (`confianza_minima_forma`).** Segundo parámetro de
`config.toml` de este cambio, pedido por el dueño. Decide solo entre
recomendación «por forma» y «en general».
- **Valor propuesto: 0,60. A validar por el dueño** con la FICHA de 2.3
  (U.6). Sin respuesta, queda 0,60.
- Razón: el modelo tiene como mucho 5 clases (4 formas + `otra_forma`, sin
  stiletto). Con ≥ 0,5 la clase elegida suma más probabilidad que todas las
  demás juntas; 0,60 deja margen sobre ese empate. Más alto (los umbrales
  calibrados del clínico rondan 0,7) protege mejor de decir una forma
  equivocada, pero el coste de equivocarse aquí es bajo: la clienta recibe
  sugerencias de otra forma, no un diagnóstico. Y las fotos de celular darán
  confianzas más bajas que las de Instagram (cambio de dominio), así que un
  umbral alto haría que en la demo casi todas salgan `general`.
- Cómo se valida: 2.3 registra en la FICHA la precisión y la cobertura de las
  aceptadas **en val** a 0,50, 0,60, 0,70 y al umbral calibrado. Si a 0,60 la
  precisión en val queda bajo 0,80, la FICHA lo señala y el dueño decide.
  Test no se usa para elegir el valor.
- Viaja con el modelo: la exportación lo copia de `config.toml` a
  `metadatos.json`, y el servicio lo lee de ahí (como los umbrales del
  clínico). Cambiarlo exige regenerar `metadatos.json` y subir el tar, **no
  reentrenar**. Un `metadatos.json` sin el campo cuenta como modelo que no
  carga (`modelo_no_entrenado`), con el motivo en el log.

**Garantía de resultado.** La CNN de forma es la única pieza nueva dentro de
`POST /vision/analizar`, y ningún fallo suyo puede cambiar el resto de la
respuesta:

| Situación de la CNN | `forma_unas` | Recomendación que recibe la clienta |
|---|---|---|
| Confianza ≥ `confianza_minima_forma`, forma con lista | `ok` | Por forma |
| Confianza ≥ mínimo, forma sin lista (pocos datos) | `ok` | General, `pocos_datos_forma` |
| Confianza < mínimo | `no_concluyente/confianza_baja` | General, `sin_forma` |
| Predice `otra_forma` (con cualquier confianza) | `no_concluyente/otra_forma` | General, `sin_forma` |
| Clase en `clases_no_fiables`, confianza ≥ mínimo | `no_concluyente/clase_no_fiable` | General, `sin_forma` |
| Modelo ausente, corrupto, sin `confianza_minima_forma` o con clases que no casan | `no_concluyente/modelo_no_entrenado` | General, `sin_forma` |
| Excepción al clasificar, salida con NaN o que no es una distribución, o más de **2 s** | `no_concluyente/clasificacion_fallida` | General, `sin_forma` |

En todas las filas `POST /vision/analizar` responde **200** con el mismo
`estado`, uñas y reporte clínico que daría sin CNN de forma, y la API
arranca. **Ninguna entrada válida termina en 5xx por la forma.** El tope de
2 s: MobileNetV3Small en CPU tarda del orden de decenas de ms; 2 s solo salta
si algo va mal y deja el análisis completo dentro de lo que la clienta
espera.

La otra mitad de la garantía es que la recomendación general exista siempre:
el artefacto de reglas se versiona y se despliega con la API, y un test
comprueba que el artefacto versionado carga sin errores y tiene `general`
con 1 a 3 recomendaciones. Así `sin_datos` queda como degradación defensiva
que no puede darse en el despliegue de la defensa.

**Independencia del reporte de salud.** El reporte clínico
(`estado_clinico`) y `GET /salud` no dependen de la CNN de forma: con el
modelo de forma ausente o fallando, el reporte clínico sale idéntico, y
`/salud` responde 200 sin marcar el servicio como no sano, solo informando
que el modelo de forma no está cargado: gana el campo
`clasificador_forma_cargado: bool`, y `ok` sigue valiendo `true` en todo
caso. Así un fallo de la forma tampoco
puede hacer que Render reinicie el servicio por el health check.

**Lo que esas métricas no prueban.** Test son capturas de Instagram: uñas
esculpidas, fotos de profesional, primer plano. La clienta sube fotos de
celular, a menudo con uña natural y la mano entera. No hay ninguna foto de
clienta etiquetada con forma, así que **no hay medida de acierto en
producción**. Se dice así en la FICHA y en la defensa.

## Decisions

1. **La forma sale de la CNN (2026-12-03).** La regla geométrica no da
   almendra ni stiletto, justo las formas que más pesan en el nail art
   (almendra = 44 % de las aptas del lote A). La recomendación usa
   `forma_unas.forma` cuando es `ok`, y nada más del análisis.
2. **Las recomendaciones son el resultado principal (2026-12-03).** Se piden
   solas tras un análisis `ok`, sin botón, y aparecen antes del detalle de
   uñas y del botón del reporte clínico. El reporte clínico conserva su botón
   y su contenido. Revierte «se carga al pulsar» (decisión 2 del 2026-11-17):
   su razón era no gastar peticiones en quien no mira, y ahora es lo que todas
   miran.
3. **Respaldo general** cuando no hay forma o la forma tiene pocos datos,
   diciendo siempre en cuál de los dos casos estamos.
4. **Valores fijos** (cambiar uno es un diff revisado de esta spec): hasta 3
   recomendaciones, `n ≥ 5`, `N(f) ≥ 20`, hasta 6 fotos por recomendación, 2
   visibles sin expandir, firma de 3600 s, espera de firma de 3 s, tope de
   2 s para clasificar la forma, espera de 10 s de la petición de
   recomendaciones en el frontend, copias de lado mayor ≤ 1080 px en JPEG
   calidad 80, 1 MB por objeto, tope de 500 MB. **Dos excepciones, ambas en
   `config.toml` por decisión del dueño:** el umbral de clase rara (30) y
   `confianza_minima_forma` (0,60, a validar).
5. **Etiquetas con clave sha256 y sin texto libre.**
6. **Las fotos del dataset se muestran a las clientas (2026-12-03), por URL
   firmada.** El dueño afirma que no hay conflicto de derechos. Los
   usernames, rostros y derechos de terceros quedan como **riesgo anotado, no
   como bloqueo**. Mitigaciones que no frenan nada: solo se muestran aptas (lo
   que ya excluye `no_es_foto_de_unas` y `collage`), el aviso dice que son
   ejemplos de los diseños más frecuentes (decisión 18), y retirar una foto
   no exige desplegar. Las copias se
   suben sin metadatos (EXIF, XMP, GPS). No se recorta ni difumina.
7. **Duplicados exactos** se cuentan una vez; los casi-duplicados se marcan
   `duplicada` a ojo y la partición los agrupa.
8. **El frontend deja de mostrar la forma geométrica por uña** (etiqueta,
   «estimación poco fiable» y la explicación del contorno). Mostrar las dos
   formas en la misma pantalla daría respuestas contradictorias. Los campos
   siguen en el contrato del servicio.
9. **`otra_forma` se entrena como clase y nunca se expone.** Sin ella, una
   bailarina se clasificaría con confianza alta como almendra o cuadrada.
10. **Las clases raras se excluyen por umbral (2026-12-03).** Ver «Limpieza
    de clases raras». Excluir y no fusionar: fusionar stiletto en
    `otra_forma` mezclaría geometrías distintas (punta afilada frente a punta
    recta de bailarina) en una clase cuyo único papel es abstenerse.
11. **La CNN de forma nunca bloquea el análisis ni su instalación
    (2026-12-03, Q6).** Se instala siempre; sus métricas se reportan; la
    confianza mínima solo elige entre «por forma» y «en general». Ver
    «Instalación» y «Garantía de resultado». **Descartado:** instalar el
    modelo o permitir el análisis solo si pasa un umbral en test (era la
    recomendación anterior: precisión ≥ 0,85 y cobertura ≥ 0,50). Motivo: con
    el lote B entrando el 2026-12-03 y la defensa el 2026-12-11 no hay margen
    para reentrenar si no pasa, y un bloqueo convertiría un modelo flojo en
    una demo sin forma en el mejor caso o, si alguien lo leyera como
    condición del análisis, sin resultado. El caso que el umbral protegía (un
    modelo que dice «almendra» a todo) queda visible en la matriz de la FICHA
    y su daño es acotado: sugerencias de otra forma, no un diagnóstico.
12. **Las copias del bucket se mantienen sin fecha de borrado (2026-12-03,
    Q7).** No se vacían. Al decidirse, la retención de Q4 (2026-12-18) seguía
    aplicando al zip y sus extracciones; desde el 2026-12-04 tampoco aplica a
    ellos (decisión 15). Derechos de terceros: riesgo anotado; el dueño
    afirma que no hay conflicto.
13. **Las fotos expandibles son las de cada categoría (2026-12-03, Q9).** 2
    visibles y el resto tras «Ver más», por categoría. Las categorías (como
    mucho 3) se muestran siempre todas.
14. **Se entrena con muestra + lote A + lote B (2026-12-03, Q10)**, los tres
    validados con el validador oficial antes de 2.2. Contingencia en
    «Calendario y rebanadas».
15. **Las fotos y el dataset no tienen fecha de borrado (2026-12-04,
    reemplaza Q4).** El zip, sus extracciones y las copias del bucket se
    mantienen; se borran solo si la persona fotografiada lo pide, y entonces
    se borran sus fotos de todos los sitios de «Política de datos». Motivo:
    decisión del dueño. **Reemplazado:** Q4 = a (2026-11-17), que fijaba la
    retención del zip y sus extracciones hasta el 2026-12-18. Coherente con
    `services/vision/README.md` §7.
16. **Correcciones de contrato de nv-contracts tras 1.1 (2026-12-04).**
    Incorporadas en este documento: `lote` con tres valores, regla única de
    `publicable`, campos de `ResultadoAnalisis` con valor por defecto e
    invariante en una sola dirección, precedencia de motivos sobre la
    confianza redondeada, validación manual de `forma` y `forma_invalida` en
    `ErrorApi`, ubicación y `version` del artefacto de reglas, resolución del
    frontend ampliada, `/salud` con `clasificador_forma_cargado`, ubicación y
    metadatos del modelo de forma, claves de `config.toml`, ranking sobre
    valores exactos con desempate por `categoria`, construcción de la URL
    firmada y espera de 10 s en el frontend.
17. **La subida (2.5) solo sube las fotos que usa el artefacto (2026-12-04).**
    Sube los sha256 que aparecen en alguna lista `fotos` del artefacto de
    reglas vigente: como mucho 108 (6 listas × 3 recomendaciones × 6 fotos).
    Sigue cumpliendo «Fotos del artefacto presentes». **Descartado:** subir
    todas las aptas y publicables (~2.300). Motivo: con copias de hasta 1 MB
    puede pasar el tope de 500 MB y el plan gratuito de 1 GB del proyecto,
    para fotos que ninguna respuesta firma. Consecuencia aceptada: si se
    regenera el artefacto y cambian las fotos elegidas, hay que volver a
    ejecutar 2.5 (es idempotente; solo sube las nuevas). Las copias que dejan
    de usarse no se borran solas.
18. **El aviso no dice de dónde salen las fotos (2026-12-05).** La frase
    sobre las fotos del texto fijo de `aviso` pasa a ser «Las fotos son
    ejemplos de esos diseños.»: el aviso solo dice que son los diseños más
    frecuentes. Motivo: decisión del dueño; las fotos **sí** son trabajos del
    estudio. **Descartado:** «Las fotos son ejemplos publicados en redes
    sociales, no trabajos del estudio.» Motivo: es falso.

## Política de datos

| Qué | Dónde | Quién lo lee | Retención | Cómo se borra |
|---|---|---|---|---|
| `insta-dataset.zip` y extracciones | Fuera del repo (ignorado por Git) | El equipo | Sin fecha de borrado (decisión 15, 2026-12-04; reemplaza Q4). Se borra solo si la persona fotografiada lo pide | Las fotos de quien lo pida: borrando esos archivos del zip y de las extracciones |
| Imágenes enviadas a Claude para etiquetar | Servicio de IA externo | El proveedor | La del proveedor | Autorizado por escrito (U.1) |
| Etiquetas | Versionadas en `services/vision/datasets` | Quien accede al repo | Mientras se usen | Commit que las borra |
| Modelo de forma (`.tflite` y metadatos) | Fuera de Git; `modelos.tar.gz` de Render | La API | Mientras se use | Reemplazando el tar |
| Copias comprimidas (solo las fotos que usa el artefacto, ≤ 108; decisión 17) | Bucket privado `referencias-diseno` | La API con la clave de servicio | Sin fecha de borrado (Q7, 2026-12-03; decisión 15, 2026-12-04). Se borra solo si la persona fotografiada lo pide | Una foto (la de quien lo pida): borrando su objeto. Todas, si algún día se decide: vaciando el bucket y aplicando el rollback |
| URLs firmadas | Navegador de la clienta | Cualquiera que abra la página | 3600 s | Caducan solas |
| Artefacto de reglas | Repo (`services/api/app/vision/reglas_diseno.json`) y API | Público (números, textos y sha256) | Mientras se use | Reemplazándolo |
| Foto de la clienta | Igual que hoy en `POST /vision/analizar`: no se guarda | Servicio, en memoria | Ninguna | — |
| Petición de recomendaciones | Navegador → API | API | En logs solo la forma | — |

La foto de la clienta **no se guarda, no se compara con el dataset y no se usa
para entrenar**. La CNN de forma la lee en memoria dentro del mismo análisis
que ya existe. El dataset no contiene datos biométricos de clientas del
estudio; puede contener rostros y usernames de terceros (riesgo anotado).

## Casos límite

| Caso | Comportamiento |
|---|---|
| Análisis `ok` con `forma_unas.estado = ok` | Petición con esa `forma`; `base: forma` o `pocos_datos_forma` |
| Análisis `ok` con `forma_unas` no concluyente (cualquier motivo) | Petición sin `forma`; `base: general`, `sin_forma` |
| Clienta con uñas stiletto (clase excluida por rara) | La CNN no conoce `stiletto`: sale otra forma con confianza suficiente o `no_concluyente`; nunca `stiletto` |
| `GET /recomendaciones/diseno?forma=stiletto` | Válida (es una de las 5); su lista es `[]` → `base: general`, `pocos_datos_forma` |
| CNN predice `otra_forma` (bailarina) | `no_concluyente/otra_forma`; recomendación general |
| Sin modelo de forma instalado, o falla al cargar | La API arranca; `forma_unas` `no_concluyente/modelo_no_entrenado`; `modelo_forma: null`; el resto del análisis igual; recomendación general |
| El clasificador lanza una excepción, devuelve NaN o tarda > 2 s | 200; `forma_unas` `no_concluyente/clasificacion_fallida`; el resto del análisis igual; recomendación general |
| Análisis no concluyente (sin mano, foto pequeña, uñas no visibles) | Sin pantalla de resultado: sin recomendaciones ni petición |
| Recomendación sin fotos (ninguna candidata, firma caída, objetos borrados) | Se muestra la categoría con nombre y descripción, sin galería ni botón «Ver más» |
| Exactamente 2 fotos | Las 2 visibles, sin botón «Ver más» |
| URL caducada (pestaña abierta > 1 h) o imagen que no carga | Esa imagen se oculta; el resto sigue |
| Sin artefacto de reglas o inválido | `sin_datos`; el resto del análisis y el reporte clínico intactos |
| API caída o error de red al pedir recomendaciones | Mensaje de error y «Reintentar» dentro del bloque; el resultado y el reporte clínico visibles |
| Nueva foto con la petición en curso | Se descarta la respuesta anterior; tras el nuevo análisis se pide de nuevo |

## Risks / Trade-offs

- **Cambio de dominio Instagram → celular.** La CNN aprende de uñas
  esculpidas y fotos de profesional; las clientas suben uñas naturales con la
  mano entera. Sin fotos de clienta etiquetadas no se puede medir. Se nota
  cuando la forma dicha no coincide con la que ve la clienta.
- **Desbalance:** almendra es el 44 % del lote A. El modelo tenderá a decir
  almendra; los pesos de clase del pipeline lo compensan en parte y la matriz
  de confusión en la FICHA lo hace visible. La frontera almendra/ovalada ya
  fue la más inestable al etiquetar (FICHA §5).
- **Stiletto no llega a ninguna clienta** mientras tenga menos de 30 fotos
  (con muestra + A tenía 7; el lote B dirá si la readmite). Peor aún: si
  sigue excluida, la CNN no la conoce y una uña stiletto puede salir como
  almendra con confianza alta. Se resuelve con datos, no con código.
- **Un modelo de forma flojo se instala igual** (Q6). Riesgo aceptado por el
  dueño: más recomendaciones generales o una forma equivocada en la demo.
  Mitigación: la FICHA muestra la matriz de confusión y la cobertura antes de
  desplegar, y el dueño puede subir `confianza_minima_forma` sin reentrenar.
- **Lote B recién llegado.** Validado solo por el validador oficial (shape e
  invariantes), no revisado a mano como la muestra. Si sus etiquetas de
  forma son más ruidosas, el modelo empeora sin que el validador lo note. La
  FICHA registra los conteos por lote para que una distribución rara se vea.
- **~~Sin zip después del 2026-12-18 (Q4) con copias que siguen (Q7).~~**
  Riesgo retirado el 2026-12-04 (decisión 15): el zip ya no tiene fecha de
  borrado, así que se puede reentrenar y regenerar copias desde el original.
  Solo faltarán las fotos de quien pida borrarlas.
- **Clave de servicio en Render.** Se salta toda la RLS: si se filtra, se
  filtra toda la base. Mitigación: solo en variables de entorno de Render,
  nunca en logs; QA revisa que no aparezca en respuestas ni en el bundle.
- **Derechos de terceros, usernames y rostros** en fotos mostradas: riesgo
  asumido por el dueño el 2026-12-03, sin bloqueo. Con Q7 el riesgo **no
  tiene fecha de fin**: las copias se siguen sirviendo sin fecha de borrado,
  y desde el 2026-12-04 (decisión 15) el zip original tampoco se borra. Se
  borran solo las fotos de quien lo pida. El dueño afirma que no hay
  conflicto; queda anotado.
- **Recolección de URLs:** cualquiera puede llamar al endpoint y recibir URLs
  válidas por 1 h. Aceptado: la audiencia es pública por diseño.
- **RAM de Render (512 MB):** un segundo `.tflite` (MobileNetV3Small, del
  orden de MB) más la firma. QA lo mide tras desplegar.
- **Recomendaciones iguales para todas las formas** con ranking por
  frecuencia: U.4 lo revisa; Q3 = b es la salida.
- **Plazo:** 8 días hasta el 2026-12-11. La fusión en la rama protegida y la
  subida del tar de modelos dependen del dueño (U.7).

## Open Questions

Respondidas (U.2, 2026-11-17): Q1 = a (reglas en JSON versionado, servidas
por `services/api`), Q2 = a, Q3 = a, Q4 = a (retención hasta 2026-12-18; **reemplazada
el 2026-12-04** por decisión del dueño: sin fecha de borrado, ver decisión
15), Q5 = a (≥ 85/100; U.3 la cumplió el 2026-12-02).

Respondidas por el dueño el **2026-12-03** (U.8). Ninguna queda abierta:

| # | Pregunta | Respuesta | Dónde se aplica |
|---|---|---|---|
| Q6 | ¿Qué exige la CNN de forma para instalarse? | Nada: se instala siempre y el análisis nunca deja de dar resultado y recomendaciones. Las métricas se reportan. La confianza mínima solo elige «por forma» o «en general». Se descarta la recomendación anterior (umbral de adopción) | Decisión 11; «Instalación», «Confianza mínima», «Garantía de resultado» |
| Q7 | ¿Retención de las copias del bucket tras el 2026-12-18? | Se mantienen; no se vacía. Derechos: riesgo anotado. (Desde el 2026-12-04 no hay fecha de borrado para nada del dataset: decisión 15) | Decisión 12; «Política de datos»; riesgos |
| Q8 | ¿Qué pasa con el PR #59? | Cerrado sin fusionar el 2026-12-03, sustituido por este cambio. Servicios enlazados, diferidos | Cabecera; fuera de alcance |
| Q9 | «Si hay más de 2, expandible»: ¿fotos o categorías? | Fotos de cada categoría | Decisión 13; tarea 6.5 desbloqueada |
| Q10 | ¿Con qué datos se entrena para la defensa? | Muestra + lote A + lote B, validados con el validador oficial antes de entrenar | Decisión 14; calendario y contingencia; tarea 2.1 |

Único valor pendiente de confirmar, sin bloquear nada:
`confianza_minima_forma` = 0,60 (a validar por el dueño en U.6; sin
respuesta, queda 0,60).
