# Tasks

Orden: cabezal → arnés → regla → QA → corridas del usuario → documentación.
Todo el código vive en `services/vision` (dueño: nv-vision). Ninguna tarea toca
`services/api/`, el frontend ni Supabase, y ninguna despliega. Los criterios
detallados son los escenarios de `specs/experimentos-cabezal-clinico/spec.md`.

El plan con fotos de clientas (`design.md`, P1–P7) **no tiene tareas aquí**:
necesita Q4–Q6 resueltas y será un cambio propio.

## 0. Tareas del usuario (no las ejecuta ningún agente)

- [ ] U.1 **(usuario)** Fusionar el PR #56 (`feature/cnn-augmentation`) y
  rebasar sobre él esta rama, o decidir que este cambio sigue sin él.
  Criterio: el `[aumento]` con traslación y brillo está en la base de esta rama.
  Bloquea: T1.

- [x] U.2 **(usuario; corrido por nv-vision el 2026-11-30)** Correr cribado y confirmación (T2) con el dataset
  preparado de `kaggle_nail` y `series.csv` sha256 `5e450084…`, fuera del
  repositorio, y revisar la tabla y el veredicto (T4).
  Criterio: la fila baseline del cribado reproduce F1 OOF 0,66513; si no, se
  para y se reporta a nv-vision antes de mirar ninguna otra fila.
  Depende de: T5.
  Resultado 2026-11-30: el baseline reproduce 0,66513 / 1,05775 / 38 épocas;
  cribado **por ejes** (15 configuraciones, pedido del usuario para acelerar,
  `--cribado ejes`) y confirmación: «ninguna supera a 0.1.0», 670,75 s.
  La parrilla completa (`--cribado completo`, ~2,1 h) queda pendiente y
  opcional. Detalle: `services/vision/docs/parrilla-cabezal.md`.

- [ ] U.3 **(usuario)** Solo si el veredicto adopta una variante: correr
  `robustez` sobre ella y, según Q2, `final` una vez con `version = "0.2.0"`.
  Criterio: `final.json` y la FICHA dicen que es la tercera lectura oficial
  de test; si M1–M4 vetan, 0.1.0 sigue siendo la referencia.
  Depende de: U.2, Q2.

- [ ] U.4 **(usuario)** Resolver Q1–Q6 de `design.md`, con fecha.

## 1. Entrenamiento (`services/vision`)

- [x] T1 **(nv-vision)** Cabezal con capas ocultas y su configuración.
  Requisitos: «Cabezal con capas ocultas», «Activaciones exportables»,
  «Validación de la configuración del cabezal».
  Criterio adicional: los tests actuales de `services/vision/tests` siguen
  pasando sin cambiar ninguna expectativa sobre el modelo de 0 capas. Si una
  activación no exporta, se informa a nv-pm antes de seguir con T2.
  Depende de: U.1.

- [x] T2 **(nv-vision)** Arnés de experimentos en dos fases y tabla
  comparativa, sin la dimensión `early_stopping` (fija en `true`).
  Requisitos: «Parrilla en dos fases», «Tabla comparativa».
  Depende de: T1.

- [x] T3 **(nv-vision)** `ready` (Q1 = a, resuelta 2026-11-30). Dimensión `early_stopping`
  con la lectura que se elija.
  Criterio: con Q1 = a, una fila con `early_stopping = false` informa 60
  épocas y su F1 sale de la última época; el cribado imprime 656
  configuraciones y 3.280 entrenamientos. Con Q1 = b, nv-pm escribe antes los
  escenarios de la sub-partición interna.
  Depende de: T2, Q1.

- [x] T4 **(nv-vision)** Regla de adopción y veredicto; `robustez` y `final`
  aceptan la variante adoptada en lugar de la ganadora de `buscar`.
  Requisito: «Regla de adopción».
  Criterio adicional: `robustez` con un cabezal de 2 capas termina y escribe
  su informe; `final` exporta `hiperparametros` con `capas_ocultas`,
  `unidades`, `activacion` y `early_stopping`.
  Depende de: T2.

## 2. Verificación

- [ ] T5 **(nv-qa)** Verificar T1, T2 y T4 contra los escenarios de la spec
  con datos sintéticos: 0 capas idéntico a 0.1.0, conteos de parámetros,
  export por activación en `ai-edge-litert` 2.3.0, rechazo de configuración,
  test ilegible, salida dentro del repo, interrupción y los cinco casos de la
  regla de adopción.
  Criterio: informe con pasos de reproducción por fallo; ningún escenario sin
  ejecutar marcado como pasado.
  Nota 2026-11-30: nv-vision cubrió estos escenarios con
  `services/vision/tests/test_parrilla.py`; falta la pasada independiente de nv-qa.
  Depende de: T1, T2, T4.

## 3. Documentación

- [ ] T6 **(nv-vision)** Registrar en la FICHA de `kaggle_nail` una sección
  nueva con fecha: parrilla corrida, resumen de la tabla, veredicto con sus
  motivos y, si hubo, la tercera lectura de test.
  Criterio: la sección dice cuántas lecturas oficiales lleva test y, si no se
  adoptó nada, lo dice como resultado.
  Depende de: U.2 (y U.3 si aplica).
