import type { ComparacionModelos, ReporteVentas } from '../domain/reportes.types'
import { ErrorReportes } from '../domain/reportes.repository'
import { esReporteVentas, leerComparacion, reportesRepository } from './reportes.api'

const sesion = vi.hoisted(() => ({ token: 'jwt-de-prueba' as string | null }))

vi.mock('@/shared/infrastructure/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: () =>
        Promise.resolve({ data: { session: sesion.token ? { access_token: sesion.token } : null } }),
    },
  },
}))

/** El cuerpo como lo envia hoy la API, sin `comparacion`. */
const REPORTE: Omit<ReporteVentas, 'comparacion'> = {
  generado_en: '2026-12-05T10:30:00-03:00',
  ultimo_mes_cerrado: '2026-11',
  fiabilidad: { nivel: 'baja', motivos: ['historia_real_corta'], meses_reales: 3, meses_sinteticos: 0 },
  historico: [{ mes: '2026-11', monto_real: 1000, monto_sintetico: 0, monto_modelo: 1000 }],
  pronostico: [{ mes: '2026-12', monto: 1100, monto_min: 900, monto_max: 1300 }],
  mejores_meses: [],
  peores_meses: [],
  por_item: [{ tipo: 'producto', item_id: null, nombre: 'Esmalte', unidades: 2, monto: 1000 }],
  a_reponer: [],
}

/** Ejemplo del contrato de design.md 1.3: una red gana, otra degradada. */
const COMPARACION: ComparacionModelos = {
  modelo_ganador: 'lstm',
  criterio: 'menor_mae',
  entrenado_en: '2026-12-01T09:00:00-03:00',
  semilla: 20261206,
  version: 'python 3.12.7, torch 2.5.1, optuna 4.1.0, abc1234',
  ventana_backtest: { primer_origen: '2025-11', ultimo_origen: '2026-05', horizonte_meses: 6, puntos: 42 },
  modelos: [
    { id: 'naive_estacional', tipo: 'linea_base', estado: 'ok', motivo: null, mae: 812345, mape: 6.12, pronostico: REPORTE.pronostico },
    { id: 'estadistico', tipo: 'linea_base', estado: 'ok', motivo: null, mae: 640120, mape: 4.87, pronostico: REPORTE.pronostico },
    { id: 'lstm', tipo: 'neuronal', estado: 'ok', motivo: null, mae: 601002, mape: 4.33, pronostico: REPORTE.pronostico },
    { id: 'tcn', tipo: 'neuronal', estado: 'degradado', motivo: 'valores_invalidos', mae: null, mape: null, pronostico: [] },
  ],
}

function responder(estado: number, cuerpo: unknown) {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(cuerpo), { status: estado }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

async function codigoDelError(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa
  } catch (error) {
    if (error instanceof ErrorReportes) return error.codigo
    throw error
  }
  throw new Error('se esperaba un error y no hubo ninguno')
}

const senal = () => new AbortController().signal

beforeEach(() => {
  sesion.token = 'jwt-de-prueba'
})
afterEach(() => vi.unstubAllGlobals())

describe('reportesRepository.obtenerVentas', () => {
  it('pide GET /reportes/ventas con el JWT de la sesion y devuelve el reporte', async () => {
    const fetch = responder(200, REPORTE)
    expect(await reportesRepository.obtenerVentas(senal())).toEqual({ ...REPORTE, comparacion: { estado: 'ausente' } })
    const [url, opciones] = fetch.mock.calls[0]
    expect(String(url)).toMatch(/\/reportes\/ventas$/)
    expect(opciones.headers).toEqual({ Authorization: 'Bearer jwt-de-prueba' })
    expect(opciones.method).toBeUndefined()
  })

  it('sin sesion no sale a la red: sin_sesion', async () => {
    sesion.token = null
    const fetch = responder(200, REPORTE)
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe('sin_sesion')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    [401, 'sin_sesion'],
    [403, 'sin_permiso'],
    [503, 'datos_no_disponibles'],
    [502, 'datos_no_disponibles'],
  ])('HTTP %i es %s', async (estado, codigo) => {
    responder(estado, { codigo: 'x', detalle: 'y' })
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe(codigo)
  })

  it('un fallo de red es datos_no_disponibles', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe('datos_no_disponibles')
  })

  it('abortada por quien llama propaga el aborto, no un ErrorReportes', async () => {
    const control = new AbortController()
    control.abort()
    const aborto = new DOMException('abortado', 'AbortError')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(aborto))
    await expect(reportesRepository.obtenerVentas(control.signal)).rejects.toBe(aborto)
  })

  it('un 200 que no es JSON es datos_no_disponibles', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })))
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe('datos_no_disponibles')
  })

  it('con `comparacion` valida la entrega tal cual', async () => {
    responder(200, { ...REPORTE, comparacion: COMPARACION })
    expect(await reportesRepository.obtenerVentas(senal())).toEqual({
      ...REPORTE,
      comparacion: { estado: 'valida', datos: COMPARACION },
    })
  })

  it('una `comparacion` fuera de contrato no tumba el reporte: solo queda invalida', async () => {
    responder(200, { ...REPORTE, comparacion: { ...COMPARACION, modelos: [] } })
    expect(await reportesRepository.obtenerVentas(senal())).toEqual({ ...REPORTE, comparacion: { estado: 'invalida' } })
  })

  it('un 200 fuera de contrato es datos_no_disponibles', async () => {
    responder(200, { ...REPORTE, historico: null })
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe('datos_no_disponibles')
  })
})

