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

describe('EdgeCuentasRepository: motivo del fallo', () => {
  // Guarda: fija el sintoma actual. Si el mock de fetch o el cliente se rompen, el error seria
  // otro y los it.fails de abajo pasarian en verde sin probar nada.
  // Al arreglar motivo() este guarda pasa a rojo a proposito: actualizarlo o quitarlo junto con los it.fails.
  it('guarda: hoy un no-2xx llega con el mensaje generico de la libreria', async () => {
    respuesta.status = 422
    respuesta.cuerpo = { error: 'x' }
    await expect(cuentasRepository.crear(ALTA)).rejects.toThrow('Edge Function returned a non-2xx status code')
  })

  // BUG CONOCIDO (nv-qa 2026-12-04): motivo() solo mira data y el cuerpo queda en error.context. Quitar it.fails al arreglarlo.
  it.fails('correo ya registrado (422): muestra el motivo que devuelve la funcion', async () => {
    respuesta.status = 422
    respuesta.cuerpo = { error: 'A user with this email address has already been registered' }
    await expect(cuentasRepository.crear(ALTA)).rejects.toThrow(/already been registered/)
  })

  // BUG CONOCIDO (nv-qa 2026-12-04): motivo() solo mira data y el cuerpo queda en error.context. Quitar it.fails al arreglarlo.
  it.fails('sesion sin es_staff (403): muestra el motivo que devuelve la funcion', async () => {
    respuesta.status = 403
    respuesta.cuerpo = { error: 'Se requieren permisos de personal del estudio.' }
    await expect(cuentasRepository.eliminar('00000000-0000-4000-8000-000000000009')).rejects.toThrow(
      'Se requieren permisos de personal del estudio.',
    )
  })

  // BUG CONOCIDO (nv-qa 2026-12-04): motivo() solo mira data y el cuerpo queda en error.context. Quitar it.fails al arreglarlo.
  it.fails('funcion sin desplegar (404): explica que hay que desplegarla', async () => {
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
