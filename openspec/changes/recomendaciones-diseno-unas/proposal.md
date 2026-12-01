# Proposal

## Why

Hoy `/analisis-ia` le dice a la clienta qué forma tienen sus uñas, pero no qué
hacer con ese dato. No sabe qué diseños suelen usarse con esa forma, cómo se
ven ni qué servicio del estudio tendría que reservar para llevarlos. El estudio
tampoco tiene un criterio basado en datos para sugerirlo.

Sabremos que el problema está resuelto cuando, después de un análisis con
resultado (el caso principal: uñas ovaladas), la clienta pulse «Ver
recomendaciones de diseño» y vea:

- hasta 3 categorías de diseño calculadas a partir del dataset etiquetado para
  su forma (o, si la forma no es fiable, las más frecuentes en general), con un
  aviso de que son orientativas;
- en cada categoría, hasta 3 fotos de inspiración del dataset, servidas desde
  Supabase Storage, con un aviso de que no son trabajos del estudio y un modo
  de pedir que se retiren;
- en cada categoría, los servicios activos del catálogo que la realizan, cada
  uno con un enlace que abre la reserva con ese servicio ya elegido.

Nada del reporte clínico aparece en ese bloque.

El tamaño real del cambio: toca la configuración del repositorio, los datos y
el arnés de `services/vision`, Supabase (dos buckets y una columna en
`servicios`), `services/api`, el frontend de `analisis` y de `servicios`, y QA.
Además requiere etiquetar a ojo unas 2.435 imágenes y revisar a mano, una por
una, las fotos que se publiquen. **No es un cambio pequeño.** Se corta en
cuatro rebanadas que se entregan por separado (ver `design.md`, «Rebanadas»).

### Premisas del encargo que hay que corregir

1. **`datasets/` sin anclar en `.gitignore` ignoraría `services/vision/datasets/`.**
   Esa carpeta ya está versionada (FICHA e índice de `kaggle_nail`), y es justo
   donde se versionarán las etiquetas nuevas. La regla debe ser `/datasets/`
   (solo la carpeta de la raíz). `*.zip` y `*.xlsx` sí pueden ser globales: hoy
   ningún `.zip` ni `.xlsx` está versionado (comprobado con `git ls-files` el
   2026-11-17).
2. **La autorización registrada en U.1 no cubre publicar.** U.1 recoge una
   autorización para guardar copias en un bucket privado, procesarlas con un
   servicio de IA externo «y no publicarlas». Mostrarlas a clientas es
   publicarlas. La decisión del dueño del 2026-12-01 asume el riesgo de
   derechos de terceros, pero no amplía lo que autorizó la clienta que entregó
   el dataset. **Actualización 2026-12-01:** el dueño declara que la clienta
   autoriza publicar las fotos (tarea U.6, hecha). La constancia escrita la
   conserva el dueño y la ficha debe citarla con su fecha.
3. **Que el dueño asuma el riesgo no lo elimina.** Las capturas son de
   Instagram: los diseños son de otras manicuristas y pueden aparecer usernames
   y rostros. Se registra como decisión asumida (decisión 9 de `design.md`) y
   se reduce con mitigaciones que se pueden comprobar: solo imágenes revisadas
   a mano sin rostro ni username visibles, aviso de inspiración, y un mecanismo
   de retirada que deja de servir la foto sin desplegar.
4. **Almendra y stiletto siguen sin llegar a la recomendación.** La forma
   predominante del análisis solo cuenta las formas fiables
   (`services/api/app/vision/unas.py`, `_forma_predominante`), y
   `almendra`/`stiletto` siempre son `forma_fiable = false`
   (`etiquetas-forma.md` §4). Sus afinidades se calculan, pero ninguna clienta
   las recibe: verá la recomendación general. El caso principal es `ovalada`,
   que sí es fiable. Arreglar almendra y stiletto exige mejorar la forma, no
   este cambio.
