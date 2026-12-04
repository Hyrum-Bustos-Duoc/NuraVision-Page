# Spec Delta

## Purpose
Recomendaciones orientativas de categorías de diseño según la forma de
`forma_unas`, con fotos de ejemplo del dataset servidas por URL firmada,
mostradas como resultado principal del análisis y separadas del reporte
clínico. La petición nunca transporta la foto de la clienta.

## ADDED Requirements

### Requirement: Contrato de recomendaciones
`GET /recomendaciones/diseno` SHALL recibir solo `forma` (una de las 5 formas o ausente) y SHALL responder con el shape `RecomendacionesDiseno` de `design.md`. Una combinación de `estado`, `base` y `motivo_general` fuera de la tabla de la regla de selección MUST NOT poder construirse. `recomendaciones` SHALL tener entre 1 y 3 elementos si `estado = "ok"` y 0 si `estado = "sin_datos"`, MUST NOT incluir `otro`, y cada una SHALL tener entre 0 y 6 `fotos`. `aviso` SHALL ser el texto fijo de `design.md`.

#### Scenario: Forma con datos suficientes
- **WHEN** las reglas tienen para `cuadrada` las recomendaciones `francesa`, `color_solido` y `glitter` y se pide `forma=cuadrada`
- **THEN** la respuesta es `estado: "ok"`, `base: "forma"`, `motivo_general: null`, `forma: "cuadrada"` y esas 3 en ese orden, cada una con `nombre` y `descripcion` no vacíos

#### Scenario: Forma con pocos datos o excluida
- **WHEN** la lista de `stiletto` está vacía, `general` no, y se pide `forma=stiletto`
- **THEN** la respuesta es `estado: "ok"`, `base: "general"`, `motivo_general: "pocos_datos_forma"`, `forma: "stiletto"` y las recomendaciones de `general`

#### Scenario: Sin forma
- **WHEN** se piden recomendaciones sin `forma`
- **THEN** la respuesta es `estado: "ok"`, `base: "general"`, `motivo_general: "sin_forma"`, `forma: null`

#### Scenario: Forma inválida
- **WHEN** se pide `forma=bailarina`, `forma=otra_forma`, `forma=` o `forma=CUADRADA`
- **THEN** la respuesta es 400 con `codigo: "forma_invalida"` y ninguna recomendación

#### Scenario: Invariantes del contrato
- **WHEN** se intenta construir una respuesta `ok` con `base: null`, una `sin_datos` con recomendaciones, una `ok` con 4 recomendaciones, una con `otro` o una recomendación con 7 fotos
- **THEN** la validación rechaza cada una

#### Scenario: La petición no lleva imagen
- **WHEN** la UI pide recomendaciones después de un análisis
- **THEN** la petición es un GET con solo el parámetro `forma` (o ninguno): sin cuerpo, sin foto, recortes, coordenadas ni datos de las uñas

### Requirement: Firma de fotos
Para cada respuesta `ok`, la API SHALL firmar con la clave de servicio, en una sola petición a Storage con caducidad de 3600 s y espera máxima de 3 s, solo los objetos `insta/<sha256>.jpg` de las fotos de las recomendaciones que devuelve, tomadas del artefacto cargado. El endpoint MUST NOT aceptar del cliente ninguna ruta ni sha256. Un objeto inexistente SHALL omitirse. Cualquier otro fallo de la firma (sin variables de entorno, error, tiempo agotado, respuesta ilegible) SHALL dejar `fotos: []` en todas las recomendaciones, sin cambiar el resto de la respuesta ni producir un 5xx. La clave de servicio MUST NOT aparecer en respuestas, logs, el repositorio ni el bundle del frontend.

#### Scenario: Fotos firmadas
- **WHEN** las reglas dan 6 fotos a `francesa` en `cuadrada` y Storage (simulado) firma todas
- **THEN** la recomendación trae 6 `fotos`, en el orden del artefacto, cada una con su sha256 y una `url` https; Storage recibió una sola petición de firma, con 3600 s

#### Scenario: Objeto borrado
- **WHEN** Storage informa que 1 de las 6 rutas no existe
- **THEN** la recomendación trae las otras 5, en orden

#### Scenario: Storage caído
- **WHEN** la firma tarda más de 3 s o responde 500
- **THEN** la respuesta es 200 con las mismas recomendaciones y `fotos: []` en todas, y el log registra el motivo sin la clave ni URLs

#### Scenario: Sin clave configurada
- **WHEN** la API arranca sin `SUPABASE_SERVICE_ROLE_KEY`
- **THEN** arranca, lo registra una vez, y toda respuesta trae `fotos: []`

