# Tasks

Propuesta del 2026-12-03. Cada tarea tiene un solo dueño y toca una sola ruta.
El contrato está en `design.md` §1; los escenarios, en `specs/`. Cada tarea de
`nv-frontend` incluye sus propios tests (Vitest junto al código, Playwright en
`frontend/e2e/`) y pasa `tsc -p tsconfig.app.json`, `build` y `lint`.

Dependencias externas (ver `proposal.md`): **E1** número WhatsApp · **E2**
4 fotos del tutorial con autorización · **E3** asset de hoja de olivo ·
**E4** aprobación foto por foto de las fotos IA.

Rebanadas entregables por separado: A (T1–T5, encuadre) · B (T6) · C (T7) ·
D (T8, T9) · E (T10) · F (T11) · G (T12). T13 cierra el cambio.

## A. Encuadre de imagen

- [ ] T1 **(nv-supabase)** Migración aditiva con las tres columnas
  `*_encuadre` y su `check`, exactamente como `design.md` §1, con rollback
  comentado (`drop column`). No toca RLS, grants ni datos.
  Criterios: los escenarios de «Encuadre guardado junto a la foto»
  (`specs/encuadre-imagenes`); reaplicarla no falla ni cambia filas.
  Depende de: nada.

- [ ] T2 **(nv-rls-auditor)** Auditar T1: las columnas nuevas quedan bajo las
  políticas existentes de cada tabla; anon no puede escribirlas; no se abrió
  ningún grant nuevo.
  Criterio: reporte sin hallazgos bloqueantes, o devueltos a nv-supabase.
  Depende de: T1.

- [ ] T3 **(nv-contracts)** Regenerar `supabase.ts` con las tres columnas
  (`Json | null` en Row, opcionales en Insert/Update).
  Criterio: `tsc -p tsconfig.app.json` pasa; las tres columnas aparecen en
  Row, Insert y Update de su tabla.
  Depende de: T2.

- [ ] T4 **(nv-frontend)** Mostrar respetando el encuadre: mappers leen el
  encuadre (inválido → `null`), y toda superficie de `design.md` §2 lo aplica
  con la semántica de §1, incluido el hover multiplicativo.
  Criterios: requisito «Visualización respeta el encuadre»; test unitario del
  mapper con `null`, válido, fuera de rango, claves de más y tipo incorrecto.
  Depende de: T3.

- [ ] T5 **(nv-frontend)** Editar el encuadre en los editores de foto única
  (servicio, producto, profesional, banda IA, login) y guardarlo con la foto.
  Criterios: requisito «Editor de encuadre»; e2e que fija punto focal y zoom
  en un servicio, guarda, recarga y ve el mismo recorte en `/servicios/:id`.
  Depende de: T4.

## B. Sin relleno

- [ ] T6 **(nv-frontend)** Quitar las miniaturas de la ficha de servicio y
  los marcadores a rayas de las rutas de cliente, con las sustituciones de
  `design.md` §3.
  Criterios: requisito «Sin marcadores de relleno en rutas de cliente».
  Depende de: nada.

## C. Controles

- [ ] T7 **(nv-frontend)** Cursor de mano y hover en todo control habilitado;
  «Ver agenda» y «Reservar» como botón en reposo en la ficha de profesional,
  reutilizando las variantes existentes de `Button`/`LinkButton`.
  Criterios: requisito «Controles reconocibles».
  Depende de: nada.

## D. Footer

- [ ] T8 **(nv-frontend)** Enlace a Instagram y retirada de TikTok; WhatsApp
  oculto mientras no exista E1.
  Criterios: escenarios «Instagram», «Sin TikTok» y «WhatsApp pendiente».
  Depende de: nada.

- [ ] T9 **(nv-frontend)** Enlace de WhatsApp con el número oficial.
  Criterio: escenario «WhatsApp confirmado».
  Depende de: T8, E1. Estado: **bloqueada por E1**.

## E. Tutorial de foto

- [ ] T10 **(nv-frontend)** Publicar las cuatro fotos reales en los consejos
  de «Manos y uñas», con texto alternativo descriptivo.
  Criterios: requisito «Ejemplos reales en los consejos de manos y uñas».
  Antes de publicar, confirmar que existe la autorización escrita de E2; sin
  ella, no se publica.
  Depende de: T6 (tarjetas sin foto), E2. Estado: **bloqueada por E2**.

## F. Hojas de olivo

- [ ] T11 **(nv-frontend)** Hojas de olivo en las posiciones aprobadas.
  Criterios: requisito «Hojas de olivo decorativas»; capturas a 390 y 1440 px
  de cada sección con hoja, adjuntas al reporte.
  Depende de: P3 (boceto aprobado), E3. Estado: **pending_decision (P3)**.

