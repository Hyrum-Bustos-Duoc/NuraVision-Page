# Spec Delta

## Purpose
Recomendaciones orientativas de categorías de diseño de uñas según la forma
predominante del análisis, servidas con el contrato `RecomendacionesDiseno` de
`design.md` y mostradas tras un botón propio, separado del reporte clínico.
Cada categoría lleva hasta 3 fotos de inspiración revisadas, servidas desde
el bucket público `inspiracion-diseno`, y los servicios activos del catálogo
que la realizan, con enlace a la reserva. La petición nunca transporta una
imagen de la clienta. Actualizado el 2026-12-01 (`proposal.md`, decisiones
8–11); el caso principal es `ovalada`.

## ADDED Requirements

### Requirement: Contrato de recomendaciones
El servicio de recomendaciones SHALL recibir solo `forma` (una de las 5 formas o ausente) y SHALL responder con el shape `RecomendacionesDiseno` de `design.md`. Una combinación de `estado`, `base` y `motivo_general` fuera de la tabla de la regla de selección MUST NOT poder construirse. `recomendaciones` SHALL tener entre 1 y 3 elementos si `estado = "ok"` y 0 si `estado = "sin_datos"`, y MUST NOT incluir la categoría `otro`. Cada recomendación SHALL llevar `fotos` con entre 0 y 3 sha256 de 64 hex en minúsculas, sin repetir dentro de la respuesta, tomados de la lista elegida por la regla de selección. `aviso` SHALL ser el texto fijo de `design.md`.

#### Scenario: Forma con datos suficientes
- **WHEN** las reglas cargadas tienen para `ovalada` las recomendaciones `francesa`, `color_solido` y `glitter` y se pide `forma = ovalada`
- **THEN** la respuesta es `estado: "ok"`, `base: "forma"`, `motivo_general: null`, `forma: "ovalada"` y esas 3 recomendaciones en ese orden, cada una con `nombre` y `descripcion` no vacíos y las `fotos` de la lista de `ovalada`

#### Scenario: Forma con pocos datos
- **WHEN** la lista de `ovalada` en las reglas está vacía, la lista `general` no, y se pide `forma = ovalada`
- **THEN** la respuesta es `estado: "ok"`, `base: "general"`, `motivo_general: "pocos_datos_forma"`, `forma: "ovalada"` y las recomendaciones de `general` con sus `fotos`

#### Scenario: Sin forma
- **WHEN** se piden recomendaciones sin `forma`
- **THEN** la respuesta es `estado: "ok"`, `base: "general"`, `motivo_general: "sin_forma"`, `forma: null` y las recomendaciones de `general`

#### Scenario: Forma inválida
- **WHEN** se pide `forma = bailarina`, `forma = ""` o `forma = CUADRADA`
- **THEN** la respuesta es un error 400 con `codigo: "forma_invalida"` y no se devuelve ninguna recomendación

#### Scenario: Invariantes del contrato
- **WHEN** se intenta construir una respuesta `ok` con `base: null`, una `sin_datos` con recomendaciones, una `ok` con 4 recomendaciones, una con la categoría `otro`, una recomendación con 4 fotos, una foto que no es un sha256 de 64 hex en minúsculas, o el mismo sha256 en dos recomendaciones
- **THEN** la validación rechaza cada una

#### Scenario: La petición no lleva imagen
- **WHEN** la UI pide recomendaciones después de un análisis
- **THEN** la petición contiene solo el parámetro `forma` (o ninguno): ni la foto, ni recortes, ni coordenadas, ni datos de las uñas

### Requirement: Degradación sin reglas
Sin un artefacto de reglas válido (no existe, no se puede leer, no cumple el shape `ReglasDiseno`, o incluye `otro`, una categoría desconocida o una recomendación con `imagenes < 5`), el servicio SHALL seguir respondiendo, cada petición válida SHALL devolver `estado: "sin_datos"` con `version_reglas: null`, y el motivo SHALL quedar en el log sin datos de la petición más allá de la forma. Nada de esto MUST producir un 5xx ni afectar a `POST /vision/analizar`.

