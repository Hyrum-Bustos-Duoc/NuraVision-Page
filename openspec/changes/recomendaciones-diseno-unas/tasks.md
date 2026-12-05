# Tasks

Versión del 2026-12-03 (Opción A), revisada el mismo día con Q6–Q10.
Fecha límite: **defensa el 2026-12-11**. Rebanadas R1–R3, todas para la
defensa; el lote B entra al entrenamiento (Q10). Fechas objetivo y
contingencias en `design.md`, «Calendario y rebanadas».

**Regla que manda sobre todas las tareas (Q6, 2026-12-03):** ningún fallo ni
métrica de la CNN de forma deja a una clienta sin resultado ni sin
recomendaciones. Ninguna tarea puede convertir una métrica en condición para
instalar el modelo o para analizar.

Orden por dependencia real: contrato → datos → modelo → esquema → auditoría
RLS → API → frontend → QA. Cada tarea tiene un solo dueño y toca una sola
ruta. Los criterios detallados son los escenarios de `specs/`. La verificación
la hace nv-qa, no quien implementa.

**Antes de empezar:** la rama `feature/etiquetado-muestra-disenos` (etiquetas
de la muestra, validador y FICHA) no está en `main`. Las tareas 2.x parten de
ella fusionada o rebasada (U.9).

## 0. Tareas del usuario (no las ejecuta ningún agente)

- [x] U.1 Autorización escrita de la clienta (registrada el 2026-11-17;
  ampliación para publicar declarada el 2026-12-01).
- [x] U.2 Q1–Q5 respondidas el 2026-11-17: Q1 = a, Q2 = a, Q3 = a, Q4 = a
  (2026-12-18; reemplazada el 2026-12-04 por decisión del dueño: sin fecha
  de borrado, ver decisión 15 de `design.md`), Q5 = a.
- [x] U.3 Muestra validada el 2026-12-02: 95 confirmadas, 5 corregidas;
  forma y diseño ≥ 85/100. Se autoriza escalar.
- [x] U.8 Q6–Q10 respondidas el 2026-12-03: Q6 la CNN nunca bloquea
  (instalar siempre, métricas informativas); Q7 las copias se mantienen sin
  fecha de borrado; Q8 PR #59 cerrado el 2026-12-03; Q9 fotos de cada
  categoría; Q10 muestra + A + B. `etiquetado_por` = `"claude"` en todos los
  lotes.
- [ ] U.9 **(dueño)** Entregar los archivos de etiquetas de los lotes A y B
  (B lo entrega Oscar el 2026-12-03) y fusionar (o autorizar rebasar)
  `feature/etiquetado-muestra-disenos`.
  Criterio: ambos archivos están disponibles para 2.1 el 2026-12-04.
  Bloquea: 2.1. Si el lote B no llega o no valida a las 23:59 del
  2026-12-04, se aplica la contingencia de `design.md` (entrenar con muestra
  + A); nunca se deja sin análisis.
- [ ] U.4 **(dueño)** Revisar el artefacto de reglas: las 3 categorías de
  cada forma, si difieren entre formas (riesgo de Q3), los textos
  `nombre`/`descripcion` y, si quiere, las fotos elegidas (retirar con
  `publicable: false` no bloquea).
  Criterio: aprobado con fecha en la FICHA, o Q3 cambiada.
  Depende de: 2.4.
- [ ] U.5 **(dueño)** Ejecutar la subida (2.5) con la clave de servicio en
  una variable de entorno local; comprobar en el dashboard que el uso total
  del proyecto queda bajo 1 GB; anotar en la FICHA total y fecha.
  Depende de: 2.5, 5.2 sin hallazgos.
- [ ] U.6 **(dueño)** Añadir el modelo de forma a `modelos.tar.gz` junto a
  los actuales y subirlo a la URL de `URL_MODELOS`. **Se instala siempre**
  (Q6); las métricas de la FICHA no lo condicionan. Antes de subirlo,
  confirmar o cambiar `confianza_minima_forma` (propuesta 0,60, a validar)
  mirando la tabla de val de la FICHA; sin respuesta, queda 0,60.
  Criterio: `/salud` de la API desplegada responde 200 e informa el modelo de
  forma cargado; si el modelo aún no existe el 2026-12-09, se despliega sin
  él (contingencia de `design.md`) y se añade después.
  Depende de: 2.3, 3.1, U.7.
