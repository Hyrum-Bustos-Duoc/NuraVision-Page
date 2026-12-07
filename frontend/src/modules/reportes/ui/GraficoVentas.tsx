import { useId } from 'react'
import { formatPrice, MONTHS_SHORT } from '@/shared/lib/format'
import { tabla } from '@/shared/ui/nv-estilos'
import type { IdModelo, MesHistorico, MesPronostico } from '../application'
import { ESTILO_MODELO, NOMBRE_MODELO } from './modelos'

const ANCHO = 720
const ALTO = 260
const MARGEN = { arriba: 16, abajo: 28, lados: 8 }

/** '2026-05' -> 'May 26'. */
function etiquetaMes(mes: string): string {
  return `${MONTHS_SHORT[Number(mes.slice(5, 7)) - 1]} ${mes.slice(2, 4)}`
}

/**
 * Historico + pronostico en un SVG propio (sin libreria de graficos).
 *
 * La barra de cada mes es `monto_modelo`, la serie de la que parte el
 * pronostico; asi la continuidad entre barras y pronostico es real. Apilar
 * real + sintetico daria en los meses de solapamiento una cifra que el modelo
 * no usa. Lo sintetico se distingue por mes: un mes con algo de sintetico va
 * en tono claro, y la tabla alternativa da las tres cifras separadas.
 *
 * `comparados` son los pronosticos de otros modelos, dibujados como lineas
 * sobre los meses de `pronostico`. Se ubican por mes y no por posicion, y un
 * mes que no esta en `pronostico` no se dibuja: sin pronostico estadistico
 * (historia < 6 meses) ningun otro modelo tiene uno vigente (design.md §5).
 */