#### Scenario: Sin artefacto
- **WHEN** el artefacto de reglas no existe y se pide `forma = ovalada`
- **THEN** la respuesta es 200 con `estado: "sin_datos"`, `recomendaciones: []`, `version_reglas: null`, y `POST /vision/analizar` responde igual que antes de este cambio

#### Scenario: Artefacto inválido
- **WHEN** el artefacto trae una recomendación con `categoria: "otro"`, con `imagenes: 3` o con 4 fotos
- **THEN** no se carga ninguna regla, el motivo queda en el log y toda petición válida devuelve `sin_datos`

#### Scenario: General vacía
- **WHEN** el artefacto es válido pero `general` está vacía y la forma pedida no tiene lista
- **THEN** la respuesta es `estado: "sin_datos"` con la `version_reglas` del artefacto

### Requirement: Botón de recomendaciones de diseño
Tras un análisis con resultado, la pantalla SHALL mostrar un botón «Ver recomendaciones de diseño», separado del botón del reporte clínico y con el mismo patrón accesible (`aria-expanded`, `aria-controls`, operable con teclado). Antes de pulsarlo MUST NOT existir en el DOM ningún texto ni foto de recomendación ni el aviso de recomendaciones, y MUST NOT haberse hecho la petición de recomendaciones ni ninguna descarga del bucket `inspiracion-diseno`. Abrir o cerrar este bloque MUST NOT cambiar el estado del reporte clínico, y viceversa. Ningún texto del reporte clínico SHALL aparecer dentro del bloque de recomendaciones ni ningún texto de recomendaciones dentro del reporte clínico. Nada del bloque SHALL persistirse en `localStorage`, `sessionStorage` ni cookies.

#### Scenario: Antes de pulsar
- **WHEN** se muestra el resultado de un análisis con `forma_predominante = "ovalada"`
- **THEN** el botón está visible con `aria-expanded="false"`, no se ha enviado ninguna petición de recomendaciones y el DOM no contiene el aviso de recomendaciones

#### Scenario: Pulsar carga una vez
- **WHEN** se pulsa el botón, se cierra y se vuelve a abrir
- **THEN** se envía exactamente una petición, con `forma = ovalada`, y al reabrir se muestran las mismas recomendaciones

#### Scenario: Bloques independientes
- **WHEN** se abre el reporte clínico y después el bloque de recomendaciones, y se cierra el de recomendaciones
- **THEN** el reporte clínico sigue abierto y su contenido no cambió, y el bloque de recomendaciones no contiene el aviso clínico ni nombres de señales clínicas

#### Scenario: Análisis no concluyente
- **WHEN** el análisis responde `no_concluyente` (sin mano, imagen pequeña o uñas no visibles)
- **THEN** no aparece el botón y no se envía ninguna petición de recomendaciones

#### Scenario: Nueva foto
- **WHEN** con el bloque abierto o con la petición en curso, la clienta elige otra foto
- **THEN** el bloque desaparece, una respuesta que llegue después de la petición anterior no se pinta, y tras el nuevo análisis el botón vuelve a estar cerrado

### Requirement: Contenido del bloque de recomendaciones
Al abrir el bloque, la UI SHALL mostrar el aviso, una línea que diga la base y hasta 3 categorías con su `nombre`, su `descripcion`, sus fotos (requisito «Fotos de inspiración») y sus servicios (requisito «Servicios enlazados»), en el orden recibido. MUST NOT mostrar `frecuencia`, `afinidad` o `imagenes` en ninguna forma (porcentaje, barra o número).

| Caso | Línea de base |
|---|---|
| `base: forma` | «Diseños frecuentes para uñas {forma}» |
| `base: general`, `sin_forma` | «No pudimos reconocer con seguridad la forma de tus uñas. Estos son los diseños más frecuentes en general.» |
| `base: general`, `pocos_datos_forma` | «Aún tenemos pocos ejemplos de uñas {forma}. Estos son los diseños más frecuentes en general.» |
| `base: general`, motivo desconocido | «Estos son los diseños más frecuentes en general.» |
| `sin_datos` | «Todavía no tenemos recomendaciones de diseño.» (sin aviso ni lista) |

