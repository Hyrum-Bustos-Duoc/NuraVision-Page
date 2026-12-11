import { AlertTriangle, Info, Trophy } from 'lucide-react'
import { formatPrice } from '@/shared/lib/format'
import { Card, EmptyState, Tag } from '@/shared/ui/ui'
import { tabla } from '@/shared/ui/nv-estilos'
import type { ComparacionModelos as Comparacion, ModeloComparado, MotivoModelo } from '../application'
import { ESTILO_MODELO, NOMBRE_MODELO } from './modelos'

const FECHA_HORA = new Intl.DateTimeFormat('es-CL', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'America/Santiago',
})

const ESTADO: Record<ModeloComparado['estado'], string> = {
  ok: 'Disponible',
  degradado: 'Descartado',
  no_disponible: 'No disponible',
}

/** El porque de cada estado no ok, dicho para el personal y no para quien entreno. */
const MOTIVO: Record<MotivoModelo, string> = {
  historia_insuficiente: 'Hay menos de 6 meses de historia: este modelo todavía no puede pronosticar.',
  sin_resultados: 'Todavía no se ha entrenado este modelo.',
  lectura_fallida: 'No se pudieron leer sus resultados en este momento. Prueba con «Actualizar».',
  obsoleto:
    'Las ventas cambiaron desde el último entrenamiento (cerró un mes o se corrigió una venta). Hay que volver a entrenar.',
  artefacto_invalido: 'Los resultados guardados están incompletos o dañados. Hay que volver a entrenar.',
  valores_invalidos: 'Produjo cifras imposibles (vacías, negativas o fuera de su rango) y se descartó.',
}

/** 4.87 -> '4,87 %'. */
function porcentaje(valor: number): string {
  return `${valor.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`
}

/**
 * Bloque «Comparación de modelos» de Reportes (design.md 1.3). Recibe la
 * comparacion ya validada por el mapper; no se ocupa de la ausente ni de la
 * invalida, que resuelve quien la monta.
 */
export function ComparacionModelos({
  comparacion,
  usaDatosSinteticos,
}: {
  comparacion: Comparacion
  usaDatosSinteticos: boolean
}) {
  const { modelos, ventana_backtest: ventana, entrenado_en } = comparacion
  const hayGanador = comparacion.criterio === 'menor_mae'
  // Barras relativas al peor MAE: la mas larga es la que mas se equivoca.
  const maeMaximo = Math.max(1, ...modelos.map((m) => m.mae ?? 0))

  return (
    <Card className="mt-6 p-6">
      <h3 className="font-serif-display text-2xl text-ink">Comparación de modelos</h3>
      <p className="mt-1 text-sm text-muted">
        {ventana
          ? `Para comparar, cada modelo pronosticó ${ventana.horizonte_meses} meses que ya conocemos, partiendo desde cada mes entre ${ventana.primer_origen} y ${ventana.ultimo_origen} (${ventana.puntos} meses evaluados en total). `
          : 'Para comparar, cada modelo pronostica meses que ya conocemos y se mide cuánto se equivocó. '}
        El MAE es el error promedio en pesos y el MAPE el mismo error en porcentaje: menos es mejor.
      </p>

      <p className="mt-4 flex gap-2 rounded-2xl bg-ivory p-4 text-xs text-muted">
        <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          {entrenado_en
            ? `Resultados de un entrenamiento hecho fuera de línea el ${FECHA_HORA.format(new Date(entrenado_en))}`
            : 'No hay un entrenamiento vigente'}
          {comparacion.semilla !== null && ` · semilla ${comparacion.semilla}`}
          {comparacion.version && ` · versión ${comparacion.version}`}. Las métricas solo cambian cuando se vuelve a
          entrenar: «Actualizar» no reentrena, solo vuelve a leer el último resultado.
        </span>
      </p>

      {usaDatosSinteticos && (
        <p className="mt-4 flex gap-2 rounded-2xl border border-nv-warn/30 bg-nv-warn-bg p-4 text-sm text-nv-warn">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Parte de la historia son datos de demostración generados con una fórmula, y un modelo pudo aprender la
            fórmula que generó los datos. Ganar aquí demuestra que el método funciona, no cómo rendirá con las ventas
            reales.
          </span>
        </p>
      )}

      {hayGanador ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-ink">
          <Trophy aria-hidden="true" className="h-4 w-4 text-olive-700" />
          <span>
            Modelo ganador: <strong className="font-medium">{NOMBRE_MODELO[comparacion.modelo_ganador]}</strong>{' '}
            <span className="text-muted">(menor error promedio, MAE)</span>
          </span>
        </p>
      ) : (
        <div className="mt-6">
          <EmptyState
            title="Sin comparación vigente"
            description="Ningún modelo tiene métricas de prueba válidas. El gráfico muestra el pronóstico estadístico; el motivo de cada modelo está en la tabla."
          />
        </div>
      )}

      <div className={`${tabla.contenedor} mt-6`}>
        <table className="w-full text-sm">
          <caption className="sr-only">Error de cada modelo en la prueba sobre meses conocidos</caption>
          <thead className={tabla.cabecera}>
            <tr>
              <th scope="col" className={tabla.th}>Modelo</th>
              <th scope="col" className={tabla.th}>Tipo</th>
              <th scope="col" className={tabla.th}>Estado</th>
              <th scope="col" className={tabla.th}>MAE</th>
              <th scope="col" className={tabla.th}>MAPE</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {modelos.map((m) => (
              <tr key={m.id} className={tabla.fila}>
                <th scope="row" className={`${tabla.td} text-left font-normal text-ink`}>
                  {NOMBRE_MODELO[m.id]}
                  {hayGanador && m.id === comparacion.modelo_ganador && <Tag className="ml-2">Ganador</Tag>}
                </th>
                <td className={`${tabla.td} text-muted`}>{m.tipo === 'neuronal' ? 'Red neuronal' : 'Línea base'}</td>
                <td className={tabla.td}>
                  <span className={m.estado === 'ok' ? 'text-ink' : 'text-nv-warn'}>{ESTADO[m.estado]}</span>
                  {m.motivo && <p className="mt-1 max-w-xs text-xs text-muted">{MOTIVO[m.motivo]}</p>}
                </td>
                <td className={tabla.td}>
                  {m.mae === null ? (
                    <span className="text-muted">—</span>
                  ) : (
                    <div className="flex min-w-40 items-center gap-3">
                      <span className="w-24 shrink-0 tabular-nums">{formatPrice(m.mae)}</span>
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 100 8"
                        preserveAspectRatio="none"
                        className={`h-2 flex-1 rounded-full bg-line-soft ${ESTILO_MODELO[m.id].texto}`}
                      >
                        <rect width={(m.mae / maeMaximo) * 100} height={8} className="fill-current" />
                      </svg>
                    </div>
                  )}
                </td>
                <td className={`${tabla.td} tabular-nums`}>
                  {m.mape === null ? <span className="text-muted">—</span> : porcentaje(m.mape)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
