import type { CSSProperties } from 'react'
import type { Encuadre } from '@/shared/types'

/** Lo que significa `null`: la foto entera, centrada (design.md §1). */
const CENTRADO: Encuadre = { x: 50, y: 50, zoom: 1 }

function enRango(valor: unknown, min: number, max: number): valor is number {
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= min && valor <= max
}

const acotar = (valor: number, min: number, max: number) => Math.min(max, Math.max(min, valor))

/** Redondeo de design.md: x, y a 1 decimal; zoom a 2. */
function redondear({ x, y, zoom }: Encuadre): Encuadre {
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, zoom: Math.round(zoom * 100) / 100 }
}

/**
 * Cualquier valor -> encuadre valido, o `null`.
 *
 * La unica lectura defensiva del encuadre: la usan los mappers al leer y al
 * escribir. En las tablas el `check` de 0024 ya garantiza la forma, pero
 * `contenido_sitio` no la valida, y un borrador del panel podria traer un NaN.
 * Cualquier cosa que no sea `{x, y, zoom}` numericos y en rango es `null`
 * (centrado), nunca un error: una foto mal encuadrada no debe romper la pagina.
 *
 * Se valida antes de redondear, y como los limites son enteros el redondeo no
 * saca del rango. Devuelve solo las tres claves: el `check` rechaza claves de mas.
 */
export function aEncuadre(valor: unknown): Encuadre | null {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return null
  const { x, y, zoom } = valor as Record<string, unknown>
  if (!enRango(x, 0, 100) || !enRango(y, 0, 100) || !enRango(zoom, 1, 3)) return null
  return redondear({ x, y, zoom })
}

/**
 * Estilo de una foto `object-fit: cover` con su encuadre. Es el mismo en el
 * editor y en el sitio: si difirieran, lo que se ve al editar no seria lo que
 * se publica.
 *
 * El zoom va en la propiedad `scale` y no en `transform` a proposito: el hover
 * de `.zoom-media` (index.css) usa `transform: scale(1.04)`, y las dos se
 * componen multiplicando (zoom x 1.04) con el mismo origen. Con `transform` en
 * linea, el hover o pisaria el zoom guardado o quedaria anulado.
 *
 * El zoom viaja como texto: un numero lo podria sufijar React con `px`.
 *
 * `null` no pone estilo: queda lo que diga la clase, que por defecto es
 * centrado (el valor inicial de `object-position` es `50% 50%`).
 */
export function estiloEncuadre(encuadre: Encuadre | null | undefined): CSSProperties | undefined {
  if (!encuadre) return undefined
  const punto = `${encuadre.x}% ${encuadre.y}%`
  return { objectPosition: punto, transformOrigin: punto, scale: String(encuadre.zoom) }
}

/**
 * Arrastre en el editor: mover el puntero `dx` px a la derecha muestra mas de
 * la izquierda de la foto (como arrastrar la foto misma), asi que el punto
 * focal se mueve al reves. Un ancho de caja completo recorre el rango 0..100.
 * Una caja sin medidas (aun sin pintar) no mueve nada.
 */
export function moverEncuadre(
  base: Encuadre | null,
  dx: number,
  dy: number,
  ancho: number,
  alto: number,
): Encuadre {
  const actual = base ?? CENTRADO
  if (ancho <= 0 || alto <= 0) return actual
  return redondear({
    x: acotar(actual.x - (dx / ancho) * 100, 0, 100),
    y: acotar(actual.y - (dy / alto) * 100, 0, 100),
    zoom: actual.zoom,
  })
}

/** Toque en el editor: el punto tocado (0..100 de la caja) pasa a ser el punto focal. */
export function puntoFocal(base: Encuadre | null, x: number, y: number): Encuadre {
  const actual = base ?? CENTRADO
  return redondear({
    x: Number.isFinite(x) ? acotar(x, 0, 100) : actual.x,
    y: Number.isFinite(y) ? acotar(y, 0, 100) : actual.y,
    zoom: actual.zoom,
  })
}

/** Cambia el zoom conservando el punto focal; acotado a 1..3. */
export function conZoom(base: Encuadre | null, zoom: number): Encuadre {
  const actual = base ?? CENTRADO
  return redondear({ ...actual, zoom: Number.isFinite(zoom) ? acotar(zoom, 1, 3) : actual.zoom })
}

function mismoEncuadre(a: Encuadre | null, b: Encuadre | null): boolean {
  if (a === null || b === null) return a === b
  return a.x === b.x && a.y === b.y && a.zoom === b.zoom
}

/**
 * Para guardar: el encuadre solo viaja si cambio respecto de lo guardado;
 * `undefined` le dice al mapper "no toques la columna".
 *
 * Por que no mandarlo siempre: mientras 0024 no este aplicada en una base, un
 * `update` que nombre `imagen_encuadre` falla entero, y guardar el precio de un
 * servicio no debe romperse por una columna que nadie toco. Ademas evita
 * reescribir un valor igual. `undefined` en cualquier lado se lee como `null`.
 */
export function encuadreSiCambio(
  nuevo: Encuadre | null | undefined,
  guardado: Encuadre | null | undefined,
): Encuadre | null | undefined {
  return mismoEncuadre(nuevo ?? null, guardado ?? null) ? undefined : (nuevo ?? null)
}
