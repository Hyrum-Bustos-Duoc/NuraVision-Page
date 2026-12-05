// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Forma, FormaUnas, ResultadoAnalisis, UnaDetectada } from '../domain/analisis.types'
import { ResultadoUnas } from './ResultadoUnas'

const ESQUINAS: [number, number][] = [
  [0.1, 0.1],
  [0.2, 0.1],
  [0.2, 0.2],
  [0.1, 0.2],
]

function una(forma: Forma | null, fiable = forma !== null): UnaDetectada {
  return {
    dedo: 'indice',
    mano: 1,
    esquinas: ESQUINAS,
    recorte: 'data:image/jpeg;base64,AAAA',
    forma,
    aspecto: forma ? 1.1 : null,
    punta: forma ? 0.5 : null,
    forma_fiable: forma ? fiable : false,
    calidad: { brillo: 128, lado_origen: 400 },
    clinico: { estado: 'no_concluyente', motivo: 'modelo_no_entrenado', clase: null, confianza: null, alternativas: [], reporte: null },
    contorno: forma
      ? [
          [0.3, 0.3],
          [0.7, 0.3],
          [0.5, 0.8],
        ]
      : [],
  }
}

const OVALADA: FormaUnas = { estado: 'ok', motivo: null, forma: 'ovalada', confianza: 0.91 }

