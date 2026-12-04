# tutorial-foto-analisis

## Purpose
Que la clienta vea cómo debe ser la foto antes de subirla al análisis de uñas,
con ejemplos reales y no generados.

## ADDED Requirements

### Requirement: Ejemplos reales en los consejos de manos y uñas
En `/analisis-ia`, con el enfoque «Manos y uñas», los cuatro consejos (luz
natural, fondo neutro, encuadre completo, sin esmalte) SHALL mostrar cada uno
una fotografía real que ilustra ese consejo. Las fotos MUST NOT ser generadas
ni editadas con IA, y MUST contar con autorización escrita de uso de la persona
fotografiada.

#### Scenario: Cuatro ejemplos
- **WHEN** una visitante abre `/analisis-ia` con «Manos y uñas» elegido
- **THEN** ve cuatro tarjetas, cada una con su foto (carga con estado 200) y su título y texto

#### Scenario: Texto alternativo
- **WHEN** se inspecciona cada foto
- **THEN** su texto alternativo describe lo que muestra (no está vacío ni repite solo el título)

#### Scenario: Ligeras
- **WHEN** se revisan los archivos
- **THEN** cada foto es cuadrada y pesa como máximo 200 KB

#### Scenario: Otros enfoques sin foto
- **WHEN** se elige «Tono de piel» o «Cuero cabelludo», que no tienen fotos
- **THEN** sus consejos se muestran solo con título y texto, sin marcador a rayas
