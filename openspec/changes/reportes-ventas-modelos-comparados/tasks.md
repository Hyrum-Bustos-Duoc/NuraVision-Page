# Tasks

Orden por dependencia real: enrutado → esquema → auditoría RLS → backtest
offline → API → contrato → UI → despliegue → QA → archivo. Cada tarea tiene un
solo dueño y toca una sola ruta. Criterios en
`specs/comparacion-modelos-ventas/spec.md`; contrato en `design.md` §1;
decisiones abiertas en `design.md` §7.

## 0. Prerrequisitos (no son tareas de este cambio)

- [ ] 0.1 `reportes-ventas-prediccion` mergeado a `develop` y archivado (su
  `design.md` 1.1 actualizado con `greatest(0, …)`, su `tasks.md` marcado,
  `/opsx:archive`). **Bloquea todas las tareas salvo 1.1, 3.1 y 3.2.**
- [ ] 0.2 Q1, Q2 y Q4 confirmadas por el usuario. Q3 conocida antes de 4.1,
  6.1 y 7.1.

## 1. Enrutado

- [ ] 1.1 **(nv-tech-lead)** Decidir Q5 (ruta y dueño del entrenamiento
  offline) y confirmar el enrutado: el cambio cruza front, base y servicio.
  Criterio: la ruta elegida no está bajo `services/api/app/` ni
  `services/api/scripts/`, tiene un único dueño, y nv-pm la registra en
  `design.md` §7 y en `_SHARED.md` §9. Depende de: nada.

## 2. Base de datos

- [ ] 2.1 **(nv-supabase)** `ventas_diarias` (`design.md` 1.1) y
  `entrenamientos_ventas` (1.2) con su RLS en el mismo archivo, aditiva, con
  rollback. Criterios: escenarios de «Ventas diarias solo para el personal» y
  «Resultados de entrenamiento de solo lectura», ejecutados en base local con
  la salida pegada. Depende de: 0.1, Q2.

- [ ] 2.2 **(nv-rls-auditor)** Auditar 2.1: `es_staff()` antes de leer;
  invoker; `search_path = ''`; `execute` revocado a `public` y `anon`; la
  tabla sin `insert`/`update`/`delete` para `anon` ni `authenticated`; ningún
  privilegio existente cambia. Criterio: sin hallazgos bloqueantes, o
  devueltos a nv-supabase. Depende de: 2.1.

## 3. Entrenamiento offline (ruta y dueño según 1.1; recomendado nv-fastapi)

- [ ] 3.1 **(nv-fastapi, pendiente de 1.1)** `pending_decision` (Q5). Backtest y métricas sin redes: serie mensual y huella idénticas a
  la API, mezcla diaria, orígenes, MAE/MAPE, `naive_estacional` y
  `estadistico` reutilizando el código del modelo de la API (no una copia).
  Criterios: escenarios de «Backtest de origen rodante sin fuga», «Métricas»
  y «Huella» con series de prueba, sin `torch`. Depende de: 1.1 (puede
  empezar con el contrato antes de 0.1).

- [ ] 3.2 **(nv-fastapi, pendiente de 1.1)** `pending_decision` (Q5, Q1, Q4). LSTM y TCN en `torch` con horizonte directo, semilla y
  determinismo; escritura de la fila con la service role. Criterios:
  escenarios de «Modelos neuronales», «Reproducibilidad» y la perturbación
  de «sin fuga» aplicada a ambas redes. Primera corrida real solo después de
  2.2 y 0.2. Depende de: 3.1.

## 4. API

- [ ] 4.1 **(nv-fastapi)** `comparacion` en `GET /reportes/ventas`
  (`design.md` 1.3 y §5): lectura de la última fila con el JWT del personal,
  validación, huella, degradación y ganador. Sin dependencias nuevas en
  `services/api/requirements.txt`. Criterios: escenarios de «Comparación en
  el endpoint» y «Degradación sin errores»; los tests existentes de
  `/reportes/ventas` siguen pasando sin cambios. Depende de: 2.2, Q3.

## 5. Contrato

- [ ] 5.1 **(nv-contracts)** Salida real de 2.1, fila escrita por 3.2,
  Pydantic de 4.1 y tipo TS de 6.1 coinciden con `design.md` §1 campo a campo
  (nulabilidad, enteros, enumerados, orden de `modelos`, huella). Criterio:
  lista de discrepancias vacía o devuelta a cada dueño. Depende de: 3.2, 4.1.

## 6. Frontend

- [ ] 6.1 **(nv-frontend)** Comparación en «Reportes»: tabla, insignia,
  pronósticos superpuestos en el gráfico existente, aviso y explicación.
  Reutiliza el gráfico, `Card`, `EmptyState` y `formatPrice` de la sección
  actual. Criterios: escenarios de «Comparación en el panel»; `tsc -p
  tsconfig.app.json`, build y lint en pass. Depende de: 5.1, Q3 (puede
  maquetar con un objeto de ejemplo del contrato desde el inicio).

## 7. Despliegue

- [ ] 7.1 **(nv-devops)** Llevar 4.1 a Render. No toca `Dockerfile`,
  `arranque.sh` ni variables de entorno (la lectura usa las de
  `reportes-ventas-prediccion`). Criterio: en la imagen desplegada `pip show
  torch` no encuentra el paquete y `GET /reportes/ventas` con token de
  personal devuelve `comparacion`. **Solo con consentimiento explícito del
  usuario sobre `feature/deploy-api-render`.** Depende de: 4.1, Q3.

## 8. QA

- [ ] 8.1 **(nv-qa)** Verificar todos los escenarios contra base local, una
  corrida real del script, API local y panel. Atacar: tabla vacía, fila de
  otro mes, fila con NaN y con `monto_min > monto`, JSON sin un modelo,
  Supabase lento en la tercera lectura, permisos (anon, clienta,
  profesional), dos corridas con la misma semilla. Criterio: reporte con
  pasos de reproducción de cada fallo, o todo en pass con evidencia.
  Depende de: 6.1, 7.1.

## 9. Documentación y cierre

- [ ] 9.1 **(nv-pm)** Registrar 1.1 en `design.md` y `_SHARED.md` §9; tras
  8.1, anotar en `design.md` el resultado de la primera corrida real (fecha,
  ganador, MAE de los 4) y ejecutar `/opsx:archive`. Criterio:
  `openspec/specs/` contiene los requisitos de este cambio y
  `openspec/changes/` ya no lo lista. Depende de: 8.1.
