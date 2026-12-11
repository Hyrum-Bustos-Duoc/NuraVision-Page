import { toArgumentosCrearPedido } from './pedido.mapper'

describe('toArgumentosCrearPedido', () => {
  it('no manda reserva con retiro', () => {
    const args = toArgumentosCrearPedido({
      items: [{ slug: 'kit', cantidad: 2 }],
      nombre: ' Ana ',
      email: 'ana@correo.cl ',
      entrega: 'retiro',
      reservaId: '4',
      metodoPago: 'estudio',
    })
    expect(args).toMatchObject({
      p_items: [{ slug: 'kit', cantidad: 2 }],
      p_nombre: 'Ana',
      p_email: 'ana@correo.cl',
      p_reserva_id: null,
      p_telefono: null,
    })
  })

  it('convierte el id de la reserva a numero para la cita', () => {
    const args = toArgumentosCrearPedido({
      items: [{ slug: 'kit', cantidad: 1 }],
      nombre: 'Ana',
      email: 'ana@correo.cl',
      entrega: 'cita',
      reservaId: '42',
      metodoPago: 'estudio',
    })
    expect(args.p_reserva_id).toBe(42)
  })

  // 0029 ignora p_direccion y p_comuna: mandarlos haria creer que sirven.
  it('no manda direccion ni comuna', () => {
    const args = toArgumentosCrearPedido({
      items: [{ slug: 'kit', cantidad: 1 }],
      nombre: 'Ana',
      email: 'ana@correo.cl',
      entrega: 'retiro',
      metodoPago: 'webpay',
    })
    expect(args).not.toHaveProperty('p_direccion')
    expect(args).not.toHaveProperty('p_comuna')
  })
})
