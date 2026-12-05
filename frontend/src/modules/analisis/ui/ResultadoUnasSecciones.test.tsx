// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResultadoAnalisis, UnaDetectada } from '../domain/analisis.types'
import { ResultadoUnas } from './ResultadoUnas'

/**
 * QA 2026-12-05: casos de las secciones desplegables que ResultadoUnas.test no toca:
 * cambio rapido de varias fotos seguidas y respuestas que llegan con la seccion cerrada.
 */

const una: UnaDetectada = {
  dedo: 'indice',
  mano: 1,
  esquinas: [
    [0.1, 0.1],
    [0.2, 0.1],
    [0.2, 0.2],
    [0.1, 0.2],
  ],
  recorte: 'data:image/jpeg;base64,AAAA',
  forma: null,
  aspecto: null,
  punta: null,
  forma_fiable: false,
  calidad: { brillo: 128, lado_origen: 400 },
  clinico: { estado: 'no_concluyente', motivo: 'modelo_no_entrenado', clase: null, confianza: null, alternativas: [], reporte: null },
  contorno: [],
}

const resultado: ResultadoAnalisis = {
  estado: 'ok',
  motivo: null,
  modo: 'mano_completa',
  manos: 1,
  unas: [una],
  forma_predominante: null,
  aviso: 'x',
  modelo: { nombre: 'm', version: '1' },
  aviso_clinico: 'x',
  modelo_clinico: null,
}

let fetch: ReturnType<typeof vi.fn<(url: URL, opciones?: RequestInit) => Promise<Response>>>
beforeEach(() => {
  fetch = vi.fn(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', fetch)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const diseno = () => screen.getByRole('button', { name: 'Recomendación de Diseño' })

describe('ResultadoUnas: secciones, casos adversos', () => {
  it('tres fotos seguidas: solo la petición de la última queda viva', () => {
    const { rerender } = render(<ResultadoUnas resultado={resultado} fotoUrl="blob:1" />)
    rerender(<ResultadoUnas resultado={resultado} fotoUrl="blob:2" />)
    rerender(<ResultadoUnas resultado={resultado} fotoUrl="blob:3" />)

    expect(fetch).toHaveBeenCalledTimes(3)
    const abortadas = fetch.mock.calls.map(([, o]) => o?.signal?.aborted)
    expect(abortadas).toEqual([true, true, false])
    expect(diseno()).toHaveAttribute('aria-expanded', 'false')
  })

  it('el error llega con la sección cerrada: al abrir se ve el error, sin otra petición', async () => {
    fetch.mockRejectedValueOnce(new TypeError('red caída'))
    const user = userEvent.setup()
    render(<ResultadoUnas resultado={resultado} fotoUrl="blob:x" />)
    // Se espera al error estando cerrada: el texto existe en el DOM pero no se ve.
    const error = await screen.findByText('No pudimos cargar las recomendaciones.')
    expect(error).not.toBeVisible()

    await user.click(diseno())
    expect(error).toBeVisible()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeVisible()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('cerrar con «Reintentar» en curso no cancela la nueva petición', async () => {
    fetch.mockRejectedValueOnce(new TypeError('red caída'))
    const user = userEvent.setup()
    render(<ResultadoUnas resultado={resultado} fotoUrl="blob:x" />)
    await user.click(diseno())
    await user.click(await screen.findByRole('button', { name: 'Reintentar' }))
    await user.click(diseno())

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1][1]?.signal?.aborted).toBe(false)
  })
})