5. **Storage entra en el camino crítico, pero solo para las fotos.** El texto
   de la recomendación sale de las etiquetas (versionadas) y los servicios, del
   catálogo. Si el bucket falla o una foto se retiró, la categoría se muestra
   igual, sin esa foto.
6. **El pipeline de forma no está validado para estas fotos.** MediaPipe
   detecta manos, no uñas, y en primeros planos de dedos detecta entre el 1 % y
   el 55 % según el dataset (`preparacion-modelo.md` §4). La regla de forma se
   revisó solo con uñas naturales. Ese número (tarea 3.3) es lo que dice cuánto
   confiar en la forma con la que se pide la recomendación.
7. **Hay formas de Instagram que no están entre las 5 clases.** La bailarina
   (coffin) es frecuente en nail art. Se etiqueta `otra_forma` y queda fuera de
   la afinidad, en vez de forzarla a una clase.
8. **El bloque «Servicios recomendados» que ya existe en `/analisis-ia` no
   sirve de base para enlazar servicios.** Sale de
   `siteContent.aiFocusOptions[].recommendedServiceIds`
   (`frontend/src/shared/content/sitio.ts`), con ids tipo
   `manicure-ritual-nura` que solo existen en los datos de demostración del
   estado local. Los servicios de Supabase tienen id bigint
   (`servicio.mapper.ts`, `id: String(row.id)`), y la ficha del servicio
   descarta un id no numérico (`supabase-servicio.repository.ts`,
   `aIdNumerico`). Este cambio no lo arregla (fuera de alcance) y no copia ese
   modelo.
9. **Hay un precedente que va a favor de dónde vive el mapeo de servicios, y
   otro que va en contra de dónde viven las reglas.**
   `preparacion-modelo.md` §7.7 anota «Reglas de recomendación (servicio y
   diseño) en Supabase». Q1 (respondida el 2026-11-17) dejó las reglas
   estadísticas en JSON versionado porque son derivadas de etiquetas, no
   editoriales. El mapeo categoría→servicio sí es editorial (lo decide el
   estudio) y depende de filas que cambian desde el panel: por eso va en
   Supabase (decisión 11 de `design.md`).

## Decisiones del dueño (Hyrum Bustos, recibidas el 2026-11-17)

1. Etiquetado: muestra de 100 imágenes extraídas en un directorio nuevo fuera
   del repo; etiquetado visual por Claude, comparado con el pipeline en la
   muestra; el usuario valida la muestra y luego se escala al resto.
2. Etiquetas por imagen: `con_diseno`/`sin_diseno`; «bien hecha» con 4
   criterios (esmalte parejo, cutícula sin manchas, bordes limpios, forma
   simétrica); categoría de diseño (lista cerrada en `design.md`); forma de
   uña (5 clases).
3. Relación forma↔diseño por frecuencias/afinidad por clase de forma, usadas
   para recomendar.
4. UI: botón aparte «Ver recomendaciones de diseño» tras el análisis, con aviso
   de que es orientativo. No se mezcla con el reporte clínico.
5. Dataset y zips en `.gitignore` (carpeta de datasets, `*.zip`, `*.xlsx`);
   solo se versionan los archivos de etiquetas.
6. Imágenes en Supabase Storage: bucket privado, copias comprimidas, con
   cuidado del límite de 1 GB del plan gratuito y mitigación documentada para
   usernames y rostros de terceros.
7. Q1–Q5 respondidas (ver `tasks.md`, U.2).

## Decisiones del dueño (Hyrum Bustos, recibidas el 2026-12-01)

Revierten parte de las anteriores. No se rediscuten aquí:

8. **Sí se muestran fotos del dataset a las clientas** en el bloque de
   recomendaciones, servidas desde Supabase Storage. Revierte el Non-Goal y la
   decisión 6 de `design.md` del 2026-11-17 («ninguna imagen se muestra»). El
   riesgo de derechos de terceros lo asume el dueño, con las mitigaciones de
   la decisión 9 de `design.md`.
9. **`insta-dataset.zip` no debe vivir en el repositorio.** Hoy está en la
   raíz, ignorado por `*.zip`, sin versionar y sin que ningún código lo use.
