import { PREGUNTAS_AYUDA, PROMPTS_DESTACADOS, responder, respuestaUpsell } from './nuria.motor'
import type { ContextoNuria } from './nuria.types'

/**
 * QA de quitar-despacho-tienda (2026-12-07): Nuria no ofrece despacho en
 * ninguna respuesta, y quien pregunta por despacho o envio recibe el "no".
 */

const RESPUESTA_ENTREGA =
  'No hacemos despacho a domicilio. Puedes retirar gratis en el estudio (listo en 2 horas) o te lo entregamos en tu próxima cita.'

const contexto: ContextoNuria = {
  productos: [
    { slug: 'aceite-de-cuticula-nura', nombre: 'Aceite de cutícula Nura', servicioId: '6' },
    { slug: 'kit-ritual-manos', nombre: 'Kit Ritual Manos en casa', servicioId: '6' },
    { slug: 'champu-reconstructor', nombre: 'Champú reconstructor', servicioId: '5' },
    { slug: 'gel-limpiador-suave', nombre: 'Gel limpiador suave', servicioId: null },
    { slug: 'gift-card-estudio-nura', nombre: 'Gift card Estudio Nura', servicioId: null },
  ],
  servicios: [
    { id: '5', nombre: 'Tratamiento Capilar', duracionMinutos: 60, precioTexto: '$30.000' },
    { id: '6', nombre: 'Manicura Completa', duracionMinutos: 120, precioTexto: '$10.000' },
  ],
  carrito: { unidades: 2, totalTexto: '$19.800' },
  ultimaRecomendacion: ['aceite-de-cuticula-nura'],
}

describe('Nuria sin despacho: preguntas de entrega', () => {
  it.each([
    '¿hacen despacho a Viña?',
    '¿Hacen ENVÍO A DOMICILIO?',
    'cuanto cuesta el envio a valparaiso',
    '¿hacen envíos?',
    '¿cuándo llega mi pedido?',
    PREGUNTAS_AYUDA.entrega,
  ])('"%s" recibe el no y las dos opciones reales', (pregunta) => {
    expect(responder(pregunta, contexto).mensaje.texto).toBe(RESPUESTA_ENTREGA)
  })

  it.each([
    '¿Despachan a Santiago?',
    '¿hacen delivery?',
    '¿me lo mandan a domicilio?',
    '¿me lo envían a Viña?',
    '¿puedo pasar a hacer el retiro de mi pedido?',
    '¿puedo hacer el retiro del pedido en mi cita de manicura?',
  ])('"%s" tambien recibe el no', (pregunta) => {
    expect(responder(pregunta, contexto).mensaje.texto).toBe(RESPUESTA_ENTREGA)
  })

  it.each([
    '¿me envían la confirmación al correo?',
    '¿me mandan el comprobante a mi mail?',
    '¿hacen manicura a domicilio?',
  ])('"%s" no se lee como pregunta de entrega', (pregunta) => {
    expect(responder(pregunta, contexto).mensaje.texto).not.toBe(RESPUESTA_ENTREGA)
  })

  it('la respuesta no menciona costos, comunas ni plazos de despacho', () => {
    const texto = responder('¿hacen despacho a Viña?', contexto).mensaje.texto
    expect(texto).not.toMatch(/\$|vi[ñn]a|valpara|24|72|h[aá]biles/i)
  })
})

describe('Nuria sin despacho: nada lo ofrece', () => {
  // Recorre una muestra de cada rama del motor: politicas, carrito, recomendacion,
  // reserva, saludo y respaldo.
  const entradas = [
    ...PROMPTS_DESTACADOS,
    ...Object.values(PREGUNTAS_AYUDA),
    'agregar todo',
    'ver mi carrito',
    'Mis uñas se quiebran',
    'Busco un regalo',
    'tengo caspa',
    'rutina para piel sensible',
    'quiero reservar una manicura',
    'hola',
    'xyz sin sentido',
  ]

  it.each(entradas)('"%s": ni texto ni chips ofrecen despacho', (entrada) => {
    const { mensaje } = responder(entrada, contexto)
    const chips = (mensaje.chips ?? []).join(' ')
    expect(chips).not.toMatch(/despach/i)
    // Solo la respuesta de entrega puede nombrar el despacho, y es para negarlo.
    if (mensaje.texto !== RESPUESTA_ENTREGA) expect(mensaje.texto).not.toMatch(/despach/i)
  })

  it('el upsell de cita no menciona despacho', () => {
    expect(respuestaUpsell({ slug: 'kit-ritual-manos', nombre: 'Kit Ritual Manos' }).mensaje.texto).not.toMatch(/despach/i)
  })
})

describe('Nuria: "retiro" como servicio de uñas', () => {
  // "Retiro de esmaltado/acrilico" es quitarlo en el estudio, no retirar un
  // pedido: va a la manicure, no a la respuesta de entregas.
  it.each([
    '¿cuánto cuesta el retiro de esmaltado?',
    'quiero reservar manicura con retiro de acrílico',
    'retiro de uñas de gel',
    '¿hacen retiro del semipermanente?',
  ])('"%s" ofrece horas de manicura', (pregunta) => {
    const r = responder(pregunta, contexto)
    expect(r.mensaje.texto).not.toBe(RESPUESTA_ENTREGA)
    expect(r.mensaje.servicioId).toBe('6')
  })

  it('si el catalogo tiene un servicio de retiro propio, lo usa', () => {
    const conRetiro: ContextoNuria = {
      ...contexto,
      servicios: [...contexto.servicios, { id: '9', nombre: 'Retiro de esmaltado', duracionMinutos: 30, precioTexto: '$5.000' }],
    }
    expect(responder('¿cuánto cuesta el retiro de esmaltado?', conRetiro).mensaje.servicioId).toBe('9')
  })

  it('"retiro del gel limpiador" es retirar un producto, no un servicio', () => {
    expect(responder('¿cuándo puedo hacer el retiro del gel limpiador?', contexto).mensaje.texto).toBe(RESPUESTA_ENTREGA)
  })
})