- [ ] U.7 **(dueño)** Con consentimiento explícito en ese turno: fusionar la
  rama de trabajo de la API en `feature/deploy-api-render` y configurar en
  Render `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`. Sin tocar `Dockerfile`
  ni `arranque.sh`.
  Criterio: en producción `GET /recomendaciones/diseno` responde 200 y
  `POST /vision/analizar` trae `forma_unas`.
  Depende de: 3.1, 4.1, 4.2, 7.1, 7.2, 7.3 sin hallazgos bloqueantes.

## 1. Contrato

- [x] 1.1 **(nv-contracts)** Revisar el contrato de `design.md` antes de
  implementar: `EtiquetaImagen` (nuevo sentido de `publicable`, `criterios`),
  `FormaUnas` y los dos campos nuevos de `ResultadoAnalisis` (aditivos),
  `ReglasDiseno` con `fotos`, `RecomendacionesDiseno` con `FotoDiseno`, y el
  error `forma_invalida` con el shape `{codigo, detalle}` existente.
  Criterio: informe «aprobado» o correcciones devueltas a nv-pm. Ninguna de
  2.1, 2.4, 3.1, 4.1, 6.1 ni 6.2 empieza con correcciones pendientes.
  Estado al 2026-12-04: primera revisión devolvió 17 correcciones (7
  bloqueantes), aplicadas por nv-pm en `design.md` y `specs/` el mismo día
  (decisiones 16 y 17 de `design.md`). Pendiente la re-revisión de
  nv-contracts.
  Depende de: nada.

- [x] 1.2 **(nv-contracts)** Verificar que Pydantic (3.1, 4.1), la agregación
  (2.4) y el TypeScript (6.1, 6.2) coinciden campo a campo con `design.md`.
  Criterio: informe sin divergencias, o divergencias devueltas a su dueño.
  Depende de: 2.4, 3.1, 4.1, 6.1, 6.2.
  Resultado (2026-12-04): sin divergencias críticas; 4 menores. Dos de
  documentación, corregidas por nv-pm el 2026-12-04 en `design.md` y aquí
  (invariante de `modelo_forma` y nombre del tipo de
  `Recomendacion.categoria`). Dos opcionales para nv-fastapi: foto repetida
  entre recomendaciones de `ListaRecomendaciones` y `aviso` no vacío.

## 2. Datos y modelo (`services/vision`, nv-vision)

- [ ] 2.1 **(nv-vision)** Incorporar los lotes A y B al archivo versionado
  de etiquetas; ajustar el validador (constante `LOTES` =
  `"muestra" | "a" | "b"`, `criterios` único `2026-12-01`, `etiquetado_por`
  único `"claude"`, regla única «`publicable = true` solo exige
  `apta = true`», que sustituye a «exige `apta`, `con_diseno` y `usuario`»,
  todas las formas aceptadas); convertir en una sola pasada (la muestra
  conserva `lote: "muestra"`, A y B entran con `"a"` y `"b"`, `publicable`
  al nuevo sentido y los 5 registros `"usuario"` a `"claude"`); actualizar en la FICHA los conteos por
  lote y forma, y los registros de B corregidos o dejados fuera con su
  motivo.
  Requisito: «Registro de etiquetas».
  Criterio adicional: el archivo versionado con muestra + A + B pasa el
  validador oficial sin relajarlo; tests del validador con registros
  sintéticos para cada escenario. Objetivo: 2026-12-04. Si B no valida a las
  23:59 del 2026-12-04, se versionan muestra + A y B queda para después del
  2026-12-11 (contingencia).
  Depende de: 1.1, U.9.

- [ ] 2.2 **(nv-vision)** Preparación del dataset de forma desde zip +
  etiquetas de muestra + A + B, solo si el archivo pasa el validador oficial,
  con la **limpieza de clases raras** por umbral en `config.toml`
  (`[tareas.forma].umbral_clase_rara = 30`, razón escrita al lado,
  comentario en el código que explique por qué se excluye y no se fusiona),
  y `otra_forma` como clase entrenable declarada en una clave aparte de
  `[tareas.forma]`: `[tareas.forma].clases` sigue con las 5 formas porque de
  ahí sale `FORMAS` del validador (`etiquetas_diseno.py:22`).
  Requisitos: «Preparación del dataset de forma», «Exclusión de clases
  raras» y «Entrenamiento e instalación de la CNN de forma» (escenario
  «Etiquetas que no validan»).
  Criterio adicional: tests con zip y etiquetas sintéticos, nunca el zip
  real; con las etiquetas reales, la salida lista cada forma con su conteo y
  marca como excluida toda forma con menos de 30. Objetivo: 2026-12-05.
  Depende de: 2.1.

