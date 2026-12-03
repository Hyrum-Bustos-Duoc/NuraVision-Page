# encuadre-imagenes

## Purpose
Que el estudio decida qué parte de cada foto se ve, y que esa decisión se
respete en todas las superficies donde la foto aparece.

## ADDED Requirements

### Requirement: Encuadre guardado junto a la foto
La base SHALL aceptar en `servicios.imagen_encuadre`, `productos.imagen_encuadre`
y `profesionales.avatar_encuadre` un valor `null` o un objeto con exactamente
las claves `x`, `y`, `zoom`, numéricas, con `x` e `y` en `[0, 100]` y `zoom` en
`[1, 3]`. Cualquier otro valor MUST ser rechazado y la fila MUST NOT cambiar.

#### Scenario: Valor válido
- **WHEN** el personal guarda `{"x": 40, "y": 25.5, "zoom": 1.5}` en un servicio
- **THEN** la fila queda con ese valor

#### Scenario: Fuera de rango
- **WHEN** se intenta guardar `{"x": 120, "y": 50, "zoom": 1}` o `{"x": 50, "y": 50, "zoom": 0.5}`
- **THEN** la base devuelve error de restricción y la fila conserva su valor anterior

#### Scenario: Claves de más o de menos
- **WHEN** se intenta guardar `{"x": 50, "y": 50}` o `{"x": 50, "y": 50, "zoom": 1, "r": 90}`
- **THEN** la base devuelve error de restricción

#### Scenario: Filas existentes
- **WHEN** se aplica la migración sobre una base con servicios, productos y profesionales
- **THEN** todas las filas quedan con encuadre `null` y ninguna otra columna cambia

#### Scenario: Visitante sin sesión
- **WHEN** se intenta actualizar un encuadre con la anon key
- **THEN** la petición no modifica ninguna fila

### Requirement: Editor de encuadre
Todo editor de foto única del panel (servicio, producto, profesional, banda IA
y login de Panel → Contenido) SHALL permitir, con una foto cargada: fijar el
punto focal tocando o haciendo clic en la vista previa, ajustar el zoom entre
1 y 3 con un control deslizante, y volver al encuadre centrado con «Centrar».
La vista previa MUST mostrar la foto con la proporción y el encuadre con que se
publicará, y MUST funcionar con ratón y con pantalla táctil.

#### Scenario: Fijar punto focal
- **WHEN** el personal toca la vista previa en el 30 % del ancho y el 20 % del alto y guarda
- **THEN** el registro queda con `x = 30`, `y = 20` (±1) y la vista previa ya mostraba ese encuadre antes de guardar

#### Scenario: Zoom
- **WHEN** mueve el deslizador a 2 y guarda
- **THEN** el registro queda con `zoom = 2`

#### Scenario: Centrar
- **WHEN** pulsa «Centrar» y guarda
- **THEN** el encuadre guardado es `null`

#### Scenario: Cambiar o quitar la foto reinicia el encuadre
- **WHEN** hay un encuadre `{x: 30, y: 20, zoom: 2}` y el personal sube otra foto o pulsa «Quitar»
- **THEN** el encuadre en el borrador pasa a `null`, y al guardar queda `null`

#### Scenario: Sin foto
- **WHEN** el editor no tiene foto
- **THEN** no se muestran el deslizador ni «Centrar»

#### Scenario: Restaurar original en contenido
- **WHEN** en Panel → Contenido se pulsa «Original» sobre la banda IA con un encuadre editado
- **THEN** vuelven la foto original y el encuadre `null`

#### Scenario: Descartar sin guardar
- **WHEN** se mueve el punto focal y se cierra el formulario sin guardar
- **THEN** al reabrirlo se ve el encuadre guardado anterior

### Requirement: Visualización respeta el encuadre
Toda superficie de cliente o del panel que muestre la foto de un servicio,
producto, profesional, la banda IA o el login SHALL pintarla con el encuadre
guardado. Un encuadre `null` o inválido MUST verse igual que hoy (centrado, sin
zoom) y MUST NOT romper la página. El efecto de ampliación al pasar el cursor
MUST multiplicar el zoom guardado, no reemplazarlo.

#### Scenario: Mismo recorte que el editor
- **WHEN** un servicio tiene `{x: 20, y: 80, zoom: 1.5}` y se abre `/servicios/:id`
- **THEN** la foto principal muestra el mismo recorte que la vista previa del editor en esa proporción (comparación de captura, tolerancia de 2 px)

#### Scenario: Varias proporciones
- **WHEN** ese mismo servicio aparece en `/servicios`, en `/reservar` y en una tarjeta de Nuria
- **THEN** en las tres el punto (20 %, 80 %) de la foto original queda dentro del área visible

#### Scenario: Sin encuadre
- **WHEN** un producto tiene `imagen_encuadre = null`
- **THEN** su foto se ve idéntica a como se veía antes de este cambio

#### Scenario: Valor inválido en contenido
- **WHEN** `contenido_sitio.datos.imagenes.encuadres.login` vale `{"x": "a"}`
- **THEN** `/login` muestra la foto centrada y sin error en consola

#### Scenario: Hover conserva el zoom
- **WHEN** una tarjeta con foto de zoom 2 recibe el cursor
- **THEN** la escala aplicada a la foto es 2 × 1,04 y el punto focal no se desplaza
