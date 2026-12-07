# pedidos Specification

## Purpose
Checkout en tres pasos y creación del pedido en la base con precios y descuentos calculados en el servidor; gestión de pedidos por el estudio. Desde el 2026-12-07 la entrega es solo retiro en el estudio o en la próxima cita: el despacho se rechaza y solo se conserva la lectura de pedidos históricos con despacho.

## Requirements

### Requirement: Modos de entrega
El checkout SHALL ofrecer solo dos modos de entrega: retiro en el estudio (gratis) y entrega en la próxima cita (gratis). El retiro SHALL venir elegido por defecto, salvo que el carrito prefiera la entrega en cita y la clienta tenga una cita válida. La entrega en cita SHALL estar disponible solo con sesión y una reserva propia futura no cancelada. El checkout NO SHALL ofrecer despacho a domicilio ni pedir dirección o comuna. El resumen del pedido NO SHALL mostrar una línea de costo de entrega: muestra subtotal, descuento combo si lo hay, y total.

#### Scenario: Invitada sin reservas
- **WHEN** una visitante sin sesión llega al paso de entrega
- **THEN** el retiro en el estudio viene elegido, y la entrega en cita aparece deshabilitada con la indicación de iniciar sesión

#### Scenario: Sin despacho en el checkout
- **WHEN** cualquier visitante abre el paso de entrega
- **THEN** no existe la opción «Despacho a domicilio» ni campos de dirección o comuna

#### Scenario: Resumen sin costo de entrega
- **WHEN** el carrito tiene un subtotal de $29.700 sin descuento y se elige retiro
- **THEN** el resumen muestra Subtotal $29.700 y Total $29.700, sin ninguna línea de envío o despacho

#### Scenario: La base rechaza el despacho
- **WHEN** se llama a la función de creación de pedidos con entrega `despacho` y el resto de los datos válidos, desde la interfaz o directamente con la anon key
- **THEN** responde error `P0001` con el mensaje «Los productos se retiran en el estudio.», no se crea ninguna fila en `pedidos` ni en `pedido_items` y el stock no cambia

#### Scenario: Comuna fuera de cobertura
- **WHEN** se llama a la función con entrega `despacho`, comuna «Viña del Mar» (antes cubierta) y el resto de los datos válidos
- **THEN** también se rechaza con `P0001` y «Los productos se retiran en el estudio.»: ya no existe cobertura que valga

### Requirement: Medios de pago
El checkout SHALL ofrecer Webpay, transferencia y pago en el estudio. Pagar en el estudio SHALL estar disponible con retiro y con entrega en cita.

#### Scenario: Retiro con pago en estudio
- **WHEN** la entrega es retiro
- **THEN** la opción «Pagar en el estudio» está habilitada y el pedido se crea con ese medio

#### Scenario: Cita con pago en estudio
- **WHEN** la entrega es en una cita válida
- **THEN** la opción «Pagar en el estudio» está habilitada y el pedido se crea con ese medio

#### Scenario: Despacho con pago en estudio
- **WHEN** se llama a la función con entrega `despacho`, pago `estudio` y el resto de los datos válidos
- **THEN** el error es «Los productos se retiran en el estudio.», no el de medio de pago, y no se crea ninguna fila

### Requirement: Totales en el servidor
La creación del pedido SHALL recibir solo productos y cantidades, y SHALL calcular en la base el subtotal, el descuento del combo (15 % en Kits vinculados al servicio de la cita) y el total. Todo pedido nuevo SHALL quedar con costo de envío 0 y total igual a subtotal menos descuento. El pedido SHALL guardar una copia del nombre y precio de cada producto.

#### Scenario: Precio manipulado
- **WHEN** el navegador envía un pedido alterando el precio en memoria
- **THEN** el total guardado corresponde a los precios de la tabla `productos`

#### Scenario: Sin stock
- **WHEN** un producto con stock 1 se pide con cantidad 2
- **THEN** el pedido se rechaza con un mensaje que nombra el producto

#### Scenario: Retiro bajo el antiguo umbral
- **WHEN** se crea un pedido con retiro y subtotal $29.700
- **THEN** la base devuelve y guarda `costo_envio = 0` y `total = 29700`

#### Scenario: Cita con combo
- **WHEN** se crea un pedido con entrega en cita que incluye un Kit de $30.000 vinculado al servicio de esa cita
- **THEN** la base guarda `costo_envio = 0`, `descuento = 4500` y `total = subtotal - 4500`

### Requirement: Confirmación
Tras crear el pedido, el carrito SHALL vaciarse y la confirmación SHALL mostrar el código del pedido, el total devuelto por la base y un mensaje según el modo de entrega.

#### Scenario: Pedido con retiro
- **WHEN** se confirma un pedido con retiro
- **THEN** se ve «Pedido confirmado», el código `NV-P-…` y el aviso de que se avisará cuando esté listo para retirar

### Requirement: Gestión del estudio
El personal SHALL poder listar todos los pedidos y cambiar su estado, incluidos los pedidos anteriores al fin del despacho. De esos pedidos el panel SHALL seguir mostrando, en solo lectura, el modo «Despacho», la dirección, la comuna, el costo de envío cobrado y el estado `despachado`. Un pedido con costo de envío 0 NO SHALL mostrar texto de envío. Una clienta SHALL poder leer solo sus propios pedidos.

#### Scenario: Clienta lee pedidos ajenos
- **WHEN** una clienta consulta la tabla de pedidos
- **THEN** solo recibe los suyos

#### Scenario: Pedido histórico con despacho
- **WHEN** el personal cambia a `entregado` un pedido existente con entrega `despacho` en estado `despachado`
- **THEN** el cambio se guarda sin error y el panel sigue mostrando su dirección y comuna

#### Scenario: Pedido nuevo en el panel
- **WHEN** el personal ve un pedido con retiro creado después del cambio
- **THEN** su detalle no menciona envío ni despacho
