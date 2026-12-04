import { aEncuadre, conZoom, encuadreSiCambio, estiloEncuadre, moverEncuadre } from './encuadre'

describe('aEncuadre', () => {
  it('acepta los limites y valores decimales', () => {
    expect(aEncuadre({ x: 0, y: 100, zoom: 3 })).toEqual({ x: 0, y: 100, zoom: 3 })
    expect(aEncuadre({ x: 40, y: 25.5, zoom: 1.5 })).toEqual({ x: 40, y: 25.5, zoom: 1.5 })
  })

  it('redondea x, y a 1 decimal y zoom a 2', () => {
    expect(aEncuadre({ x: 33.333, y: 66.66, zoom: 1.256 })).toEqual({ x: 33.3, y: 66.7, zoom: 1.26 })
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['el texto "null"', 'null'],
    ['un array', [50, 50, 1]],
    ['x fuera de rango', { x: 120, y: 50, zoom: 1 }],
    ['zoom bajo 1', { x: 50, y: 50, zoom: 0.5 }],
    ['falta zoom', { x: 50, y: 50 }],
    ['numero como texto', { x: '50', y: 50, zoom: 1 }],
    ['NaN', { x: Number.NaN, y: 50, zoom: 1 }],
    ['infinito', { x: 50, y: 50, zoom: Number.POSITIVE_INFINITY }],
  ])('devuelve null con %s', (_caso, valor) => {
    expect(aEncuadre(valor)).toBeNull()
  })

  it('descarta claves de mas (el check de 0024 las rechaza)', () => {
    expect(aEncuadre({ x: 50, y: 50, zoom: 1, r: 90 })).toEqual({ x: 50, y: 50, zoom: 1 })
  })
})

describe('estiloEncuadre', () => {
  it('null o undefined no ponen estilo (centrado por defecto)', () => {
    expect(estiloEncuadre(null)).toBeUndefined()
    expect(estiloEncuadre(undefined)).toBeUndefined()
  })

  it('pone el punto focal como posicion y origen, y el zoom en `scale` (no en transform)', () => {
    const estilo = estiloEncuadre({ x: 20, y: 75.5, zoom: 1.8 })
    expect(estilo).toEqual({ objectPosition: '20% 75.5%', transformOrigin: '20% 75.5%', scale: '1.8' })
    // Si fuera `transform`, el hover de .zoom-media lo pisaria en vez de multiplicarlo.
    expect(estilo).not.toHaveProperty('transform')
  })
})

describe('moverEncuadre', () => {
  it('arrastrar a la derecha y abajo mueve el punto focal a la izquierda y arriba', () => {
    expect(moverEncuadre(null, 50, 20, 200, 100)).toEqual({ x: 25, y: 30, zoom: 1 })
  })

  it('conserva el zoom y acota a 0..100', () => {
    expect(moverEncuadre({ x: 10, y: 90, zoom: 2 }, 500, -500, 200, 100)).toEqual({ x: 0, y: 100, zoom: 2 })
  })

  it('redondea a 1 decimal', () => {
    expect(moverEncuadre(null, 1, 0, 300, 100).x).toBe(49.7)
  })

  it('una caja sin medidas no mueve nada', () => {
    expect(moverEncuadre({ x: 30, y: 30, zoom: 1 }, 40, 40, 0, 0)).toEqual({ x: 30, y: 30, zoom: 1 })
  })
})

describe('conZoom', () => {
  it('desde null parte del centro', () => {
    expect(conZoom(null, 2)).toEqual({ x: 50, y: 50, zoom: 2 })
  })

  it('conserva el punto focal, acota a 1..3 y redondea a 2 decimales', () => {
    expect(conZoom({ x: 10, y: 20, zoom: 1 }, 5)).toEqual({ x: 10, y: 20, zoom: 3 })
    expect(conZoom({ x: 10, y: 20, zoom: 2 }, 0.2)).toEqual({ x: 10, y: 20, zoom: 1 })
    expect(conZoom(null, 1.234)).toEqual({ x: 50, y: 50, zoom: 1.23 })
  })

  it('un valor no numerico deja el zoom como estaba', () => {
    expect(conZoom({ x: 10, y: 20, zoom: 2 }, Number.NaN)).toEqual({ x: 10, y: 20, zoom: 2 })
  })
})

describe('encuadreSiCambio', () => {
  const e = { x: 10, y: 20, zoom: 1.5 }

  it('igual a lo guardado -> undefined (no se toca la columna)', () => {
    expect(encuadreSiCambio(null, null)).toBeUndefined()
    expect(encuadreSiCambio(undefined, null)).toBeUndefined()
    expect(encuadreSiCambio({ ...e }, e)).toBeUndefined()
  })

  it('distinto -> el nuevo valor, y "Centrar" sobre uno guardado viaja como null', () => {
    expect(encuadreSiCambio(e, null)).toEqual(e)
    expect(encuadreSiCambio({ ...e, zoom: 2 }, e)).toEqual({ ...e, zoom: 2 })
    expect(encuadreSiCambio(null, e)).toBeNull()
  })
})
