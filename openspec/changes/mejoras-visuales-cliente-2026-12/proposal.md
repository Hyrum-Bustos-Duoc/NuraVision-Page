# Proposal

## Why

Estudio Nura revisó el sitio y pidió ocho correcciones (2026-12-03). Debajo de
ellas hay cuatro problemas, no ocho:

1. **La foto que sube el estudio se muestra mal recortada y no hay forma de
   corregirlo.** `ImageUploader` y `EditorImagen` (y todas las superficies que
   muestran esas fotos: `AppImage`, `ProductoImagen`) usan `object-cover`
   centrado fijo. Una foto de manos en vertical, mostrada en 4:3 o en el
   cuadrado de 44 px de Nuria, pierde justo las uñas. La misma foto se muestra
   en varias proporciones, así que recortarla una vez al subirla no basta.
2. **El sitio enseña cosas que no son del estudio.** Las 21 fotos de producto
   tienen fondos y luces distintos; la ficha de servicio pinta cuatro
   miniaturas a rayas vacías; los consejos de foto del análisis IA muestran el
   marcador a rayas en vez de un ejemplo; no hay ningún elemento de marca
   (hojas de olivo) que unifique.
3. **Los controles principales no parecen controles.** «Ver agenda completa» y
   «Reservar →» de la ficha de profesional son texto plano que solo cambia de
   color con el cursor encima: en móvil no hay hover y no se reconocen. Además,
   Tailwind 4 dejó de poner `cursor: pointer` en `button`, y el repo no lo
   repone (`index.css` solo lo hace para checkbox, radio y el selector de
   fecha).
4. **El footer anuncia redes que no llevan a ninguna parte.** «Instagram ·
   TikTok · WhatsApp» es texto sin enlace; el estudio no usa TikTok.

## What Changes

- **Encuadre de imagen** (cruza `supabase/` y `frontend/`): quien edita una foto
  única de servicio, producto, profesional o de la portada (banda IA y login)
  elige un punto focal y un zoom. Se guarda junto a la foto y toda superficie
  que la muestra lo respeta. Sin encuadre guardado, se ve como hoy (centrado,
  sin zoom). Contrato en `design.md`.
- **Fotos de producto unificadas**: las 21 fotos de `frontend/public/productos`
  se reemplazan por versiones editadas con IA (mesa de madera café oscuro,
  fondo de hojas de olivo, luz profesional, producto centrado, marca y etiqueta
  intactas). Cada foto entra solo con la aprobación de la clienta.
- **Sin relleno visible**: la ficha de servicio muestra solo su imagen
  principal; en las rutas de cliente no se pinta ningún marcador a rayas.
- **Tutorial de foto con ejemplos reales** para el enfoque «Manos y uñas» del
  análisis IA: una foto real por consejo (luz natural, fondo neutro, encuadre
  completo, sin esmalte).
- **Hojas de olivo decorativas** en posiciones fijas y acotadas.
- **Controles reconocibles**: todo botón y enlace habilitado muestra cursor de
  mano y estado hover; «Ver agenda» y «Reservar» se ven como botón en reposo,
  también en móvil.
- **Footer**: enlace a Instagram `@estudionura.1`, sin TikTok, y WhatsApp a
  `wa.me` cuando la clienta entregue el número oficial.
- **Revisión visual y funcional** de escritorio y móvil por `nv-qa`.

## Dependencias externas que bloquean

| Id | Qué | Quién lo entrega | Bloquea |
|---|---|---|---|
| E1 | Número oficial de WhatsApp del estudio | Clienta | T9 |
| E2 | 4 fotos reales para el tutorial, con autorización escrita de uso de la persona fotografiada | Clienta | T10 |
| E3 | Asset de hoja de olivo (SVG o PNG con transparencia) con licencia de uso comercial | Clienta / diseño | T11 |
| E4 | Aprobación de la clienta, foto por foto, de las 21 fotos editadas con IA | Clienta | T12 |

Ninguna bloquea el encuadre (T1–T5), los placeholders (T6), los botones (T7)
ni Instagram/TikTok (T8). Esas tareas se pueden entregar hoy.

## Alternativas descartadas (2026-12-03)

- **Generar con IA las fotos de manos del tutorial.** Los modelos generativos
  deforman manos y uñas (dedos de más, uñas fundidas, cutículas imposibles). Un
  tutorial que enseña a fotografiar uñas reales para que una CNN las analice no
  puede usar uñas que no existen como referencia. Solo fotos reales (E2).
- **Recortar la foto físicamente al subirla.** La misma foto se muestra en
  varias proporciones (4:3 en la ficha, cuadrado en Nuria, 3:4 en retratos);
  un recorte fijo resuelve una y deja las otras igual que hoy. Además es
  irreversible: reencuadrar exige volver a subir.
- **Guardar el encuadre dentro de la URL** (`...jpg#x=40&y=30&z=1.2`). Evita la
  migración, pero mete dos datos en una columna, rompe la comparación
  `valor === original` de `EditorImagen` y deja un contrato que nadie ve en el
  esquema.
- **Reemplazar `imagen_url` por un objeto `{url, encuadre}`.** Obliga a migrar
  datos existentes y a tocar todo consumidor de la URL. Una columna nullable al
  lado es aditiva y no rompe nada.
- **Volver a poner «Reservar» en las tarjetas del listado de profesionales.**
  Se quitó a propósito (comentario en `pages/Professionals.tsx`): era el camino
  largo y duplicaba la entrada de la ficha. La petición de la clienta se cumple
  en la ficha, donde ya están ambos controles.
- **Hacer configurables desde el panel** el enlace de Instagram, el número de
  WhatsApp o las posiciones de las hojas. Hay un solo valor de cada uno; si
  cambia, es un commit.

## Impact

- `supabase/migrations/`: una migración aditiva (tres columnas nullable).
- `frontend/src/shared/types/supabase.ts`: tipos regenerados.
- `frontend/src/`: editores de imagen, superficies de visualización, ficha de
  servicio, análisis IA, footer, estilos globales de controles.
- `frontend/public/`: fotos de producto, fotos del tutorial, asset de olivo.
- `services/`: sin cambios. Ningún servicio Python lee estas columnas
  (comprobado con `grep` el 2026-12-03).
