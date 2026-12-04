# Design

## 1. Contrato de datos: encuadre de imagen

Se define antes que cualquier tarea. Las tres representaciones describen el
mismo objeto.

### Semántica

Un encuadre es `{x, y, zoom}`:

- `x`, `y`: punto focal en porcentaje del ancho y alto de la foto original,
  `0..100`. `(0,0)` es la esquina superior izquierda.
- `zoom`: factor de ampliación, `1..3`. `1` es la foto entera cubriendo el
  hueco, como hoy.
- **Ausencia (`null`) equivale a `{x: 50, y: 50, zoom: 1}`**, que es
  exactamente lo que se ve hoy. Por eso la migración no necesita rellenar
  filas.

Cómo se pinta, igual en el editor y en toda superficie de visualización (si
difieren, lo que se ve en el editor no es lo que se publica):

- la foto cubre el hueco (`object-fit: cover`);
- `object-position: x% y%`;
- `transform: scale(zoom)` con `transform-origin: x% y%`.

Conflicto conocido: `.zoom-media` aplica `transform: scale(1.04)` en hover y
**reemplazaría** el zoom guardado. El efecto hover tiene que multiplicar el
zoom del encuadre (`zoom × 1.04`), no sustituirlo.

### SQL (`nv-supabase`)

| Tabla | Columna nueva | Junto a |
|---|---|---|
| `servicios` | `imagen_encuadre jsonb null` | `imagen_url` |
| `productos` | `imagen_encuadre jsonb null` | `imagen_url` |
| `profesionales` | `avatar_encuadre jsonb null` | `avatar_url` |

Restricción `check` en cada una: `null`, o un objeto con exactamente las claves
`x`, `y`, `zoom`, todas numéricas, `x` e `y` en `[0, 100]`, `zoom` en `[1, 3]`.

Los grants de las tres tablas son por tabla (0002, 0010, 0013), así que las
columnas nuevas quedan cubiertas sin grant adicional; la RLS no cambia.

`contenido_sitio.datos` **no** cambia de esquema: es JSONB libre validado por
el frontend (decisión de 0014). Los encuadres de la portada viajan en
`datos.imagenes.encuadres`, un objeto con claves opcionales `bandaIA` y
`login`, cada una un encuadre.

### TypeScript (`nv-contracts` para `supabase.ts`; `nv-frontend` para dominio)

```ts
type Encuadre = { x: number; y: number; zoom: number }
// Servicio, Producto:   imagenEncuadre: Encuadre | null
// Profesional:          avatarEncuadre: Encuadre | null
// ContenidoSitio.imagenes.encuadres: { bandaIA?: Encuadre; login?: Encuadre }
```

Lectura defensiva en un solo sitio (el mapper): un valor que no cumpla el
rango o la forma se trata como `null`. En `contenido_sitio` es necesario porque
la base no lo valida; en las tablas lo garantiza el `check`.

Redondeo al guardar: `x`, `y` a 1 decimal; `zoom` a 2 decimales.

### Pydantic

No aplica. Ningún servicio de `services/` lee `imagen_url`, `avatar_url` ni
`contenido_sitio` (grep del 2026-12-03). Si algún día un servicio los lee,
modela el mismo objeto.

### Ciclo de vida

- Subir una foto nueva o quitarla deja el encuadre en `null`. Un encuadre
  pensado para otra foto no tiene sentido.
- «Restaurar original» en Panel → Contenido restaura también el encuadre
  original (`null`).
- «Centrar» en el editor deja el encuadre en `null`.

## 2. Qué superficies respetan el encuadre

Toda superficie que muestre una de estas fotos:

- Servicio: listado `/servicios`, ficha `/servicios/:id`, flujo `/reservar`,
  tarjeta de Nuria, portada.
- Producto: `/tienda`, `/tienda/:slug`, banner de kit, panel de Nuria, cajón
  del carrito y `/checkout`.
- Profesional: `/profesionales`, `/profesionales/:id`, portada, `/reservar`,
  `/mis-reservas/:id` y el perfil de la profesional.

Para encontrarlas todas: cualquier componente que lea `imagenUrl` o
`avatarUrl` de un servicio, producto o profesional (19 archivos el
2026-12-03, contando los del panel).
- Contenido: banda IA de la portada, panel derecho de `/login`.

Excluido: carruseles de la portada y de la tienda (ver `out_of_scope` en
`tasks.md`).

## 3. Marcadores a rayas en rutas de cliente

