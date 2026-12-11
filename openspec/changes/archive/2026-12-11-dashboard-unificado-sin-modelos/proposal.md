# Proposal

## Why

Las specs principales describen un panel que ya no existe. Dos cambios
mergeados en `main` el 2026-12-11 las dejaron desactualizadas:

- **PR #84 «Dashboard unificado».** La administración entra a `/admin` (antes
  `/admin/reservas`). «Analítica» (`/admin/analitica`) y «Reportes»
  (`/admin/reportes`) salieron del menú y esas URLs redirigen a `/admin`. El
  Dashboard reúne cuatro secciones con carga y error propios: Resumen,
  Reservas recientes, Análisis por período y Ventas y pronóstico.
- **PR #86 «Quita del panel la información de los modelos».** «Ventas y
  pronóstico» es una vista para la dueña del estudio: no muestra comparación de
  modelos, ganador, MAE/MAPE, curvas de otros modelos ni textos de evaluación.
  La API sigue enviando `comparacion`; el entrenamiento offline y la tabla
  `entrenamientos_ventas` no cambian.

Sin corregirlas, `openspec/specs/comparacion-modelos-ventas` exige una tabla de
modelos que el código ya no pinta, y `reportes-ventas` una pantalla
«Reportes» que redirige.

## What Changes

- `reportes-ventas`: se retira el requisito de la pantalla «Reportes» y se
  añade el de la sección «Ventas y pronóstico» dentro del Dashboard, con los
  mismos estados (carga, error con reintento, vacío, Actualizar) más el
  aislamiento respecto de las otras secciones.
- `comparacion-modelos-ventas`: se retira «Comparación en el panel» y se añade
  que el panel no muestra nada de la comparación. Los requisitos de cálculo,
  contrato del endpoint y degradación siguen vigentes sin cambios.
- `dashboard-admin` (nueva): destino tras iniciar sesión, redirecciones de las
  rutas antiguas y secciones independientes.

## Impact

Solo documentación. El código ya está en `main` (PR #84 y #86).
