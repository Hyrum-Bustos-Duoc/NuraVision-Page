// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { EstadoPedido, Pedido } from '../domain/pedido.types'
import AdminPedidos from './AdminPedidos'

/**
 * QA de quitar-despacho-tienda (2026-12-07): el panel sigue leyendo los pedidos
 * con despacho anteriores a 0029 (D3) y no muestra envio en los nuevos.
 */

const cambiarEstado = vi.fn<(id: string, estado: EstadoPedido) => Promise<void>>()

const base: Omit<Pedido, 'id' | 'codigo' | 'entrega' | 'direccion' | 'comuna' | 'estado' | 'costoEnvio' | 'total'> = {
  creadoEn: '2026-11-20T15:00:00Z',
  clienteNombre: 'Clienta',
  clienteEmail: 'c@correo.cl',
  clienteTelefono: null,
  reservaId: null,
  metodoPago: 'webpay',
  subtotal: 9900,
  descuento: 0,
  items: [{ nombre: 'Aceite de cutícula', precioUnitario: 9900, cantidad: 1, descuento: 0 }],
}

const HISTORICO: Pedido = {
  ...base,
  id: '1',
  codigo: 'NV-P-HIST01',
  entrega: 'despacho',
  direccion: 'Calle 1 #23',
  comuna: 'Viña del Mar',
  estado: 'despachado',
  costoEnvio: 3990,
  total: 13890,
}

const HISTORICO_GRATIS: Pedido = {
  ...base,
  id: '2',
  codigo: 'NV-P-HIST02',
  entrega: 'despacho',
  direccion: 'Av. Libertad 900',
  comuna: 'Valparaíso',
  estado: 'listo',
  subtotal: 45000,
  costoEnvio: 0,
  total: 45000,
}

const NUEVO: Pedido = {
  ...base,
  id: '3',
  codigo: 'NV-P-NUEVO1',
  entrega: 'retiro',
  direccion: null,
  comuna: null,
  estado: 'pagado',
  costoEnvio: 0,
  total: 9900,
}

vi.mock('@/shared/infrastructure/supabase/client', () => ({ supabase: {} }))
vi.mock('@/modules/auth/ui/useAuth', () => ({
  useAuth: () => ({ usuario: { id: 's1', esStaff: true }, cargando: false }),
}))
vi.mock('./usePedidosGestion', () => ({
  usePedidosGestion: () => ({
    pedidos: [HISTORICO, HISTORICO_GRATIS, NUEVO],
    cargando: false,
    error: null,
    errorEstado: null,
    actualizando: null,
    recargar: vi.fn(),
    cambiarEstado,
  }),
}))

function tarjeta(codigo: string) {
  return screen.getByText(codigo).closest('li') as HTMLElement
}

describe('AdminPedidos: pedidos historicos con despacho', () => {
  beforeEach(() => {
    cambiarEstado.mockReset().mockResolvedValue()
    render(
      <MemoryRouter>
        <AdminPedidos />
      </MemoryRouter>,
    )
  })

  it('muestra modo, direccion, comuna y el envio cobrado', () => {
    const t = tarjeta('NV-P-HIST01')
    expect(within(t).getByText('Despacho')).toBeInTheDocument()
    expect(t).toHaveTextContent('Calle 1 #23, Viña del Mar')
    expect(t).toHaveTextContent('Envío $3.990')
  })

  it('un despacho historico que salio gratis muestra la direccion y ningun texto de envio', () => {
    const t = tarjeta('NV-P-HIST02')
    expect(t).toHaveTextContent('Av. Libertad 900, Valparaíso')
    expect(t).not.toHaveTextContent(/Envío/)
  })

  it('un pedido nuevo con retiro no menciona envio ni despacho', () => {
    const t = tarjeta('NV-P-NUEVO1')
    expect(t).not.toHaveTextContent(/Envío|Despacho/)
  })

  it('el estado despachado se lee y se puede pasar a entregado', async () => {
    const select = screen.getByRole('combobox', { name: 'Estado del pedido NV-P-HIST01' })
    expect(select).toHaveValue('despachado')
    expect(within(select).getByRole('option', { name: 'Despachado' })).toBeInTheDocument()
    await userEvent.setup().selectOptions(select, 'entregado')
    expect(cambiarEstado).toHaveBeenCalledWith('1', 'entregado')
  })

  it('el filtro por estado conserva despachado', async () => {
    const filtro = screen.getByRole('combobox', { name: 'Filtrar por estado' })
    await userEvent.setup().selectOptions(filtro, 'despachado')
    expect(screen.getByText('NV-P-HIST01')).toBeInTheDocument()
    expect(screen.queryByText('NV-P-NUEVO1')).not.toBeInTheDocument()
  })
})
