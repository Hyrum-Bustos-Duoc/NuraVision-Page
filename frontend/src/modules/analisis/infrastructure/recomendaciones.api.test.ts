import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorRecomendaciones } from '../domain/recomendaciones'
import { pedirRecomendaciones, TIEMPO_ESPERA_RECOMENDACIONES_MS } from './recomendaciones.api'

const CUERPO_OK = {
  estado: 'ok',
  base: 'general',
  motivo_general: 'sin_forma',
  forma: null,
  recomendaciones: [{ categoria: 'glitter', frecuencia: 0.3, afinidad: 1, imagenes: 9, nombre: 'Glitter', descripcion: 'Brillo.', fotos: [] }],
  aviso: 'Aviso.',
  version_reglas: 'v',
}

function responder(estado: number, cuerpo: string) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(cuerpo, { status: estado })))
}

/** fetch que no responde nunca y rechaza con AbortError cuando se aborta su senal, como el navegador. */
function fetchColgado() {
  return vi.fn(
    (_url: string, opciones?: RequestInit) =>
      new Promise<Response>((_, rechazar) => {
        const abortada = () => rechazar(new DOMException('abortada', 'AbortError'))
        if (opciones?.signal?.aborted) abortada()
        opciones?.signal?.addEventListener('abort', abortada)
      }),
  )
}

async function errorDe(promesa: Promise<unknown>): Promise<ErrorRecomendaciones> {
  try {
    await promesa
  } catch (error) {
    if (error instanceof ErrorRecomendaciones) return error
    throw error
  }
  throw new Error('se esperaba un error y no hubo ninguno')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('pedirRecomendaciones', () => {
  it('con forma la envia como unico parametro de consulta', async () => {
    responder(200, JSON.stringify(CUERPO_OK))
    await pedirRecomendaciones('ovalada')
    const url = new URL(String(vi.mocked(fetch).mock.calls[0][0]))
    expect(url.pathname).toMatch(/\/recomendaciones\/diseno$/)
    expect([...url.searchParams.entries()]).toEqual([['forma', 'ovalada']])
  })

  it('sin forma no envia ningun parametro', async () => {
    responder(200, JSON.stringify(CUERPO_OK))
    await pedirRecomendaciones(null)
    const url = new URL(String(vi.mocked(fetch).mock.calls[0][0]))
    expect(url.search).toBe('')
  })

  it('un 200 valido se resuelve con resolverRecomendaciones', async () => {
    responder(200, JSON.stringify(CUERPO_OK))
    const r = await pedirRecomendaciones(null)
    expect(r.estado).toBe('ok')
  })

  // Escenario «Cuerpo no JSON».
  it.each([['<html>caido</html>'], ['[]'], ['null'], ['']])('200 con cuerpo %j es sin_datos', async (cuerpo) => {
    responder(200, cuerpo)
    expect(await pedirRecomendaciones(null)).toEqual({ estado: 'sin_datos' })
  })

  // Escenario «Error HTTP no es sin datos» y «Error de red» (5xx).
  it.each([
    [400, JSON.stringify({ codigo: 'forma_invalida', detalle: 'x' })],
    [404, JSON.stringify({ detail: 'Not Found' })],
    [500, 'Internal Server Error'],
    [503, JSON.stringify(CUERPO_OK)],
  ])('%i es error, no sin_datos', async (estado, cuerpo) => {
    responder(estado, cuerpo)
    const error = await errorDe(pedirRecomendaciones('ovalada'))
    expect(error.cancelado).toBe(false)
    expect(error.message).toBe('No pudimos cargar las recomendaciones.')
  })

  it('un fallo de red es error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    expect((await errorDe(pedirRecomendaciones(null))).cancelado).toBe(false)
  })

  // Escenario «Tiempo de espera».
  it('a los 10 s aborta la peticion y es error, no cancelacion', async () => {
    vi.useFakeTimers()
    const fetchMock = fetchColgado()
    vi.stubGlobal('fetch', fetchMock)
    const promesa = errorDe(pedirRecomendaciones(null))

    await vi.advanceTimersByTimeAsync(TIEMPO_ESPERA_RECOMENDACIONES_MS - 1)
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    const error = await promesa
    expect(TIEMPO_ESPERA_RECOMENDACIONES_MS).toBe(10_000)
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(error.cancelado).toBe(false)
  })

  it('el tiempo de espera tambien corta la lectura del cuerpo', async () => {
    vi.useFakeTimers()
    let senal: AbortSignal | undefined
    const cuerpoColgado = {
      ok: true,
      status: 200,
      json: () =>
        new Promise((_, rechazar) =>
          senal?.addEventListener('abort', () => rechazar(new DOMException('abortada', 'AbortError'))),
        ),
    }
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, opciones?: RequestInit) => {
        senal = opciones?.signal ?? undefined
        return Promise.resolve(cuerpoColgado)
      }),
    )
    const promesa = errorDe(pedirRecomendaciones(null))
    await vi.advanceTimersByTimeAsync(TIEMPO_ESPERA_RECOMENDACIONES_MS)
    expect((await promesa).cancelado).toBe(false)
  })

  // Escenario «Nueva foto»: quien llama aborta y la respuesta vieja no se pinta.
  it('abortada por quien llama es cancelacion', async () => {
    vi.stubGlobal('fetch', fetchColgado())
    const control = new AbortController()
    const promesa = errorDe(pedirRecomendaciones('ovalada', control.signal))
    control.abort()
    expect((await promesa).cancelado).toBe(true)
  })

  it('con la senal ya abortada no llega a pedir nada util: es cancelacion', async () => {
    vi.stubGlobal('fetch', fetchColgado())
    const control = new AbortController()
    control.abort()
    expect((await errorDe(pedirRecomendaciones(null, control.signal))).cancelado).toBe(true)
  })

  it('al terminar no deja el temporizador vivo', async () => {
    vi.useFakeTimers()
    responder(200, JSON.stringify(CUERPO_OK))
    await pedirRecomendaciones(null)
    expect(vi.getTimerCount()).toBe(0)
  })
})
