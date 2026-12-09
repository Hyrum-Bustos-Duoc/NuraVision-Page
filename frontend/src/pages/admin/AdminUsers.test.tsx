// @vitest-environment jsdom
import { render as renderCrudo, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToastProvider } from '@/shared/state/Toast'
import type { Profesional } from '@/modules/profesionales/domain/profesional.types'
import type { CambioDeRol, ResultadoCambioDeRol, Usuario } from '@/modules/usuarios/application'
import AdminUsers from './AdminUsers'

/** La pantalla avisa por toast, asi que necesita su proveedor para montarse. */
function render() {
  return renderCrudo(
    <ToastProvider>
      <AdminUsers />
    </ToastProvider>,
  )
}

/**
 * El panel de usuarios, con los repositorios reemplazados por dobles.
 *
 * Lo que se prueba no es que pinte una tabla: es que el rol haya dejado de ser
 * un campo del formulario de datos y sea una operacion propia, que llame a la
 * Edge Function con lo que corresponde, que avise de volver a entrar y que no
 * escriba nada cuando se cancela.
 */
const dobles = vi.hoisted(() => ({
  listar: vi.fn(),
  actualizar: vi.fn(),
  cambiarRol: vi.fn(),
  crear: vi.fn(),
  eliminar: vi.fn(),
}))

vi.mock('@/shared/infrastructure/supabase/client', () => ({ supabase: {} }))

vi.mock('@/modules/usuarios/infrastructure/supabase-usuario.repository', () => ({
  usuarioRepository: {
    listar: dobles.listar,
    actualizar: dobles.actualizar,
    eliminarPerfil: vi.fn(),
  },
}))

vi.mock('@/modules/usuarios/infrastructure/supabase-cuentas.repository', () => ({
  cuentasRepository: {
    crear: dobles.crear,
    eliminar: dobles.eliminar,
    cambiarRol: dobles.cambiarRol,
  },
}))

const PERSONAL = '00000000-0000-4000-8000-00000000000a'

vi.mock('@/modules/auth/ui/useAuth', () => ({
  useAuth: () => ({
    usuario: { id: PERSONAL, esStaff: true, email: 'jefa@nura.test' },
    cargando: false,
  }),
}))

const EQUIPO: Profesional[] = [
  ficha('1', 'Daniela Soto'),
  ficha('2', 'Berenice'),
  ficha('3', 'Ana Retirada', false),
]

vi.mock('@/modules/profesionales/ui/useEquipoGestion', () => ({
  useEquipoGestion: () => ({
    equipo: EQUIPO,
    cargando: false,
    error: null,
    guardando: false,
  }),
}))

function ficha(id: string, nombre: string, activo = true): Profesional {
  return {
    id,
    nombre,
    especialidad: 'Manicurista',
    avatarUrl: null,
    avatarEncuadre: null,
    activo,
    experienciaAnios: 3,
    biografia: null,
    categoria: 'unas',
  } as Profesional
}

function cuenta(parcial: Partial<Usuario>): Usuario {
  return {
    id: 'u-1',
    nombre: 'Camila Rojas',
    email: 'camila@correo.cl',
    telefono: '+56911111111',
    rol: 'cliente',
    profesionalId: null,
    fechaNacimiento: null,
    creadoEn: '2026-01-01T00:00:00Z',
    ...parcial,
  }
}

/** La respuesta coherente del servidor para un cambio que sale bien. */
function comoSiFuncionara(userId: string, cambio: CambioDeRol): ResultadoCambioDeRol {
  const ficha = cambio.rol === 'cliente' ? null : (cambio.profesionalId ?? null)
  return {
    userId,
    rol: cambio.rol,
    profesionalId: ficha,
    esStaff: cambio.rol === 'admin',
    fichaVinculada: ficha,
    aviso: null,
  }
}

const CLIENTA = cuenta({ id: 'u-1', nombre: 'Camila Rojas' })
const JEFA = cuenta({ id: PERSONAL, nombre: 'Jefa Nura', rol: 'admin', email: 'jefa@nura.test' })

beforeEach(() => {
  for (const d of Object.values(dobles)) d.mockReset()
  dobles.listar.mockResolvedValue([CLIENTA, JEFA])
  dobles.cambiarRol.mockImplementation(async (id: string, cambio: CambioDeRol) =>
    comoSiFuncionara(id, cambio),
  )
})

