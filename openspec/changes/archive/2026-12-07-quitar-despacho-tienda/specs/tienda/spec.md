# Spec Delta

## MODIFIED Requirements

### Requirement: Detalle de producto
El detalle SHALL mostrar galería, precio, stepper (mínimo 1), «Agregar al carrito · {total}» recalculado en vivo, «Comprar ahora», información de entrega, modo de uso, ingredientes, servicio vinculado si existe y hasta 4 productos de «Combina bien con» (misma categoría o Kits, excluido el actual, completado con el resto). La información de entrega SHALL mencionar solo el retiro en el estudio y NO SHALL ofrecer despacho a domicilio ni costos de envío.

#### Scenario: Comprar ahora
- **WHEN** la visitante pulsa «Comprar ahora» con cantidad 2
- **THEN** se agregan 2 unidades y se abre el checkout sin pasar por el drawer

#### Scenario: Producto inexistente
- **WHEN** se visita `/tienda/slug-que-no-existe`
- **THEN** se informa que el producto no está disponible y se ofrece volver a la tienda

#### Scenario: Sin fila de despacho
- **WHEN** se abre el detalle de cualquier producto
- **THEN** la información de entrega muestra «Retiro en Estudio Nura» y no contiene «Despacho» ni montos de envío

## ADDED Requirements

### Requirement: Formas de entrega en la portada
La sección de tienda de la portada SHALL mostrar una franja con las formas de entrega tomadas del contenido editable del sitio. Sin contenido guardado, la franja SHALL mostrar exactamente «Retiro en el estudio» y «Entrega en tu cita», sin mencionar despacho. La franja NO SHALL dejar celdas vacías cuando tenga 2 o 3 entradas.

#### Scenario: Portada sin contenido guardado
- **WHEN** `contenido_sitio` no tiene valor para las formas de entrega y se abre la portada
- **THEN** la franja muestra dos entradas, «Retiro en el estudio» y «Entrega en tu cita», y ningún texto de la portada contiene «Despacho»

#### Scenario: Dos entradas en escritorio
- **WHEN** la franja tiene 2 entradas y el viewport mide 1280 px de ancho
- **THEN** las dos entradas ocupan todo el ancho de la franja y no queda una tercera celda vacía

#### Scenario: Contenido guardado manda
- **WHEN** el personal guardó en Admin → Contenido una lista de formas de entrega
- **THEN** la portada muestra esa lista tal como se guardó
