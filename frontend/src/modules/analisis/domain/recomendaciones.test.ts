import { describe, expect, it } from 'vitest'
import { AVISO_RECOMENDACIONES, LINEA_GENERAL, resolverRecomendaciones } from './recomendaciones'

const sha = (n: number) => n.toString(16).padStart(64, '0')
const foto = (n: number) => ({ sha256: sha(n), url: `https://x.supabase.co/storage/v1/object/sign/referencias-diseno/insta/${sha(n)}.jpg?token=t` })

function recomendacion(nombre: string, fotos: unknown = []) {
  return { categoria: 'francesa', frecuencia: 0.4, afinidad: 1.2, imagenes: 12, nombre, descripcion: `Descripcion de ${nombre}`, fotos }
}

function ok(extra: Record<string, unknown> = {}) {
  return {
    estado: 'ok',
    base: 'forma',
    motivo_general: null,
    forma: 'cuadrada',
    recomendaciones: [recomendacion('Francesa'), recomendacion('Glitter')],
    aviso: 'Aviso del servicio.',
    version_reglas: '2026-12-01+3fa9c01b2d4e',
    ...extra,
  }
}

function resueltaOk(cuerpo: unknown) {
  const r = resolverRecomendaciones(cuerpo)
  if (r.estado !== 'ok') throw new Error(`se esperaba ok y llego ${r.estado}`)
  return r
}