async function abrirRolDe(nombre: string) {
  const usuario = userEvent.setup()
  await waitFor(() => expect(screen.getByText(nombre)).toBeInTheDocument())
  await usuario.click(screen.getByRole('button', { name: `Cambiar el rol de ${nombre}` }))
  return usuario
}

describe('AdminUsers: el rol ya no es un campo del formulario de datos', () => {
  it('editar datos no ofrece ningun control de rol', async () => {
    render()
    const usuario = userEvent.setup()

    await waitFor(() => expect(screen.getByText('Camila Rojas')).toBeInTheDocument())
    await usuario.click(screen.getByRole('button', { name: 'Editar a Camila Rojas' }))

    expect(screen.getByRole('textbox', { name: /Nombre/ })).toBeInTheDocument()
    // El rol se muestra como dato, no como control.
    expect(screen.queryByRole('combobox', { name: /Rol/ })).not.toBeInTheDocument()
  })

  it('guardar datos envia nombre y telefono, y no el rol', async () => {
    dobles.actualizar.mockResolvedValue(cuenta({ nombre: 'Camila R.' }))
    render()
    const usuario = userEvent.setup()

    await waitFor(() => expect(screen.getByText('Camila Rojas')).toBeInTheDocument())
    await usuario.click(screen.getByRole('button', { name: 'Editar a Camila Rojas' }))
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(dobles.actualizar).toHaveBeenCalled())
    const [, datos] = dobles.actualizar.mock.calls[0] as [string, Record<string, unknown>]
    expect(Object.keys(datos).sort()).toEqual(['nombre', 'telefono'])
  })
})

describe('AdminUsers: cambio de rol', () => {
  it('nadie puede cambiar su propio rol: el boton esta deshabilitado', async () => {
    render()

    await waitFor(() => expect(screen.getByText('Jefa Nura')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Cambiar el rol de Jefa Nura' })).toBeDisabled()
  })

  it('ascender a profesional pide ficha y no deja guardar sin elegirla', async () => {
    render()
    const usuario = await abrirRolDe('Camila Rojas')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'profesional')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    expect(screen.getByRole('alert')).toHaveTextContent(/ficha del equipo/)
    expect(dobles.cambiarRol).not.toHaveBeenCalled()
  })

  it('solo ofrece fichas sin cuenta, y marca las desactivadas', async () => {
    // Berenice (ficha 2) ya tiene cuenta: no debe aparecer.
    dobles.listar.mockResolvedValue([
      CLIENTA,
      JEFA,
      cuenta({ id: 'u-9', nombre: 'Berenice Cuenta', rol: 'profesional', profesionalId: '2' }),
    ])
    render()
    const usuario = await abrirRolDe('Camila Rojas')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'profesional')

    const selector = screen.getByRole('combobox', { name: /Ficha del equipo/ })
    expect(selector).toHaveTextContent('Daniela Soto')
    expect(selector).toHaveTextContent('Ana Retirada (desactivada)')
    expect(selector).not.toHaveTextContent('Berenice')
  })

  it('sin fichas libres, ofrece la salida de crear una', async () => {
    dobles.listar.mockResolvedValue([
      CLIENTA,
      JEFA,
      cuenta({ id: 'u-7', nombre: 'A', rol: 'profesional', profesionalId: '1' }),
      cuenta({ id: 'u-8', nombre: 'B', rol: 'profesional', profesionalId: '2' }),
      cuenta({ id: 'u-9', nombre: 'C', rol: 'profesional', profesionalId: '3' }),
    ])
    render()
    const usuario = await abrirRolDe('Camila Rojas')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'profesional')

    expect(screen.getByText(/Crea una ficha nueva/)).toBeInTheDocument()
  })

  it('ascenso correcto: llama a la funcion y avisa de volver a entrar', async () => {
    render()
    const usuario = await abrirRolDe('Camila Rojas')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'profesional')
    await usuario.selectOptions(screen.getByRole('combobox', { name: /Ficha del equipo/ }), '1')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    await waitFor(() =>
      expect(dobles.cambiarRol).toHaveBeenCalledWith('u-1', {
        rol: 'profesional',
        profesionalId: '1',
      }),
    )
    // El criterio que importa: sin este aviso, el personal cree que no funciono.
    await waitFor(() =>
      expect(screen.getByText(/cerrar sesión y volver a entrar/i)).toBeInTheDocument(),
    )
  })

  it('un ascenso que no quita nada no pasa por la confirmacion', async () => {
    render()
    const usuario = await abrirRolDe('Camila Rojas')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'admin')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    await waitFor(() => expect(dobles.cambiarRol).toHaveBeenCalledWith('u-1', { rol: 'admin' }))
  })
})

