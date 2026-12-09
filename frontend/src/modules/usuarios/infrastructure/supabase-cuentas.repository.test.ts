import { cuentasRepository } from './supabase-cuentas.repository'

/**
 * Lo que ve el personal cuando la Edge Function `admin-cuentas` responde con
 * error.
 *
 * Se usa el cliente REAL de supabase-js con `fetch` simulado, no un doble de
 * `functions.invoke`: lo que se prueba es como la libreria entrega un no-2xx
 * (`FunctionsHttpError`, `data: null`, cuerpo en `error.context`), que es justo
 * lo que un doble escrito a mano daria por supuesto.
 */
const respuesta = vi.hoisted(() => ({ status: 200, cuerpo: {} as unknown }))

vi.mock('@/shared/infrastructure/supabase/client', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  return {
    supabase: createClient('https://qa.supabase.co', 'anon-falsa', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: async () =>
          new Response(JSON.stringify(respuesta.cuerpo), {
            status: respuesta.status,
            headers: { 'Content-Type': 'application/json' },
          }),
      },
    }),
  }
})

const ALTA = {
  email: 'camila@correo.cl',
  password: 'secreta1',
  nombre: 'Camila',
  telefono: '',
  rol: 'cliente' as const,
}

const CUENTA = '00000000-0000-4000-8000-000000000009'

describe('EdgeCuentasRepository: motivo del fallo', () => {
  /**
   * Guarda: fija que el cuerpo de un no-2xx SI llega a la pantalla.
   *
   * Sustituye al guarda anterior, que fijaba el sintoma del bug contrario —el
   * mensaje generico de la libreria— mientras `motivo()` solo miraba `data`.
   * Arreglado el 2026-12-09: ahora lee `error.context`, que es donde
   * `functions.invoke` deja el `Response` cuando la respuesta no es 2xx.
   */
  it('guarda: un no-2xx ya no se ve como el mensaje generico de la libreria', async () => {
    respuesta.status = 422
    respuesta.cuerpo = { error: 'x' }
    await expect(cuentasRepository.crear(ALTA)).rejects.not.toThrow(
      'Edge Function returned a non-2xx status code',
    )
  })

  it('correo ya registrado (422): muestra el motivo que devuelve la funcion', async () => {
    respuesta.status = 422
    respuesta.cuerpo = { error: 'A user with this email address has already been registered' }
    await expect(cuentasRepository.crear(ALTA)).rejects.toThrow(/already been registered/)
  })

  it('sesion sin es_staff (403): muestra el motivo que devuelve la funcion', async () => {
    respuesta.status = 403
    respuesta.cuerpo = { error: 'Se requieren permisos de personal del estudio.' }
    await expect(cuentasRepository.eliminar(CUENTA)).rejects.toThrow(
      'Se requieren permisos de personal del estudio.',
    )
  })

  it('funcion sin desplegar (404): explica que hay que desplegarla', async () => {
    respuesta.status = 404
    respuesta.cuerpo = { code: 'NOT_FOUND', message: 'Requested function was not found' }
    await expect(cuentasRepository.crear(ALTA)).rejects.toThrow(/no está desplegada/)
  })

  it('alta correcta: devuelve el id de la cuenta', async () => {
    respuesta.status = 200
    respuesta.cuerpo = { userId: 'u-1', email: ALTA.email, rol: 'cliente' }
    await expect(cuentasRepository.crear(ALTA)).resolves.toBe('u-1')
  })
})

describe('EdgeCuentasRepository.cambiarRol', () => {
  it('funcion sin desplegar (404): explica que hay que desplegarla', async () => {
    respuesta.status = 404
    respuesta.cuerpo = { code: 'NOT_FOUND', message: 'Requested function was not found' }
    await expect(cuentasRepository.cambiarRol(CUENTA, { rol: 'cliente' })).rejects.toThrow(
      /no está desplegada/,
    )
  })

  it('ficha ya tomada: muestra el motivo del servidor, no uno generico', async () => {
    respuesta.status = 400
    respuesta.cuerpo = { error: 'La ficha de Berenice ya tiene una cuenta vinculada.' }
    await expect(
      cuentasRepository.cambiarRol(CUENTA, { rol: 'profesional', profesionalId: '2' }),
    ).rejects.toThrow(/ya tiene una cuenta vinculada/)
  })

  it('ascenso: devuelve las dos marcas tal como el servidor dice que quedaron', async () => {
    respuesta.status = 200
    respuesta.cuerpo = {
      userId: CUENTA,
      rol: 'profesional',
      profesionalId: 4,
      esStaff: null,
      fichaVinculada: 4,
      aviso: null,
    }

    await expect(
      cuentasRepository.cambiarRol(CUENTA, { rol: 'profesional', profesionalId: '4' }),
    ).resolves.toEqual({
      userId: CUENTA,
      rol: 'profesional',
      // El id vuelve como string: la base lo tiene como bigint y el dominio
      // trabaja con strings, igual que en `Usuario.profesionalId`.
      profesionalId: '4',
      esStaff: false,
      fichaVinculada: '4',
      aviso: null,
    })
  })

  it('descenso: la marca de personal retirada llega como false, no como null', async () => {
    respuesta.status = 200
    respuesta.cuerpo = {
      userId: CUENTA,
      rol: 'cliente',
      profesionalId: null,
      esStaff: null,
      fichaVinculada: null,
      aviso: null,
    }

    const resultado = await cuentasRepository.cambiarRol(CUENTA, { rol: 'cliente' })
    expect(resultado.esStaff).toBe(false)
    expect(resultado.fichaVinculada).toBeNull()
  })

  /**
   * Las cuentas antiguas guardan `es_staff` como la cadena 'true' y no como el
   * booleano. `public.es_staff()` las acepta (0007), asi que esta capa tiene que
   * aceptarlas igual: si no, el panel diria que una administradora de verdad no
   * lo es, y el caso de uso rechazaria un ascenso que si se guardo.
   */
  it('es_staff como cadena: se normaliza con el mismo criterio que la base', async () => {
    respuesta.status = 200
    respuesta.cuerpo = {
      userId: CUENTA,
      rol: 'admin',
      profesionalId: null,
      esStaff: 'TRUE',
      fichaVinculada: null,
      aviso: null,
    }

    const resultado = await cuentasRepository.cambiarRol(CUENTA, { rol: 'admin' })
    expect(resultado.esStaff).toBe(true)
  })

  it('aviso de ficha desactivada: se conserva para que la pantalla lo muestre', async () => {
    respuesta.status = 200
    respuesta.cuerpo = {
      userId: CUENTA,
      rol: 'profesional',
      profesionalId: 7,
      esStaff: null,
      fichaVinculada: 7,
      aviso: 'La ficha de Ana esta desactivada: no se ofrece para reservar.',
    }

    const resultado = await cuentasRepository.cambiarRol(CUENTA, {
      rol: 'profesional',
      profesionalId: '7',
    })
    expect(resultado.aviso).toMatch(/desactivada/)
  })
})
