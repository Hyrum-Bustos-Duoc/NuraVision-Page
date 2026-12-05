import { useEffect, useId, useState } from 'react'
import { Button, Kicker } from '@/shared/ui/ui'
import type { Forma, FotoDiseno } from '../domain/analisis.types'
import { ErrorRecomendaciones, type Recomendaciones } from '../domain/recomendaciones'
import { pedirRecomendaciones } from '../infrastructure/recomendaciones.api'

/** Fotos que se ven antes de pulsar «Ver más ejemplos» (spec «Galería de fotos expandible»). */
const FOTOS_VISIBLES = 2

type Estado = { fase: 'cargando' } | { fase: 'error' } | { fase: 'listo'; datos: Recomendaciones }

/**
 * Recomendaciones de diseno, resultado principal del analisis. Se piden solas al
 * montar, una vez por analisis: quien lo monta le da `key` por foto, asi que una foto
 * nueva es un montaje nuevo y la peticion anterior se aborta en la limpieza del efecto
 * (su respuesta ya no se pinta). Abrir o cerrar el reporte clinico no cambia `forma`
 * ni `intento` y no vuelve a pedir.
 *
 * `forma` es la de formaReconocida(): null = sin forma reconocida. Nada se persiste.
 */
export function BloqueRecomendaciones({ forma }: { forma: Forma | null }) {
  const [estado, setEstado] = useState<Estado>({ fase: 'cargando' })
  const [intento, setIntento] = useState(0)

  // Sincroniza con el servicio de recomendaciones (red): es el sistema externo.
  useEffect(() => {
    const control = new AbortController()
    pedirRecomendaciones(forma, control.signal)
      .then((datos) => {
        if (!control.signal.aborted) setEstado({ fase: 'listo', datos })
      })
      .catch((error: unknown) => {
        if (control.signal.aborted || (error instanceof ErrorRecomendaciones && error.cancelado)) return
        setEstado({ fase: 'error' })
      })
    return () => control.abort()
  }, [forma, intento])

  function reintentar() {
    setEstado({ fase: 'cargando' })
    setIntento((i) => i + 1)
  }

  return (
    <section
      aria-labelledby="titulo-recomendaciones"
      className="mt-6 rounded-2xl border border-line-soft bg-paper px-5 py-5"
      data-testid="recomendaciones"
    >
      <Kicker>Diseños para ti</Kicker>
      <h3 id="titulo-recomendaciones" className="mt-2 font-serif text-[22px] font-light text-ink">
        Recomendaciones de diseño
      </h3>

      <div aria-live="polite" aria-busy={estado.fase === 'cargando'} className="mt-3">
        {estado.fase === 'cargando' && (
          <div role="status">
            <p className="text-sm text-muted">Cargando recomendaciones…</p>
            <div className="mt-3 space-y-2" aria-hidden="true">
              <div className="animate-shimmer h-3 w-3/4 rounded-full" />
              <div className="animate-shimmer h-3 w-1/2 rounded-full" />
            </div>
          </div>
        )}

        {estado.fase === 'error' && (
          <div>
            <p className="text-sm text-ink">No pudimos cargar las recomendaciones.</p>
            <Button variant="outline" className="mt-3" onClick={reintentar}>
              Reintentar
            </Button>
          </div>
        )}

        {estado.fase === 'listo' && estado.datos.estado === 'sin_datos' && (
          <p className="text-sm text-ink">Todavía no tenemos recomendaciones de diseño.</p>
        )}

        {estado.fase === 'listo' && estado.datos.estado === 'ok' && (
          <>
            <p className="text-sm text-ink" data-testid="linea-base">
              {estado.datos.linea}
            </p>
            <p className="mt-2 text-xs text-muted">{estado.datos.aviso}</p>
            <ul className="mt-4 space-y-5">
              {estado.datos.recomendaciones.map((r, i) => (
                // El resolver no expone `categoria`; el nombre puede repetirse, el indice no.
                <li key={`${i}-${r.nombre}`} data-testid="categoria-diseno">
                  <h4 className="font-medium text-ink">{r.nombre}</h4>
                  <p className="mt-1 text-sm text-muted">{r.descripcion}</p>
                  <Galeria nombre={r.nombre} fotos={r.fotos} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  )
}

/**
 * Fotos de ejemplo de una categoria. Las ocultas no se montan (ni se piden por red)
 * hasta expandir. Una foto que no carga (URL caducada, objeto borrado) se quita para
 * no dejar un icono roto. El estado es de cada galeria: expandir una no toca las demas.
 */
function Galeria({ nombre, fotos }: { nombre: string; fotos: FotoDiseno[] }) {
  const [expandida, setExpandida] = useState(false)
  const [rotas, setRotas] = useState<ReadonlySet<string>>(() => new Set())
  const lista = useId()

  if (fotos.length === 0) return null
  const restantes = fotos.length - FOTOS_VISIBLES
  const visibles = (expandida ? fotos : fotos.slice(0, FOTOS_VISIBLES)).filter((f) => !rotas.has(f.sha256))

  return (
    <div className="mt-3">
      <ul id={lista} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {visibles.map((f) => (
          <li key={f.sha256}>
            <img
              src={f.url}
              alt={`Ejemplo de diseño: ${nombre}`}
              onError={() => setRotas((previas) => new Set(previas).add(f.sha256))}
              className="aspect-square w-full rounded-xl border border-line-soft object-cover"
            />
          </li>
        ))}
      </ul>
      {restantes > 0 && (
        <button
          type="button"
          aria-expanded={expandida}
          aria-controls={lista}
          onClick={() => setExpandida((e) => !e)}
          className="mt-2 rounded-full px-1 py-1 text-sm font-medium text-olive-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive-600"
        >
          {expandida ? 'Ver menos' : `Ver más ejemplos (${restantes})`}
        </button>
      )}
    </div>
  )
}
