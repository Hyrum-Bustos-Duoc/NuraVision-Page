# carrito Specification

## Purpose
Estado del carrito de compras: agregar, cambiar cantidades, quitar y persistir entre visitas. Desde el 2026-12-07 la tienda no hace despacho, así que el carrito no muestra avance hacia un despacho gratis.

## Requirements

### Requirement: Líneas del carrito
El carrito SHALL guardar líneas `{producto, cantidad}`. Agregar un producto ya presente SHALL sumar la cantidad. Llevar una línea a 0 desde el drawer SHALL eliminarla. El contador del header SHALL ser la suma de cantidades.

#### Scenario: Agregar dos veces
- **WHEN** se agrega el mismo producto dos veces
- **THEN** hay una sola línea con cantidad 2 y el contador muestra 2

### Requirement: Persistencia
El carrito SHALL persistir en el navegador y sobrevivir a recargas. Al restaurarlo SHALL descartar productos que ya no estén activos en el catálogo.

#### Scenario: Producto descontinuado
- **WHEN** un producto guardado en el carrito se desactiva en la base
- **THEN** al volver, la línea ya no aparece y el subtotal no lo cuenta
