# Proposal

## Why

Hoy `/analisis-ia` le dice a la clienta una forma de uñas que solo puede ser
cuadrada, redonda u ovalada (la regla geométrica no reconoce almendra ni
stiletto) y la deja ahí: no sabe qué diseños suelen llevarse con su forma ni
cómo se ven. Lo único que el análisis le entrega de forma destacada es el
reporte de salud.

Sabremos que el problema está resuelto cuando, tras un análisis con resultado:

1. la forma que se le muestra la decide una CNN entrenada con las etiquetas
   de `instagram_disenos` (o se le dice que no pudimos reconocerla);
2. lo primero que ve son hasta 3 categorías de diseño calculadas para su forma
   (o las más frecuentes en general), con un aviso de que son orientativas;
3. cada categoría trae fotos de ejemplo del dataset, 2 visibles y el resto
   tras «Ver más», servidas por URL firmada desde un bucket privado;
4. el reporte clínico sigue disponible, debajo y tras su propio botón.

Todo eso funcionando en la API desplegada y en el frontend el **2026-12-11**
(defensa).

**Tamaño real:** toca `services/vision` (dataset, entrenamiento, agregación,
subida), `services/api/app/vision` (inferencia de forma), `services/api/app`
(endpoint y firma), `supabase/migrations` (bucket), `frontend/src/modules/analisis`
y QA, más pasos manuales del dueño en Render. Se corta en tres rebanadas para
la defensa (`design.md`, «Calendario y rebanadas»).

### Premisas del encargo que hay que corregir

1. **«Debe ser una CNN» no significa empezar de cero.** El clasificador de
   forma ya está programado y probado; nunca tuvo datos
   (`preparacion-modelo.md` §6, `config.toml` `[tareas.forma]`). Este cambio
   le da el dataset y lo instala con la misma abstención que `estado_clinico`.
2. **Las métricas de la CNN no dirán si acierta con las clientas.** Test son
   capturas de Instagram (uñas esculpidas, fotos de profesional); las
   clientas suben fotos de celular con uñas naturales. No hay ninguna foto de
   clienta etiquetada con forma. Se mide lo que se puede y se dice lo que no.
3. **Que el dueño afirme que no hay conflicto de derechos no lo elimina.** Los
   diseños son de otras manicuristas y alguna captura muestra usernames o
   interfaz de Instagram (FICHA §3). Por decisión del dueño queda como riesgo
   anotado, no como bloqueo; se mantienen solo las mitigaciones que no frenan
   nada (decisión 6 de `design.md`).
4. **Las URLs firmadas no restringen quién ve las fotos.** Cualquiera que abra
   la página recibe URLs válidas. Lo que aportan: bucket que no se puede
   listar, enlaces que caducan en 1 h y retirada de una foto sin desplegar. Su
   precio es poner la clave de servicio de Supabase, con acceso total, en
   Render. El PR #59 descartó la firma por ese precio; lo que cambió el
   2026-12-03 es que el dueño exige bucket privado.
5. **Stiletto no llega a ninguna clienta.** Con 7 fotos queda excluida por el
   umbral de clase rara (30): la CNN no la conoce y no hay recomendaciones
   propias para ella. No es un «outlier» (valor atípico) sino una clase con
   muestra insuficiente; el lote B puede readmitirla sin tocar código.
6. **Llegar a la defensa depende de un paso que ningún agente puede dar.** La
   API en vivo sale de `feature/deploy-api-render` (rama protegida): fusionar,
   subir el tar de modelos y poner la clave en Render los hace el dueño (U.6,
   U.7).
7. **Había una versión más nueva de este cambio sin fusionar.** El PR #59
   (2026-12-01; cerrado sin fusionar el 2026-12-03, Q8) ya había decidido mostrar fotos con un bucket público y enlazar
   servicios del catálogo, y la rama `feature/etiquetado-muestra-disenos` ya
   usa su contrato (`publicable`, `criterios: "2026-12-01"`). Esta versión
   conserva su contrato de etiquetas, sustituye el bucket público por firma y
   difiere los servicios (Q8).
8. **El lote A no está en el repositorio.** Las etiquetas «listas y
   validadas» del lote A no están en ninguna rama. Entrenar exige versionarlas
   antes (U.9, 2.1).

## Decisiones del dueño

**2026-11-17** (Hyrum Bustos): etiquetado por muestra y escalado; etiquetas por
imagen (diseño, 4 criterios de calidad, categorías, forma); afinidad por forma;
dataset y zips fuera de Git; bucket privado de copias comprimidas; Q1–Q5
respondidas (`tasks.md`, U.2). La decisión 4 de entonces («botón aparte, se
carga al pulsar») queda revertida por la decisión 2 del 2026-12-03.

