# Tasks

Orden por dependencia real: repositorio → contrato → datos → esquema →
auditoría RLS → tipos → servicio → frontend → QA. Cada tarea tiene un solo
dueño y toca una sola ruta. Los criterios detallados son los escenarios de
`specs/`; aquí se indica qué requisitos cubre cada tarea. La verificación la
hace nv-qa (9.1), no quien implementa.

Las tareas marcadas **pending_decision** esperan una respuesta de
`design.md` → Open Questions. La rebanada de cada tarea está en
`design.md` → «Rebanadas».

Actualizado el 2026-12-01 con las decisiones 8–11 del dueño (`proposal.md`).

## 0. Tareas del usuario (no las ejecuta ningún agente)

- [x] U.1 **(usuario)** Conseguir la autorización escrita de la clienta, con
  fecha, que cubra: guardar copias en Supabase en un bucket privado, procesar
  las imágenes con un servicio de IA externo para etiquetarlas, y no
  publicarlas. Registrar fecha y alcance en la ficha del dataset (sin datos
  personales de la clienta).
  Bloquea: 3.2, 3.5, U.10.
  Registro 2026-11-17: el usuario autorizó explícitamente en la sesión manipular
  las fotos de Instagram y declaró que las fotos de manos fueron autorizadas por
  sus titulares y entregadas por la clienta. Falta adjuntar el documento de la
  clienta a la ficha del dataset cuando exista.
  Nota 2026-12-01: este alcance excluye publicar. Ver U.6.

- [x] U.2 **(usuario)** Responder Q1–Q5 de `design.md`, con fecha.
  Respondido el 2026-11-17: Q1 = a (reglas en JSON versionado en el repo; la
  tabla en la base queda descartada por ahora), Q2 = a, Q3 = a, Q4 = a
  (retención hasta 2026-12-18), Q5 = a (≥85/100).

- [ ] U.3 **(usuario)** Validar la muestra: revisar las 100 etiquetas, corregir
  las que no comparta (cada corrección marca `etiquetado_por: "usuario"`) y
  leer el informe de comparación con el pipeline.
  Criterio: la ficha registra el acuerdo por campo y la decisión de escalar
  según Q5. Si la decisión es no escalar, se reconsidera el plan B de
  `proposal.md`.
  Depende de: 3.2, 3.3.

- [ ] U.4 **(usuario)** Revisar el artefacto de reglas completo antes de
  publicarlo: las 3 categorías de cada forma (empezando por `ovalada`), si
  difieren entre formas (riesgo de Q3), los textos `nombre`/`descripcion` y
  el número de fotos por recomendación.
  Criterio: aprobado con fecha en la ficha, con `N(ovalada)` anotado, o Q3
  cambiada.
  Depende de: 3.4 ejecutada con las etiquetas de 3.5.

- [ ] U.5 **(usuario)** Revisar para publicar: mirar la copia comprimida de
  cada imagen candidata (apta, `con_diseno`) y poner `publicable: true` solo
  si cumple la definición de `design.md` (sin rostro, username, `@`, marca de
  agua, logo ni persona identificable). Empezar por las de forma `ovalada`.
  No hace falta revisar todas: basta con que cada recomendación servida tenga
  hasta 3.
  Criterio: la ficha registra la fecha de la revisión y cuántas imágenes
  quedaron publicables por forma. Ningún registro con `publicable: true` tiene
  `etiquetado_por: "claude"`.
  Depende de: 3.2 (R2) o 3.5 (R3).

- [x] U.6 **(usuario)** (2026-12-01: el dueño declara que la clienta autoriza publicar; falta citar la constancia en la ficha) Conseguir la ampliación escrita de la autorización de
  U.1 para mostrar las imágenes del dataset a visitantes del sitio, y
  registrar en la ficha, con fecha: esa ampliación y que el dueño (Hyrum
  Bustos) asumió el riesgo de derechos de terceros el 2026-12-01.
  Criterio: la ficha tiene las dos fechas y cita dónde está la constancia.
  Sin esto, U.9 no se ejecuta contra producción.
  Depende de: nada.

- [ ] U.7 **(usuario)** Mover `insta-dataset.zip` fuera del directorio del
  repositorio y anotar en la ficha su sha256 (no la ruta local).
  Criterio: en la raíz del repositorio no hay ningún `.zip`, y 3.1 y 3.3
  reciben la ruta del zip como argumento.
  Depende de: nada.

- [ ] U.8 **(usuario)** Responder Q6 (mapeo de servicios, con el estudio) y Q7
  (renovación de la retención del bucket público), con fecha.
  Bloquea: Q6 → 4.4 (valores iniciales). Q7 no bloquea tareas técnicas.

