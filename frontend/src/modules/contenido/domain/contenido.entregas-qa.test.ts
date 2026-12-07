import { CONTENIDO_POR_DEFECTO } from './contenido.defecto'
import { contenidoDesdeGuardado } from './contenido.reglas'

/**
 * QA de quitar-despacho-tienda (2026-12-07): franja «Formas de entrega» de la
 * portada y riesgo R1 (contenido ya guardado que aun dice «Despacho»).
 */

describe('Formas de entrega por defecto', () => {
  it('sin contenido guardado son exactamente retiro y cita', () => {
    const c = contenidoDesdeGuardado(CONTENIDO_POR_DEFECTO, {})
    expect(c.tienda.entregas.map((e) => e.titulo)).toEqual(['Retiro en el estudio', 'Entrega en tu cita'])
  })

  it('ningun texto por defecto del sitio menciona despacho', () => {
    expect(JSON.stringify(CONTENIDO_POR_DEFECTO)).not.toMatch(/despach/i)
  })

  it('con contenido_sitio null o roto tambien cae al defecto sin despacho', () => {
    for (const guardado of [null, undefined, 'texto', [], { tienda: { entregas: 'no es lista' } }]) {
      expect(JSON.stringify(contenidoDesdeGuardado(CONTENIDO_POR_DEFECTO, guardado).tienda)).not.toMatch(/despach/i)
    }
  })
})

describe('R1: contenido guardado con despacho', () => {
  // Comportamiento esperado por diseño (design.md, R1): lo guardado manda y se
  // corrige en Admin -> Contenido. Este test fija que el cambio NO lo limpia,
  // para que nadie crea que basta con desplegar el frontend.
  it('una lista guardada con «Despacho en 24–72 h» se sigue mostrando entera', () => {
    const guardado = {
      tienda: {
        entregas: [
          { titulo: 'Despacho en 24–72 h', detalle: 'Gratis sobre $40.000 en Viña del Mar y Valparaíso' },
          { titulo: 'Retiro en el estudio', detalle: 'Listo en 2 horas, sin costo' },
          { titulo: 'Entrega en tu cita', detalle: 'Te lo dejamos listo para tu próxima reserva' },
        ],
      },
      anuncios: ['Despacho gratis sobre $40.000'],
    }
    const c = contenidoDesdeGuardado(CONTENIDO_POR_DEFECTO, guardado)
    expect(c.tienda.entregas).toHaveLength(3)
    expect(c.tienda.entregas[0].titulo).toBe('Despacho en 24–72 h')
    expect(c.anuncios).toContain('Despacho gratis sobre $40.000')
  })
})
