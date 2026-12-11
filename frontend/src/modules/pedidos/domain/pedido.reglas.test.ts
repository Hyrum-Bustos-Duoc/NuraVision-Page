import { calcularTotales, descuentoCombo, erroresDeEntrega } from './pedido.reglas'

const kit = { categoria: 'kits', servicioId: '6', precio: 29900, cantidad: 1 }
const aceite = { categoria: 'unas_manos', servicioId: '6', precio: 9900, cantidad: 1 }

// Los mismos casos que se probaron contra crear_pedido() en Postgres: si estos
// numeros cambian, la funcion tambien debe cambiar.
describe('calcularTotales (espejo de crear_pedido)', () => {
  // 0029: no hay despacho ni costo de envio. El total es subtotal - descuento.
  it('retiro cobra solo el subtotal', () => {
    expect(calcularTotales([{ ...aceite, cantidad: 2 }], 'retiro', null)).toEqual({
      subtotal: 19800,
      descuento: 0,
      total: 19800,
    })
  })

  it('entrega en cita del servicio del kit aplica el 15 % solo al kit', () => {
    expect(calcularTotales([kit, aceite], 'cita', '6')).toEqual({
      subtotal: 39800,
      descuento: 4485,
      total: 35315,
    })
  })
})

describe('descuentoCombo', () => {
  it('no aplica fuera de la cita ni con otro servicio', () => {
    expect(descuentoCombo([kit], 'retiro', '6')).toBe(0)
    expect(descuentoCombo([kit], 'cita', '5')).toBe(0)
    expect(descuentoCombo([kit], 'cita', null)).toBe(0)
  })
})

describe('erroresDeEntrega', () => {
  const base = { nombre: 'Ana', email: 'ana@correo.cl', entrega: 'retiro' as const }

  it('retiro con contacto completo no tiene errores', () => {
    expect(erroresDeEntrega(base)).toEqual({})
  })

  it('exige nombre y un correo valido', () => {
    expect(erroresDeEntrega({ ...base, nombre: ' ', email: 'ana' })).toMatchObject({
      nombre: expect.any(String),
      email: expect.any(String),
    })
  })

  it('la cita exige elegir una reserva', () => {
    expect(erroresDeEntrega({ ...base, entrega: 'cita' }).reserva).toBeDefined()
    expect(erroresDeEntrega({ ...base, entrega: 'cita', reservaId: '3' })).toEqual({})
  })
})