- [x] 2.3 **(nv-vision)** Entrenar la CNN de forma con el pipeline existente
  y la partición agrupada por casi-duplicados; leer test una vez; añadir
  `confianza_minima_forma = 0.6` a `config.toml` con su razón y «a validar»
  al lado (en `[tareas.forma]`), y copiarlo al `metadatos.json` al exportar
  junto a `tarea: "forma"`, `model.name`, `model.version` y, si hay,
  `clases_no_fiables` como `{clase: motivo}`; registrar en la FICHA lo que
  exige el requisito; exportar en el mismo formato que `estado_clinico`, al
  directorio `models/forma/`.
  Requisito: «Entrenamiento e instalación de la CNN de forma».
  Criterio adicional: la FICHA trae la tabla de val (0,50 / 0,60 / 0,70 /
  calibrado), señala si a 0,60 la precisión en val queda bajo 0,80, dice que
  las métricas no condicionan la instalación y que no miden fotos de
  clientas. Ninguna métrica impide exportar. Objetivo: 2026-12-06.
  Depende de: 2.2.

- [ ] 2.4 **(nv-vision)** Agregación en `ReglasDiseno` con selección de fotos
  y exclusión de clases raras (mismo umbral de `config.toml`), con los textos
  de las 7 categorías recomendables, escrita en
  `services/api/app/vision/reglas_diseno.json` (única ruta que entra en la
  imagen de Render). `version` = `"<criterios>+<12 hex>"`, sin fecha de
  generación; ranking sobre valores exactos, redondeo solo al escribir,
  desempate final por `categoria` ascendente.
  Requisito: «Agregación en reglas» y «Exclusión de clases raras».
  Criterio adicional: tests con etiquetas sintéticas para cada escenario; la
  salida con las etiquetas reales (muestra + A + B, o muestra + A en
  contingencia) pasa la validación que hace 4.1 y tiene `general` con 1 a 3
  recomendaciones; dos ejecuciones con las mismas entradas dan archivos
  idénticos byte a byte. Objetivo: 2026-12-05.
  Depende de: 1.1, 2.1.

- [ ] 2.5 **(nv-vision)** Copias comprimidas y subida idempotente al bucket
  de **solo los sha256 que aparecen en las listas `fotos` del artefacto**
  (máximo 108; decisión 17 de `design.md`), cada objeto con
  `Content-Type: image/jpeg` explícito (el bucket de 0026 responde 415 sin
  él). Si hiciera falta una dependencia nueva, se declara.
  Requisito: «Copias comprimidas».
  Criterio adicional: tests con Storage simulado; ninguno necesita la clave.
  Depende de: 2.4, 5.1.

## 3. Inferencia de forma (`services/api/app/vision`, nv-vision)

- [x] 3.1 **(nv-vision)** Carga opcional del modelo de forma al arrancar
  (como `estado_clinico`), decisión con `confianza_minima_forma` de sus
  metadatos, `forma_unas` y `modelo_forma` en el análisis (Pydantic con
  valor por defecto `None`; invariantes «`no_concluyente` ⇒ `forma_unas`
  null» y, con `forma_unas` presente, «`modelo_forma` null ⇔ `motivo =
  modelo_no_entrenado`»; precedencia de motivos sobre `round(p, 3)`),
  aislamiento de todo fallo de la CNN (excepción, NaN, > 2 s, modelo
  corrupto, clases que no casan), modelo buscado en `models/forma/`
  (`VISION_FORMA`), `clasificador_forma_cargado: bool` en `/salud` con
  `ok: true` siempre, y el contrato actualizado en el README de la API.
  Requisitos: «Forma en el análisis» y «Garantía de resultado ante fallos de
  la CNN de forma».
  Criterio adicional: los tests actuales de `POST /vision/analizar` pasan sin
  cambios; tests con clasificador simulado para cada escenario, incluido el
  barrido de la suite actual con el modelo ausente, lanzando, con NaN y
  lento, sin ningún 5xx; un test propio comprueba que todo `ok` devuelto por
  `analizar()` trae `forma_unas` no null.
  Depende de: 1.1. Puede empezar con un modelo simulado; el real sale de 2.3.

## 4. API de recomendaciones (`services/api/app`, fuera de `vision/`, nv-fastapi)