10. **Sí se enlazan servicios del catálogo por categoría de diseño**, con
    enlace a la reserva. Revierte el Non-Goal «Enlazar categorías con servicios
    o productos del catálogo». Productos de la tienda: siguen fuera.
11. **La forma ovalada es el caso principal.** Almendra y stiletto siguen sin
    ser fiables (premisa 4).

## What Changes

- **Repositorio**: `.gitignore` ignora `/datasets/`, `*.zip` y `*.xlsx` sin
  dejar de versionar `services/vision/datasets/`. El zip se mueve fuera del
  directorio del repositorio.
- **Dataset `instagram_disenos`**: ficha con origen, autorización (y su
  ampliación para publicar), derechos, privacidad y retención; muestra
  reproducible de 100 imágenes fuera del repositorio; etiquetas por imagen con
  la clave sha256, ahora con el campo `publicable`; comparación con el
  pipeline de forma usando el arnés que ya existe.
- **Agregación**: un proceso determinista convierte las etiquetas en el
  artefacto de reglas (frecuencia y afinidad por forma, hasta 3 categorías por
  forma y una lista general) y elige hasta 3 fotos publicables por
  recomendación.
- **Storage**: bucket `inspiracion-diseno` de lectura pública por URL, sin
  políticas, solo con las fotos revisadas y publicables; y, en la rebanada R4,
  el bucket privado `referencias-diseno` con las copias de todas las aptas.
- **Catálogo**: `servicios` gana la lista de categorías de diseño que cada
  servicio realiza, sin políticas nuevas.
- **Servicio de recomendaciones**: `GET /recomendaciones/diseno` en
  `services/api` (Q1 = a). Dado solo el nombre de una forma, devuelve el
  contrato `RecomendacionesDiseno` con los identificadores de las fotos.
- **UI**: el bloque «Ver recomendaciones de diseño» muestra, por categoría,
  nombre, descripción, fotos de inspiración y los servicios que la realizan,
  con un botón de reserva que abre `/reservar` con el servicio elegido.

## Capabilities

### New Capabilities
- `recomendaciones-diseno`: el contrato, la regla de selección por forma con
  respaldo general, la degradación sin reglas, las fotos, los servicios
  enlazados y el bloque de la UI.
- `etiquetado-disenos`: el ignorado del repositorio, la muestra, el esquema de
  etiquetas, la comparación con el pipeline, la agregación, la revisión para
  publicar y los dos buckets.

### Modified Capabilities
<!-- No hay specs previas del análisis IA ni del catálogo en openspec/specs/. -->

## Alternativas descartadas

- **Recomendaciones escritas a mano por el estudio** (5 formas × 3 diseños).
  Resuelve el mismo problema con mucho menos costo. No se elige porque el
  dueño decidió que la recomendación salga del dataset. Sigue siendo el plan B
  si la validación de la muestra (U.3) sale mal.
- **Recomendaciones dentro de la respuesta de `POST /vision/analizar` o del
  reporte clínico.** La decisión 4 lo prohíbe en la UI, y en el contrato no
  hace falta: la recomendación solo necesita la forma, no la foto.
- **Enviar la foto o los recortes al servicio de recomendaciones.** Multiplica
  el manejo de un dato biométrico sin ganar nada: la forma ya viene calculada.
- **Recomendar con una forma no fiable.** `etiquetas-forma.md` §4 muestra que
  almendra y stiletto salen casi siempre de uñas naturales vistas de lado.
- **Recomendación por uña.** Las 5 uñas de una mano salen con formas distintas
  por el ángulo, no porque lo sean.
- **No mostrar ninguna imagen del dataset** (decisión 6 del 2026-11-17).
  Revertida el 2026-12-01 por el dueño. Lo que cambió: el dueño asume el
  riesgo de derechos por escrito y se añaden mitigaciones comprobables. El
  argumento de entonces (el recorte no quita el problema de derechos) sigue
  siendo cierto y queda registrado como riesgo asumido, no como resuelto.