describe('AdminUsers: el descenso se confirma y dice que se pierde', () => {
  const ADMIN_OTRA = cuenta({ id: 'u-2', nombre: 'Otra Jefa', rol: 'admin' })

  beforeEach(() => {
    dobles.listar.mockResolvedValue([ADMIN_OTRA, JEFA])
  })

  it('nombra el acceso que se retira y no escribe hasta confirmar', async () => {
    render()
    const usuario = await abrirRolDe('Otra Jefa')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'cliente')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    expect(screen.getByText(/panel de administración/)).toBeInTheDocument()
    expect(dobles.cambiarRol).not.toHaveBeenCalled()

    await usuario.click(screen.getByRole('button', { name: 'Sí, cambiar el rol' }))
    await waitFor(() => expect(dobles.cambiarRol).toHaveBeenCalledWith('u-2', { rol: 'cliente' }))
  })

  it('cancelar la confirmacion no llama a la funcion', async () => {
    render()
    const usuario = await abrirRolDe('Otra Jefa')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'cliente')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(dobles.cambiarRol).not.toHaveBeenCalled()
    // Vuelve al formulario, no se cierra: lo elegido no se pierde.
    expect(screen.getByRole('combobox', { name: /Rol nuevo/ })).toBeInTheDocument()
  })

  it('al perder la ficha, lo dice tambien', async () => {
    dobles.listar.mockResolvedValue([
      cuenta({ id: 'u-3', nombre: 'Pro Baja', rol: 'profesional', profesionalId: '1' }),
      JEFA,
    ])
    render()
    const usuario = await abrirRolDe('Pro Baja')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'cliente')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    expect(screen.getByText(/su agenda y su horario/)).toBeInTheDocument()
  })
})

describe('AdminUsers: las tres ramas del cambio de rol', () => {
  it('en curso: el boton se deshabilita y lo dice', async () => {
    let soltar: (r: ResultadoCambioDeRol) => void = () => {}
    dobles.cambiarRol.mockImplementation(
      () => new Promise<ResultadoCambioDeRol>((resolve) => (soltar = resolve)),
    )

    render()
    const usuario = await abrirRolDe('Camila Rojas')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'admin')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    const enCurso = await screen.findByRole('button', { name: 'Cambiando…' })
    expect(enCurso).toBeDisabled()

    soltar(comoSiFuncionara('u-1', { rol: 'admin' }))
  })

  /**
   * El motivo del servidor, no uno generico. «Esa ficha ya tiene cuenta» y «la
   * ficha no existe» se arreglan de formas distintas, y un mensaje unico
   * obligaria a adivinar cual de las dos es.
   */
  it('error: pinta el motivo que devolvio el servidor', async () => {
    dobles.cambiarRol.mockRejectedValue(
      new Error('La ficha de Berenice ya tiene una cuenta vinculada.'),
    )

    render()
    const usuario = await abrirRolDe('Camila Rojas')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'admin')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    expect(await screen.findByText('La ficha de Berenice ya tiene una cuenta vinculada.')).toBeInTheDocument()
  })

  it('exito con ficha desactivada: muestra el aviso del servidor junto al de la sesion', async () => {
    dobles.cambiarRol.mockResolvedValue({
      userId: 'u-1',
      rol: 'profesional',
      profesionalId: '3',
      esStaff: false,
      fichaVinculada: '3',
      aviso: 'La ficha de Ana Retirada esta desactivada: no se ofrece para reservar.',
    } satisfies ResultadoCambioDeRol)

    render()
    const usuario = await abrirRolDe('Camila Rojas')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'profesional')
    await usuario.selectOptions(screen.getByRole('combobox', { name: /Ficha del equipo/ }), '3')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    expect(await screen.findByText(/desactivada/)).toBeInTheDocument()
  })

  /**
   * El fallo que no se ve: GoTrue fusiona las claves de `app_metadata`, asi que
   * un descenso mal construido responde 200 dejando la marca anterior. El caso
   * de uso lo detecta comparando lo releido, y la pantalla tiene que contarlo.
   */
  it('el servidor dice 200 pero deja el permiso anterior: se informa como fallo', async () => {
    dobles.listar.mockResolvedValue([cuenta({ id: 'u-2', nombre: 'Otra Jefa', rol: 'admin' }), JEFA])
    dobles.cambiarRol.mockResolvedValue({
      userId: 'u-2',
      rol: 'cliente',
      profesionalId: null,
      esStaff: true,
      fichaVinculada: null,
      aviso: null,
    } satisfies ResultadoCambioDeRol)

    render()
    const usuario = await abrirRolDe('Otra Jefa')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'cliente')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))
    await usuario.click(screen.getByRole('button', { name: 'Sí, cambiar el rol' }))

    expect(await screen.findByText(/permiso distinto del pedido/)).toBeInTheDocument()
  })
})

