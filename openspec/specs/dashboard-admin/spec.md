# dashboard-admin Specification

## Purpose
Que la administración entre al Dashboard al iniciar sesión y vea en una sola
pantalla el resumen, las reservas recientes, el análisis por período y las
ventas con su pronóstico, cada sección cargando y fallando por su cuenta.

## Requirements

### Requirement: Dashboard como portada del panel admin
Tras iniciar sesión, una cuenta con `es_staff` SHALL llegar a `/admin`. El
Dashboard SHALL reunir, en este orden, las secciones Resumen, Reservas
recientes, Análisis por período y Ventas y pronóstico, cada una con su propia
lectura, su propio estado de carga y su propio error con «Reintentar». El menú
MUST NOT tener entradas «Analítica» ni «Reportes», y `/admin/analitica` y
`/admin/reportes` SHALL redirigir a `/admin`.

#### Scenario: Inicio de sesión del personal
- **WHEN** una cuenta con `es_staff` inicia sesión
- **THEN** la URL final es `/admin`, no `/admin/reservas`

#### Scenario: Rutas antiguas
- **WHEN** el personal abre `/admin/analitica` o `/admin/reportes`
- **THEN** llega a `/admin` y el historial no conserva la ruta antigua

#### Scenario: Menú
- **WHEN** se abre el panel admin
- **THEN** el menú no tiene entradas «Analítica» ni «Reportes»

#### Scenario: API de ventas caída
- **WHEN** `GET /reportes/ventas` falla y Supabase responde
- **THEN** solo «Ventas y pronóstico» muestra error con «Reintentar»; Resumen, Reservas recientes y Análisis por período muestran sus datos

#### Scenario: Supabase falla en una sección
- **WHEN** la lectura de Reservas recientes falla y las demás responden
- **THEN** solo esa sección muestra error con «Reintentar» y las otras tres muestran sus datos