// ResultadoUnas monta el bloque de recomendaciones, que pide solo al montar. Un fetch
// que no responde deja el bloque cargando y permite leer que URL se pidio.
let fetch: ReturnType<typeof vi.fn<(url: URL, opciones?: RequestInit) => Promise<Response>>>
beforeEach(() => {
  fetch = vi.fn(() => new Promise<Response>(() => {}))
  vi.stubGlobal('fetch', fetch)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

function urlPedida(): URL {
  expect(fetch).toHaveBeenCalledTimes(1)
  return fetch.mock.calls[0][0]
}

// La foto, los recortes y la nota viven en la seccion "Ver qué se analizó", cerrada por
// defecto: getByRole ignora lo oculto, asi que los tests que los miran la abren antes.
const analizado = () => screen.getByRole('button', { name: 'Ver qué se analizó' })
async function abrirAnalizado() {
  await userEvent.setup().click(analizado())
  expect(analizado()).toHaveAttribute('aria-expanded', 'true')
}

function resultado(unas: UnaDetectada[], forma_predominante: Forma | null): ResultadoAnalisis {
  return {
    estado: 'ok',
    motivo: null,
    modo: 'mano_completa',
    manos: 1,
    unas,
    forma_predominante,
    aviso: 'x',
    modelo: { nombre: 'm', version: '1' },
    aviso_clinico: 'x',
    modelo_clinico: null,
  }
}

describe('ResultadoUnas: forma', () => {
  // La forma sale de forma_unas (CNN). forma_predominante y la forma por una siguen en
  // el contrato pero la pantalla ya no los lee: se mandan con valores que contradicen
  // a forma_unas para comprobarlo.
  it('el resumen dice la forma de forma_unas y ninguna una muestra forma ni contorno', async () => {
    render(
      <ResultadoUnas
        resultado={{ ...resultado([una('redonda'), { ...una('almendra', false), dedo: 'medio' }], null), forma_unas: OVALADA }}
        fotoUrl="blob:x"
      />,
    )
    const resumen = screen.getByTestId('forma-resumen')
    expect(within(resumen).getByText('Ovalada')).toBeInTheDocument()
    expect(resumen).toHaveTextContent('estimación orientativa')
    await abrirAnalizado()
    expect(screen.queryAllByTestId('forma-una')).toHaveLength(0)
    screen.getAllByRole('listitem').forEach((li) => expect(li).not.toHaveTextContent(/Redonda|Almendra|forma/i))
    expect(screen.queryByText(/poco fiable/)).not.toBeInTheDocument()
    expect(screen.queryByText(/contorno/)).not.toBeInTheDocument()
    // Sin contorno dibujado sobre los recortes; solo los recuadros de la foto.
    expect(document.querySelectorAll('polygon[stroke-width="2"]')).toHaveLength(0)
    expect(screen.getByText(/Los recuadros/)).toBeInTheDocument()
  })

  it('con forma_unas valida pide recomendaciones con esa forma', () => {
    render(<ResultadoUnas resultado={{ ...resultado([una(null)], null), forma_unas: OVALADA }} fotoUrl="blob:x" />)
    expect(urlPedida().searchParams.get('forma')).toBe('ovalada')
  })

  it('con baja_confianza muestra la forma y avisa de que es aproximada', () => {
    render(<ResultadoUnas resultado={{ ...resultado([una(null)], null), forma_unas: { ...OVALADA, baja_confianza: true } }} fotoUrl="blob:x" />)
    expect(screen.getByTestId('forma-resumen')).toHaveTextContent('Ovalada')
    expect(screen.getByTestId('forma-aproximada')).toHaveTextContent('Estimación aproximada')
    expect(urlPedida().searchParams.get('forma')).toBe('ovalada')
  })

  it('sin baja_confianza no avisa de aproximada', () => {
    render(<ResultadoUnas resultado={{ ...resultado([una(null)], null), forma_unas: OVALADA }} fotoUrl="blob:x" />)
    expect(screen.queryByTestId('forma-aproximada')).not.toBeInTheDocument()
  })

  it('sin forma_unas usa la forma de las unas y pide recomendaciones con ella', () => {
    render(<ResultadoUnas resultado={resultado([una('redonda'), { ...una('redonda'), dedo: 'medio' }], 'redonda')} fotoUrl="blob:x" />)
    const resumen = screen.getByTestId('forma-resumen')
    expect(resumen).toHaveTextContent('Redonda')
    expect(urlPedida().searchParams.get('forma')).toBe('redonda')
  })

  it.each([
    ['forma fuera de las 5', { ...OVALADA, forma: 'bailarina' }],
    ['confianza > 1', { ...OVALADA, confianza: 1.4 }],
    ['confianza texto', { ...OVALADA, confianza: '0.9' }],
    ['ok con motivo', { ...OVALADA, motivo: 'confianza_baja' }],
    ['no_concluyente', { estado: 'no_concluyente', motivo: 'modelo_no_entrenado', forma: null, confianza: null }],
    ['null', null],
  ])('forma_unas rota (%s): no reconocida y la peticion va sin forma', (_, formaUnas) => {
    // El JSON llega sin validar: se construye como llegaria, no como dice el tipo.
    const r: ResultadoAnalisis = JSON.parse(JSON.stringify({ ...resultado([una(null)], null), forma_unas: formaUnas }))
    render(<ResultadoUnas resultado={r} fotoUrl="blob:x" />)
    expect(screen.getByTestId('forma-resumen')).toHaveTextContent('No pudimos reconocer con seguridad')
    expect(urlPedida().searchParams.has('forma')).toBe(false)
  })

  it('las recomendaciones van antes del detalle de unas y del boton del reporte clinico', () => {
    render(<ResultadoUnas resultado={resultado([una(null)], null)} fotoUrl="blob:x" />)
    const bloque = screen.getByTestId('recomendaciones')
    const antes = (otro: Element) => bloque.compareDocumentPosition(otro) & Node.DOCUMENT_POSITION_FOLLOWING
    expect(antes(screen.getByAltText('Uña del dedo índice'))).toBeTruthy()
    expect(antes(screen.getByRole('button', { name: 'Análisis clínico' }))).toBeTruthy()
  })
})

describe('ResultadoUnas: secciones desplegables', () => {
  const diseno = () => screen.getByRole('button', { name: 'Recomendación de Diseño' })
  const clinico = () => screen.getByRole('button', { name: 'Análisis clínico' })
  const panelDe = (boton: HTMLElement) => {
    const panel = document.getElementById(boton.getAttribute('aria-controls') ?? '')
    expect(panel).not.toBeNull()
    return panel as HTMLElement
  }

  it('las tres secciones existen como encabezados y empiezan colapsadas, con su contenido oculto', () => {
    render(<ResultadoUnas resultado={{ ...resultado([una(null)], null), forma_unas: OVALADA }} fotoUrl="blob:x" />)
    expect(screen.getByRole('heading', { name: 'Recomendación de Diseño' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Ver qué se analizó' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Análisis clínico' })).toBeInTheDocument()
    for (const boton of [diseno(), analizado(), clinico()]) {
      expect(boton).toHaveAttribute('aria-expanded', 'false')
      expect(panelDe(boton)).not.toBeVisible()
    }
    expect(panelDe(diseno())).toContainElement(screen.getByTestId('forma-resumen'))
    expect(panelDe(diseno())).toContainElement(screen.getByTestId('recomendaciones'))
    expect(screen.queryByRole('button', { name: 'Ver reporte clínico' })).not.toBeInTheDocument()
    // La foto, los recortes y la nota quedan dentro de "Ver qué se analizó", ocultos.
    for (const el of [
      screen.getByAltText('Tu fotografía con las uñas marcadas'),
      screen.getByAltText('Uña del dedo índice'),
      screen.getByText(/Los recuadros/),
    ]) {
      expect(panelDe(analizado())).toContainElement(el)
      expect(el).not.toBeVisible()
    }
  })

  it('"Ver qué se analizó" arranca cerrada y abre y cierra la foto, los recortes y la nota', async () => {
    const user = userEvent.setup()
    render(<ResultadoUnas resultado={resultado([una(null)], null)} fotoUrl="blob:x" />)
    const foto = () => screen.getByAltText('Tu fotografía con las uñas marcadas')
    const recorte = () => screen.getByAltText('Uña del dedo índice')
    const nota = () => screen.getByText(/Los recuadros/)

    expect(analizado()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    for (const el of [foto(), recorte(), nota()]) expect(el).not.toBeVisible()

    await user.click(analizado())
    expect(analizado()).toHaveAttribute('aria-expanded', 'true')
    for (const el of [foto(), recorte(), nota()]) expect(el).toBeVisible()
    expect(screen.getByRole('listitem')).toHaveTextContent('Índice')
    // Abrir una seccion no abre las otras.
    expect(diseno()).toHaveAttribute('aria-expanded', 'false')
    expect(clinico()).toHaveAttribute('aria-expanded', 'false')

    analizado().focus()
    await user.keyboard('{Enter}')
    expect(analizado()).toHaveAttribute('aria-expanded', 'false')
    for (const el of [foto(), recorte(), nota()]) expect(el).not.toBeVisible()
  })

  it('abrir y cerrar cambia aria-expanded y la visibilidad, tambien con el teclado', async () => {
    const user = userEvent.setup()
    render(<ResultadoUnas resultado={resultado([una(null)], null)} fotoUrl="blob:x" />)

    await user.click(diseno())
    expect(diseno()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('forma-resumen')).toBeVisible()
    expect(screen.getByText('Cargando recomendaciones…')).toBeVisible()
    await user.click(diseno())
    expect(diseno()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('forma-resumen')).not.toBeVisible()

    clinico().focus()
    await user.keyboard('{Enter}')
    expect(clinico()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Ver reporte clínico' })).toBeVisible()
    await user.keyboard(' ')
    expect(clinico()).toHaveAttribute('aria-expanded', 'false')
  })

  it('una sola petición de recomendaciones por mucho que se abra y cierre', async () => {
    const user = userEvent.setup()
    render(<ResultadoUnas resultado={{ ...resultado([una(null)], null), forma_unas: OVALADA }} fotoUrl="blob:x" />)
    for (let i = 0; i < 3; i++) {
      await user.click(diseno())
      await user.click(diseno())
      await user.click(clinico())
      await user.click(clinico())
    }
    expect(urlPedida().searchParams.get('forma')).toBe('ovalada')
  })

  it('el error de la petición se ve al abrir la sección y Reintentar pide otra vez', async () => {
    fetch.mockRejectedValueOnce(new TypeError('red caída'))
    const user = userEvent.setup()
    render(<ResultadoUnas resultado={resultado([una(null)], null)} fotoUrl="blob:x" />)
    await user.click(diseno())
    expect(await screen.findByText('No pudimos cargar las recomendaciones.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('otra foto cierra las tres secciones y repite la petición una vez', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <ResultadoUnas resultado={{ ...resultado([una(null)], null), forma_unas: OVALADA }} fotoUrl="blob:primera" />,
    )
    await user.click(diseno())
    await user.click(analizado())
    await user.click(clinico())
    expect(fetch).toHaveBeenCalledTimes(1)

    rerender(<ResultadoUnas resultado={resultado([una(null)], null)} fotoUrl="blob:segunda" />)
    expect(diseno()).toHaveAttribute('aria-expanded', 'false')
    expect(analizado()).toHaveAttribute('aria-expanded', 'false')
    expect(clinico()).toHaveAttribute('aria-expanded', 'false')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1][0].searchParams.has('forma')).toBe(false)
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
  })
})

describe('ResultadoUnas: primer_plano', () => {
  // Contrato de services/api: primer_plano lleva 0 manos y una sola una sin dedo, mano ni forma.
  const primerPlano: ResultadoAnalisis = {
    ...resultado([{ ...una(null), dedo: null, mano: null }], null),
    modo: 'primer_plano',
    manos: 0,
  }

  it('con dedo null no revienta y no pinta rótulo de dedo ni de mano', async () => {
    render(<ResultadoUnas resultado={primerPlano} fotoUrl="blob:x" />)
    expect(screen.getByRole('heading', { name: 'Encontramos 1 uña' })).toBeInTheDocument()
    await abrirAnalizado()
    expect(screen.getByAltText('Tu uña vista de cerca')).toBeInTheDocument()
    const tarjeta = screen.getByRole('listitem')
    expect(tarjeta).not.toHaveTextContent(/null|undefined|mano/i)
    // Ni rotulo ni forma por una: la tarjeta es solo el recorte.
    expect(tarjeta.querySelectorAll('p')).toHaveLength(0)
  })

  it('la forma sale de forma_unas tambien de cerca, y no dibuja el recuadro sobre la foto', () => {
    // La CNN de forma mira la foto entera: en primer_plano tambien puede reconocerla.
    render(<ResultadoUnas resultado={{ ...primerPlano, forma_unas: OVALADA }} fotoUrl="blob:x" />)
    expect(screen.getByTestId('forma-resumen')).toHaveTextContent('Ovalada')
    expect(screen.queryAllByTestId('forma-una')).toHaveLength(0)
    expect(document.querySelectorAll('polygon')).toHaveLength(0)
    expect(screen.getByAltText('Tu fotografía')).toBeInTheDocument()
    expect(screen.queryByText(/Los recuadros/)).not.toBeInTheDocument()
    expect(screen.getByText(/una sola uña vista de cerca/)).toBeInTheDocument()
    expect(screen.queryByText(/medimos su forma/)).not.toBeInTheDocument()
  })

  it('sin forma_unas de cerca dice que no pudo reconocerla', () => {
    render(<ResultadoUnas resultado={primerPlano} fotoUrl="blob:x" />)
    expect(screen.getByTestId('forma-resumen')).toHaveTextContent('No pudimos reconocer con seguridad')
  })

  it('mano_completa sigue dibujando recuadros y el rótulo del dedo', async () => {
    render(<ResultadoUnas resultado={resultado([una(null)], null)} fotoUrl="blob:x" />)
    await abrirAnalizado()
    expect(screen.getByAltText('Tu fotografía con las uñas marcadas')).toBeInTheDocument()
    expect(screen.getByAltText('Uña del dedo índice')).toBeInTheDocument()
    expect(screen.getByRole('listitem')).toHaveTextContent('Índice')
    expect(document.querySelectorAll('polygon')).toHaveLength(1)
    expect(screen.getByText(/Los recuadros/)).toBeInTheDocument()
  })
})
