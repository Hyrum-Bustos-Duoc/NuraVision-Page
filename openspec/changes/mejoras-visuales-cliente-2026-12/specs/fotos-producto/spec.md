# fotos-producto

## Purpose
Que las fotos de producto de la tienda tengan un estilo único de marca sin
mostrar un envase distinto del que se vende.

## ADDED Requirements

### Requirement: Estilo unificado aprobado por la clienta
Cada una de las 21 fotos de producto publicadas SHALL ser, o la original, o
una versión editada con IA que la clienta aprobó explícitamente. Una versión
editada MUST tener mesa de madera café oscuro, fondo con hojas de olivo, luz
de estudio y el producto centrado, y MUST conservar marca, logo, colores y todo
texto de la etiqueta legibles e idénticos al original.

#### Scenario: Foto aprobada
- **WHEN** la clienta aprueba la versión editada de `mascarilla-kiss-beauty-aloe.jpg` en una fecha dada
- **THEN** el registro de aprobación tiene esa fila con la fecha, y `/tienda` muestra la versión editada

#### Scenario: Foto sin aprobar
- **WHEN** una foto no está aprobada (pendiente o rechazada)
- **THEN** la tienda sigue mostrando la foto original de ese producto

#### Scenario: Etiqueta alterada
- **WHEN** en la comparación lado a lado con el original alguna letra, logo, color de marca o forma del envase difiere
- **THEN** la versión se rechaza y no se publica

### Requirement: Reemplazo sin cambio de datos
Las fotos editadas SHALL publicarse con el mismo nombre de archivo y la misma
ruta que la original, en JPEG cuadrado de 1200 × 1200 px y como máximo 250 KB.
La base MUST NOT cambiar.

#### Scenario: URLs intactas
- **WHEN** se publica una foto editada
- **THEN** la URL guardada en `productos.imagen_url` responde 200 con la foto nueva y no hubo migración

#### Scenario: Peso
- **WHEN** se revisan los archivos publicados
- **THEN** ninguno supera 250 KB ni deja de medir 1200 × 1200 px