- [x] 4.1 **(nv-fastapi)** Cargar el artefacto de reglas al arrancar desde
  la constante `RUTA_REGLAS_DISENO` (apunta a
  `services/api/app/vision/reglas_diseno.json`; su fallo no tumba el
  servicio) y servir `GET /recomendaciones/diseno`, con `fotos: []` mientras
  no exista 4.2. `forma` declarado como `str | None` y validado a mano (no
  por el tipo, para no caer en el manejador global de
  `RequestValidationError`). Añadir `"forma_invalida"` al `Literal` de
  `ErrorApi.codigo` en `services/api/app/vision/esquemas.py`: es ruta de
  nv-vision, así que esta tarea lo edita **solo con visto bueno explícito de
  nv-vision**, anotado en su entrega. `nombre`/`descripcion` con el `Texto`
  existente. README de la API actualizado.
  Requisitos: «Contrato de recomendaciones», «Degradación sin reglas» y
  «Recomendación general siempre disponible en el despliegue».
  Criterio adicional: los tests de `POST /vision/analizar` pasan sin cambios;
  el test del artefacto versionado (`general` de 1 a 3) forma parte de la
  suite de la API.
  Depende de: 1.1, 2.4.

- [x] 4.2 **(nv-fastapi)** Firma de fotos con la clave de servicio leída de
  variables de entorno; `url` = `SUPABASE_URL + "/storage/v1" + signedURL`;
  `SUPABASE_URL` sin `https://` cuenta como firma fallida (`fotos: []`). Si hace falta un cliente HTTP nuevo, se declara; la
  preferencia es la librería estándar.
  Requisito: «Firma de fotos».
  Criterio adicional: tests con Storage simulado; ninguno necesita la clave
  real; un test comprueba que la clave no aparece en logs ni respuestas.
  Depende de: 4.1.

## 5. Supabase

- [x] 5.1 **(nv-supabase)** Migración del bucket privado `referencias-diseno`
  (1 MB, solo `image/jpeg`), sin políticas, con rollback y el comentario de
  por qué no tiene ninguna y de que solo la clave de servicio firma. Hecha el
  2026-12-04 como `0026_bucket_referencias_diseno.sql` (en esta rama 0024 =
  `encuadre_imagenes` y 0025 = bucket `datasets`). Sin
  commitear al 2026-12-04.
  Requisito: «Bucket privado de referencias».
  Depende de: nada.

- [ ] 5.2 **(nv-rls-auditor)** Auditar el bucket contra el proyecto real,
  incluidas las políticas de `storage.objects` creadas desde el dashboard sin
  filtrar por bucket (advertencia de 0014).
  Criterio: informe con la lista de políticas y el resultado de listar, leer,
  firmar y subir con la clave anónima y con una cuenta de personal. Con un
  hallazgo, U.5 no se ejecuta.
  Depende de: 5.1.

## 6. Frontend (`frontend/src/modules/analisis`, nv-frontend)

- [x] 6.1 **(nv-frontend)** Tipo `FormaUnas` (`forma_unas?` y
  `modelo_forma?` opcionales en `ResultadoAnalisis`) y su resolución en el
  punto único de resultados: válido solo si `estado = 'ok'`, `motivo = null`,
  `forma` una de las 5 y `confianza` número entre 0 y 1; cualquier otra cosa
  → sin forma. Tests Vitest.
  Requisito: «Forma mostrada a la clienta» (escenarios «Respuesta sin el
  campo» y «Forma rota»).
  Depende de: 1.1.

- [x] 6.2 **(nv-frontend)** Tipos de `RecomendacionesDiseno` y el punto único
  de resolución con las 7 reglas de «Resolución en el frontend» de
  `design.md` (no 2xx → error; 200 no JSON u objeto → `sin_datos`; > 3 → 3
  primeras; línea genérica con forma inválida; fotos: descartar inválidas y
  repetidas y después recortar a 6), con `esTexto` para los textos y tests
  Vitest.
  Requisitos: «Contenido del bloque» (respuesta rota, aviso vacío, error HTTP,
  cuerpo no JSON, más de 3, línea con forma inválida) y «Galería de fotos
  expandible» (foto inválida, descartar antes de recortar).
  Depende de: 1.1.

- [x] 6.3 **(nv-frontend)** Resumen de forma desde `forma_unas`; quitar de la
  pantalla la forma geométrica por uña, la marca «estimación poco fiable» y la
  explicación del contorno.
  Requisito: «Forma mostrada a la clienta».
  Criterio adicional: los tests actuales de `ReporteClinico` pasan sin
  cambios; los de `ResultadoUnas` que afirmaban la forma por uña se
  actualizan, no se borran sin reemplazo.
  Depende de: 6.1.

