import { supabase } from '@/shared/infrastructure/supabase/client'
import type { CuentasRepository } from '../domain/usuario.repository'
import type {
  CambioDeRol,
  NuevaCuenta,
  ResultadoCambioDeRol,
  UsuarioRol,
} from '../domain/usuario.types'

/**
 * Lo que devuelve la funcion al cambiar el rol, antes de normalizar.
 *
 * Los tipos son anchos a proposito: viene de la red. `esStaff` y
 * `fichaVinculada` son los metadatos RELEIDOS del servidor, y pueden traer la
 * forma que tenga la cuenta —`true`, `null`, o la cadena 'true' en las
 * antiguas—, no la que esta capa preferiria.
 */
interface RespuestaCambioRol {
  rol: UsuarioRol
  profesionalId: number | string | null
  esStaff: unknown
  fichaVinculada: number | string | null
  aviso: string | null
}

/**
 * Crear y eliminar cuentas, via la Edge Function `admin-cuentas`.
 *
 * No hay forma de hacerlo desde el navegador: las dos operaciones exigen la
 * service_role key, que salta todas las politicas de RLS y por eso no puede
 * viajar en el bundle. La funcion la guarda como secreto del proyecto y
 * comprueba `es_staff` antes de actuar.
 *
 * Ver `supabase/functions/admin-cuentas/index.ts`, que ademas explica el
 * despliegue.
 */
const FUNCION = 'admin-cuentas'

const SIN_DESPLEGAR =
  'La función admin-cuentas no está desplegada en Supabase. ' +
  'Ejecuta «supabase functions deploy admin-cuentas» para habilitar la ' +
  'gestión de cuentas desde el panel.'

/** El `{ error: "..." }` con el que la funcion contesta sus fallos controlados. */
function textoDelCuerpo(cuerpo: unknown): string | null {
  if (cuerpo !== null && typeof cuerpo === 'object' && 'error' in cuerpo) {
    const dentro = (cuerpo as { error: unknown }).error
    if (typeof dentro === 'string' && dentro.trim() !== '') return dentro
  }
  return null
}

/**
 * Traduce el fallo de `functions.invoke` a algo que se pueda leer en pantalla.
 *
 * DONDE ESTA EL CUERPO DE UN NO-2XX, que es lo que esta funcion se equivocaba
 * antes: `functions.invoke` NO pone el cuerpo en `data` cuando la respuesta no
 * es 2xx. Deja `data` en null, devuelve un `FunctionsHttpError` con el mensaje
 * generico «Edge Function returned a non-2xx status code» y guarda el `Response`
 * entero en `error.context`. Mirar solo `data` significaba que ningun mensaje de
 * la funcion —ni «ya hay una cuenta con ese correo», ni «esa ficha ya tiene
 * cuenta», ni «se requieren permisos de personal»— llegaba nunca a la pantalla.
 * Estaba documentado en los tests de este archivo desde 2026-12-04.
 *
 * Se lee con `clone()` para no consumir el cuerpo: quien llama podria querer
 * mirarlo tambien, y un `Response` solo se lee una vez.
 */
async function motivo(error: unknown, respuesta: unknown): Promise<string> {
  const deData = textoDelCuerpo(respuesta)
  if (deData !== null) return deData

  const contexto = error !== null && typeof error === 'object' && 'context' in error
    ? (error as { context: unknown }).context
    : null

  if (contexto instanceof Response) {
    try {
      const cuerpo = await contexto.clone().json()
      const delServidor = textoDelCuerpo(cuerpo)
      if (delServidor !== null) return delServidor

      // Un 404 SIN `{ error }` no viene de la funcion: viene de la plataforma,
      // que no encontro ninguna funcion con ese nombre. Es el caso que mas
      // despista, porque parece un problema de permisos y es de despliegue.
      if (contexto.status === 404) return SIN_DESPLEGAR
    } catch {
      // Cuerpo vacio o no-JSON: se cae al mensaje de la libreria, mas abajo.
    }

    if (contexto.status === 404) return SIN_DESPLEGAR
  }

  const texto = error instanceof Error ? error.message : String(error)

  if (/not found|404/i.test(texto)) return SIN_DESPLEGAR

  return texto === '' ? 'No se pudo completar la operación.' : texto
}

class EdgeCuentasRepository implements CuentasRepository {
  async crear(datos: NuevaCuenta): Promise<string> {
    const { data, error } = await supabase.functions.invoke<{ userId: string | null }>(FUNCION, {
      body: {
        accion: 'crear',
        email: datos.email,
        password: datos.password,
        nombre: datos.nombre,
        telefono: datos.telefono,
        rol: datos.rol,
        // El id viaja como numero porque es lo que espera `app_metadata` y lo
        // que compara la politica de 0007 tras el cast.
        profesionalId: datos.profesionalId ? Number(datos.profesionalId) : undefined,
      },
    })

    if (error) throw new Error(await motivo(error, data))
    if (!data?.userId) throw new Error('La cuenta no se creó: el servidor no devolvió su id.')

    return data.userId
  }

  async eliminar(userId: string): Promise<void> {
    const { data, error } = await supabase.functions.invoke(FUNCION, {
      body: { accion: 'eliminar', userId },
    })

    if (error) throw new Error(await motivo(error, data))
  }

  async cambiarRol(userId: string, cambio: CambioDeRol): Promise<ResultadoCambioDeRol> {
    const ficha = cambio.rol === 'cliente' ? undefined : cambio.profesionalId

    const { data, error } = await supabase.functions.invoke<RespuestaCambioRol>(FUNCION, {
      body: {
        accion: 'cambiar-rol',
        userId,
        rol: cambio.rol,
        // Numero, como en `crear`: es lo que espera `app_metadata` y lo que
        // compara la politica de 0007 tras el cast.
        profesionalId: ficha ? Number(ficha) : undefined,
      },
    })

    if (error) throw new Error(await motivo(error, data))
    if (!data) throw new Error('El cambio de rol no se completó: el servidor no respondió nada.')

    return {
      userId,
      rol: data.rol,
      profesionalId: data.profesionalId === null ? null : String(data.profesionalId),
      // El servidor devuelve la marca TAL CUAL esta en `app_metadata`, que puede
      // ser `true`, `null` o, en cuentas antiguas, la cadena 'true'. Se
      // normaliza con el mismo criterio que `public.es_staff()` en 0007: solo lo
      // que de verdad significa verdadero, y ante la duda, falso.
      esStaff: ['true', 't', '1'].includes(String(data.esStaff ?? '').toLowerCase()),
      fichaVinculada: data.fichaVinculada === null ? null : String(data.fichaVinculada),
      aviso: data.aviso ?? null,
    }
  }
}

export const cuentasRepository: CuentasRepository = new EdgeCuentasRepository()
