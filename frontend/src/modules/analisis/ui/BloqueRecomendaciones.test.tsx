// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AVISO_RECOMENDACIONES } from '../domain/recomendaciones'
import { BloqueRecomendaciones } from './BloqueRecomendaciones'

const foto = (i: number) => ({ sha256: i.toString(16).padStart(64, '0'), url: `https://x.supabase.co/f/${i}.jpg` })
const fotos = (n: number) => Array.from({ length: n }, (_, i) => foto(i + 1))

const rec = (nombre: string, n = 0) => ({
  categoria: 'glitter',
  frecuencia: 0.42,
  afinidad: 1.37,
  imagenes: 17,
  nombre,
  descripcion: `Descripción de ${nombre}.`,
  fotos: fotos(n),
})

const OK_FORMA = {
  estado: 'ok',
  base: 'forma',
  motivo_general: null,
  forma: 'cuadrada',
  recomendaciones: [rec('Francesa'), rec('Color sólido')],
  aviso: 'Aviso del servicio.',
  version_reglas: '2026-12-01+abcdefabcdef',
}

const SIN_DATOS = {
  estado: 'sin_datos',
  base: null,
  motivo_general: null,
  forma: null,
  recomendaciones: [],
  aviso: AVISO_RECOMENDACIONES,
  version_reglas: null,
}

const respuesta = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status })