#### Scenario: Con forma
- **WHEN** la respuesta es `ok` con `base: "forma"`, `forma: "ovalada"` y 2 recomendaciones
- **THEN** el bloque muestra el aviso, la línea con «ovalada» y las 2 categorías en ese orden, sin ningún número

#### Scenario: Respaldo general
- **WHEN** la respuesta es `ok` con `base: "general"` y `motivo_general: "sin_forma"`
- **THEN** el bloque muestra la línea de `sin_forma` y las recomendaciones generales

#### Scenario: Sin datos
- **WHEN** la respuesta es `sin_datos`
- **THEN** el bloque muestra «Todavía no tenemos recomendaciones de diseño.», sin lista, y la pantalla sigue funcionando

#### Scenario: Error de red
- **WHEN** la petición falla por red, por tiempo de espera o con un 5xx
- **THEN** el bloque muestra «No pudimos cargar las recomendaciones.» y un botón «Reintentar»; el resultado del análisis y el reporte clínico siguen visibles; pulsar «Reintentar» envía una petición nueva

#### Scenario: Respuesta con forma rota
- **WHEN** llega un 200 con `estado: "ok"` y una recomendación con `nombre: "  "`, o con `recomendaciones: []`, o con `estado: "quizas"`
- **THEN** el bloque se pinta como `sin_datos`, sin «[object Object]» ni página en blanco

#### Scenario: Aviso vacío
- **WHEN** llega `aviso: ""` o un `aviso` que no es texto
- **THEN** se muestra el texto fijo del aviso de `design.md`

#### Scenario: Fotos inválidas
- **WHEN** una recomendación llega sin `fotos`, con `fotos: null`, con un elemento `"../x"` o `"ABC"`, o con 5 sha256 válidos
- **THEN** la recomendación se muestra igual; los elementos inválidos se descartan y se usan como mucho los 3 primeros válidos

### Requirement: Fotos de inspiración
Cada categoría SHALL mostrar sus fotos (0 a 3) como imágenes cuya URL es la URL pública de `insta/<sha256>.jpg` en el bucket `inspiracion-diseno`, construida con el cliente de Supabase existente, con texto alternativo «Ejemplo de diseño {nombre}». Si el bloque muestra al menos una foto, SHALL mostrar junto a ellas el aviso de inspiración: «Fotos de inspiración publicadas en redes sociales por otras personas. No son trabajos de nuestro estudio. ¿Es tu trabajo y quieres que lo retiremos? Escríbenos a {correo}.», donde `{correo}` es el correo de contacto del contenido del sitio (Panel → Contenido) como enlace `mailto:`. Una foto que no carga MUST desaparecer sin dejar icono roto, texto alternativo visible ni hueco; la categoría y el resto del bloque SHALL seguir igual. Ninguna URL de foto SHALL salir de otro origen que el bucket `inspiracion-diseno`.

#### Scenario: Caso principal
- **WHEN** la respuesta es `ok` con `base: "forma"`, `forma: "ovalada"` y la primera recomendación trae 3 sha256
- **THEN** esa categoría muestra 3 imágenes cuyas URL terminan en `/inspiracion-diseno/insta/<sha256>.jpg`, cada una con su texto alternativo, y el aviso de inspiración con el correo de contacto

#### Scenario: Sin fotos
- **WHEN** todas las recomendaciones traen `fotos: []`
- **THEN** no hay ninguna imagen ni aviso de inspiración en el bloque, y las categorías se muestran con su texto y sus servicios

#### Scenario: Foto retirada
- **WHEN** una de las 3 URL responde 404
- **THEN** esa imagen no está en el DOM visible, sin icono roto ni texto alternativo a la vista, y las otras 2 se muestran