/**
 * Casos limite anadidos por QA (tareas 6.2 y 6.3).
 *
 * No repiten los de arriba: cada uno recorre una rama que ninguno de los otros
 * toca —la carrera por la misma ficha, la coexistencia de las dos marcas y el
 * vinculo que apunta a una ficha borrada—.
 */
describe('AdminUsers: carrera por la misma ficha', () => {
  /**
   * El selector solo ofrece fichas libres SEGUN LA LISTA CARGADA, que puede
   * tener minutos. Si dos personas del personal asignan la misma ficha a la vez,
   * la segunda llega con la lista vieja y es el servidor quien rechaza. Lo que
   * se comprueba aqui: que ese rechazo no se lea como exito, que no se pinte un
   * mensaje generico y que el modal siga abierto para poder elegir otra.
   */
  it('la ficha se ocupa entre medias: el motivo del servidor, y el modal no se cierra', async () => {
    dobles.cambiarRol.mockRejectedValue(
      new Error(
        'La ficha de Daniela Soto ya tiene una cuenta vinculada. Desvincula esa cuenta primero, o crea una ficha nueva.',
      ),
    )

    render()
    const usuario = await abrirRolDe('Camila Rojas')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'profesional')
    await usuario.selectOptions(screen.getByRole('combobox', { name: /Ficha del equipo/ }), '1')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    expect(await screen.findByText(/ya tiene una cuenta vinculada/)).toBeInTheDocument()
    expect(screen.queryByText(/ahora es profesional/)).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Ficha del equipo/ })).toBeInTheDocument()
  })
})

describe('AdminUsers: administración y ficha propia conviven (6.3)', () => {
  /**
   * La spec lo exige: «una cuenta SHALL poder tener a la vez es_staff y una
   * ficha vinculada», y MUST NOT tratarse como un estado invalido. Aqui se
   * comprueba que el panel lo deja expresar y que las dos cosas viajan juntas;
   * que la base conceda las dos depende de 0007 y 0009 y no se prueba aqui.
   */
  it('a una cuenta de administración se le puede vincular una ficha libre', async () => {
    dobles.listar.mockResolvedValue([cuenta({ id: 'u-2', nombre: 'Otra Jefa', rol: 'admin' }), JEFA])

    render()
    const usuario = await abrirRolDe('Otra Jefa')

    // El rol ya es 'admin': solo se le agrega la ficha, sin confirmacion de
    // perdida, porque no pierde nada.
    await usuario.selectOptions(screen.getByRole('combobox', { name: /Ficha del equipo/ }), '1')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    await waitFor(() =>
      expect(dobles.cambiarRol).toHaveBeenCalledWith('u-2', { rol: 'admin', profesionalId: '1' }),
    )
    expect(screen.queryByRole('button', { name: 'Sí, cambiar el rol' })).not.toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByText(/cerrar sesión y volver a entrar/i)).toBeInTheDocument(),
    )
  })

  it('su ficha deja de ofrecerse a las demás cuentas', async () => {
    dobles.listar.mockResolvedValue([
      CLIENTA,
      JEFA,
      cuenta({ id: 'u-2', nombre: 'Jefa Que Atiende', rol: 'admin', profesionalId: '1' }),
    ])

    render()
    const usuario = await abrirRolDe('Camila Rojas')
    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'profesional')

    const selector = screen.getByRole('combobox', { name: /Ficha del equipo/ })
    expect(selector).not.toHaveTextContent('Daniela Soto')
    expect(selector).toHaveTextContent('Berenice')
  })

  it('quitarle la ficha a una cuenta de administración avisa de lo que pierde', async () => {
    dobles.listar.mockResolvedValue([
      cuenta({ id: 'u-2', nombre: 'Jefa Que Atiende', rol: 'admin', profesionalId: '1' }),
      JEFA,
    ])

    render()
    const usuario = await abrirRolDe('Jefa Que Atiende')
    await usuario.selectOptions(screen.getByRole('combobox', { name: /Ficha del equipo/ }), '')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    expect(await screen.findByText(/su agenda y su horario/)).toBeInTheDocument()
    // Sigue siendo administración: lo que se retira es la ficha, no el panel.
    expect(screen.queryByText(/acceso al panel de administración/)).not.toBeInTheDocument()
    expect(dobles.cambiarRol).not.toHaveBeenCalled()

    await usuario.click(screen.getByRole('button', { name: 'Sí, cambiar el rol' }))
    await waitFor(() => expect(dobles.cambiarRol).toHaveBeenCalledWith('u-2', { rol: 'admin' }))
  })
})

