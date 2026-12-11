import type { CuentasRepository } from '../domain/usuario.repository'
import type { CambioDeRol, ResultadoCambioDeRol } from '../domain/usuario.types'
import { motivoParaNoCambiarRol } from '../domain/usuario.reglas'

/**
 * Cambia el rol de una cuenta que ya existe: el ascenso y el descenso.
 *
 * NO escribe `perfiles`. El rol efectivo vive en `app_metadata`, y la columna
 * `perfiles.rol` es una replica que mantiene un trigger: escribirla no concedia
 * ni retiraba ningun permiso, y se deshacia sola al siguiente cambio de la
 * cuenta. Ese era el control que mentia, y este caso de uso existe para
 * reemplazarlo.
 *
 * `idDeLaSesion` entra como parametro en vez de leerse aqui del cliente de
 * Supabase: el caso de uso no debe saber de donde sale la sesion, y pasarlo
 * hace que la regla del autodescenso se pueda probar sin simular un login.
 */
export async function cambiarRol(
  repo: CuentasRepository,
  userId: string,
  cambio: CambioDeRol,
  idDeLaSesion: string | null,
): Promise<ResultadoCambioDeRol> {
  const motivo = motivoParaNoCambiarRol(userId, cambio, idDeLaSesion)
  if (motivo !== null) throw new Error(motivo)

  const resultado = await repo.cambiarRol(userId, cambio)

  /**
   * Se comprueba lo que el servidor dice que quedo, no lo que se le pidio.
   *
   * GoTrue fusiona las claves de `app_metadata`, asi que un descenso mal
   * construido deja la marca anterior en pie y responde 200. Sin esta
   * comprobacion, el panel pintaria «ascendida a clienta» sobre una cuenta que
   * sigue entrando al panel de administracion. Preferimos un error visible a un
   * exito falso.
   */
  const deberiaSerStaff = cambio.rol === 'admin'
  const fichaEsperada = cambio.rol === 'cliente' ? null : (cambio.profesionalId ?? null)

  if (resultado.esStaff !== deberiaSerStaff || resultado.fichaVinculada !== fichaEsperada) {
    throw new Error(
      'El servidor guardó un permiso distinto del pedido: la cuenta quedó con ' +
        `${resultado.esStaff ? 'acceso de administración' : 'sin acceso de administración'} y ` +
        `${resultado.fichaVinculada ? `la ficha ${resultado.fichaVinculada}` : 'sin ficha'}. ` +
        'Revísalo antes de dar el cambio por hecho.',
    )
  }

  return resultado
}