- [ ] U.9 **(usuario)** Ejecutar la sincronización del bucket público (3.7)
  con la clave de servicio en una variable de entorno y anotar en la ficha el
  número de objetos y la fecha de borrado según Q4/Q7.
  Depende de: U.5, U.6, 3.7, 4.3, 5.3.

- [ ] U.10 **(usuario)** Ejecutar la subida al bucket privado (3.6), comprobar
  en el dashboard que el uso total del proyecto queda bajo 1 GB y anotar en la
  ficha el total subido y la fecha de borrado según Q4.
  Depende de: U.1, 3.6, 5.1.

## 1. Contrato

- [ ] 1.1 **(nv-contracts)** Revisar el contrato de `design.md`
  (`EtiquetaImagen` con `publicable`, `ReglasDiseno` y `Recomendacion` con
  `fotos`, `RecomendacionesDiseno`, `servicios.categorias_diseno`,
  `Servicio.categoriasDiseno` y la ruta `insta/<sha256>.jpg`): nullability,
  enums, invariantes, compatibilidad con `Forma` del análisis y error
  `forma_invalida`.
  Criterio: informe «aprobado» o lista de correcciones devuelta a nv-pm.
  Ninguna de 3.4, 4.4, 6.1, 8.1 ni 8.5 empieza con correcciones pendientes.
  Depende de: nada.

## 2. Repositorio

- [ ] 2.1 **(nv-devops)** Ignorar `/datasets/` (anclado a la raíz), `*.zip` y
  `*.xlsx`, con el comentario del motivo.
  Requisito: «Datos fuera del control de versiones».
  Depende de: nada.

## 3. Datos (`services/vision`)

- [ ] 3.1 **(nv-vision)** Ficha del dataset `instagram_disenos` en el índice de
  `services/vision/datasets` (origen, sha256 del zip, conteo, autorización
  según U.1 y U.6, riesgo de derechos asumido, política de datos de
  `design.md`) y la extracción reproducible de la muestra, con el zip como
  argumento.
  Requisito: «Muestra reproducible».
  Criterio adicional: la ficha lista los 100 sha256 y los rechazos por motivo,
  sin nombres de archivo. Los tests usan un zip sintético, nunca el real.
  Depende de: 2.1.

- [ ] 3.2 **(nv-vision)** Etiquetar a ojo las 100 imágenes de la muestra con
  las definiciones de `design.md` (criterios `2026-12-01`, `publicable:
  false` en todas) y el validador del registro.
  Requisito: «Registro de etiquetas».
  Criterio adicional: el archivo versionado pasa el validador; los tests del
  validador cubren cada escenario del requisito con registros sintéticos.
  Depende de: 1.1, 3.1, U.1.

- [ ] 3.3 **(nv-vision)** Ampliar el arnés existente con la anotación de forma
  por sha256 y la matriz de acuerdo; ejecutarlo sobre la muestra y pasar los
  conteos agregados a la ficha.
  Requisito: «Comparación con el pipeline de forma».
  Criterio adicional: los tests actuales del arnés siguen pasando sin cambios.
  Depende de: 3.2.

- [ ] 3.4 **(nv-vision)** Agregación de etiquetas en el artefacto
  `ReglasDiseno`, con los textos de las 7 categorías y la selección de fotos.
  Primera ejecución con las etiquetas de la muestra (tras U.5 si ya hay
  publicables); se vuelve a ejecutar tras 3.5 y tras cada retirada.
  Requisito: «Agregación en reglas» y «Selección de fotos».
  Criterio adicional: tests con etiquetas sintéticas para cada escenario; la
  salida pasa la misma validación que hará 6.1.
  Depende de: 1.1, 3.2.

- [ ] 3.5 **(nv-vision)** **pending_decision (Q5, U.3)** Etiquetar el resto
  del dataset con los mismos criterios (`lote: "resto"`, `publicable: false`).
  Requisitos: «Muestra reproducible» (reglas de extracción) y «Registro de
  etiquetas».
  Criterio adicional: todo sha256 distinto del zip tiene un registro, y la
  ficha da los conteos por forma, diseño, categoría y `bien_hecha`.
  Depende de: U.3.

- [ ] 3.6 **(nv-vision)** Copias comprimidas y subida idempotente al bucket
  privado, solo de las imágenes aptas.
  Requisito: «Copias comprimidas» (bucket privado).
  Criterio adicional: los tests usan un Storage simulado; ninguno necesita la
  clave real.
  Depende de: 3.5, 4.1.

