## ADDED Requirements

### Requirement: El panel no muestra la comparación
La sección «Ventas y pronóstico» MUST NOT mostrar nada de `comparacion`: ni
la tabla de modelos, ni el ganador, ni MAE, MAPE u otras métricas, ni los
pronósticos de otros modelos en el gráfico, ni textos que expliquen el
backtest o la evaluación. El único pronóstico visible SHALL ser el
`pronostico` de primer nivel, sin nombrar el modelo que lo produce. Que
`comparacion` venga bien, mal o no venga MUST NOT cambiar lo que muestra la
sección.

#### Scenario: Comparación vigente con red ganadora
- **WHEN** la respuesta trae `modelo_ganador = 'tcn'` y los 4 modelos en `ok`
- **THEN** la sección no contiene los textos «TCN», «LSTM», «MAE», «MAPE» ni «ganador», y el gráfico dibuja una sola línea de pronóstico, la de `pronostico` de primer nivel

#### Scenario: Comparación malformada
- **WHEN** la respuesta trae el resto del reporte válido pero `comparacion` no cumple el contrato
- **THEN** la sección muestra el reporte completo y ningún mensaje de error

#### Scenario: API sin campo `comparacion`
- **WHEN** la respuesta trae el resto del reporte válido y no trae la clave `comparacion`
- **THEN** la sección muestra el reporte completo y ningún mensaje de error

#### Scenario: Sin comparación vigente
- **WHEN** `criterio = 'sin_comparacion'`
- **THEN** la sección se ve igual que con una comparación vigente: no dice que falte comparación

## REMOVED Requirements

### Requirement: Comparación en el panel
**Reason**: Desde el PR #86 (2026-12-11) «Ventas y pronóstico» es una vista
para la dueña del estudio, no una vista técnica. La comparación de modelos se
presenta desde el documento de `services/ml/` (requisito «Tabla conjunta con
el CNN de salud»). Mostrarla en una vista aparte para la defensa técnica quedó
descartado por ahora a petición del usuario.
**Migration**: Ninguna en la API: `comparacion` se sigue enviando según
«Comparación en el endpoint» y «Degradación sin errores». Lo que ve el panel
lo define «El panel no muestra la comparación». El escenario «Actualizar no
reentrena» pasa al escenario «Actualizar» de `reportes-ventas`.
