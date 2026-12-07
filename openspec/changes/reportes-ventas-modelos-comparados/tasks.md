# Tasks

Orden por dependencia real: enrutado → módulo de entrenamiento (sintético) →
esquema → auditoría RLS → fuente Supabase → API → contrato → UI → despliegue →
QA → archivo. Cada tarea tiene un solo dueño y toca una sola ruta. Criterios
en `specs/comparacion-modelos-ventas/spec.md`; contrato en `design.md` §1;
decisiones en `design.md` §7. La verificación de cada tarea la ejecuta nv-qa
(8.1 y 8.2), no el implementador.

**Qué depende de 0.1** (base, API, front y archivo): 2.1, 2.2, 3.8, 3.12,
4.1, 5.1, 6.1, 7.1, 8.2, 9.2.
**Qué depende del código de 0.1 aunque no de la base:** 3.3–3.7, 3.9–3.11 y
8.1. La 3.3 importa la función de cálculo de
`services/api/app/services/reportes_ventas.py` (`design.md` §7 D4), que solo
existe en `feature/reportes-ventas` y en las ramas apiladas sobre ella, no en
`develop` (comprobado 2026-12-06); el resto la arrastra.
**Qué no depende de 0.1 y puede empezar ya:** 1.1, 3.1, 3.2, 9.1.

La rama de `services/ml/` se apila sobre `feature/reportes-ventas` y se
rebasea sobre `develop` cuando 0.1 entre a `develop`.

## 0. Prerrequisitos (no son tareas de este cambio)

- [ ] 0.1 `reportes-ventas-prediccion` mergeado a `develop` y archivado (su
  `design.md` 1.1 actualizado con `greatest(0, …)`, su `tasks.md` marcado,
  `/opsx:archive`). Bloquea las tareas listadas arriba como dependientes de
  0.1, incluido el `/opsx:archive` de este cambio (9.2).

## 1. Enrutado

- [x] 1.1 **(nv-tech-lead)** Confirmar la ruta `services/ml/` y su dueño
  nv-fastapi (`design.md` §7, Q5). Criterio: la ruta elegida no está bajo
  `services/api/app/` ni `services/api/scripts/`, no la copia el
  `Dockerfile` de la API, y tiene un único dueño. Depende de: nada.
  **Hecha 2026-12-06:** nv-tech-lead confirma `services/ml/` con dueño
  nv-fastapi; `.gitignore` propio por servicio; la lógica de la API se
  importa con `pythonpath = . ../api` en la configuración de pytest; el
  entorno de `services/ml/` fija `pydantic==2.14.3`.

## 2. Base de datos (depende de 0.1)

- [x] 2.1 **(nv-supabase)** `ventas_diarias` (`design.md` 1.1) y
  `entrenamientos_ventas` (1.2, sin columna `fuente`) con su RLS en el mismo
  archivo, aditiva, con rollback. Criterios: escenarios de «Ventas diarias
  solo para el personal» y «Resultados de entrenamiento de solo lectura»,
  ejecutados en base local con la salida pegada. Depende de: 0.1.
  **Hecha 2026-12-07** (`ded6ea2`, migración 0028). La salida de los escenarios en base local no está versionada; la cubre 8.2.

- [ ] 2.2 **(nv-rls-auditor)** Auditar 2.1: `es_staff()` antes de leer;
  invoker; `search_path = ''`; `execute` revocado a `public` y `anon`; la
  tabla sin `insert`/`update`/`delete` para `anon` ni `authenticated`; ningún
  privilegio existente cambia. Criterio: sin hallazgos bloqueantes, o
  devueltos a nv-supabase. Depende de: 2.1.

## 3. Módulo de entrenamiento `services/ml/` (dueño nv-fastapi, ruta según 1.1)

- [x] 3.1 **(nv-fastapi)** Entorno virtual propio con archivo de
  dependencias fijadas (`torch` CPU, `optuna`, `numpy`, `pandas` y lo que
  exija importar la lógica de la API, `design.md` §7 D4) y `pytest`; las
  salidas locales ignoradas por git. Criterios: escenarios de «Entorno
  aislado de la API». Depende de: 1.1.
  **Hecha 2026-12-07** (`5bf4d88`).

- [x] 3.2 **(nv-fastapi)** Generador sintético de 5 años (`design.md` §2.2).
  Criterios: escenarios de «Fuente sintética reproducible». Depende de: 3.1.
  **Hecha 2026-12-07** (`8a9b67b`).