- [ ] 3.7 **(nv-vision)** Sincronización del bucket público: sube las fotos
  que el artefacto de reglas referencia y que faltan, y borra las que el
  bucket tiene y ya no son publicables o ya no se referencian. Mismo proceso
  de copia que 3.6 (si 3.6 aún no existe, esta tarea lo escribe y 3.6 lo
  reutiliza).
  Requisito: «Sincronización del bucket público».
  Criterio adicional: tests con Storage simulado, incluida una retirada; se
  niega a subir un sha256 con `publicable: false` aunque el artefacto lo
  referencie.
  Depende de: 3.4, 4.3.

## 4. Supabase (SQL: solo nv-supabase)

- [ ] 4.1 **(nv-supabase)** Migración del bucket privado `referencias-diseno`
  (1 MB, solo `image/jpeg`), sin políticas para `anon` ni `authenticated`, con
  rollback y el comentario de por qué no tiene ninguna política.
  Requisito: «Bucket privado de referencias».
  Depende de: nada. Rebanada R4.

- [ ] 4.3 **(nv-supabase)** Migración del bucket público `inspiracion-diseno`
  (1 MB, solo `image/jpeg`, `public = true`), sin ninguna política en
  `storage.objects`, con rollback y el comentario de por qué es público, por
  qué no tiene políticas y la advertencia de 0014.
  Requisito: «Bucket público de inspiración».
  Depende de: nada.

- [ ] 4.4 **(nv-supabase)** Columna `servicios.categorias_diseno` con su
  restricción, sin políticas nuevas, y carga de los valores iniciales por
  patrón de nombre con la consulta de comprobación por categoría, con
  rollback. **pending_decision (Q6)** solo para los valores iniciales: la
  columna y la restricción pueden ir antes.
  Requisito: «Mapeo de servicios por categoría».
  Depende de: 1.1.

## 5. Auditoría RLS (solo lectura)

- [ ] 5.1 **(nv-rls-auditor)** Auditar el bucket privado contra el proyecto
  real, incluidas las políticas de `storage.objects` creadas desde el
  dashboard sin filtrar por bucket.
  Requisito: escenarios del «Bucket privado de referencias».
  Criterio: informe con la lista de políticas y el resultado de cada operación
  con la clave anónima y con una cuenta de personal. Con un hallazgo, 3.6 no
  se ejecuta.
  Depende de: 4.1.

- [ ] 5.3 **(nv-rls-auditor)** Auditar el bucket público y la columna nueva
  contra el proyecto real: que ninguna política (de migración o del
  dashboard) permita a `anon` ni a `authenticated` listar, subir, reemplazar
  ni borrar en `inspiracion-diseno`, y que `categorias_diseno` solo la escriba
  `es_staff()`.
  Requisito: escenarios del «Bucket público de inspiración» y «Mapeo de
  servicios por categoría».
  Criterio: informe con la lista completa de políticas de `storage.objects` y
  el resultado de cada operación. Con un hallazgo, U.9 no se ejecuta.
  Depende de: 4.3, 4.4.

## 6. Servicio (`services/api/app`, fuera de `vision/`)

- [ ] 6.1 **(nv-fastapi)** Cargar el artefacto de reglas al arrancar (su fallo
  no tumba el servicio) y servir `GET /recomendaciones/diseno` con `fotos`.
  Actualizar el contrato en el README del API.
  Requisitos: «Contrato de recomendaciones» y «Degradación sin reglas».
  Criterio adicional: los tests de `POST /vision/analizar` siguen pasando sin
  cambios.
  Depende de: 1.1, 3.4.

## 7. Tipos de base

- [ ] 7.1 **(nv-contracts)** Regenerar `supabase.ts` con
  `servicios.categorias_diseno`.
  Depende de: 4.4.

## 8. Frontend

- [ ] 8.1 **(nv-frontend)** Tipos del contrato en el dominio de `analisis`
  (unión discriminada de `design.md`, con `fotos`) y el punto único que
  resuelve una respuesta cruda en `RecomendacionesDiseno` válido o
  `sin_datos`, con tests Vitest.
  Requisito: «Contenido del bloque de recomendaciones» (escenarios «Respuesta
  con forma rota», «Aviso vacío» y «Fotos inválidas»).
  Depende de: 1.1.

- [ ] 8.5 **(nv-frontend)** `Servicio.categoriasDiseno` en el dominio y el
  mapper de `servicios`, con tests.
  Requisito: «Mapeo de servicios por categoría» (escenarios del mapper y «El
  panel no borra el mapeo»).
  Criterio adicional: los tests actuales del mapper y del panel de servicios
  siguen pasando sin cambios.
  Depende de: 7.1.