describe('esReporteVentas', () => {
  it('acepta el contrato', () => expect(esReporteVentas(REPORTE)).toBe(true))

  it.each([
    ['null', null],
    ['motivo desconocido', { ...REPORTE, fiabilidad: { ...REPORTE.fiabilidad, motivos: ['otro'] } }],
    ['nivel desconocido', { ...REPORTE, fiabilidad: { ...REPORTE.fiabilidad, nivel: 'alta' } }],
    ['monto en texto', { ...REPORTE, historico: [{ ...REPORTE.historico[0], monto_modelo: '1000' }] }],
    ['pronostico sin monto_max', { ...REPORTE, pronostico: [{ mes: '2026-12', monto: 1, monto_min: 0 }] }],
    ['tipo de item desconocido', { ...REPORTE, por_item: [{ ...REPORTE.por_item[0], tipo: 'combo' }] }],
    ['item sin item_id', { ...REPORTE, por_item: [{ tipo: 'producto', nombre: 'Esmalte', unidades: 2, monto: 1000 }] }],
    ['a_reponer ausente', { ...REPORTE, a_reponer: undefined }],
  ])('rechaza %s', (_, cuerpo) => expect(esReporteVentas(cuerpo)).toBe(false))
})

describe('leerComparacion', () => {
  const [naive, estadistico, lstm, tcn] = COMPARACION.modelos

  it('sin el campo es ausente', () => expect(leerComparacion(undefined)).toEqual({ estado: 'ausente' }))
  it('acepta el ejemplo del contrato', () => expect(leerComparacion(COMPARACION).estado).toBe('valida'))
  it('acepta sin fila valida (tabla vacia)', () =>
    expect(
      leerComparacion({
        ...COMPARACION,
        modelo_ganador: 'estadistico',
        criterio: 'sin_comparacion',
        entrenado_en: null,
        semilla: null,
        version: null,
        ventana_backtest: null,
        modelos: [
          { ...tcn, id: 'naive_estacional', tipo: 'linea_base', estado: 'no_disponible', motivo: 'sin_resultados' },
          { ...estadistico, mae: null, mape: null },
          { ...tcn, id: 'lstm', estado: 'no_disponible', motivo: 'sin_resultados' },
          { ...tcn, estado: 'no_disponible', motivo: 'sin_resultados' },
        ],
      }).estado,
    ).toBe('valida'))

  it.each([
    ['null', null],
    ['ganador desconocido', { ...COMPARACION, modelo_ganador: 'gru' }],
    ['criterio desconocido', { ...COMPARACION, criterio: 'menor_rmse' }],
    ['entrenado_en que no es fecha', { ...COMPARACION, entrenado_en: 'ayer' }],
    ['horizonte distinto de 6', { ...COMPARACION, ventana_backtest: { ...COMPARACION.ventana_backtest, horizonte_meses: 3 } }],
    ['3 modelos', { ...COMPARACION, modelos: [naive, estadistico, lstm] }],
    ['orden cambiado', { ...COMPARACION, modelos: [estadistico, naive, lstm, tcn] }],
    ['tipo que no corresponde', { ...COMPARACION, modelos: [naive, estadistico, { ...lstm, tipo: 'linea_base' }, tcn] }],
    ['ok con motivo', { ...COMPARACION, modelos: [naive, estadistico, { ...lstm, motivo: 'obsoleto' }, tcn] }],
    ['degradado sin motivo', { ...COMPARACION, modelos: [naive, estadistico, lstm, { ...tcn, motivo: null }] }],
    ['degradado con mae', { ...COMPARACION, modelos: [naive, estadistico, lstm, { ...tcn, mae: 1 }] }],
    ['mae en texto', { ...COMPARACION, modelos: [naive, estadistico, { ...lstm, mae: 'NaN' }, tcn] }],
    ['pronostico sin monto_min', { ...COMPARACION, modelos: [naive, estadistico, { ...lstm, pronostico: [{ mes: '2026-12', monto: 1, monto_max: 2 }] }, tcn] }],
  ])('rechaza %s', (_, valor) => expect(leerComparacion(valor)).toEqual({ estado: 'invalida' }))
})