/** fetch que responde en orden con cada respuesta dada y registra las llamadas. */
function simularFetch(...respuestas: (Response | Error)[]) {
  const fetch = vi.fn((_url: URL, _opciones?: RequestInit) => {
    const r = respuestas.shift()
    if (!r) throw new Error('fetch inesperado')
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r)
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** fetch que no responde nunca: deja ver la carga y si la senal se aborta. */
function fetchColgado() {
  const fetch = vi.fn((_url: URL, _opciones?: RequestInit) => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const bloque = () => screen.getByTestId('recomendaciones')
const imagenes = (raiz: HTMLElement) => within(raiz).queryAllByRole('img')

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BloqueRecomendaciones: peticion', () => {
  it('pide una sola vez, sin interaccion, con forma cuando la hay', async () => {
    const fetch = simularFetch(respuesta(OK_FORMA))
    render(<BloqueRecomendaciones forma="ovalada" />)
    await screen.findByText('Francesa')
    expect(fetch).toHaveBeenCalledTimes(1)
    const url = fetch.mock.calls[0][0]
    expect(url.pathname).toBe('/recomendaciones/diseno')
    expect([...url.searchParams]).toEqual([['forma', 'ovalada']])
  })

  it('sin forma reconocida pide sin el parametro', async () => {
    const fetch = simularFetch(respuesta(OK_FORMA))
    render(<BloqueRecomendaciones forma={null} />)
    await screen.findByText('Francesa')
    expect([...fetch.mock.calls[0][0].searchParams]).toEqual([])
  })

  it('mientras carga muestra el indicador dentro del bloque', () => {
    fetchColgado()
    render(<BloqueRecomendaciones forma={null} />)
    expect(within(bloque()).getByRole('status')).toHaveTextContent('Cargando recomendaciones')
  })

  it('al desmontar aborta la peticion en curso', () => {
    const fetch = fetchColgado()
    const { unmount } = render(<BloqueRecomendaciones forma={null} />)
    const senal = fetch.mock.calls[0][1]?.signal
    expect(senal?.aborted).toBe(false)
    unmount()
    expect(senal?.aborted).toBe(true)
  })
})

describe('BloqueRecomendaciones: contenido', () => {
  it('con forma: aviso, linea de base y las categorias en orden, sin numeros', async () => {
    simularFetch(respuesta(OK_FORMA))
    render(<BloqueRecomendaciones forma="cuadrada" />)
    await screen.findByText('Francesa')
    const b = bloque()
    expect(b).toHaveTextContent('Aviso del servicio.')
    expect(within(b).getByTestId('linea-base')).toHaveTextContent('Diseños frecuentes para uñas cuadradas')
    const nombres = within(b).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)
    expect(nombres).toEqual(['Francesa', 'Color sólido'])
    expect(b).toHaveTextContent('Descripción de Francesa.')
    // frecuencia, afinidad e imagenes nunca se pintan.
    expect(b.textContent).not.toMatch(/\d/)
  })

  it('sin_datos: el texto de sin recomendaciones, sin aviso ni lista', async () => {
    simularFetch(respuesta(SIN_DATOS))
    render(<BloqueRecomendaciones forma={null} />)
    await screen.findByText('Todavía no tenemos recomendaciones de diseño.')
    expect(bloque()).not.toHaveTextContent(AVISO_RECOMENDACIONES)
    expect(within(bloque()).queryByRole('list')).not.toBeInTheDocument()
    expect(within(bloque()).queryByRole('button')).not.toBeInTheDocument()
  })

  it('un 404 de una API antigua es error con Reintentar, no sin_datos; reintentar pide de nuevo', async () => {
    const fetch = simularFetch(respuesta({ detail: 'Not Found' }, 404), respuesta(OK_FORMA))
    render(<BloqueRecomendaciones forma="cuadrada" />)
    await screen.findByText('No pudimos cargar las recomendaciones.')
    expect(bloque()).not.toHaveTextContent('Todavía no tenemos')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reintentar' }))
    await screen.findByText('Francesa')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })

  it('un fallo de red es error con Reintentar', async () => {
    simularFetch(new TypeError('Failed to fetch'))
    render(<BloqueRecomendaciones forma={null} />)
    await screen.findByText('No pudimos cargar las recomendaciones.')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })
})

describe('BloqueRecomendaciones: galeria', () => {
  async function conFotos(...n: number[]) {
    simularFetch(respuesta({ ...OK_FORMA, recomendaciones: n.map((k, i) => rec(`Categoría ${'ABC'[i]}`, k)) }))
    render(<BloqueRecomendaciones forma="cuadrada" />)
    await screen.findByText('Categoría A')
    return screen.getAllByTestId('categoria-diseno')
  }

  it('con 6 fotos se ven 2 y las otras 4 no estan en el DOM hasta expandir; Ver menos vuelve a 2', async () => {
    const [cat] = await conFotos(6)
    expect(imagenes(cat)).toHaveLength(2)
    imagenes(cat).forEach((img) => expect(img).toHaveAttribute('alt', expect.stringContaining('Categoría A')))
    expect(cat.innerHTML).not.toContain(foto(3).url)

    const boton = within(cat).getByRole('button', { name: 'Ver más ejemplos (4)' })
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    const controlado = document.getElementById(boton.getAttribute('aria-controls') ?? '')
    expect(controlado).not.toBeNull()
    expect(cat).toContainElement(controlado)

    const user = userEvent.setup()
    await user.click(boton)
    expect(imagenes(cat)).toHaveLength(6)
    expect(boton).toHaveAttribute('aria-expanded', 'true')
    expect(boton).toHaveTextContent('Ver menos')

    await user.click(boton)
    expect(imagenes(cat)).toHaveLength(2)
    expect(boton).toHaveTextContent('Ver más ejemplos (4)')
  })

  it('con 2, 1 o 0 fotos se ven todas, sin boton; con 0 la categoria sigue con nombre y descripcion', async () => {
    const [dos, una, cero] = await conFotos(2, 1, 0)
    expect(imagenes(dos)).toHaveLength(2)
    expect(imagenes(una)).toHaveLength(1)
    expect(imagenes(cero)).toHaveLength(0)
    expect(cero).toHaveTextContent('Categoría C')
    expect(cero).toHaveTextContent('Descripción de Categoría C.')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('una imagen que no carga se oculta y las demas siguen', async () => {
    const [cat] = await conFotos(2)
    fireEvent.error(imagenes(cat)[0])
    expect(imagenes(cat)).toHaveLength(1)
    expect(imagenes(cat)[0]).toHaveAttribute('src', foto(2).url)
  })

  it('las galerias son independientes', async () => {
    const [a, b] = await conFotos(6, 6)
    await userEvent.setup().click(within(a).getByRole('button', { name: 'Ver más ejemplos (4)' }))
    expect(imagenes(a)).toHaveLength(6)
    expect(imagenes(b)).toHaveLength(2)
    expect(within(b).getByRole('button')).toHaveAttribute('aria-expanded', 'false')
  })
})
