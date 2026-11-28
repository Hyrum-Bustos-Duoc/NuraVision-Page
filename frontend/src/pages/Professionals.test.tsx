import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Professional, WeeklyAvailability } from '@/shared/types'
import Professionals from './Professionals'

/**
 * Listado publico de profesionales, tras quitarle el boton «Reservar»
 * (rama fix/profesionales-sin-reservar). Comprueba que la tarjeta no ofrece
 * esa accion, que conserva la unica salida que le queda y que las tres ramas
 * asincronas siguen pintando algo.
 *
 * SE RENDERIZA CON `renderToStaticMarkup`, NO CON TESTING LIBRARY. jsdom 30 no
 * arranca en el Node 20.17 de esta maquina (ver el comentario de
 * `vite.config.ts`: `require()` de un ESM, y despues `undici` pide
 * `webidl.util.markAsUncloneable`, que no existe hasta Node 21). Este
 * componente no tiene interaccion propia —solo pinta lo que le da el hook—,
 * asi que el marcado estatico alcanza para lo que hay que comprobar y el test
 * corre en el entorno `node` que ya usa el resto de la suite.
 */

const SIN_HORARIO: WeeklyAvailability = {
  0: { enabled: false, start: '10:00', end: '19:00', breaks: [] },
  1: { enabled: false, start: '10:00', end: '19:00', breaks: [] },
  2: { enabled: false, start: '10:00', end: '19:00', breaks: [] },
  3: { enabled: false, start: '10:00', end: '19:00', breaks: [] },
  4: { enabled: false, start: '10:00', end: '19:00', breaks: [] },
  5: { enabled: false, start: '10:00', end: '19:00', breaks: [] },
  6: { enabled: false, start: '10:00', end: '19:00', breaks: [] },
}

const CON_HORARIO: WeeklyAvailability = {
  ...SIN_HORARIO,
  1: { enabled: true, start: '10:00', end: '13:00', breaks: [] },
  2: { enabled: true, start: '10:00', end: '13:00', breaks: [] },
  3: { enabled: true, start: '10:00', end: '13:00', breaks: [] },
}

function profesional(id: string, nombre: string, horario: WeeklyAvailability): Professional {
  return {
    id,
    name: nombre,
    role: 'Manicurista',
    experienceYears: 0,
    bio: '',
    availability: horario,
    serviceIds: [],
  }
}

interface EstadoEquipo {
  equipo: Professional[]
  cargando: boolean
  error: string | null
}

let estado: EstadoEquipo = { equipo: [], cargando: false, error: null }

vi.mock('@/modules/profesionales/ui/useEquipoConAgenda', () => ({
  useEquipoConAgenda: () => estado,
}))

vi.mock('@/shared/state/AppState', () => ({
  useAppState: () => ({ bookings: [] }),
}))

function pintar(): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <Professionals />
    </MemoryRouter>,
  )
}

/** Texto visible, sin etiquetas: para buscar sin que estorbe el marcado. */
function texto(markup: string): string {
  return markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
}

beforeEach(() => {
  estado = { equipo: [], cargando: false, error: null }
})

describe('Professionals', () => {
  it('la tarjeta no ofrece reservar: ni boton, ni enlace, ni texto', () => {
    estado = { equipo: [profesional('1', 'Berenice', CON_HORARIO)], cargando: false, error: null }
    const markup = pintar()

    expect(texto(markup)).toContain('Berenice')
    // Ningun elemento accionable mas alla del enlace al perfil.
    expect(markup).not.toContain('<button')
    expect(texto(markup)).not.toMatch(/Reservar/i)
    expect(markup).not.toContain('href="/reservar"')
  })

  it('«Ver perfil» es la unica salida y apunta a la ficha', () => {
    estado = {
      equipo: [profesional('1', 'Berenice', CON_HORARIO), profesional('2', 'Carolina', CON_HORARIO)],
      cargando: false,
      error: null,
    }
    const markup = pintar()

    expect(markup).toContain('href="/profesionales/1"')
    expect(markup).toContain('href="/profesionales/2"')
    expect(markup.match(/<a /g)).toHaveLength(2)
  })

  it('sin horario publicado dice «Sin horas disponibles» en vez de dejar el hueco vacio', () => {
    estado = { equipo: [profesional('1', 'Berenice', SIN_HORARIO)], cargando: false, error: null }
    expect(texto(pintar())).toContain('Sin horas disponibles')
  })

  it('cargando, error y equipo vacio pintan cada uno su mensaje', () => {
    estado = { equipo: [], cargando: true, error: null }
    expect(texto(pintar())).toContain('Cargando el equipo')

    estado = { equipo: [], cargando: false, error: 'conexion caida' }
    const conError = texto(pintar())
    expect(conError).toContain('No pudimos cargar el equipo: conexion caida')
    // Un error no debe pintar ademas el vacio: son dos mensajes distintos.
    expect(conError).not.toContain('Todavía no hay profesionales publicados')

    estado = { equipo: [], cargando: false, error: null }
    expect(texto(pintar())).toContain('Todavía no hay profesionales publicados')
  })

  /**
   * Con el boton fuera, estos chips son lo unico que aporta la tarjeta, asi que
   * conviene que sigan pintandose.
   *
   * NO se fija de que fecha salen. Hoy se calculan desde `TODAY_ISO`, el "hoy"
   * del prototipo (2026-09-01), lo que etiqueta como «Hoy» un dia de
   * septiembre de 2026 pase el tiempo que pase. Es un fallo conocido y ajeno a
   * este cambio: afirmarlo aqui como correcto pondria rojo el arreglo legitimo
   * de quien lo corrija.
   */
  it('«Próximas horas» pinta sus chips cuando hay horario publicado', () => {
    estado = { equipo: [profesional('1', 'Berenice', CON_HORARIO)], cargando: false, error: null }
    const visible = texto(pintar())

    expect(visible).toContain('Próximas horas')
    expect(visible).not.toContain('Sin horas disponibles')
  })
})