- [x] 3.3 **(nv-fastapi)** Backtest y métricas de error sin redes: orígenes,
  MAE/RMSE/MAPE, `naive_estacional`, `estadistico` importando la lógica de la
  API (no una copia), huella con el vector de `design.md` §1.4. Criterios:
  escenarios de «Huella de la serie», «Backtest de origen rodante sin fuga»
  (salvo los de redes) y «Métricas y ganador», sin `torch`. Depende de: 3.2.
  **Hecha 2026-12-07** (`8a9b67b`, `8c9fafb`; ganador con MAE 0 corregido en `4b8bc2c`).

- [x] 3.4 **(nv-fastapi)** Métrica de dirección precisión/recall/F1
  (`design.md` §3.4). Criterios: escenarios de «Métrica de dirección».
  Depende de: 3.3.
  **Hecha 2026-12-07** (`8c9fafb`).

- [x] 3.5 **(nv-fastapi)** LSTM y TCN con horizonte directo, entrenamiento
  común de §4.1, semilla y determinismo, fallo controlado. Criterios:
  escenarios de «Modelos neuronales» y «Reproducibilidad» con una
  configuración fija de prueba. Depende de: 3.3.
  **Hecha 2026-12-07** (`7e27e43`).

- [x] 3.6 **(nv-fastapi)** Búsqueda de hiperparámetros con Optuna (aleatoria,
  20 intentos por red, espacios de §4.2), registro de todos los intentos y
  backtest de la configuración elegida. Criterios: escenarios de «Búsqueda de
  hiperparámetros sin tocar el backtest». Depende de: 3.5.
  **Hecha 2026-12-07** (`f3c5772`).

- [x] 3.7 **(nv-fastapi)** Línea de comandos `--fuente` y artefacto JSON
  local (`design.md` 1.2 y §6.2): `--fuente sintetica` ejecuta de corrido
  generador → búsqueda → backtest → pronóstico final → JSON. Criterios:
  escenarios de «Ejecución sin credenciales». Depende de: 3.4, 3.6.
  **Hecha 2026-12-07** (`f3c5772`, `8b1823d`).

- [ ] 3.8 **(nv-fastapi, depende de 0.1)** `--fuente supabase`: lectura de
  `ventas_diarias` y `ventas_mensuales` con sesión del personal, mezcla
  diaria (§2.1) e inserción de la fila con la service role. Criterios:
  escenarios de «Fuente Supabase» contra base local. Primera corrida real
  solo después de 2.2. Depende de: 2.2, 3.7.

- [x] 3.9 **(nv-fastapi)** Suite pytest de no fuga temporal: la
  perturbación posterior al corte aplicada a los 4 modelos, al escalado y a
  la búsqueda, en el origen 2025-11 y en la ventana de búsqueda. Criterios:
  escenarios de «Backtest de origen rodante sin fuga» y «Búsqueda…» en
  `pytest`, en pass, y cada test falla si se introduce a propósito un dato
  posterior al corte (se comprueba una vez y se pega la salida). Depende de:
  3.6.
  **Hecha 2026-12-07** (`8c9fafb`, `31eaa70`); 64 tests de `services/ml/` en pass el 2026-12-07.

- [x] 3.10 **(nv-fastapi)** Documento de la tabla conjunta ventas + CNN de
  salud (`design.md` §8), generado desde el artefacto de una corrida
  `sintetica` y con las cifras del CNN leídas de `services/vision/docs/`.
  Criterios: escenarios de «Tabla conjunta con el CNN de salud». Depende de:
  3.7.
  **Hecha 2026-12-07** (`8b1823d`, `4bba378`). Falta la revisión de 3.11.

- [ ] 3.11 **(nv-vision, solo lectura)** Revisar que cada cifra del CNN en el
  documento de 3.10 coincide con su fuente y lleva sus avisos. Criterio:
  lista de discrepancias vacía, o devuelta a nv-fastapi con archivo y
  sección. No escribe en `services/ml/`. Depende de: 3.10.

- [ ] 3.12 **(nv-fastapi, depende de 0.1)** Runbook de la corrida mensual
  (`design.md` §6.3). Criterios: escenario «Runbook ejecutable». Depende de:
  3.8.

## 4. API (depende de 0.1)

