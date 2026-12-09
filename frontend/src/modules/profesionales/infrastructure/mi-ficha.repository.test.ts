import { profesionalRepository } from './supabase-profesional.repository'
import { actualizarMiFicha } from '../application'

/**
 * La escritura de la ficha propia, que va por `actualizar_mi_ficha` (0030).
 *
 * Lo que importa comprobar es exactamente lo que la base garantiza: que se
 * envian TRES argumentos y ninguno mas. Si alguien añadiera `activo` o
 * `especialidad` al objeto, la base lo ignoraria —la funcion fija las columnas
 * en su cuerpo—, asi que el test es la unica señal temprana de que el front
 * intenta algo que no puede hacer.
 */
const rpc = vi.fn()

vi.mock('@/shared/infrastructure/supabase/client', () => ({
  supabase: { rpc: (nombre: string, args: unknown) => rpc(nombre, args) },
}))

const ENCUADRE = { x: 10, y: -5, zoom: 1.4 }

beforeEach(() => rpc.mockReset())

describe('actualizarMiFicha: lo que viaja a la base', () => {
  it('llama a actualizar_mi_ficha con los tres argumentos y nada mas', async () => {
    rpc.mockResolvedValue({
      data: [{ biografia: 'Diez años de oficio.', avatar_url: 'https://x/y.webp', avatar_encuadre: ENCUADRE }],
      error: null,
    })

    await actualizarMiFicha(profesionalRepository, {
      biografia: 'Diez años de oficio.',
      avatarUrl: 'https://x/y.webp',
      avatarEncuadre: ENCUADRE,
    })

    const [nombre, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(nombre).toBe('actualizar_mi_ficha')
    expect(Object.keys(args).sort()).toEqual(['p_avatar_encuadre', 'p_avatar_url', 'p_biografia'])
    expect(args).toEqual({
      p_biografia: 'Diez años de oficio.',
      p_avatar_url: 'https://x/y.webp',
      p_avatar_encuadre: ENCUADRE,
    })
  })

  it('la resena vacia viaja como null, no como cadena vacia', async () => {
    rpc.mockResolvedValue({ data: [{ biografia: null, avatar_url: null, avatar_encuadre: null }], error: null })

    await actualizarMiFicha(profesionalRepository, {
      biografia: '   ',
      avatarUrl: '',
      avatarEncuadre: null,
    })

    expect(rpc.mock.calls[0][1]).toEqual({
      p_biografia: null,
      p_avatar_url: null,
      p_avatar_encuadre: null,
    })
  })

  /**
   * `null` en el encuadre NO es un vacio que corregir: es lo que hay que
   * escribir al cambiar la foto, porque un encuadre calculado para otra imagen
   * recorta por donde no debe.
   */
  it('el encuadre null se envia tal cual', async () => {
    rpc.mockResolvedValue({
      data: [{ biografia: 'x', avatar_url: 'https://x/nueva.webp', avatar_encuadre: null }],
      error: null,
    })

    const guardado = await actualizarMiFicha(profesionalRepository, {
      biografia: 'x',
      avatarUrl: 'https://x/nueva.webp',
      avatarEncuadre: null,
    })

    expect(rpc.mock.calls[0][1]).toMatchObject({ p_avatar_encuadre: null })
    expect(guardado.avatarEncuadre).toBeNull()
  })

  it('una resena mas larga que el tope no sale de casa', async () => {
    await expect(
      actualizarMiFicha(profesionalRepository, {
        biografia: 'a'.repeat(2001),
        avatarUrl: null,
        avatarEncuadre: null,
      }),
    ).rejects.toThrow(/2.000 caracteres/)

    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('actualizarMiFicha: los rechazos de la base', () => {
  it('P0001 llega con el mensaje de la base tal cual', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: {
        code: 'P0001',
        message: 'Tu cuenta no tiene una ficha del equipo vinculada. Pídele al estudio que la vincule.',
      },
    })

    await expect(
      actualizarMiFicha(profesionalRepository, { biografia: 'x', avatarUrl: null, avatarEncuadre: null }),
    ).rejects.toThrow(
      'Tu cuenta no tiene una ficha del equipo vinculada. Pídele al estudio que la vincule.',
    )
  })

  /**
   * Un 42883 es «la migracion 0030 no esta aplicada». A la profesional no le
   * dice nada que pueda hacer, asi que se traduce; el mensaje de la base no
   * desaparece, aparece en la consola del navegador.
   */
  it('cualquier otro error se traduce a algo accionable', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '42883', message: 'function public.actualizar_mi_ficha(...) does not exist' },
    })

    await expect(
      actualizarMiFicha(profesionalRepository, { biografia: 'x', avatarUrl: null, avatarEncuadre: null }),
    ).rejects.toThrow('No pudimos guardar tu ficha. Inténtalo de nuevo.')
  })

  /**
   * `returns table` con arreglo vacio: PostgREST no da error, pero nada
   * confirma que se haya escrito. Decir «guardado» ahi es el fallo que este
   * cambio viene a quitar de la aplicacion, no a repetir.
   */
  it('arreglo vacio es un error, no un exito', async () => {
    rpc.mockResolvedValue({ data: [], error: null })

    await expect(
      actualizarMiFicha(profesionalRepository, { biografia: 'x', avatarUrl: null, avatarEncuadre: null }),
    ).rejects.toThrow('La base no confirmó el cambio. Inténtalo de nuevo.')
  })
})