**2026-12-01** (PR #59): semilla `20261201`, campo `publicable`, criterios
versión `2026-12-01`. Se conservan. Mostrar fotos se conserva con otro
mecanismo; servicios enlazados quedan diferidos (Q8).

**2026-12-03 — Opción A.** Sustituyen a lo anterior; no se rediscuten aquí:

1. La forma de uña la determina **una CNN entrenada con las etiquetas de
   `instagram_disenos`**, no la regla geométrica sobre MediaPipe.
2. El análisis recomienda **diseños de uñas como resultado principal**; el
   reporte clínico pasa a secundario.
3. La recomendación sale de la estadística forma→categorías de las etiquetas
   versionadas: hasta 3 categorías, con aviso de orientativo.
4. **Las fotos del dataset se muestran a las clientas**, varias; con más de 2,
   la lista se expande y colapsa. Bucket privado con URLs firmadas. Derechos y
   usernames: riesgo anotado, no bloqueo.
5. Dataset: ~2.425 fotos (muestra 100 + lote A 1.200 + lote B 1.125 de
   Oscar, entregado el 2026-12-03). Se entrena con los tres, validados con el
   validador oficial (Q10). `etiquetado_por` = `"claude"` en todos.
6. La Opción B (similitud por embeddings) queda diferida.
7. Criterios de etiquetado unificados en `2026-12-01`.
8. Fecha límite: defensa el 2026-12-11.
9. **Clases raras excluidas por umbral configurable** en `config.toml`, no por
   nombre: con muestra + A dejaba fuera a stiletto (7 fotos). El validador sigue aceptando
   `stiletto`; la exclusión es del entrenamiento y de la agregación. Se
   evalúa sobre muestra + A + B.
10. **El análisis nunca deja de producir resultado ni recomendaciones** por
    culpa de la CNN de forma (Q6): se instala siempre, sus métricas se
    reportan, y la confianza mínima solo elige entre recomendación por forma
    o general.
11. Las copias del bucket se mantienen sin fecha de borrado (Q7).
12. **Las fotos y el dataset no tienen fecha de borrado** (decisión del dueño,
    2026-12-04): el zip, sus extracciones y las copias se borran solo si la
    persona fotografiada lo pide. Reemplaza Q4 (retención hasta el
    2026-12-18, decidida el 2026-11-17). Ver decisión 15 de `design.md`.

## What Changes

- **Etiquetas**: se versionan muestra + lotes A y B con el contrato
  `EtiquetaImagen` (criterios `2026-12-01`, `etiquetado_por: "claude"`);
  `publicable` pasa a ser una exclusión (por defecto `true` en las aptas).
- **CNN de forma**: se entrena con esas etiquetas (5 formas + `otra_forma`,
  menos las clases raras) con el pipeline existente y se instala siempre;
  cualquier fallo suyo da recomendación general, nunca un error (Q6).
- **`POST /vision/analizar`**: gana `forma_unas` y `modelo_forma` (aditivo).
  Nada existente cambia de sentido.
- **Agregación**: el artefacto de reglas incluye hasta 6 fotos por
  recomendación y aplica la exclusión de clases raras.
- **Storage**: bucket privado `referencias-diseno`, sin políticas, con copias
  JPEG sin metadatos.
- **`GET /recomendaciones/diseno`** en `services/api`: recibe solo la forma,
  devuelve el contrato con URLs firmadas de 1 h.
- **UI**: las recomendaciones se cargan solas y van primero, con galería de 2
  fotos + «Ver más»; la forma mostrada es la de la CNN; la forma geométrica
  por uña deja de mostrarse; el reporte clínico queda debajo, tras su botón.

## Capabilities

### New Capabilities
- `forma-unas`: la CNN de forma, su limpieza de clases raras, su adopción y
  `forma_unas` en el análisis.
- `recomendaciones-diseno`: contrato, regla de selección, firma de fotos,
  degradación y bloque principal de la UI con galería.
- `etiquetado-disenos`: ignorado del repositorio, registro de etiquetas,
  preparación del dataset de forma, agregación, bucket privado y copias.

### Modified Capabilities
<!-- No hay specs previas del análisis IA en openspec/specs/. -->

## Alternativas descartadas

- **Forma por la regla geométrica sobre MediaPipe** (vigente hasta el
  2026-12-03). No da almendra ni stiletto y su máscara tiene IoU 0,53
  (`preparacion-modelo.md` §6). Se conserva en el contrato del servicio; deja
  de decidir y de mostrarse.
- **Comparar la regla geométrica con las etiquetas a ojo** (tarea 3.3
  anterior). Medía cuánto fiarse de la regla; ya no decide nada. La medida
  equivalente ahora es el test de la CNN.
- **Opción B: recomendar por similitud de embeddings** entre la foto de la
  clienta y las del dataset. Diferida: compararía uñas naturales sin arreglar
  con diseños terminados, así que la cercanía la dominarían piel, fondo y luz,
  no la idoneidad del diseño; usaría la foto de la clienta (dato biométrico)
  para buscar en un índice, más manejo del que hoy hay; y no hay ninguna señal
  (clientas que eligieron un diseño) con la que evaluarla. Se reconsidera
  cuando exista esa señal.
- **Entrenar un clasificador de diseño** (sigue descartado). La CNN que sí se
  entrena clasifica **la forma de las uñas de la clienta**, que es la entrada
  de la recomendación y que la regla no daba bien. Un clasificador de diseño
  diría qué diseño lleva la clienta, que nadie pidió y que la recomendación no
  usa; además sería multi-etiqueta (1–3 de 7 categorías) sobre las etiquetas
  menos estables del dataset (FICHA §5).
- **Fusionar stiletto en `otra_forma`.** Mezcla geometrías distintas (punta
  afilada con punta recta de bailarina) en la clase que solo sirve para
  abstenerse, y escondería stiletto cuando el lote B la haga entrenable.
- **Excluir stiletto por nombre en el código.** Habría que acordarse de
  quitarlo cuando lleguen más fotos; con umbral entra sola.
- **Bucket público para las fotos** (PR #59). El dueño exige bucket privado
  el 2026-12-03. El argumento del PR (la firma no restringe la audiencia)
  sigue siendo cierto y queda escrito en la premisa 4.
- **Firmar desde el navegador.** Exigiría una política de lectura para `anon`
  sobre el bucket: cualquiera podría leer y listar, que es lo que el bucket
  privado evita.
- **Miniaturas recortadas a las uñas.** Recortar bien exige detectar la uña,
  que en estos primeros planos falla, y habría que revisar cada recorte.
- **Revisión manual foto por foto antes de mostrar** (`publicable` del PR #59).
  El dueño dijo que los derechos no bloquean; revisar 2.425 fotos antes del
  2026-12-11 no cabe. Queda la exclusión puntual (`publicable: false`).
- **No mostrar ninguna imagen del dataset** (2026-11-17). Revertido el
  2026-12-01 y confirmado el 2026-12-03.
- **Botón «Ver recomendaciones» que carga al pulsar** (2026-11-17). Revertido:
  las recomendaciones son el resultado principal.
- **Recomendaciones dentro de `POST /vision/analizar`.** La recomendación
  solo necesita la forma; separarla mantiene la foto fuera de esa petición y
  permite firmar sin tocar el análisis.
- **Enviar la foto o recortes al servicio de recomendaciones.** Multiplica el
  manejo de un dato biométrico sin ganar nada.
- **Recomendación por uña.** Las uñas de una mano salen distintas por el
  ángulo, no porque lo sean.
- **Mostrar porcentajes.** Sesgo de tendencia de Instagram; se leería como
  fuerza de la recomendación.
- **Servicios del catálogo enlazados por categoría** (PR #59). No se descarta:
  se difiere a después del 2026-12-11 (Q8).
- **Bloquear la instalación del modelo de forma, o el análisis, si no pasa
  un umbral en test** (recomendación anterior: precisión ≥ 0,85 y cobertura
  ≥ 0,50). Descartado por el dueño el 2026-12-03 (Q6): sin margen para
  reentrenar antes del 2026-12-11, un bloqueo arriesga una demo sin forma o
  sin resultado. Las métricas se reportan (decisión 11 de `design.md`).
- **Vaciar el bucket de copias el 2026-12-18** si no se renovaba la
  autorización. Descartado el 2026-12-03 (Q7): las copias se mantienen.
- **Borrar el zip y sus extracciones el 2026-12-18** (Q4 = a, 2026-11-17).
  Reemplazado el 2026-12-04 por decisión del dueño: no hay fecha de borrado;
  se borran solo las fotos de quien lo pida.
- **Entrenar para la defensa solo con muestra + lote A** y dejar el lote B
  para después. Descartado el 2026-12-03 (Q10); queda solo como contingencia
  si B no valida a tiempo.
- **Umbrales, número de fotos o ranking configurables.** Un solo valor
  pedido para cada uno. Excepciones, ambas pedidas por el dueño: el umbral de
  clase rara y `confianza_minima_forma`.

## Impact

- `services/vision`: etiquetas y FICHA de `instagram_disenos`, validador,
  preparación del dataset de forma, `config.toml` (umbral de clase rara y
  clases de `forma`), entrenamiento, agregación, subida a Storage.
- `services/api/app/vision`: carga opcional del modelo de forma y
  `forma_unas`.
- `services/api/app`: `GET /recomendaciones/diseno` y la firma.
- `supabase/migrations`: bucket privado `referencias-diseno`.
- `frontend/src/modules/analisis`: tipos, resolución, bloque principal y
  galería; resumen de forma desde la CNN.
- Render (manual, dueño): fusión en `feature/deploy-api-render`, nuevo
  `modelos.tar.gz`, variables `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.
- No cambia: el reporte clínico, `supabase.ts`, ni el `Dockerfile` ni
  `arranque.sh`.
- Dependencias: ninguna prevista. Si la firma o la subida necesitan un
  cliente HTTP nuevo, lo declara su tarea.
