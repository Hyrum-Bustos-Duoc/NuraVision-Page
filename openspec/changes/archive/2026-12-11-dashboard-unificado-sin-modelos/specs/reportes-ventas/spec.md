## ADDED Requirements

### Requirement: Sección «Ventas y pronóstico» en el Dashboard
El Dashboard del panel admin (`/admin`) SHALL tener una sección «Ventas y
pronóstico» que muestra el gráfico de `historico` con `pronostico` y su rango,
los mejores y peores meses, `por_item` y `a_reponer`, distinguiendo
visualmente lo sintético, con estados de carga, error con reintento y vacío, y
un botón «Actualizar». La sección MUST cargar y fallar por su cuenta: su espera
o su error no bloquean ni vacían las demás secciones del Dashboard.

#### Scenario: Datos sintéticos distinguibles
- **WHEN** `historico` tiene meses con `monto_sintetico > 0`
- **THEN** la parte sintética se ve distinta de la real y lleva la leyenda «Datos de demostración»

#### Scenario: Actualizar
- **WHEN** el personal pulsa «Actualizar»
- **THEN** se hace exactamente una petición nueva a `GET /reportes/ventas` y ninguna a otro endpoint, el botón queda deshabilitado hasta la respuesta y la hora mostrada pasa a ser el nuevo `generado_en`

#### Scenario: Error y reintento
- **WHEN** el endpoint responde 503 o la red falla
- **THEN** la sección muestra un mensaje y un botón «Reintentar», y las secciones Resumen, Reservas recientes y Análisis por período siguen mostrando sus datos

#### Scenario: Sin permiso
- **WHEN** el endpoint responde 403
- **THEN** la sección muestra que es solo para el personal, sin botón de reintentar

#### Scenario: Arranque lento de la API
- **WHEN** la respuesta tarda 40 s
- **THEN** la sección sigue en «cargando» y luego pinta el reporte, sin mostrar error antes, y las demás secciones ya están pintadas durante la espera

#### Scenario: API sin respuesta
- **WHEN** la respuesta no llega en 60 s
- **THEN** se cancela la petición y la sección muestra el error con reintento

#### Scenario: Nada que reponer
- **WHEN** `a_reponer` está vacío
- **THEN** el bloque muestra un estado vacío explícito, no desaparece

#### Scenario: Ruta antigua
- **WHEN** el personal abre `/admin/reportes`
- **THEN** llega a `/admin` y ve la sección «Ventas y pronóstico»

## REMOVED Requirements

### Requirement: Sección «Reportes» en el panel
**Reason**: Desde el PR #84 (2026-12-11) «Reportes» ya no es una pantalla ni
está en el menú: su contenido es la sección «Ventas y pronóstico» del
Dashboard y `/admin/reportes` redirige a `/admin`.
**Migration**: Ver el requisito «Sección «Ventas y pronóstico» en el
Dashboard», que conserva todos los escenarios y añade el aislamiento respecto
del resto del Dashboard.
