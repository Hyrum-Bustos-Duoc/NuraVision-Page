// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { Producto } from '@/modules/tienda/domain/producto.types'
import type { NuevoPedido, PedidoCreado } from '../domain/pedido.types'
import type { CitaProxima } from './useProximasCitas'
import Checkout from './Checkout'

/**
 * QA de quitar-despacho-tienda (2026-12-07): eleccion de entrega cuando el
 * carrito (p. ej. uno viejo de localStorage) prefiere la cita.
 */

const crear = vi.fn<(nuevo: NuevoPedido) => Promise<PedidoCreado | null>>()
let citas: CitaProxima[] = []
let prefiereCita = true

const KIT: Producto = {
  id: '9',
  slug: 'kit-ritual-manos',
  nombre: 'Kit Ritual Manos',
  categoria: 'kits',
  tamano: '',
  precio: 30000,
  precioAnterior: null,
  imagenUrl: null,
  imagenEncuadre: null,
  insignia: null,
  servicioId: '6',
  descripcion: '',
  modoUso: '',
  ingredientes: '',
  stock: null,
}

const CITA: CitaProxima = {
  id: '900',
  fecha: '2026-12-10',
  hora: '10:00',
  servicioId: '6',
  servicioNombre: 'Manicura Completa',
  etiqueta: 'Jueves 10 dic · 10:00 · Manicura Completa',
  fechaLarga: 'jueves 10 de diciembre',
}

vi.mock('@/shared/infrastructure/supabase/client', () => ({ supabase: {} }))
vi.mock('@/shared/components/ScrollToTop', () => ({ useScrollToTopOnChange: () => {} }))
vi.mock('@/shared/state/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/modules/auth/ui/useAuth', () => ({
  useAuth: () => ({ usuario: { id: 'u1', nombre: 'Ana', email: 'ana@correo.cl', telefono: null } }),
}))
vi.mock('@/modules/carrito/ui/useCarrito', () => ({
  useCarrito: () => ({
    lineas: [{ slug: 'kit-ritual-manos', cantidad: 1 }],
    items: [{ producto: KIT, cantidad: 1, total: 30000 }],
    vaciar: vi.fn(),
    prefiereEntregaEnCita: prefiereCita,
  }),
}))
vi.mock('@/modules/reservas/ui/useIniciarReserva', () => ({ useIniciarReserva: () => () => {} }))
vi.mock('@/modules/tienda/ui/ProductoImagen', () => ({ ProductoImagen: () => null }))
vi.mock('@/modules/tienda/ui/useCatalogo', () => ({ useCatalogo: () => ({ recargar: vi.fn() }) }))
vi.mock('./useProximasCitas', () => ({ useProximasCitas: () => ({ citas, cargando: false }) }))
vi.mock('./useCrearPedido', () => ({ useCrearPedido: () => ({ crear, enviando: false, error: null }) }))
vi.mock('@/modules/pagos/ui/usePagoWebpay', () => ({
  usePagoWebpay: () => ({ pagar: vi.fn(), enviando: false, error: null, yaPagado: false }),
}))

function montar() {
  return render(
    <MemoryRouter>
      <Checkout />
    </MemoryRouter>,
  )
}

describe('Checkout: carrito que prefiere la cita', () => {
  beforeEach(() => {
    crear.mockReset().mockResolvedValue({ id: '1', codigo: 'NV-P-1', subtotal: 30000, descuento: 4500, total: 25500 })
    prefiereCita = true
  })

  it('sin citas vigentes cae a retiro, nunca a un modo inexistente', () => {
    citas = []
    montar()
    expect(screen.getByRole('radio', { name: /Retiro en Estudio Nura/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /Entrega en tu próxima cita/ })).toBeDisabled()
  })

  it('con cita vigente viene elegida la cita y el resumen aplica el combo sin linea de envio', () => {
    citas = [CITA]
    montar()
    expect(screen.getByRole('radio', { name: /Entrega en tu próxima cita/ })).toBeChecked()
    const resumen = screen.getByRole('complementary')
    expect(resumen).toHaveTextContent('Descuento combo')
    expect(resumen).not.toHaveTextContent(/Envío|Despacho/)
    expect(resumen).toHaveTextContent('$25.500')
  })

  it('si la cita desaparece despues de elegirla, vuelve a retiro', () => {
    citas = [CITA]
    const { rerender } = montar()
    expect(screen.getByRole('radio', { name: /Entrega en tu próxima cita/ })).toBeChecked()
    citas = []
    rerender(
      <MemoryRouter>
        <Checkout />
      </MemoryRouter>,
    )
    expect(screen.getByRole('radio', { name: /Retiro en Estudio Nura/ })).toBeChecked()
  })

  it('con cita se puede pagar en el estudio y el pedido sale sin direccion ni comuna', async () => {
    citas = [CITA]
    const usuario = userEvent.setup()
    montar()
    await usuario.click(screen.getByRole('button', { name: 'Continuar al pago' }))
    const estudio = screen.getByRole('radio', { name: /Pagar en el estudio/ })
    expect(estudio).toBeEnabled()
    await usuario.click(estudio)
    await usuario.click(screen.getByRole('button', { name: /^Pagar \$/ }))
    const enviado = crear.mock.calls[0][0]
    expect(enviado).toMatchObject({ entrega: 'cita', metodoPago: 'estudio', reservaId: '900' })
    expect(enviado).not.toHaveProperty('direccion')
    expect(enviado).not.toHaveProperty('comuna')
  })
})