describe('resolverRecomendaciones', () => {
  // Escenario «Con forma».
  it('ok con base forma: aviso, linea por forma y recomendaciones en orden', () => {
    const r = resueltaOk(ok())
    expect(r.aviso).toBe('Aviso del servicio.')
    expect(r.linea).toBe('Diseños frecuentes para uñas cuadradas')
    expect(r.recomendaciones.map((x) => x.nombre)).toEqual(['Francesa', 'Glitter'])
  })

  it('la UI no recibe frecuencia, afinidad ni imagenes', () => {
    const [primera] = resueltaOk(ok()).recomendaciones
    expect(Object.keys(primera).sort()).toEqual(['descripcion', 'fotos', 'nombre'])
  })

  it.each([
    ['almendra', 'Diseños frecuentes para uñas almendra'],
    ['cuadrada', 'Diseños frecuentes para uñas cuadradas'],
    ['ovalada', 'Diseños frecuentes para uñas ovaladas'],
    ['redonda', 'Diseños frecuentes para uñas redondas'],
    ['stiletto', 'Diseños frecuentes para uñas stiletto'],
  ])('linea de base forma %s', (forma, linea) => {
    expect(resueltaOk(ok({ forma })).linea).toBe(linea)
  })

  it('general por sin_forma', () => {
    const r = resueltaOk(ok({ base: 'general', motivo_general: 'sin_forma', forma: null }))
    expect(r.linea).toBe(
      'No pudimos reconocer con seguridad la forma de tus uñas. Estos son los diseños más frecuentes en general.',
    )
  })

  it('general por pocos_datos_forma con forma valida', () => {
    const r = resueltaOk(ok({ base: 'general', motivo_general: 'pocos_datos_forma', forma: 'redonda' }))
    expect(r.linea).toBe('Aún tenemos pocos ejemplos de uñas redondas. Estos son los diseños más frecuentes en general.')
  })

  // Escenario «Línea de base con forma inválida» y regla 5 de design.md.
  it.each([
    ['base forma con bailarina', { base: 'forma', forma: 'bailarina' }],
    ['base forma sin forma', { base: 'forma', forma: null }],
    ['pocos_datos_forma con forma null', { base: 'general', motivo_general: 'pocos_datos_forma', forma: null }],
    ['pocos_datos_forma con forma invalida', { base: 'general', motivo_general: 'pocos_datos_forma', forma: 'CUADRADA' }],
    ['motivo_general desconocido', { base: 'general', motivo_general: 'otro_motivo', forma: 'ovalada' }],
    ['base desconocida', { base: 'otra', forma: 'ovalada' }],
  ])('%s: linea generica y recomendaciones visibles', (_, extra) => {
    const r = resueltaOk(ok(extra))
    expect(r.linea).toBe(LINEA_GENERAL)
    expect(r.linea).toBe('Estos son los diseños más frecuentes en general.')
    expect(r.recomendaciones).toHaveLength(2)
  })

  // Escenario «Más de 3 recomendaciones».
  it('mas de 3: las 3 primeras en el orden recibido', () => {
    const r = resueltaOk(ok({ recomendaciones: ['A', 'B', 'C', 'D', 'E'].map((n) => recomendacion(n)) }))
    expect(r.recomendaciones.map((x) => x.nombre)).toEqual(['A', 'B', 'C'])
  })

  // Escenario «Cuerpo no JSON»: el cliente pasa undefined si el cuerpo no se pudo leer.
  it.each([
    ['cuerpo ilegible', undefined],
    ['null', null],
    ['lista', []],
    ['numero', 3],
    ['texto', '<html></html>'],
  ])('200 con %s es sin_datos', (_, cuerpo) => {
    expect(resolverRecomendaciones(cuerpo)).toEqual({ estado: 'sin_datos' })
  })

  it('sin_datos del servicio es sin_datos', () => {
    const cuerpo = { estado: 'sin_datos', base: null, motivo_general: null, forma: null, recomendaciones: [], aviso: 'x', version_reglas: null }
    expect(resolverRecomendaciones(cuerpo)).toEqual({ estado: 'sin_datos' })
  })

  // Escenario «Respuesta con forma rota» y regla 3.
  it.each([
    ['estado desconocido', ok({ estado: 'quizas' })],
    ['ok sin recomendaciones', ok({ recomendaciones: [] })],
    ['ok con recomendaciones que no son lista', ok({ recomendaciones: { a: 1 } })],
    ['ok sin el campo recomendaciones', ok({ recomendaciones: undefined })],
    ['nombre solo espacios', ok({ recomendaciones: [recomendacion('Francesa'), recomendacion('  ')] })],
    ['descripcion vacia', ok({ recomendaciones: [{ ...recomendacion('Francesa'), descripcion: '' }] })],
    ['nombre que no es texto', ok({ recomendaciones: [{ ...recomendacion('x'), nombre: { a: 1 } }] })],
    ['recomendacion que no es objeto', ok({ recomendaciones: [recomendacion('Francesa'), null] })],
  ])('%s: toda la respuesta es sin_datos', (_, cuerpo) => {
    expect(resolverRecomendaciones(cuerpo)).toEqual({ estado: 'sin_datos' })
  })

  // Regla 3 va antes que la 4: una cuarta rota invalida la respuesta aunque se recortaria.
  it('una recomendacion rota despues de la tercera tambien invalida la respuesta', () => {
    const recomendaciones = [recomendacion('A'), recomendacion('B'), recomendacion('C'), recomendacion(' ')]
    expect(resolverRecomendaciones(ok({ recomendaciones }))).toEqual({ estado: 'sin_datos' })
  })

  // Escenario «Aviso vacío».
  it.each([
    ['vacio', ''],
    ['solo espacios', '   '],
    ['no texto', 42],
    ['ausente', undefined],
  ])('aviso %s: el texto fijo', (_, aviso) => {
    expect(resueltaOk(ok({ aviso })).aviso).toBe(AVISO_RECOMENDACIONES)
  })

  it('el aviso fijo es el texto de design.md', () => {
    expect(AVISO_RECOMENDACIONES).toBe(
      'Sugerencias orientativas según los diseños más frecuentes en publicaciones de uñas. ' +
        'Las fotos son ejemplos publicados en redes sociales, no trabajos del estudio. ' +
        'No evalúan el estado de tus uñas ni reemplazan la asesoría de tu manicurista.',
    )
  })

  describe('fotos de cada recomendacion', () => {
    const fotosDe = (fotos: unknown) => resueltaOk(ok({ recomendaciones: [recomendacion('A', fotos)] })).recomendaciones[0].fotos

    it('fotos validas pasan en el orden recibido, solo con sha256 y url', () => {
      expect(fotosDe([{ ...foto(2), extra: 'x' }, foto(1)])).toEqual([foto(2), foto(1)])
    })

    it.each([
      ['ausente', undefined],
      ['null', null],
      ['objeto', { a: foto(1) }],
    ])('fotos %s equivale a ninguna, sin perder la recomendacion', (_, fotos) => {
      expect(fotosDe(fotos)).toEqual([])
    })

    // Escenario «Foto inválida».
    it.each([
      ['url http', { sha256: sha(9), url: 'http://x.supabase.co/a.jpg' }],
      ['url javascript', { sha256: sha(9), url: 'javascript:alert(1)' }],
      ['url que no es texto', { sha256: sha(9), url: 1 }],
      ['url relativa', { sha256: sha(9), url: '/storage/v1/a.jpg' }],
      ['sha256 de 10 caracteres', { sha256: 'abcdef0123', url: foto(9).url }],
      ['sha256 con mayusculas', { sha256: sha(9).replace(/0/g, 'A'), url: foto(9).url }],
      ['sha256 de 65 caracteres', { sha256: `${sha(9)}0`, url: foto(9).url }],
      ['sin sha256', { url: foto(9).url }],
      ['null', null],
      ['texto', foto(9).url],
    ])('%s se descarta y las demas siguen', (_, invalida) => {
      expect(fotosDe([foto(1), invalida, foto(2)])).toEqual([foto(1), foto(2)])
    })

    it('una repetida dentro de la recomendacion: se queda la primera', () => {
      const repetida = { sha256: sha(1), url: 'https://otra.url/segunda' }
      expect(fotosDe([foto(1), foto(2), repetida])).toEqual([foto(1), foto(2)])
    })

    // Escenario «Descartar antes de recortar».
    it('8 fotos: 1.a invalida, 3.a repite la 2.a y 6 validas: quedan las 6 validas en orden', () => {
      const fotos = [{ sha256: 'malo', url: foto(0).url }, foto(1), foto(1), foto(2), foto(3), foto(4), foto(5), foto(6)]
      expect(fotosDe(fotos)).toEqual([1, 2, 3, 4, 5, 6].map(foto))
    })

    it('mas de 6 validas: las 6 primeras', () => {
      expect(fotosDe([1, 2, 3, 4, 5, 6, 7, 8].map(foto))).toEqual([1, 2, 3, 4, 5, 6].map(foto))
    })

    it('una foto puede repetirse entre recomendaciones distintas', () => {
      const r = resueltaOk(ok({ recomendaciones: [recomendacion('A', [foto(1)]), recomendacion('B', [foto(1)])] }))
      expect(r.recomendaciones.map((x) => x.fotos)).toEqual([[foto(1)], [foto(1)]])
    })
  })
})