export function GraficoVentas({
  historico,
  pronostico,
  comparados,
}: {
  historico: MesHistorico[]
  pronostico: MesPronostico[]
  comparados: { id: IdModelo; pronostico: MesPronostico[] }[]
}) {
  const id = useId()
  const total = historico.length + pronostico.length
  const tope = Math.max(
    1,
    ...historico.map((m) => m.monto_modelo),
    ...pronostico.map((p) => p.monto_max),
    ...comparados.flatMap((c) => c.pronostico.map((p) => p.monto)),
  )
  const hueco = (ANCHO - 2 * MARGEN.lados) / total
  const anchoBarra = hueco * 0.7
  const xDe = (i: number) => MARGEN.lados + i * hueco + (hueco - anchoBarra) / 2
  const yDe = (monto: number) => MARGEN.arriba + (1 - monto / tope) * (ALTO - MARGEN.arriba - MARGEN.abajo)
  const base = yDe(0)
  const hayDemostracion = historico.some((m) => m.monto_sintetico > 0)

  const desde = historico[0]?.mes ?? pronostico[0]?.mes
  const hasta = pronostico.at(-1)?.mes ?? historico.at(-1)?.mes
  const descripcion =
    `Ventas mensuales de ${desde ? etiquetaMes(desde) : ''} a ${hasta ? etiquetaMes(hasta) : ''}` +
    (pronostico.length > 0 ? `, con pronóstico de ${pronostico.length} meses y su rango del 80 %` : '') +
    (comparados.length > 0 ? `, y el pronóstico de ${comparados.map((c) => NOMBRE_MODELO[c.id]).join(', ')}` : '') +
    `. Máximo del gráfico: ${formatPrice(tope)}. El detalle está en la tabla de datos.`

  return (
    <div>
      <svg
        viewBox={`0 0 ${ANCHO} ${ALTO}`}
        className="mt-6 h-auto w-full"
        role="img"
        aria-labelledby={`${id}-titulo ${id}-desc`}
      >
        <title id={`${id}-titulo`}>Ventas mensuales y pronóstico</title>
        <desc id={`${id}-desc`}>{descripcion}</desc>

        <line x1={MARGEN.lados} x2={ANCHO - MARGEN.lados} y1={base} y2={base} className="stroke-line" />
        <line
          x1={MARGEN.lados}
          x2={ANCHO - MARGEN.lados}
          y1={MARGEN.arriba}
          y2={MARGEN.arriba}
          className="stroke-line-soft"
          strokeDasharray="4 4"
        />
        <text x={MARGEN.lados} y={MARGEN.arriba - 4} className="fill-muted text-[10px]">
          {formatPrice(tope)}
        </text>

        {historico.map((m, i) => (
          <rect
            key={m.mes}
            x={xDe(i)}
            y={yDe(m.monto_modelo)}
            width={anchoBarra}
            height={base - yDe(m.monto_modelo)}
            rx={2}
            className={m.monto_sintetico > 0 ? 'fill-lavender stroke-lavender-line' : 'fill-olive-600'}
          >
            <title>{`${etiquetaMes(m.mes)}: ${formatPrice(m.monto_modelo)}${m.monto_sintetico > 0 ? ' (incluye datos de demostración)' : ''}`}</title>
          </rect>
        ))}

        {pronostico.length > 0 && (
          <line
            x1={MARGEN.lados + historico.length * hueco}
            x2={MARGEN.lados + historico.length * hueco}
            y1={MARGEN.arriba}
            y2={base}
            className="stroke-muted-light"
            strokeDasharray="3 3"
          />
        )}

        {pronostico.map((p, j) => {
          const x = xDe(historico.length + j)
          return (
            <g key={p.mes}>
              <title>{`${etiquetaMes(p.mes)}: pronóstico ${formatPrice(p.monto)} (entre ${formatPrice(p.monto_min)} y ${formatPrice(p.monto_max)})`}</title>
              <rect
                x={x}
                y={yDe(p.monto_max)}
                width={anchoBarra}
                height={yDe(p.monto_min) - yDe(p.monto_max)}
                rx={2}
                className="fill-olive-100 stroke-olive-400"
                strokeDasharray="3 2"
              />
              <line x1={x} x2={x + anchoBarra} y1={yDe(p.monto)} y2={yDe(p.monto)} className="stroke-ink" strokeWidth={2} />
            </g>
          )
        })}

        {comparados.map((c) => {
          const puntos = c.pronostico.flatMap((p) => {
            const j = pronostico.findIndex((q) => q.mes === p.mes)
            return j < 0 ? [] : [{ p, x: xDe(historico.length + j) + anchoBarra / 2, y: yDe(p.monto) }]
          })
          return (
            <g key={c.id} className={ESTILO_MODELO[c.id].texto}>
              <polyline
                points={puntos.map(({ x, y }) => `${x},${y}`).join(' ')}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeDasharray={ESTILO_MODELO[c.id].guiones}
              />
              {puntos.map(({ p, x, y }) => (
                <circle key={p.mes} cx={x} cy={y} r={3} fill="currentColor">
                  <title>{`${etiquetaMes(p.mes)}: pronóstico ${NOMBRE_MODELO[c.id]} ${formatPrice(p.monto)}`}</title>
                </circle>
              ))}
            </g>
          )
        })}

        {[...historico.map((m) => m.mes), ...pronostico.map((p) => p.mes)].map((mes, i) =>
          // Solo enero y el primer mes: 42 etiquetas no caben.
          i === 0 || mes.endsWith('-01') ? (
            <text key={mes} x={xDe(i)} y={ALTO - 8} className="fill-muted text-[10px]">
              {etiquetaMes(mes)}
            </text>
          ) : null,
        )}
      </svg>

      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted">
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="h-3 w-3 rounded-sm bg-olive-600" />
          Ventas reales
        </li>
        {hayDemostracion && (
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded-sm border border-lavender-line bg-lavender" />
            Datos de demostración
          </li>
        )}
        {pronostico.length > 0 && (
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="h-3 w-3 rounded-sm border border-dashed border-olive-400 bg-olive-100" />
            {comparados.length > 0 ? 'Pronóstico estadístico (línea) y rango del 80 %' : 'Pronóstico (línea) y rango del 80 %'}
          </li>
        )}
        {comparados.map((c) => (
          <li key={c.id} className="flex items-center gap-2">
            <span aria-hidden="true" className={`h-0.5 w-4 ${ESTILO_MODELO[c.id].fondo}`} />
            Pronóstico {NOMBRE_MODELO[c.id]}
          </li>
        ))}
      </ul>

      <details className="mt-4">
        <summary className="cursor-pointer text-sm text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive-600">
          Ver los datos en una tabla
        </summary>
        <div className={`${tabla.contenedor} mt-3`}>
          <table className="w-full text-sm">
            <caption className="sr-only">Ventas mensuales y pronóstico</caption>
            <thead className={tabla.cabecera}>
              <tr>
                <th scope="col" className={tabla.th}>Mes</th>
                <th scope="col" className={tabla.th}>Real</th>
                <th scope="col" className={tabla.th}>Demostración</th>
                <th scope="col" className={tabla.th}>Serie del modelo</th>
                <th scope="col" className={tabla.th}>Rango del 80 %</th>
                {comparados.map((c) => (
                  <th key={c.id} scope="col" className={tabla.th}>
                    {NOMBRE_MODELO[c.id]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {historico.map((m) => (
                <tr key={m.mes}>
                  <th scope="row" className={`${tabla.td} text-left font-normal text-ink`}>{etiquetaMes(m.mes)}</th>
                  <td className={tabla.td}>{formatPrice(m.monto_real)}</td>
                  <td className={tabla.td}>{formatPrice(m.monto_sintetico)}</td>
                  <td className={tabla.td}>{formatPrice(m.monto_modelo)}</td>
                  <td className={`${tabla.td} text-muted`}>—</td>
                  {comparados.map((c) => (
                    <td key={c.id} className={`${tabla.td} text-muted`}>—</td>
                  ))}
                </tr>
              ))}
              {pronostico.map((p) => (
                <tr key={p.mes}>
                  <th scope="row" className={`${tabla.td} text-left font-normal text-ink`}>
                    {etiquetaMes(p.mes)} <span className="text-muted">(pronóstico)</span>
                  </th>
                  <td className={`${tabla.td} text-muted`}>—</td>
                  <td className={`${tabla.td} text-muted`}>—</td>
                  <td className={tabla.td}>{formatPrice(p.monto)}</td>
                  <td className={tabla.td}>
                    {formatPrice(p.monto_min)} – {formatPrice(p.monto_max)}
                  </td>
                  {comparados.map((c) => {
                    const otro = c.pronostico.find((q) => q.mes === p.mes)
                    return (
                      <td key={c.id} className={otro ? tabla.td : `${tabla.td} text-muted`}>
                        {otro ? formatPrice(otro.monto) : '—'}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