- [ ] 8.2 **(nv-frontend)** Obtener las recomendaciones de la API, cancelable,
  con el error de red distinguido de `sin_datos`, y tests.
  Requisito: escenarios «La petición no lleva imagen» y «Error de red».
  Depende de: 8.1.

- [ ] 8.3 **(nv-frontend)** Botón «Ver recomendaciones de diseño» y bloque con
  el patrón accesible de `ReporteClinico`: por categoría, texto, fotos del
  bucket público, aviso de inspiración y servicios con botón de reserva
  (`useIniciarReserva`), y tests de componente.
  Requisitos: «Botón de recomendaciones de diseño», «Contenido del bloque de
  recomendaciones», «Fotos de inspiración» y «Servicios enlazados».
  Criterio adicional: los tests actuales de `ResultadoUnas` y
  `ReporteClinico` siguen pasando sin cambios.
  Depende de: 8.1, 8.5. Puede empezar con 8.2 simulado.

- [ ] 8.4 **(nv-frontend)** e2e de análisis con respuestas simuladas:
  `ovalada` con base forma, fotos y servicios (camino principal); general por
  `sin_forma`; general por `pocos_datos_forma`; `sin_datos`; una foto que da
  404; error de red con reintento; análisis no concluyente sin botón; pulsar
  un servicio lleva a `/reservar` con ese servicio elegido.
  Requisitos: «Botón de recomendaciones de diseño», «Fotos de inspiración» y
  «Servicios enlazados».
  Depende de: 8.2, 8.3.

## 9. Verificación

- [ ] 9.1 **(nv-qa)** Cubrir cada escenario de
  `specs/recomendaciones-diseno` y `specs/etiquetado-disenos`, con atención a:
  - el DOM y la red antes de pulsar el botón (ni API, ni catálogo, ni Storage);
  - que la petición no lleve nada de la foto;
  - los dos bloques abiertos y cerrados en todas las combinaciones, y con
    teclado;
  - una foto nueva con la petición en curso;
  - artefactos de reglas vacíos, inválidos, con `otro` o con fotos repetidas;
  - fotos que dan 404 y el aviso de inspiración sin fotos;
  - un servicio desactivado y una categoría sin servicios;
  - `localStorage`, `sessionStorage` y cookies tras abrir el bloque;
  - `git check-ignore` y `git status` tras 2.1;
  - el validador con `publicable: true` en una no apta o etiquetada por Claude;
  - los dos buckets con clave anónima y con cuenta de personal;
  - **revisión visual de todas las fotos del bucket público** (≤ 84): ninguna
    con rostro, username, `@`, marca de agua o logo; y que cada objeto del
    bucket tenga `publicable: true` en las etiquetas versionadas.
  Depende de: 2.1, 3.3, 3.4, 5.3, 6.1, 8.4, U.9. Para R4, además 5.1.

- [ ] 9.2 **(nv-contracts)** Verificar que Pydantic, la agregación, la columna
  SQL y el TypeScript implementados coinciden campo a campo con el contrato de
  `design.md`.
  Criterio: informe sin divergencias, o divergencias devueltas a su dueño.
  Depende de: 3.4, 6.1, 7.1, 8.1, 8.5.

## Descartadas

- 4.2, 5.2 y la antigua 7.1 (tabla y función de reglas en Supabase, su
  auditoría y sus tipos): Q1 = a el 2026-11-17. Los números no se reutilizan.

## Fuera de alcance

- Recortar fotos para quitar usernames o rostros: se descartan
  (`proposal.md`, «Alternativas descartadas»).
- Difuminar rostros y usernames: misma razón.
- Mostrar fotos al personal desde el panel, o editar desde el panel las
  reglas, las fotos publicadas o el mapeo de servicios: nadie lo pidió.
- Fijar un plazo de atención de las solicitudes de retirada: nadie lo pidió;
  el mecanismo existe.
- Enlazar productos de la tienda: la decisión 10 habla solo de servicios.
- Arreglar el bloque «Servicios recomendados» existente, que usa ids de
  demostración (premisa 8 de `proposal.md`): es otro problema, con su propio
  cambio.
- Elegir la forma a mano cuando el análisis no la reconoce: el respaldo
  general cubre el caso.
- Mejorar la fiabilidad de almendra y stiletto: es trabajo de la forma.
- Filtrar las fotos de `general` por forma: se reconsidera si U.4 lo ve
  confuso (riesgo en `design.md`).
- `/salud` informando si hay reglas cargadas: el log y `sin_datos` ya lo
  hacen visible.
- Detección automática de casi-duplicados: se marcan a ojo.
