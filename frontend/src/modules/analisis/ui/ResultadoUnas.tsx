import { useId, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Kicker } from '@/shared/ui/ui'
import { ETIQUETA_DEDO, ETIQUETA_FORMA, rotuloUna, type ResultadoAnalisis } from '../domain/analisis.types'
import { formaAproximada, formaDeResultado } from '../domain/forma'
import { BloqueRecomendaciones } from './BloqueRecomendaciones'
import { ReporteClinico } from './ReporteClinico'

/**
 * Resultado de un analisis ok: la forma de las unas (CNN de forma, una para toda la
 * foto), las recomendaciones de diseno como resultado principal, la foto con cada una
 * enmarcada y su recorte, y la senal clinica orientativa tras el boton de
 * ReporteClinico. Solo se monta con estado ok: un no_concluyente no llega aqui, asi
 * que tampoco se piden recomendaciones.
 *
 * La forma geometrica por una solo se usa de respaldo (formaDeResultado): si la CNN
 * no reconoce la foto, basta una una con forma para mostrarla y pedir recomendaciones.
 * Nunca se muestra junto a la de la CNN: hay una sola respuesta.
 *
 * En primer_plano la foto es una sola una de cerca: no hay recuadro que dibujar (seria
 * el borde de la foto) ni dedo.
 *
 * La forma con las recomendaciones, la foto con los recortes y el reporte clinico
 * van cada uno en una SeccionDesplegable, colapsadas al llegar. Las tres llevan
 * `key` por foto: un analisis nuevo las vuelve a cerrar y monta de nuevo su contenido.
 */
export function ResultadoUnas({
  resultado,
  fotoUrl,
}: {
  resultado: ResultadoAnalisis
  fotoUrl: string
}) {
  const { unas, manos } = resultado
  const variasManos = manos > 1
  const forma = formaDeResultado(resultado.forma_unas, unas)
  const aproximada = formaAproximada(resultado.forma_unas)
  const primerPlano = resultado.modo === 'primer_plano'

  return (
    <section aria-labelledby="titulo-unas-detectadas" className="mt-8">
      <Kicker>Lo que detectamos</Kicker>
      <h2 id="titulo-unas-detectadas" className="mt-2 font-serif text-[26px] font-light text-ink">
        {unas.length === 1 ? 'Encontramos 1 uña' : `Encontramos ${unas.length} uñas`}
        {manos > 0 && ` en ${manos === 1 ? '1 mano' : `${manos} manos`}`}
      </h2>

      <SeccionDesplegable key={`diseno-${fotoUrl}`} titulo="Recomendación de Diseño">
        <div
          className="mt-4 rounded-2xl border border-line-soft bg-paper px-5 py-4"
          data-testid="forma-resumen"
        >
          <p className="text-xs uppercase tracking-wide text-muted">Forma de tus uñas</p>
          {forma ? (
            <>
              <p className="mt-1 font-serif text-[24px] font-light text-ink">{ETIQUETA_FORMA[forma]}</p>
              <p className="mt-1 text-xs text-muted">
                Es una estimación orientativa a partir de la foto, no la opinión de una profesional: en
                el estudio la confirmamos contigo.
              </p>
              {aproximada && (
                <p className="mt-1 text-xs text-muted" data-testid="forma-aproximada">
                  Estimación aproximada: no estamos seguros de la forma con esta foto. Una foto de la
                  mano completa, con buena luz y los dedos estirados mejora el resultado.
                </p>
              )}
            </>
          ) : (
            <p className="mt-1 text-sm text-ink">
              No pudimos reconocer con seguridad la forma de tus uñas con esta foto. Puedes probar con
              otra foto de la mano completa, con buena luz y los dedos estirados.
            </p>
          )}
        </div>

        <BloqueRecomendaciones forma={forma} />
      </SeccionDesplegable>

      <SeccionDesplegable key={`analizado-${fotoUrl}`} titulo="Ver qué se analizó">
        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_1.2fr]">
          {/* El SVG ocupa exactamente la caja de la imagen y usa coordenadas 0..1,
              las mismas en que el servicio entrega las esquinas. */}
          <div className="relative overflow-hidden rounded-2xl border border-line-soft">
            <img
              src={fotoUrl}
              alt={primerPlano ? 'Tu fotografía' : 'Tu fotografía con las uñas marcadas'}
              className="block h-auto w-full"
            />
            {!primerPlano && (
              <svg
                viewBox="0 0 1 1"
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full text-olive-600"
                aria-hidden="true"
              >
                {unas.map((u) => (
                  <polygon
                    key={`${u.mano}-${u.dedo}`}
                    points={u.esquinas.map(([x, y]) => `${x},${y}`).join(' ')}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.5}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
            )}
          </div>

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {unas.map((u) => {
              const rotulo = rotuloUna(u, variasManos)
              return (
                <li
                  key={`${u.mano}-${u.dedo}`}
                  className="overflow-hidden rounded-xl border border-line-soft bg-paper"
                >
                  <img
                    src={u.recorte}
                    alt={u.dedo ? `Uña del dedo ${ETIQUETA_DEDO[u.dedo].toLowerCase()}` : 'Tu uña vista de cerca'}
                    className="aspect-square w-full object-cover"
                  />
                  {rotulo && <p className="px-3 py-2 text-xs text-muted">{rotulo}</p>}
                </li>
              )
            })}
          </ul>
        </div>

        <p className="mt-4 text-xs text-muted-light">
          {primerPlano
            ? 'Analizamos la foto completa como una sola uña vista de cerca. Sin ver la mano no sabemos de qué dedo es.'
            : 'Los recuadros son una zona aproximada de cada uña.'}{' '}
          Tu foto se analiza al momento y no la conservamos.
        </p>
      </SeccionDesplegable>

      <SeccionDesplegable key={`clinico-${fotoUrl}`} titulo="Análisis clínico">
        <ReporteClinico resultado={resultado} />
      </SeccionDesplegable>
    </section>
  )
}

/**
 * Seccion que se abre y se cierra con un boton. El contenido se monta una sola vez,
 * con la seccion, y cerrar solo lo oculta con `hidden`: BloqueRecomendaciones pide al
 * montarse, y desmontarlo al cerrar haria que cada apertura repitiera la peticion y
 * perdiera su resultado. Asi hay una peticion por analisis (la `key` por foto la
 * reinicia) y al abrir ya puede estar lista. `hidden` lo saca tambien del arbol de
 * accesibilidad. ReporteClinico conserva su propio boton y su montaje al expandir.
 */
function SeccionDesplegable({ titulo, children }: { titulo: string; children: ReactNode }) {
  const [abierta, setAbierta] = useState(false)
  const panel = useId()

  return (
    <div className="mt-6 rounded-2xl border border-line-soft bg-paper">
      <h3>
        <button
          type="button"
          aria-expanded={abierta}
          aria-controls={panel}
          onClick={() => setAbierta((a) => !a)}
          className="flex w-full items-center justify-between gap-3 rounded-2xl px-5 py-4 text-left font-serif text-[22px] font-light text-ink transition-colors hover:bg-ivory focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive-600"
        >
          {titulo}
          <ChevronDown
            aria-hidden="true"
            className={`h-5 w-5 shrink-0 text-muted transition-transform ${abierta ? 'rotate-180' : ''}`}
          />
        </button>
      </h3>
      <div id={panel} hidden={!abierta} className="border-t border-line-soft px-5 pb-5">
        {children}
      </div>
    </div>
  )
}
