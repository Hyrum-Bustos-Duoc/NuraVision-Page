// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { Carrusel } from './Carrusel'

const FOTOS = ['https://x/a.jpg', 'https://x/b.jpg', 'https://x/c.jpg']
const ENCUADRE = { x: 100, y: 50, zoom: 1.35 }

/** La foto visible: la unica con alt no vacio. */
const principal = () => screen.getByRole('img', { name: /foto 1 de 3/ })
/** El fondo desenfocado de `completas`: alt vacio y clase blur. */
const fondos = (contenedor: HTMLElement) => [...contenedor.querySelectorAll('img.blur-2xl')] as HTMLImageElement[]

function simularMovimientoReducido(reducido: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reducido && q.includes('reduce'), media: q }))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Carrusel: encuadre', () => {
  it('sin encuadre no pone object-position, origen ni scale (comportamiento previo)', () => {
    simularMovimientoReducido(false)
    render(<Carrusel fotos={FOTOS} alt="Tienda" etiqueta="Fotos" />)
    const img = principal()
    expect(img.style.objectPosition).toBe('')
    expect(img.style.transformOrigin).toBe('')
    expect(img.style.getPropertyValue('scale')).toBe('')
    expect(img.style.transform).toBe('scale(1.08)')
    expect(img).toHaveClass('object-cover')
  })

  it('con encuadre aplica punto focal y zoom a la foto principal sin tocar el zoom lento', () => {
    simularMovimientoReducido(false)
    render(<Carrusel fotos={FOTOS} alt="Tienda" etiqueta="Fotos" encuadre={ENCUADRE} />)
    const img = principal()
    expect(img.style.objectPosition).toBe('100% 50%')
    expect(img.style.transformOrigin).toBe('100% 50%')
    expect(img.style.getPropertyValue('scale')).toBe('1.35')
    expect(img.style.transform).toBe('scale(1.08)')
  })

  it('con completas el fondo desenfocado no recibe el encuadre', () => {
    simularMovimientoReducido(false)
    const { container } = render(<Carrusel fotos={FOTOS} alt="Tienda" etiqueta="Fotos" completas encuadre={ENCUADRE} />)
    const lista = fondos(container)
    expect(lista.length).toBeGreaterThan(0)
    for (const fondo of lista) {
      expect(fondo.style.objectPosition).toBe('')
      expect(fondo.style.getPropertyValue('scale')).toBe('')
      expect(fondo.style.transform).toBe('scale(1.2)')
    }
    expect(principal()).toHaveClass('object-contain')
    expect(principal().style.getPropertyValue('scale')).toBe('1.35')
  })

  it('con movimiento reducido no hay zoom lento pero el encuadre sigue', () => {
    simularMovimientoReducido(true)
    render(<Carrusel fotos={FOTOS} alt="Tienda" etiqueta="Fotos" encuadre={ENCUADRE} />)
    const img = principal()
    expect(img.style.transform).toBe('scale(1)')
    expect(img.style.transition).not.toContain('transform')
    expect(img.style.getPropertyValue('scale')).toBe('1.35')
    expect(img.style.objectPosition).toBe('100% 50%')
  })

  it('las fotos montadas que no estan visibles tambien llevan el encuadre (no salta al entrar)', () => {
    simularMovimientoReducido(false)
    const { container } = render(<Carrusel fotos={FOTOS} alt="Tienda" etiqueta="Fotos" encuadre={ENCUADRE} />)
    const ocultas = [...container.querySelectorAll('img[alt=""]')] as HTMLImageElement[]
    expect(ocultas.length).toBeGreaterThan(0)
    for (const img of ocultas) {
      expect(img.style.getPropertyValue('scale')).toBe('1.35')
      expect(img.style.transform).toBe('scale(1)')
    }
  })
})