#### Scenario: Todas las fotos fallan
- **WHEN** todas las URL del bloque responden 404 o error de red
- **THEN** el bloque se ve como en «Sin fotos», incluido sin aviso de inspiración

### Requirement: Servicios enlazados
Cada categoría SHALL mostrar los servicios activos del catálogo (los que ya carga `useServicios`) cuya `categoriasDiseno` incluye esa categoría, ordenados por nombre y después por id, como mucho 3. Cada servicio SHALL tener un botón «Reservar {nombre}» que abre `/reservar` con ese servicio ya elegido, con el mismo comportamiento que `useIniciarReserva` (el borrador de reserva se reemplaza). El catálogo SHALL cargarse al abrir el bloque, no antes. Si el catálogo falla o una categoría no tiene servicios, la categoría SHALL mostrarse sin línea de servicios y sin mensaje de error extra.

#### Scenario: Servicio enlazado
- **WHEN** la categoría `francesa` se muestra y el servicio activo «Esmaltado Permanente» tiene `francesa` en `categoriasDiseno`
- **THEN** la categoría muestra el botón «Reservar Esmaltado Permanente», y al pulsarlo la ruta es `/reservar` con ese servicio elegido y el asistente en el mismo paso en que queda al reservar desde la ficha de ese servicio

#### Scenario: Servicio inactivo
- **WHEN** el único servicio con `pedreria_3d` está inactivo
- **THEN** la categoría `pedreria_3d` se muestra sin línea de servicios

#### Scenario: Más de 3 servicios
- **WHEN** 4 servicios activos tienen `color_solido`
- **THEN** se muestran los 3 primeros por nombre

#### Scenario: Catálogo caído
- **WHEN** la carga de servicios falla
- **THEN** las categorías, sus fotos y el aviso se muestran sin servicios, y no aparece ningún mensaje de error del catálogo

#### Scenario: Borrador previo
- **WHEN** había un borrador de reserva con otro servicio, profesional y hora, y se pulsa «Reservar Esmaltado Permanente»
- **THEN** el asistente abre con Esmaltado Permanente y sin el profesional ni la hora anteriores

### Requirement: Mapeo de servicios por categoría
`servicios` SHALL tener `categorias_diseno`, una lista no nula (por defecto vacía) cuyos elementos son solo las 7 categorías recomendables; la base MUST rechazar cualquier otro valor, incluido `otro`. La columna MUST NOT añadir políticas: la leen `anon` y `authenticated` como el resto de `servicios` y solo la escribe quien tiene `es_staff()`. La migración SHALL cargar los valores iniciales de Q6 resolviendo cada servicio por patrón de nombre sin fallar si no coincide, y SHALL terminar con una consulta que liste cuántos servicios activos realiza cada categoría. El mapper del frontend SHALL exponer `categoriasDiseno` sin valores desconocidos ni repetidos, y `[]` para `null` o un valor que no es lista.

#### Scenario: Valor fuera de la lista
- **WHEN** se actualiza un servicio con `categorias_diseno = '{francesa,otro}'` o `'{bailarina}'`
- **THEN** la base rechaza la actualización

#### Scenario: Escritura sin permiso
- **WHEN** con la clave anónima, o con una cuenta sin `es_staff()`, se intenta actualizar `categorias_diseno`
- **THEN** la actualización no cambia ninguna fila

#### Scenario: Patrón sin coincidencia
- **WHEN** se aplica la migración en una base donde ningún servicio coincide con el patrón de `arte_a_mano`
- **THEN** la migración termina sin error y la consulta de comprobación muestra `arte_a_mano` con 0 servicios

#### Scenario: Mapper
- **WHEN** la fila trae `categorias_diseno` `null`, `['francesa','francesa','xyz']` o `'francesa'`
- **THEN** `categoriasDiseno` vale `[]`, `['francesa']` y `[]`

#### Scenario: El panel no borra el mapeo
- **WHEN** desde Panel → Servicios se edita y guarda el precio de un servicio con `categorias_diseno = '{francesa}'`
- **THEN** la fila conserva `categorias_diseno = '{francesa}'`
