# interfaz-cliente

## Purpose
Que el sitio de cliente solo muestre contenido real del estudio, que sus
controles se reconozcan con y sin cursor, y que el footer lleve a las redes
que el estudio usa.

## ADDED Requirements

### Requirement: Sin marcadores de relleno en rutas de cliente
En las rutas de cliente (todas salvo `/admin*` y `/profesional*`) el sitio
MUST NOT renderizar elementos con patrón a rayas ni etiquetas de marcador. La
ficha de servicio SHALL mostrar solo su imagen principal. Cuando falta una
foto: el retrato de profesional SHALL mostrar el avatar de iniciales, y el
resto de huecos SHALL omitir el área de imagen.

#### Scenario: Ficha de servicio
- **WHEN** se abre `/servicios/:id` de cualquier servicio
- **THEN** hay exactamente una imagen de servicio y ninguna miniatura

#### Scenario: Recorrido sin rayas
- **WHEN** se recorren `/`, `/servicios`, `/servicios/:id`, `/profesionales`, `/profesionales/:id`, `/tienda`, `/tienda/:slug`, `/reservar`, `/analisis-ia` y `/login` con datos donde falta alguna foto
- **THEN** ningún elemento visible tiene las clases `placeholder-stripes`, `placeholder-stripes-dark` ni `placeholder-stripes-lavender`

#### Scenario: Profesional sin foto
- **WHEN** una profesional tiene `avatar_url = null`
- **THEN** su tarjeta en `/profesionales` muestra sus iniciales

#### Scenario: Kit sin foto
- **WHEN** el kit del banner de la tienda no tiene foto
- **THEN** el banner se muestra sin columna de imagen y sin texto «kit · manos en casa» de marcador

#### Scenario: El panel no cambia
- **WHEN** en Panel → Contenido una foto está vacía
- **THEN** sigue viéndose el marcador «Sin foto»

### Requirement: Hojas de olivo decorativas
El sitio de cliente SHALL mostrar hojas de olivo decorativas solo en las
posiciones aprobadas por la clienta. Las hojas MUST NOT ser anunciadas por
lectores de pantalla, recibir clics ni foco, tapar texto, imágenes o controles,
ni producir scroll horizontal. MUST haber como máximo 2 hojas visibles por
sección, y como máximo 1 por sección en anchos menores de 640 px.

#### Scenario: No interfieren
- **WHEN** se hace clic en el centro de cualquier control que una hoja tenga cerca
- **THEN** el clic llega al control (el elemento en ese punto no es la hoja)

#### Scenario: Accesibilidad
- **WHEN** se inspecciona el árbol de accesibilidad
- **THEN** ninguna hoja aparece en él

#### Scenario: Sin desborde
- **WHEN** se abre cada ruta con hojas a 360, 390 y 1440 px de ancho
- **THEN** `document.documentElement.scrollWidth` no supera el ancho de la ventana

#### Scenario: Cantidad
- **WHEN** se cuenta por sección a 390 px y a 1440 px
- **THEN** hay como máximo 1 y 2 hojas visibles respectivamente

### Requirement: Controles reconocibles
Todo `button` y enlace habilitado del sitio SHALL mostrar cursor de mano y un
cambio visual al pasar el cursor; un control deshabilitado MUST NOT mostrar
cursor de mano. En la ficha de profesional, «Ver agenda» y «Reservar» SHALL
verse como botón en reposo (borde o fondo visible), con alto mínimo de 44 px y
foco visible al navegar con teclado, sin depender del hover.

#### Scenario: Cursor
- **WHEN** se lee el estilo calculado de cualquier `button` habilitado y de cualquier `a[href]` del sitio
- **THEN** `cursor` es `pointer`

#### Scenario: Deshabilitado
- **WHEN** un botón está deshabilitado
- **THEN** su `cursor` no es `pointer`

#### Scenario: Etiquetas
- **WHEN** se abre `/profesionales/:id`
- **THEN** existen los controles con nombre accesible exacto «Ver agenda» y «Reservar» (uno por servicio), y no queda «Ver agenda completa» ni «Reservar →»

#### Scenario: Reconocible en móvil
- **WHEN** se abre `/profesionales/:id` en un viewport táctil de 390 × 844 sin cursor
- **THEN** «Ver agenda» y cada «Reservar» tienen borde o fondo distinto del fondo de la página y miden al menos 44 px de alto

#### Scenario: Mismo destino
- **WHEN** se pulsa «Ver agenda» o «Reservar»
- **THEN** navega a `/reservar` con la profesional (y el servicio, en «Reservar») preseleccionados, igual que antes

### Requirement: Redes del footer
El footer SHALL enlazar a Instagram en `https://www.instagram.com/estudionura.1/`
en una pestaña nueva, MUST NOT mencionar TikTok, y SHALL enlazar a WhatsApp en
`https://wa.me/<número oficial, solo dígitos con código de país>` solo cuando
el número oficial esté confirmado por la clienta. Mientras no lo esté, el
footer MUST NOT mostrar WhatsApp. Los enlaces SHALL tener cursor de mano y
cambio visual en hover.

#### Scenario: Instagram
- **WHEN** se pulsa Instagram en el footer
- **THEN** se abre `https://www.instagram.com/estudionura.1/` en pestaña nueva, con `rel` que incluye `noopener`

#### Scenario: Sin TikTok
- **WHEN** se busca «TikTok» en el texto de cualquier ruta de cliente
- **THEN** no aparece

#### Scenario: WhatsApp pendiente
- **WHEN** el número oficial aún no está confirmado
- **THEN** el footer no muestra la palabra WhatsApp ni un enlace a `wa.me`

#### Scenario: WhatsApp confirmado
- **WHEN** el número está confirmado y se pulsa WhatsApp
- **THEN** se abre `https://wa.me/` seguido del número sin `+`, espacios ni guiones
