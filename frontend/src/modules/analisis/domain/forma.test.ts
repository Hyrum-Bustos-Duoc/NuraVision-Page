import { describe, expect, it } from 'vitest'
import { esForma, formaReconocida } from './forma'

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
