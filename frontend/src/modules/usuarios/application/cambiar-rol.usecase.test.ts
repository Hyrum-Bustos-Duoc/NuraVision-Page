import { cambiarRol } from './cambiar-rol.usecase'
import type { CuentasRepository } from '../domain/usuario.repository'
import type { CambioDeRol, ResultadoCambioDeRol } from '../domain/usuario.types'

/**
 * El cambio de rol: lo que se rechaza sin salir de casa, y lo que se comprueba
 * de la respuesta del servidor.
 *
 * Lo que importa de los rechazos no es solo el mensaje: es que el repositorio NO
 * se llame. Un rechazo que ya escribio no es un rechazo.
 */
const PERSONAL = '00000000-0000-4000-8000-00000000000a'
const OTRA = '00000000-0000-4000-8000-00000000000b'

function repoQue(devuelve: Partial<ResultadoCambioDeRol> = {}) {
  const cambiarRolMock = vi.fn(
    async (userId: string, cambio: CambioDeRol): Promise<ResultadoCambioDeRol> => ({
      userId,
      rol: cambio.rol,
      profesionalId: cambio.rol === 'cliente' ? null : (cambio.profesionalId ?? null),
      esStaff: cambio.rol === 'admin',
      fichaVinculada: cambio.rol === 'cliente' ? null : (cambio.profesionalId ?? null),
      aviso: null,
      ...devuelve,
    }),
  )

  const repo: CuentasRepository = {
    crear: vi.fn(),
    eliminar: vi.fn(),
    cambiarRol: cambiarRolMock,
  }

  return { repo, cambiarRolMock }
}

describe('cambiarRol: lo que se rechaza antes de la red', () => {
  it('un rol que no existe se rechaza y no llega al repositorio', async () => {
    const { repo, cambiarRolMock } = repoQue()

    await expect(
      cambiarRol(repo, OTRA, { rol: 'dueña' } as unknown as CambioDeRol, PERSONAL),
    ).rejects.toThrow('Ese rol no existe.')

    expect(cambiarRolMock).not.toHaveBeenCalled()
  })

  it('ascender a profesional sin ficha se rechaza y no llega al repositorio', async () => {
    const { repo, cambiarRolMock } = repoQue()

    await expect(
      cambiarRol(repo, OTRA, { rol: 'profesional' } as unknown as CambioDeRol, PERSONAL),
    ).rejects.toThrow(/ficha del equipo/)

    expect(cambiarRolMock).not.toHaveBeenCalled()
  })

  it('cambiarse el rol a si misma se rechaza y no llega al repositorio', async () => {
    const { repo, cambiarRolMock } = repoQue()

    await expect(cambiarRol(repo, PERSONAL, { rol: 'cliente' }, PERSONAL)).rejects.toThrow(
      /No puedes cambiar tu propio rol/,
    )

    expect(cambiarRolMock).not.toHaveBeenCalled()
  })

  it('sin cuenta destino se rechaza y no llega al repositorio', async () => {
    const { repo, cambiarRolMock } = repoQue()

    await expect(cambiarRol(repo, '  ', { rol: 'cliente' }, PERSONAL)).rejects.toThrow(
      /Falta la cuenta/,
    )

    expect(cambiarRolMock).not.toHaveBeenCalled()
  })

  it('descender a OTRA cuenta de personal si se permite', async () => {
    const { repo, cambiarRolMock } = repoQue()

    await expect(cambiarRol(repo, OTRA, { rol: 'cliente' }, PERSONAL)).resolves.toMatchObject({
      rol: 'cliente',
    })

    expect(cambiarRolMock).toHaveBeenCalledWith(OTRA, { rol: 'cliente' })
  })
})

describe('cambiarRol: se comprueba lo que el servidor dice que quedo', () => {
  it('ascenso a profesional: devuelve el resultado con su ficha', async () => {
    const { repo } = repoQue()

    await expect(
      cambiarRol(repo, OTRA, { rol: 'profesional', profesionalId: '4' }, PERSONAL),
    ).resolves.toMatchObject({ rol: 'profesional', fichaVinculada: '4', esStaff: false })
  })

  /**
   * El caso que justifica toda la comprobacion: GoTrue fusiona las claves de
   * `app_metadata`, asi que un descenso mal construido responde 200 dejando la
   * marca anterior en pie. Sin esto, el panel diria «ya es clienta» de una
   * cuenta que sigue entrando al panel de administracion.
   */
  it('descenso que deja es_staff en pie: falla en vez de decir que se hizo', async () => {
    const { repo } = repoQue({ esStaff: true })

    await expect(cambiarRol(repo, OTRA, { rol: 'cliente' }, PERSONAL)).rejects.toThrow(
      /guardó un permiso distinto del pedido/,
    )
  })

  it('descenso que deja la ficha en pie: falla igual', async () => {
    const { repo } = repoQue({ fichaVinculada: '4' })

    await expect(cambiarRol(repo, OTRA, { rol: 'cliente' }, PERSONAL)).rejects.toThrow(
      /guardó un permiso distinto del pedido/,
    )
  })

  it('ascenso a profesional que ademas deja es_staff: falla', async () => {
    const { repo } = repoQue({ esStaff: true })

    await expect(
      cambiarRol(repo, OTRA, { rol: 'profesional', profesionalId: '4' }, PERSONAL),
    ).rejects.toThrow(/guardó un permiso distinto del pedido/)
  })

  /**
   * La coexistencia deliberada: quien dirige el estudio y ademas atiende tiene
   * `es_staff` Y ficha. No es un estado invalido y no debe dispararse el error.
   */
  it('admin CON ficha es valido y no se trata como permiso distinto', async () => {
    const { repo } = repoQue()

    await expect(
      cambiarRol(repo, OTRA, { rol: 'admin', profesionalId: '4' }, PERSONAL),
    ).resolves.toMatchObject({ esStaff: true, fichaVinculada: '4' })
  })

  it('admin sin ficha queda sin ficha', async () => {
    const { repo } = repoQue()

    await expect(cambiarRol(repo, OTRA, { rol: 'admin' }, PERSONAL)).resolves.toMatchObject({
      esStaff: true,
      fichaVinculada: null,
    })
  })
})