- [x] 6.4 **(nv-frontend)** Petición cancelable de recomendaciones (abortada
  a los 10 s) y bloque principal con carga automática, estados de carga, error con «Reintentar»,
  `sin_datos` y las líneas de base (con el texto por forma: «almendra»,
  «cuadradas», «ovaladas», «redondas», «stiletto»), antes del detalle de
  uñas y del botón clínico.
  Requisitos: «Recomendaciones como resultado principal» y «Contenido del
  bloque de recomendaciones».
  Depende de: 6.1, 6.2.

- [x] 6.5 **(nv-frontend)** Galería por categoría: 2 visibles, «Ver más
  ejemplos (n)» / «Ver menos» con el patrón accesible de `ReporteClinico`,
  imágenes ocultas fuera del DOM hasta expandir, imagen que no carga oculta.
  Lo expandible son las fotos de cada categoría (Q9 = a, 2026-12-03).
  Requisito: «Galería de fotos expandible».
  Depende de: 6.4.

- [x] 6.6 **(nv-frontend)** e2e con respuestas simuladas: base forma, general
  por `sin_forma` y por `pocos_datos_forma`, `sin_datos`, error con
  reintento, análisis no concluyente sin petición, análisis `ok` con
  `forma_unas` `modelo_no_entrenado` y `clasificacion_fallida` (general sin
  error), 404 de API antigua con reintento, galería con 6, 2 y 0 fotos,
  imagen 403.
  Depende de: 6.4, 6.5.

## 7. Verificación (nv-qa, solo lectura)

- [x] 7.1 **(nv-qa)** R1: escenarios de `specs/forma-unas`, con atención a la
  exclusión de clases raras con umbrales distintos, la **garantía de
  resultado** (modelo ausente, corrupto, sin `confianza_minima_forma`,
  lanzando, con NaN y lento: ningún 5xx, mismo reporte clínico, `/salud`
  200, recomendaciones generales a continuación), la confianza en el límite,
  `forma_unas` en no concluyente y la pantalla con una API antigua.
  Depende de: 2.2, 2.3, 3.1, 6.3.

- [x] 7.2 **(nv-qa)** R2: escenarios de contrato, degradación y bloque
  principal, con atención a: una sola petición por análisis, la red y el DOM
  con análisis no concluyente, una foto nueva con la petición en curso, el
  reporte clínico abierto y cerrado, artefactos vacíos, inválidos o con
  `otro`, y `localStorage`/`sessionStorage`/cookies.
  Depende de: 2.4, 4.1, 6.4.

- [x] 7.3 **(nv-qa)** R3: firma y galería, con atención a: parámetros extra
  en la petición, Storage caído o lento, objetos borrados, URL caducada, la
  clave de servicio ausente de respuestas, logs y bundle, el bucket con clave
  anónima y con cuenta de personal, y la RAM de la API desplegada.
  Depende de: 2.5, 4.2, 5.2, 6.5, 6.6.

## Fuera de alcance

- Clasificador de diseño y Opción B (similitud): ver «Alternativas
  descartadas» de `proposal.md`.
- Servicios del catálogo enlazados por categoría (PR #59, cerrado sin
  fusionar el 2026-12-03): diferido a después del 2026-12-11 (Q8).
- Umbral de adopción del modelo de forma: descartado el 2026-12-03 (Q6,
  decisión 11 de `design.md`); las métricas solo se reportan.
- Vaciar el bucket de copias el 2026-12-18: descartado (Q7); se mantienen.
- Borrar el zip y sus extracciones el 2026-12-18 (Q4): reemplazado el
  2026-12-04 por decisión del dueño; sin fecha de borrado, solo a petición
  de la persona fotografiada (decisión 15 de `design.md`).
- Comparar la regla geométrica con las etiquetas (antigua 3.3): la regla ya
  no decide nada.
- Quitar `forma_predominante`, `forma`, `forma_fiable` y `contorno` del
  contrato del servicio: el frontend deja de usarlos; borrarlos es un cambio
  de contrato que no aporta nada antes de la defensa.
- Tabla de reglas en Supabase (antiguas 4.2, 5.2, 7.1): Q1 = a.
- Recortar al área de la mano antes de la CNN: sin fotos de clienta
  etiquetadas no se puede medir si mejora.
- Revisión foto por foto antes de mostrar: el dueño no lo exige; queda la
  retirada puntual.
- Retirar fotos o editar reglas desde el panel: nadie lo pidió.
- Elegir la forma a mano: el respaldo general cubre el caso.
- Sacar el zip del directorio del repositorio (U.7 del PR #59): ya está
  ignorado por Git y no afecta a la defensa.
