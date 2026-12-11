# Tasks

Todas hechas y mergeadas en `main` el 2026-12-11. Este cambio solo pone las
specs al día.

## 1. Dashboard unificado (PR #84)

- [x] 1.1 **(nv-frontend)** La administración entra a `/admin` tras iniciar sesión (antes `/admin/reservas`). PR #84.
- [x] 1.2 **(nv-frontend)** «Analítica» y «Reportes» salen del menú; `/admin/analitica` y `/admin/reportes` redirigen a `/admin`. PR #84.
- [x] 1.3 **(nv-frontend)** El Dashboard reúne Resumen, Reservas recientes, Análisis por período y Ventas y pronóstico, cada una con su carga y su error. PR #84.

## 2. Panel sin información de modelos (PR #86)

- [x] 2.1 **(nv-frontend)** «Ventas y pronóstico» deja de mostrar comparación, ganador, MAE/MAPE, curvas de otros modelos y textos de evaluación; la API y `entrenamientos_ventas` no cambian. PR #86.

## 3. Specs

- [x] 3.1 **(nv-pm)** Deltas de `reportes-ventas`, `comparacion-modelos-ventas` y `dashboard-admin` (este cambio, 2026-12-11).
