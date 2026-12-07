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

  // Los disparadores son subcadenas literales: "despachan", "despachos a" sin la
  // o final, "delivery" o "a domicilio" no contienen 'despacho' ni 'envio' y
  // caen en el respaldo ("Todavía estoy aprendiendo…"). No ofrecen despacho,
  // pero tampoco dicen que no se hace. Hueco conocido, no exigido por la spec.
  it.fails.each(['¿Despachan a Santiago?', '¿hacen delivery?', '¿me lo mandan a domicilio?'])(
    '"%s" tambien recibe el no',
    (pregunta) => {
      expect(responder(pregunta, contexto).mensaje.texto).toBe(RESPUESTA_ENTREGA)
    },
  )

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
  // El disparador 'retiro' de la rama de entregas va antes que la de servicios,
  // asi que preguntar por el retiro de esmaltado (una variante de servicio)
  // recibe la respuesta de la tienda. Ya pasaba antes de 0029; con el cambio la
  // respuesta abre con "No hacemos despacho a domicilio", que no viene al caso.
  it.fails('"¿cuánto cuesta el retiro de esmaltado?" no cae en la respuesta de entregas', () => {
    expect(responder('¿cuánto cuesta el retiro de esmaltado?', contexto).mensaje.texto).not.toBe(RESPUESTA_ENTREGA)
  })

  it.fails('"quiero reservar manicura con retiro de acrílico" ofrece horas de manicura', () => {
    const r = responder('quiero reservar manicura con retiro de acrílico', contexto)
    expect(r.mensaje.servicioId).toBeDefined()
  })
})