/**
 * Datos sucios reales del proyecto, anotados en la propuesta: una cuenta
 * apuntando a una ficha que ya no existe (`perfiles.profesional_id` no tiene
 * clave foranea, 0010:65-67). Son los primeros casos que este flujo tiene que
 * poder resolver desde el panel.
 */
describe('AdminUsers: vínculo que apunta a una ficha borrada', () => {
  const COLGANDO = cuenta({
    id: 'u-p',
    nombre: 'Paula Colgando',
    rol: 'profesional',
    profesionalId: '8',
  })

  beforeEach(() => {
    dobles.listar.mockResolvedValue([COLGANDO, JEFA])
  })

  it('se la puede descender a clienta, que es la salida del caso', async () => {
    render()
    const usuario = await abrirRolDe('Paula Colgando')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Rol nuevo/ }), 'cliente')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))
    await usuario.click(screen.getByRole('button', { name: 'Sí, cambiar el rol' }))

    await waitFor(() => expect(dobles.cambiarRol).toHaveBeenCalledWith('u-p', { rol: 'cliente' }))
  })

  it('o reasignarla a una ficha que si existe', async () => {
    render()
    const usuario = await abrirRolDe('Paula Colgando')

    await usuario.selectOptions(screen.getByRole('combobox', { name: /Ficha del equipo/ }), '2')
    await usuario.click(screen.getByRole('button', { name: 'Cambiar el rol' }))

    // Pierde la ficha 8 (que ya no existe) y gana la 2: hay confirmacion.
    await usuario.click(screen.getByRole('button', { name: 'Sí, cambiar el rol' }))
    await waitFor(() =>
      expect(dobles.cambiarRol).toHaveBeenCalledWith('u-p', {
        rol: 'profesional',
        profesionalId: '2',
      }),
    )
  })

  /**
   * Vinculo colgando: la cuenta apunta a una ficha que ya no esta en el equipo.
   *
   * Encontrado por nv-qa el 2026-12-09 y arreglado el mismo dia. Lo que hacia
   * antes: el estado arrancaba en '8', el `select` lo pintaba en blanco porque no
   * hay opcion con ese valor, y con el estado y la pantalla discrepando
   * `sinCambio` daba verdadero y «Cambiar el rol» quedaba deshabilitado sin
   * explicacion, justo en la unica cuenta que este flujo existe para arreglar.
   *
   * El caso es real: `paula@estudionura.cl` apunta a la ficha 8 y en
   * `profesionales` hay 7 filas.
   */
  it('con la ficha vinculada borrada, el modal lo dice y deja actuar', async () => {
    render()
    await abrirRolDe('Paula Colgando')

    // El estado coincide con lo que se ve: ninguna ficha elegida.
    expect(screen.getByRole('combobox', { name: /Ficha del equipo/ })).toHaveValue('')
    // Y se nombra el problema en vez de dejar el modal mudo.
    expect(screen.getByRole('alert')).toHaveTextContent(/La ficha 8 ya no existe/)
    expect(screen.getByRole('button', { name: 'Cambiar el rol' })).toBeEnabled()
  })
})