## G. Fotos de producto

- [ ] T12 **(nv-frontend)** Reemplazar en `frontend/public/productos` cada
  foto aprobada en el registro de abajo, mismo nombre, ≤ 250 KB, 1200 × 1200.
  La edición con IA y la comparación con el original las hace una persona
  fuera del repo; esta tarea solo publica lo aprobado.
  Criterios: requisitos de `specs/fotos-producto`; ningún archivo sin fila
  «aprobada» en el registro cambia (`git diff --stat` lo muestra).
  Depende de: E4, P1. Estado: **bloqueada por E4**.

  Registro de aprobación (lo completa quien recibe la respuesta de la clienta):

  | Archivo | Estado | Fecha |
  |---|---|---|
  | aceite-cuticulas-gonails-granada-30ml.jpg | pendiente | |
  | acondicionador-gohair-reparador-cotton-candy-400ml.jpg | pendiente | |
  | crema-manos-pies-gonails-cotton-candy-500ml.jpg | pendiente | |
  | crema-manos-pies-gonails-cotton-candy-60ml.jpg | pendiente | |
  | crema-manos-pies-gonails-cupcake-60ml.jpg | pendiente | |
  | crema-manos-pies-gonails-hot-chocolate-60ml.jpg | pendiente | |
  | crema-manos-pies-gonails-lemon-pie-500ml.jpg | pendiente | |
  | crema-manos-pies-gonails-lemon-pie-60ml.jpg | pendiente | |
  | crema-manos-pies-gonails-lolipop-500ml.jpg | pendiente | |
  | crema-manos-pies-gonails-pistacho-caramelo-60ml.jpg | pendiente | |
  | crema-manos-pies-gonails-popcorn-500ml.jpg | pendiente | |
  | crema-manos-pies-gonails-strawberry-cake-60ml.jpg | pendiente | |
  | crema-manos-pies-gonails-watermelon-gum-60ml.jpg | pendiente | |
  | exfoliante-manos-pies-gonails-cupcake-250ml.jpg | pendiente | |
  | iluminador-essence-baby-got-holo-glow.jpg | pendiente | |
  | mascarilla-kiss-beauty-aloe.jpg | pendiente | |
  | mascarilla-kiss-beauty-bamboo-charcoal.jpg | pendiente | |
  | mascarilla-kiss-beauty-grape.jpg | pendiente | |
  | mascarilla-kiss-beauty-orange-vc.jpg | pendiente | |
  | mascarilla-kiss-beauty-strawberry.jpg | pendiente | |
  | pack-mascarillas-kiss-beauty.jpg | pendiente | |

## H. Revisión

- [ ] T13 **(nv-qa)** Revisión visual y funcional de lo entregado, en tres
  viewports: escritorio 1440 × 900, móvil 390 × 844 y móvil 360 × 800 (los dos
  móviles con táctil activado y sin hover). Rutas: `/`, `/servicios`,
  `/servicios/:id`, `/profesionales`, `/profesionales/:id`, `/tienda`,
  `/tienda/:slug`, `/reservar`, `/analisis-ia`, `/login`, y Panel → Servicios,
  Productos, Profesionales y Contenido para el editor de encuadre.
  Criterios: cada escenario de `specs/` de las rebanadas entregadas pasa o
  tiene un hallazgo con pasos de reproducción; en ninguna ruta y viewport
  `scrollWidth` supera el ancho de la ventana; reporte con una captura por
  ruta y viewport. Las rebanadas bloqueadas se reportan como `not_run`, no
  como `pass`.
  Depende de: las tareas entregadas (se puede ejecutar por rebanada).

## Fuera de alcance

- **Encuadre en los carruseles de la portada y la tienda.** Se suben en lote y
  la petición nombró los editores de foto única. Sin hacerlo, los carruseles
  se ven como hoy.
- **Quitar las fotos de Unsplash** (servicios sin foto propia, portada, login,
  banda IA). Ver P2: dejaría huecos hasta que el estudio tenga fotos.
- **Editar con IA las fotos del carrusel de la tienda** (bucket `contenido`).
  No se pidió; la petición nombra las 21 de `frontend/public/productos`.
- **Fotos de ejemplo para «Tono de piel» y «Cuero cabelludo».** No se
  pidieron; quedan como tarjetas de solo texto.
- **Ajustar el punto focal con flechas del teclado.** No se pidió; el zoom ya
  es un control nativo accesible por teclado.
- **Proyecto móvil fijo en `playwright.config`.** T13 fija el viewport en sus
  propios specs; añadir un proyecto es decisión de nv-devops en otro cambio.
- **Botón «Reservar» en las tarjetas de `/profesionales`.** Descartado antes
  (ver `proposal.md`).