- **Recortar las fotos para quitar usernames o rostros.** Se elige el
  descarte: una foto con rostro o username visible no se publica. Recortar
  bien exige detectar la uña, que en estos primeros planos falla (premisa 6),
  y obliga a guardar y reproducir coordenadas por foto. Con un máximo de 84
  fotos publicadas (7 categorías × 4 listas × 3), descartar sale más barato y
  no deja recortes fallidos a la vista.
- **URLs firmadas de corta duración en vez de bucket público.** La audiencia
  es cualquier visitante anónimo: para que el navegador firme, `anon`
  necesitaría una política SELECT sobre esos objetos, con lo que cualquiera
  podría firmar (y listar) igual que leer. Firmar desde la API exigiría darle
  la clave de servicio de Supabase, un secreto que hoy no tiene. Ninguna de
  las dos restringe a quién se muestra la foto; solo añaden una política que
  auditar o un secreto que guardar.
- **Hacer público el bucket privado `referencias-diseno`, o abrir solo un
  prefijo.** En Supabase «público» es por bucket; abrir un prefijo exige una
  política en `storage.objects`, que se suma por OR a cualquier otra
  (advertencia de 0014). Un bucket aparte, público y sin políticas, deja el
  archivo privado intacto y no añade ninguna política.
- **Fotos en `frontend/public/`, como los productos de 0021.** Versionaría
  imágenes de terceros en Git (la historia las conserva aunque se retiren) y
  cada retirada exigiría un despliegue.
- **Mapeo categoría→servicio en el JSON de reglas o en una constante del
  frontend.** Por id: los ids son bigint identity y difieren entre entornos
  (0023 documenta que producción no tiene los datos de las migraciones). Por
  nombre: el panel puede renombrar un servicio y el enlace se rompe sin
  aviso. La constante del frontend repite el modelo de la premisa 8, que ya
  apunta a ids inexistentes.
- **Que la API devuelva los servicios.** La API no conoce el catálogo ni
  Supabase; el frontend ya carga los servicios activos (`useServicios`).
- **Enlazar productos de la tienda.** Nadie lo pidió el 2026-12-01; la
  decisión 10 habla de servicios y de reserva.
- **Mostrar porcentajes.** Sale de una muestra de Instagram con sesgo de
  tendencia y se leería como fuerza de la recomendación.
- **Etiquetar la forma con el pipeline** en vez de a ojo. Premisa 6.
- **Nombre de archivo original como clave de las etiquetas.** Puede llevar
  usernames o fechas. La clave es el sha256.
- **Entrenar ahora un clasificador de diseño.** Nadie pidió reconocer el diseño
  que lleva la clienta.
- **`datasets/` sin anclar en `.gitignore`.** Premisa 1.
- **Umbral de soporte, número de recomendaciones, número de fotos o ranking
  configurables.** Hay un solo valor pedido para cada uno; se fijan en
  `design.md`.

## Impact

- Raíz: `.gitignore`; el zip sale del directorio del repositorio.
- `services/vision`: ficha y etiquetas del dataset nuevo, muestra, extensión
  del arnés para comparar la forma, agregación con fotos y las dos subidas a
  Storage.
- `supabase/migrations`: bucket público `inspiracion-diseno`, columna
  `servicios.categorias_diseno` con su mapeo inicial y, en R4, bucket privado
  `referencias-diseno`.
- `services/api/app` (fuera de `vision/`): `GET /recomendaciones/diseno`.
- `frontend/src/shared/types/supabase.ts`: la columna nueva.
- `frontend/src/modules/servicios`: el mapper lee la columna nueva.
- `frontend/src/modules/analisis`: tipos, resolución del contrato y bloque de
  recomendaciones.
- No cambia `POST /vision/analizar`, el reporte clínico, el flujo de reserva ni
  las políticas de `servicios`.
- Ninguna dependencia nueva prevista. Si hablar con Storage desde
  `services/vision` la necesitara, la declara la tarea 3.6.
