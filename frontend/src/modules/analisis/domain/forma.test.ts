import { describe, expect, it } from 'vitest'
import { esForma, formaAproximada, formaDeResultado, formaReconocida } from './forma'

const OK = { estado: 'ok', motivo: null, forma: 'ovalada', confianza: 0.83 }

describe('formaReconocida', () => {
  it('devuelve la forma de un ok valido', () => {
    expect(formaReconocida(OK)).toBe('ovalada')
  })

  it('acepta la confianza en los limites 0 y 1', () => {
    expect(formaReconocida({ ...OK, confianza: 0 })).toBe('ovalada')
    expect(formaReconocida({ ...OK, confianza: 1 })).toBe('ovalada')
  })

  // Escenario «Respuesta sin el campo»: API antigua.
  it('sin el campo o con null no hay forma', () => {
    expect(formaReconocida(undefined)).toBeNull()
    expect(formaReconocida(null)).toBeNull()
  })

  it('un no_concluyente no da forma, con cualquier motivo', () => {
    for (const motivo of ['modelo_no_entrenado', 'confianza_baja', 'clase_no_fiable', 'otra_forma', 'clasificacion_fallida']) {
      expect(formaReconocida({ estado: 'no_concluyente', motivo, forma: null, confianza: null })).toBeNull()
    }
  })

  // Escenario «Forma rota»: los cuatro casos del spec.
  it.each([
    ['forma fuera de las 5', { ...OK, forma: 'bailarina' }],
    ['confianza mayor que 1', { ...OK, confianza: 1.4 }],
    ['confianza como texto', { ...OK, confianza: '0.9' }],
    ['ok con motivo', { ...OK, motivo: 'confianza_baja' }],
  ])('%s no da forma', (_, formaUnas) => {
    expect(formaReconocida(formaUnas)).toBeNull()
  })

  it.each([
    ['confianza negativa', { ...OK, confianza: -0.1 }],
    ['confianza NaN', { ...OK, confianza: Number.NaN }],
    ['sin confianza', { estado: 'ok', motivo: null, forma: 'ovalada' }],
    ['motivo ausente', { estado: 'ok', forma: 'ovalada', confianza: 0.9 }],
    ['otra_forma como forma', { ...OK, forma: 'otra_forma' }],
    ['forma en mayusculas', { ...OK, forma: 'OVALADA' }],
    ['estado desconocido', { ...OK, estado: 'quizas' }],
    ['una lista', [OK]],
    ['un texto', 'ovalada'],
  ])('%s no da forma', (_, formaUnas) => {
    expect(formaReconocida(formaUnas)).toBeNull()
  })
})

describe('esForma', () => {
  it('acepta solo las 5 formas, exactas', () => {
    for (const f of ['almendra', 'cuadrada', 'ovalada', 'redonda', 'stiletto']) expect(esForma(f)).toBe(true)
    for (const f of ['otra_forma', 'no_determinable', 'Almendra', '', 'toString', null, 1]) expect(esForma(f)).toBe(false)
  })
})

describe('formaDeResultado', () => {
  const NO = { estado: 'no_concluyente', motivo: 'confianza_baja', forma: null, confianza: null }

  it('la CNN manda si esta reconocida', () => {
    expect(formaDeResultado(OK, [{ forma: 'cuadrada' }])).toBe('ovalada')
  })

  it('sin CNN basta una una con forma', () => {
    expect(formaDeResultado(NO, [{ forma: null }, { forma: 'almendra' }])).toBe('almendra')
  })

  it('sin CNN gana la mas frecuente y en empate la primera', () => {
    expect(formaDeResultado(NO, [{ forma: 'cuadrada' }, { forma: 'ovalada' }, { forma: 'ovalada' }])).toBe('ovalada')
    expect(formaDeResultado(undefined, [{ forma: 'cuadrada' }, { forma: 'ovalada' }])).toBe('cuadrada')
  })

  it('sin CNN ignora las unas poco fiables', () => {
    expect(formaDeResultado(NO, [{ forma: 'stiletto', forma_fiable: false }, { forma: 'ovalada', forma_fiable: true }])).toBe('ovalada')
    expect(formaDeResultado(NO, [{ forma: 'stiletto', forma_fiable: false }])).toBeNull()
  })

  it('sin CNN ni unas con forma valida es null', () => {
    expect(formaDeResultado(NO, [{ forma: null }, { forma: 'bailarina' }])).toBeNull()
    expect(formaDeResultado(NO, [])).toBeNull()
  })
})

describe('formaDeResultado: bordes', () => {
  it('forma_unas ok pero roto (confianza fuera de rango, forma desconocida) cae a las unas', () => {
    const roto = { estado: 'ok', motivo: null, forma: 'ovalada', confianza: 1.5 }
    expect(formaDeResultado(roto, [{ forma: 'cuadrada' }])).toBe('cuadrada')
    expect(formaDeResultado({ ...OK, forma: 'bailarina' }, [{ forma: 'redonda' }])).toBe('redonda')
    expect(formaDeResultado(null, [{ forma: 'redonda' }])).toBe('redonda')
    expect(formaDeResultado('ovalada', [{ forma: 'redonda' }])).toBe('redonda')
  })

  it('empate que se alcanza despues sigue ganando la primera en aparecer', () => {
    expect(formaDeResultado(undefined, [{ forma: 'cuadrada' }, { forma: 'ovalada' }, { forma: 'ovalada' }, { forma: 'cuadrada' }])).toBe('cuadrada')
  })

  it('las formas invalidas no cuentan ni para desempatar', () => {
    const unas = [{ forma: 'toString' }, { forma: 'toString' }, { forma: 'Ovalada' }, { forma: 'otra_forma' }, { forma: 'redonda' }]
    expect(formaDeResultado(undefined, unas)).toBe('redonda')
    expect(formaDeResultado(undefined, [{ forma: 'toString' }, { forma: '__proto__' }, { forma: 1 }])).toBeNull()
  })

  it('primer plano (una sola una con forma null) sin CNN es null', () => {
    expect(formaDeResultado(undefined, [{ forma: null }])).toBeNull()
  })
})

describe('formaAproximada', () => {
  const ok = { estado: 'ok', motivo: null, forma: 'ovalada', confianza: 0.3 }
  it('solo con baja_confianza === true y forma valida', () => {
    expect(formaAproximada({ ...ok, baja_confianza: true })).toBe(true)
    expect(formaAproximada({ ...ok, baja_confianza: false })).toBe(false)
    expect(formaAproximada(ok)).toBe(false)
    expect(formaAproximada({ ...ok, baja_confianza: 'true' })).toBe(false)
    expect(formaAproximada({ ...ok, forma: 'bailarina', baja_confianza: true })).toBe(false)
    expect(formaAproximada(null)).toBe(false)
  })
})