#### Scenario: Parámetros extra
- **WHEN** se pide `GET /recomendaciones/diseno?forma=ovalada&ruta=otro-bucket/x.jpg`
- **THEN** la respuesta es la misma que sin `ruta` y Storage no recibe esa ruta

### Requirement: Degradación sin reglas
Sin un artefacto de reglas válido (no existe, no se puede leer, no cumple `ReglasDiseno`, o incluye `otro`, una categoría desconocida, una recomendación con `imagenes < 5`, más de 6 fotos o un sha256 mal formado), la API SHALL seguir respondiendo, cada petición válida SHALL devolver `estado: "sin_datos"` con `version_reglas: null`, y el motivo SHALL quedar en el log. Nada de esto MUST producir un 5xx ni afectar a `POST /vision/analizar`.

#### Scenario: Sin artefacto
- **WHEN** el artefacto no existe y se pide `forma=ovalada`
- **THEN** la respuesta es 200 con `estado: "sin_datos"`, `recomendaciones: []`, `version_reglas: null`, y `POST /vision/analizar` responde igual

#### Scenario: Artefacto inválido
- **WHEN** el artefacto trae una recomendación con `categoria: "otro"`, con `imagenes: 3` o con 7 fotos
- **THEN** no se carga ninguna regla, el motivo queda en el log y toda petición válida devuelve `sin_datos`

#### Scenario: General vacía
- **WHEN** el artefacto es válido pero `general` está vacía y la forma pedida no tiene lista
- **THEN** la respuesta es `estado: "sin_datos"` con la `version_reglas` del artefacto

### Requirement: Recomendación general siempre disponible en el despliegue
El artefacto de reglas versionado SHALL desplegarse con la API y SHALL cargarse sin errores con `general` de 1 a 3 recomendaciones, de modo que `sin_datos` no pueda darse en el despliegue. Un test SHALL comprobarlo sobre el artefacto versionado, y su fallo SHALL impedir dar por buena la tarea que lo genera o lo sirve.

#### Scenario: Artefacto versionado sano
- **WHEN** se ejecuta la suite de la API con el artefacto de reglas versionado
- **THEN** el artefacto carga sin errores, `general` tiene entre 1 y 3 recomendaciones, y `GET /recomendaciones/diseno` sin `forma` responde `estado: "ok"`, `base: "general"`

#### Scenario: Artefacto regenerado sin general
- **WHEN** se regenera el artefacto con etiquetas sintéticas que dejan `general` vacía y se versiona
- **THEN** el test anterior falla

### Requirement: Recomendaciones como resultado principal
Tras un análisis con estado `ok`, la UI SHALL pedir las recomendaciones una sola vez, sin que la clienta pulse nada, con `forma` = `forma_unas.forma` si `forma_unas.estado = "ok"` y sin `forma` en cualquier otro caso. El bloque de recomendaciones SHALL aparecer en el DOM antes del detalle de uñas y antes del botón del reporte clínico. El reporte clínico SHALL seguir tras su botón, sin cambios. Ningún texto del reporte clínico SHALL aparecer en el bloque de recomendaciones ni al revés. Nada del bloque SHALL persistirse en `localStorage`, `sessionStorage` ni cookies.

#### Scenario: Carga automática con forma
- **WHEN** el análisis responde `ok` con `forma_unas = {estado: "ok", forma: "ovalada"}`
- **THEN** se envía exactamente una petición con `forma=ovalada`, sin interacción, y el bloque aparece antes del botón del reporte clínico

#### Scenario: Sin forma reconocida
- **WHEN** el análisis responde `ok` con `forma_unas.estado = "no_concluyente"` o sin `forma_unas`
- **THEN** se envía una petición sin `forma`

#### Scenario: Fallo de la CNN de forma no se nota como error
- **WHEN** el análisis responde `ok` con `forma_unas` `no_concluyente` por `modelo_no_entrenado`, `clasificacion_fallida`, `confianza_baja`, `clase_no_fiable` u `otra_forma`
- **THEN** el bloque muestra la línea de `sin_forma` y las recomendaciones generales con sus fotos; no aparece ningún mensaje de error ni el botón «Reintentar»

#### Scenario: Análisis no concluyente
- **WHEN** el análisis responde `no_concluyente`
- **THEN** no aparece el bloque y no se envía ninguna petición de recomendaciones

#### Scenario: Reporte clínico secundario e independiente
- **WHEN** con las recomendaciones visibles se abre y se cierra el reporte clínico
- **THEN** las recomendaciones no cambian ni se vuelven a pedir, y el bloque de recomendaciones no contiene el aviso clínico ni nombres de señales

