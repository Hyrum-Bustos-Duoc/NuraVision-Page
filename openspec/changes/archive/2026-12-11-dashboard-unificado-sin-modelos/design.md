# Design

Cambio retroactivo: documenta lo que hicieron los PR #84 y #86 (ambos
mergeados el 2026-12-11). No hay decisiones nuevas, solo las que esos PR
tomaron y lo que descartaron.

## 1. Qué queda como contrato de la API sin consumidor en pantalla

`GET /reportes/ventas` sigue devolviendo `comparacion` con el shape de
`archive/2026-12-11-reportes-ventas-modelos-comparados/design.md` §1.3. Siguen
vigentes, sin cambios, los requisitos de `comparacion-modelos-ventas`
«Comparación en el endpoint» y «Degradación sin errores», y todos los de
entrenamiento offline, backtest, métricas, ganador, `entrenamientos_ventas` y
tabla conjunta con el CNN.

Desde el 2026-12-11 ninguna pantalla lee `comparacion`. El front lo sigue
validando por separado del resto del reporte (si viene mal o no viene, el
reporte se pinta igual), pero no lo muestra. Consumidores hoy: ninguno en la
UI; el documento de la tabla conjunta y el runbook se generan desde
`services/ml/`, no desde la API.

El pronóstico visible es el `pronostico` de primer nivel, que el requisito
«Fila vigente» ya iguala al del modelo `estadistico`. El panel no nombra el
modelo.

## 2. Descartado y por qué

| Opción | Por qué no (2026-12-11) |
|---|---|
| Mostrar la comparación en una vista aparte solo para la defensa técnica | Descartado por ahora a petición del usuario. El panel es para la dueña del estudio; la comparación se presenta desde el documento de `services/ml/`. Si vuelve, debe ser una vista distinta, no un bloque dentro de «Ventas y pronóstico». |
| Quitar `comparacion` de la respuesta de la API | La API corre en la rama protegida de Render; tocarla arriesga el servicio vivo por un cambio puramente visual. El campo no cuesta nada al front y deja abierta la vista técnica. |
| Mantener «Analítica» como pantalla aparte | Partía los indicadores de reservas en dos pantallas con lecturas a la misma función. Se integró como sección «Análisis por período» del Dashboard. |
| Mantener «Reportes» como pantalla aparte | Igual que Analítica. El riesgo real (la API de Render tarda hasta un minuto en despertar o cae) se resuelve aislando la sección, no separando la pantalla. |
| Una sola carga para todo el Dashboard | Un fallo o una espera de la API de Render bloquearía indicadores que salen de Supabase y no dependen de ella. |

## 3. Lo que este delta no corrige

- El `Purpose` de `reportes-ventas` y de `comparacion-modelos-ventas` sigue
  nombrando «Reportes» y «que el personal vea... cuánto se equivoca cada
  modelo»: los deltas de OpenSpec no editan el `Purpose`. Hay que ajustarlo a
  mano al archivar.
- `openspec/changes/indicadores-panel-admin` (en curso) describe «la
  Analítica» como pantalla. No se toca aquí.
