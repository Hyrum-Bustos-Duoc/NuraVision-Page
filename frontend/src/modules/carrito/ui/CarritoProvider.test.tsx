// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { Producto } from '@/modules/tienda/domain/producto.types'
import { CatalogoContext, type CatalogoValue } from '@/modules/tienda/ui/catalogo.context'
import { CarritoProvider } from './CarritoProvider'
import { CartDrawer } from './CartDrawer'
import { useCarrito } from './useCarrito'

/**
 * QA de quitar-despacho-tienda (2026-12-07): un carrito guardado antes del
 * cambio, con campos que ya no existen, sigue cargando y el drawer no habla de
 * despacho.
 */

vi.mock('@/modules/tienda/ui/ProductoImagen', () => ({ ProductoImagen: () => null }))

const ACEITE: Producto = {
  id: '1',
  slug: 'aceite',
  nombre: 'Aceite de cutícula',
  categoria: 'unas_manos',
  tamano: '15 ml',
  precio: 9900,
  precioAnterior: null,
  imagenUrl: null,
  imagenEncuadre: null,
  insignia: null,
  servicioId: null,
  descripcion: '',
  modoUso: '',
  ingredientes: '',
  stock: null,
}

const catalogo: CatalogoValue = {
  productos: [ACEITE],
  cargando: false,
  error: null,
  porSlug: (slug) => (slug === 'aceite' ? ACEITE : undefined),
  recargar: () => {},
}

function Sonda() {
  const c = useCarrito()
  return (
    <>
      <p data-testid="sonda">{`${c.unidades}|${c.subtotal}|${c.prefiereEntregaEnCita}`}</p>
      <button type="button" onClick={c.abrir}>
        abrir
      </button>
    </>
  )
}

function montar() {
  render(
    <MemoryRouter>
      <CatalogoContext.Provider value={catalogo}>
        <CarritoProvider>
          <Sonda />
          <CartDrawer />
        </CarritoProvider>
      </CatalogoContext.Provider>
    </MemoryRouter>,
  )
}

describe('CarritoProvider con un carrito viejo en localStorage', () => {
  beforeEach(() => window.localStorage.clear())

  it('conserva lineas y entregaEnCita, e ignora los campos de despacho', () => {
    window.localStorage.setItem(
      'nv-carrito',
      JSON.stringify({
        lineas: [{ slug: 'aceite', cantidad: 2 }],
        entregaEnCita: true,
        entrega: 'despacho',
        direccion: 'Calle 1',
        comuna: 'Viña del Mar',
      }),
    )
    montar()
    expect(screen.getByTestId('sonda')).toHaveTextContent('2|19800|true')
    // Al volver a guardar solo quedan los campos actuales.
    expect(Object.keys(JSON.parse(window.localStorage.getItem('nv-carrito') ?? '{}')).sort()).toEqual([
      'entregaEnCita',
      'lineas',
    ])
  })

  it('entregaEnCita no booleano se lee como false', () => {
    window.localStorage.setItem('nv-carrito', JSON.stringify({ lineas: [{ slug: 'aceite', cantidad: 1 }], entregaEnCita: 'si' }))
    montar()
    expect(screen.getByTestId('sonda')).toHaveTextContent('1|9900|false')
  })

  it('el drawer abierto no tiene barra ni texto de despacho', () => {
    window.localStorage.setItem('nv-carrito', JSON.stringify({ lineas: [{ slug: 'aceite', cantidad: 1 }], entregaEnCita: false }))
    montar()
    act(() => screen.getByRole('button', { name: 'abrir' }).click())
    const drawer = screen.getByRole('dialog')
    expect(drawer).toHaveTextContent('Aceite de cutícula')
    expect(drawer).not.toHaveTextContent(/despach/i)
  })
})