#### Scenario: Nueva foto
- **WHEN** con la petición en curso la clienta elige otra foto
- **THEN** una respuesta que llegue de la petición anterior no se pinta, y tras el nuevo análisis se envía una petición nueva

### Requirement: Contenido del bloque de recomendaciones
El bloque SHALL mostrar el aviso, una línea con la base y hasta 3 categorías con `nombre`, `descripcion` y su galería, en el orden recibido. MUST NOT mostrar `frecuencia`, `afinidad` ni `imagenes` en ninguna forma.

| Caso | Línea de base |
|---|---|
| `base: forma` | «Diseños frecuentes para uñas {forma}» |
| `base: general`, `sin_forma` | «No pudimos reconocer con seguridad la forma de tus uñas. Estos son los diseños más frecuentes en general.» |
| `base: general`, `pocos_datos_forma` | «Aún tenemos pocos ejemplos de uñas {forma}. Estos son los diseños más frecuentes en general.» |
| `base: general`, motivo desconocido | «Estos son los diseños más frecuentes en general.» |
| `sin_datos` | «Todavía no tenemos recomendaciones de diseño.» (sin aviso ni lista) |
| Mientras carga | Un indicador de carga dentro del bloque |

#### Scenario: Con forma
- **WHEN** la respuesta es `ok` con `base: "forma"`, `forma: "cuadrada"` y 2 recomendaciones
- **THEN** el bloque muestra el aviso, la línea con «cuadrada» y las 2 categorías en ese orden, sin ningún número

#### Scenario: Sin datos
- **WHEN** la respuesta es `sin_datos`
- **THEN** el bloque muestra «Todavía no tenemos recomendaciones de diseño.», sin lista, y el resto de la pantalla sigue funcionando

#### Scenario: Error de red
- **WHEN** la petición falla por red, por tiempo de espera o con un 5xx
- **THEN** el bloque muestra «No pudimos cargar las recomendaciones.» y un botón «Reintentar»; el resultado y el reporte clínico siguen visibles; pulsar «Reintentar» envía una petición nueva

#### Scenario: Respuesta con forma rota
- **WHEN** llega un 200 con `estado: "ok"` y una recomendación con `nombre: "  "`, o con `recomendaciones: []`, o con `estado: "quizas"`
- **THEN** el bloque se pinta como `sin_datos`, sin «[object Object]» ni página en blanco

#### Scenario: Aviso vacío
- **WHEN** llega `aviso: ""` o un `aviso` que no es texto
- **THEN** se muestra el texto fijo del aviso de `design.md`

### Requirement: Galería de fotos expandible
La expansión aplica a las fotos de cada categoría, no a la lista de categorías (Q9, dueño, 2026-12-03): las categorías recibidas se muestran siempre todas. Cada categoría con fotos SHALL mostrar las 2 primeras. Con más de 2, SHALL mostrar un botón «Ver más ejemplos ({n restantes})» con `aria-expanded` y `aria-controls`, operable con teclado, que muestra el resto y pasa a «Ver menos». Las fotos ocultas MUST NOT estar en el DOM ni pedirse por red antes de expandir. Cada foto SHALL tener texto alternativo con el nombre de la categoría. Una foto que no carga SHALL ocultarse sin afectar al resto. Una foto inválida según la resolución de `design.md` SHALL descartarse sin descartar la recomendación.

#### Scenario: Seis fotos
- **WHEN** una categoría trae 6 fotos
- **THEN** se ven 2, el botón dice «Ver más ejemplos (4)» con `aria-expanded="false"`, la red solo pidió 2 imágenes; al pulsarlo se ven 6 y `aria-expanded="true"`; al pulsar «Ver menos» se ven 2

#### Scenario: Dos o menos
- **WHEN** una categoría trae 2 fotos, 1 o ninguna
- **THEN** se ven todas, sin botón; con 0 no hay galería y la categoría se muestra con nombre y descripción

#### Scenario: Imagen que no carga
- **WHEN** una URL responde 403 (caducada) o 404
- **THEN** esa imagen se oculta, sin icono roto, y las demás siguen visibles

#### Scenario: Foto inválida
- **WHEN** una foto trae `url: "http://…"`, `url: "javascript:…"` o un sha256 de 10 caracteres
- **THEN** esa foto no se pinta y la categoría y sus otras fotos sí

#### Scenario: Galerías independientes
- **WHEN** se expande la galería de la primera categoría
- **THEN** las de las otras categorías siguen colapsadas