- [x] 4.1 **(nv-fastapi)** `comparacion` en `GET /reportes/ventas`
  (`design.md` 1.3 y §5): lectura de la última fila con el JWT del personal,
  validación, huella (con el vector de §1.4), degradación y ganador. Sin
  dependencias nuevas en `services/api/requirements.txt` y sin importar
  `services/ml/`. Criterios: escenarios de «Comparación en el endpoint» y
  «Degradación sin errores»; los tests existentes de `/reportes/ventas`
  siguen pasando sin cambios. Depende de: 2.2.
  **Hecha 2026-12-07** (`72904bc`), sin cambios en `services/api/requirements.txt`; 644 tests de la API en pass. Se implementó antes de 2.2: si la auditoría cambia 0028, revisar la lectura.

## 5. Contrato (depende de 0.1)

- [ ] 5.1 **(nv-contracts)** Salida real de 2.1, fila escrita por 3.8, JSON de
  3.7, Pydantic de 4.1 y tipo TS de 6.1 coinciden con `design.md` §1 campo a
  campo (nulabilidad, enteros, enumerados, orden de `modelos`, huella).
  Criterio: lista de discrepancias vacía o devuelta a cada dueño. Depende
  de: 3.8, 4.1.
  **Parcial 2026-12-07:** revisión hecha sin fila real; falta repetirla con
  la fila que escriba 3.8 cuando exista.

## 6. Frontend (depende de 0.1)

- [x] 6.1 **(nv-frontend)** Comparación en «Reportes»: tabla, insignia,
  pronósticos superpuestos en el gráfico existente, aviso y explicación.
  Reutiliza el gráfico, `Card`, `EmptyState` y `formatPrice` de la sección
  actual. Criterios: escenarios de «Comparación en el panel»; `tsc -p
  tsconfig.app.json`, build y lint en pass. Depende de: 5.1 (puede maquetar
  con un objeto de ejemplo del contrato desde el inicio).
  **Hecha 2026-12-07** (`e20d97b`), maquetada contra el contrato; la validación con datos reales queda en 5.1 y 8.2.

## 7. Despliegue (depende de 0.1)

- [ ] 7.1 **(nv-devops)** Llevar 4.1 a Render. No toca `Dockerfile`,
  `arranque.sh` ni variables de entorno (la lectura usa las de
  `reportes-ventas-prediccion`). Criterio: en la imagen desplegada `pip show
  torch` y `pip show optuna` no encuentran el paquete y `GET
  /reportes/ventas` con token de personal devuelve `comparacion`. **Solo con
  consentimiento explícito del usuario sobre `feature/deploy-api-render`.**
  Depende de: 4.1.
  **Nota 2026-12-07:** `feature/deploy-api-render` (`c3896f0`, 2026-12-05)
  no contiene `GET /reportes/ventas`; ver `design.md` §9, Despliegue.

## 8. QA

- [ ] 8.1 **(nv-qa)** Verificar el módulo `services/ml/` con la fuente
  sintética: todos los escenarios de 3.1–3.7 y 3.9–3.10. Atacar: dos
  corridas con la misma semilla, semilla distinta, perturbación posterior al
  corte, una red que diverge, sin variables de entorno, carpeta de salidas
  inexistente, `--fuente` ausente o inválida. Criterio: reporte con pasos de
  reproducción de cada fallo, o todo en pass con evidencia. Depende de:
  3.9, 3.11.

- [ ] 8.2 **(nv-qa)** Verificar de punta a punta contra base local, una
  corrida real `--fuente supabase`, API local y panel. Atacar: tabla vacía,
  fila de otro mes, fila con NaN y con `monto_min > monto`, JSON sin un
  modelo, fila sin `busqueda`, Supabase lento en la tercera lectura, permisos
  (anon, clienta, profesional). Criterio: reporte con pasos de reproducción
  de cada fallo, o todo en pass con evidencia. Depende de: 3.12, 6.1, 7.1.

## 9. Documentación y cierre

- [x] 9.1 **(nv-pm)** Registrar en `.claude/agents/_SHARED.md` §9 la ruta
  confirmada en 1.1 con su dueño. Criterio: la tabla de dueños tiene una fila
  para esa ruta y ninguna otra fila la cubre. Depende de: 1.1.

- [ ] 9.2 **(nv-pm)** Tras 8.2, anotar en `design.md` el resultado de la
  primera corrida real (fecha, fuente, ganador, MAE de los 4, configuración
  elegida de cada red) y ejecutar `/opsx:archive`. Criterio:
  `openspec/specs/` contiene los requisitos de este cambio y
  `openspec/changes/` ya no lo lista. Depende de: 0.1, 8.2.