Regla: en rutas de cliente (todo lo que no es `/admin*` ni `/profesional*`) no
se renderiza ningún elemento con patrón a rayas ni etiqueta de marcador. En el
panel se mantienen: allí «Sin foto» informa.

Qué se muestra cuando falta la foto:

| Hueco | Sin foto |
|---|---|
| Miniaturas de la ficha de servicio | Se eliminan siempre (no hay galería de servicio en la base) |
| Retrato de profesional | Avatar de iniciales (convención de 0001) |
| Consejo del análisis IA | Tarjeta solo con título y texto, sin área de imagen |
| Producto, kit, otros | Se omite el área de imagen; el resto de la tarjeta se mantiene |

Las fotos de Unsplash que hoy rellenan servicios sin foto propia, la portada y
el login **no** se tocan en este cambio: ver pregunta abierta P2.

## 4. Fotos de producto con IA

- Mismo nombre de archivo y misma ruta: `productos.imagen_url` (0021) apunta a
  `/productos/<slug>.jpg`, así que reemplazar el archivo no necesita migración.
- Formato: JPEG cuadrado 1200×1200 (el actual), ≤ 250 KB por archivo.
- Estilo único para las 21: mesa de madera café oscuro, fondo con hojas de
  olivo, luz de estudio, producto centrado.
- La marca, el logo y todo texto de la etiqueta deben ser legibles e idénticos
  al original. Una foto donde la IA alteró una letra, un color de marca o la
  forma del envase se rechaza: mostrar un envase que no es el que se vende es
  publicidad engañosa.
- Registro de aprobación en `tasks.md` (tabla de T12): archivo, fecha de
  aprobación, aprobada / rechazada.

## 5. Hojas de olivo

Reglas firmes (valen sea cual sea la ubicación final):

- Decorativas: `aria-hidden`, sin texto alternativo, no reciben clics ni foco.
- Nunca tapan texto, imágenes ni controles.
- No generan scroll horizontal en ningún ancho desde 360 px.
- Máximo 2 hojas visibles por sección; en móvil (< 640 px), máximo 1.
- Posición fija definida en el diseño; no aleatoria.

La lista de secciones queda en P3.

## 6. Controles

- Todo `button` y enlace habilitado: `cursor: pointer` y un cambio visible en
  hover. Deshabilitado: sin cursor de mano.
- «Ver agenda» (hoy «Ver agenda completa») y «Reservar» (hoy «Reservar →») en
  la ficha de profesional: borde o fondo visibles en reposo, alto táctil
  mínimo de 44 px, foco visible con teclado. Mismo aspecto en reposo con o sin
  cursor (dispositivos `hover: none`).
- Se reutilizan las variantes existentes de `Button` / `LinkButton`; no se
  crea una variante nueva.

## 7. Footer

- Instagram: `https://www.instagram.com/estudionura.1/`, nueva pestaña,
  `rel="noopener noreferrer"`.
- TikTok: desaparece.
- WhatsApp: `https://wa.me/<código país + número, solo dígitos>`. Mientras no
  exista E1, el footer no muestra WhatsApp (ni enlace ni texto). No se deriva
  de `footer.telefono`: la clienta no confirmó que sea el mismo número.
- Valores fijos en el código, no editables desde el panel (un solo valor hoy).

## 8. Preguntas abiertas

**P1. ¿Las fotos IA de producto se publican por separado o todas juntas?**
Opciones: (a) cada foto aprobada se publica sola; (b) se publican las 21 a la
vez. Recomendación: **(a)**. Con (b) una sola foto rechazada retiene las otras
20; la mezcla temporal de estilos es menor que no mejorar ninguna. Bloquea: T12.

**P2. ¿Las fotos de Unsplash cuentan como «relleno» a eliminar?** Opciones:
(a) no, en este cambio solo se quitan los marcadores a rayas y las miniaturas;
(b) sí, se quitan también. Recomendación: **(a)**. Quitar Unsplash sin fotos
propias del estudio deja la portada, el login y los servicios sin imagen; se
retoma cuando el estudio entregue fotos. No bloquea ninguna tarea de este
cambio (si la clienta elige (b), es otro cambio).

**P3. ¿En qué secciones van las hojas de olivo?** Opciones: (a) la clienta
aprueba un boceto (escritorio y móvil) con las posiciones antes de
implementar; (b) el implementador las decide. Recomendación: **(a)**, con
propuesta inicial: cabecera de `/servicios`, `/profesionales`, `/tienda` y
dos huecos de la portada. «Espacios vacíos» no se puede verificar sin una
lista. Bloquea: T11.
