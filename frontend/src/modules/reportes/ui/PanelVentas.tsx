import { AlertTriangle, CalendarClock, PackageCheck, RefreshCw, Trophy, TrendingUp, Wallet } from 'lucide-react'
import { formatPrice, monthLabel, MONTHS_SHORT } from '@/shared/lib/format'
import { Button, Card, EmptyState, StatCard } from '@/shared/ui/ui'
import { tabla } from '@/shared/ui/nv-estilos'
import {
  resumirVentas,
  type ErrorReportes,
  type IndiceMes,
  type MotivoFiabilidad,
  type ReporteVentas,
} from '../application'
import { ComparacionModelos } from './ComparacionModelos'
import { GraficoVentas } from './GraficoVentas'
import { useReporteVentas } from './useReporteVentas'

const FECHA_HORA = new Intl.DateTimeFormat('es-CL', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'America/Santiago',
})

const TITULO_ERROR: Record<ErrorReportes['codigo'], string> = {
  sin_sesion: 'Tu sesión no es válida',
  sin_permiso: 'Sección solo para el personal',
  datos_no_disponibles: 'No se pudo cargar el reporte',
  tiempo_agotado: 'El reporte tardó demasiado',
}

function textoMotivo(motivo: MotivoFiabilidad, reporte: ReporteVentas): string {
  const { meses_reales, meses_sinteticos } = reporte.fiabilidad
  switch (motivo) {
    case 'historia_insuficiente':
      return 'Hay menos de 6 meses de historia, así que no se calcula pronóstico.'
    case 'sin_estacionalidad':
      return 'Hay menos de 24 meses de historia: no se pueden estimar los mejores y peores meses del año.'
    case 'historia_real_corta':
      return `Solo hay ${meses_reales} ${meses_reales === 1 ? 'mes' : 'meses'} con ventas reales; hacen falta 24 para que el pronóstico se apoye en datos reales.`
    case 'usa_datos_sinteticos':
      return `${meses_sinteticos} de los ${reporte.historico.length} meses del histórico incluyen datos de demostración (ficticios), y las cifras de esos meses los mezclan con las ventas reales.`
  }
}

/** '2026-11' -> 'Noviembre 2026'. */
function rotuloMes(mes: string): string {
  return monthLabel(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1)
}

/** 1.25 -> '+25 %'; 0.9 -> '−10 %'. */
function variacion(indice: number): string {
  const pct = Math.round((indice - 1) * 100)
  return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)} %`
}

/**
 * Bloque de ventas del Dashboard (antes la pantalla «Reportes»).
 *
 * Es una seccion y no una pagina: vive dentro de `/admin` junto a bloques que
 * leen de Supabase. Lleva su propio estado de carga y error a proposito: la
 * API de Render puede tardar hasta un minuto en despertar o caerse, y eso no
 * debe bloquear ni vaciar el resto del Dashboard.
 */
export function PanelVentas() {
  const { reporte, cargando, error, actualizar } = useReporteVentas()

  return (
    <section aria-labelledby="titulo-ventas" className="mt-14">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="titulo-ventas" className="font-serif-display text-3xl text-ink">
            Ventas y pronóstico
          </h2>
          <p className="mt-2 text-sm text-muted">
            Ventas mensuales de servicios y productos, pronóstico de 6 meses y productos a reponer.
          </p>
        </div>
        <Button variant="outline" onClick={actualizar} disabled={cargando}>
          <RefreshCw aria-hidden="true" className={`h-4 w-4 ${cargando ? 'animate-spin' : ''}`} />
          Actualizar
        </Button>
      </div>

      <p className="mt-3 text-xs text-muted" role="status">
        {cargando
          ? reporte
            ? 'Actualizando el reporte…'
            : ''
          : reporte && `Generado el ${FECHA_HORA.format(new Date(reporte.generado_en))}`}
      </p>

      {cargando && !reporte && (
        <Card className="mt-6 p-10 text-center">
          <p className="text-sm text-ink">Calculando el reporte…</p>
          <p className="mt-2 text-sm text-muted">
            Si el servicio estaba en reposo, la primera consulta puede tardar hasta un minuto.
          </p>
        </Card>
      )}

      {error && (
        <div className="mt-6">
          <EmptyState
            icon={AlertTriangle}
            title={TITULO_ERROR[error.codigo]}
            description={error.message}
            action={
              error.reintentable && (
                <Button variant="outline" onClick={actualizar}>
                  Reintentar
                </Button>
              )
            }
          />
        </div>
      )}

      {reporte && <Contenido reporte={reporte} />}
    </section>
  )
}

function Contenido({ reporte }: { reporte: ReporteVentas }) {
  const sinVentas = reporte.historico.every((m) => m.monto_real === 0 && m.monto_sintetico === 0)
  if (sinVentas) {
    return (
      <div className="mt-6">
        <EmptyState
          title="Aún no hay ventas registradas"
          description="Cuando haya reservas o pedidos pagados, aquí verás su evolución y el pronóstico."
        />
      </div>
    )
  }

  const { fiabilidad, comparacion } = reporte
  // El estadistico ya es la linea y la banda del grafico (su pronostico es el
  // de primer nivel, design.md 1.3): se superponen solo los demas modelos ok.
  const comparados =
    comparacion.estado === 'valida'
      ? comparacion.datos.modelos.filter((m) => m.estado === 'ok' && m.id !== 'estadistico' && m.pronostico.length > 0)
      : []
  return (
    <>
      {fiabilidad.nivel === 'baja' && (
        <div className="mt-6 rounded-2xl border border-nv-warn/30 bg-nv-warn-bg p-5 text-sm text-nv-warn">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle aria-hidden="true" className="h-4 w-4" />
            Fiabilidad baja: tómalo como una orientación
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-6">
            {fiabilidad.motivos.map((m) => (
              <li key={m}>{textoMotivo(m, reporte)}</li>
            ))}
          </ul>
        </div>
      )}

      <CifrasVentas reporte={reporte} />

      <Card className="mt-6 p-6">
        <h3 className="font-serif-display text-2xl text-ink">Ventas mensuales y pronóstico</h3>
        {reporte.pronostico.length === 0 && (
          <p className="mt-2 text-sm text-muted">Sin pronóstico: hace falta al menos 6 meses de historia.</p>
        )}
        <GraficoVentas historico={reporte.historico} pronostico={reporte.pronostico} comparados={comparados} />
      </Card>

      {comparacion.estado === 'valida' && (
        <ComparacionModelos
          comparacion={comparacion.datos}
          usaDatosSinteticos={fiabilidad.motivos.includes('usa_datos_sinteticos')}
        />
      )}
      {comparacion.estado === 'invalida' && (
        <Card className="mt-6 p-6">
          <h3 className="font-serif-display text-2xl text-ink">Comparación de modelos</h3>
          <div className="mt-6">
            <EmptyState
              icon={AlertTriangle}
              title="No se pudo leer la comparación de modelos"
              description="El servicio envió los resultados del entrenamiento en un formato inesperado. El resto del reporte es correcto; prueba con «Actualizar» y, si sigue igual, avisa al equipo técnico."
            />
          </div>
        </Card>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <ListaMeses titulo="Mejores meses del año" meses={reporte.mejores_meses} />
        <ListaMeses titulo="Peores meses del año" meses={reporte.peores_meses} />
      </div>

      <Card className="mt-6 p-6">
        <h3 className="font-serif-display text-2xl text-ink">Productos a reponer</h3>
        <p className="mt-1 text-sm text-muted">Stock actual frente a la demanda prevista para este mes.</p>
        {reporte.a_reponer.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              icon={PackageCheck}
              title="Nada que reponer"
              description="Ningún producto con control de stock queda por debajo de la demanda prevista este mes."
            />
          </div>
        ) : (
          <div className={`${tabla.contenedor} mt-6`}>
            <table className="w-full text-sm">
              <thead className={tabla.cabecera}>
                <tr>
                  <th scope="col" className={tabla.th}>Producto</th>
                  <th scope="col" className={tabla.th}>Stock</th>
                  <th scope="col" className={tabla.th}>Demanda prevista</th>
                  <th scope="col" className={tabla.th}>Faltan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {reporte.a_reponer.map((p) => (
                  <tr key={p.producto_id} className={tabla.fila}>
                    <td className={`${tabla.td} text-ink`}>{p.nombre}</td>
                    <td className={tabla.td}>{p.stock}</td>
                    <td className={tabla.td}>{p.demanda_prevista}</td>
                    <td className={`${tabla.td} font-medium text-danger`}>{p.faltante}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="mt-6 p-6">
        <h3 className="font-serif-display text-2xl text-ink">Ventas por ítem</h3>
        <p className="mt-1 text-sm text-muted">Últimos 12 meses cerrados, hasta {reporte.ultimo_mes_cerrado}.</p>
        {reporte.por_item.length === 0 ? (
          <p className="mt-6 text-sm text-muted">Sin ventas en los últimos 12 meses.</p>
        ) : (
          <div className={`${tabla.contenedor} mt-6`}>
            <table className="w-full text-sm">
              <thead className={tabla.cabecera}>
                <tr>
                  <th scope="col" className={tabla.th}>Ítem</th>
                  <th scope="col" className={tabla.th}>Tipo</th>
                  <th scope="col" className={tabla.th}>Unidades</th>
                  <th scope="col" className={tabla.th}>Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {reporte.por_item.map((v) => (
                  // item_id es null solo en productos borrados; el nombre es la copia del pedido.
                  <tr key={`${v.tipo}-${v.item_id ?? `borrado-${v.nombre}`}`} className={tabla.fila}>
                    <td className={`${tabla.td} text-ink`}>
                      {v.nombre}
                      {v.item_id === null && <span className="ml-2 text-xs text-muted">(eliminado)</span>}
                    </td>
                    <td className={`${tabla.td} text-muted`}>{v.tipo === 'servicio' ? 'Servicio' : 'Producto'}</td>
                    <td className={tabla.td}>{v.unidades.toLocaleString('es-CL')}</td>
                    <td className={tabla.td}>{formatPrice(v.monto)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}

/** Tarjetas de cabecera, con la misma serie que las barras del grafico. */
function CifrasVentas({ reporte }: { reporte: ReporteVentas }) {
  const resumen = resumirVentas(reporte.historico, reporte.pronostico)
  // Contenido ya descarta el historico vacio; esto solo satisface al tipo.
  if (!resumen) return null
  const { ultimoMes, indiceVsPromedio, mejorMes, proximoMes } = resumen

  return (
    <>
      <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={`Ventas ${rotuloMes(ultimoMes.mes)}`}
          value={formatPrice(ultimoMes.monto_modelo)}
          caption={
            indiceVsPromedio === null
              ? 'Sin meses previos para comparar'
              : `${variacion(indiceVsPromedio)} vs. el promedio de los 12 meses previos`
          }
          captionTone={
            indiceVsPromedio === null ? undefined : indiceVsPromedio >= 1 ? 'positive' : 'negative'
          }
          icon={Wallet}
        />
        <StatCard
          label="Últimos 12 meses"
          value={formatPrice(resumen.totalUltimos12)}
          caption={`Suma de ${resumen.mesesSumados} ${resumen.mesesSumados === 1 ? 'mes cerrado' : 'meses cerrados'}`}
          icon={TrendingUp}
        />
        <StatCard
          label="Mejor mes del histórico"
          value={formatPrice(mejorMes.monto_modelo)}
          caption={rotuloMes(mejorMes.mes)}
          icon={Trophy}
        />
        <StatCard
          label={proximoMes ? `Previsto ${rotuloMes(proximoMes.mes)}` : 'Próximo mes'}
          value={proximoMes ? formatPrice(proximoMes.monto) : '—'}
          caption={
            proximoMes
              ? `Entre ${formatPrice(proximoMes.monto_min)} y ${formatPrice(proximoMes.monto_max)}`
              : 'Hace falta más historia para estimarlo'
          }
          icon={CalendarClock}
        />
      </div>
      {resumen.incluyeDemostracion && (
        <p className="mt-2 text-xs text-muted">
          Estas cifras incluyen datos de demostración: son la misma serie que las barras del gráfico.
        </p>
      )}
    </>
  )
}

function ListaMeses({ titulo, meses }: { titulo: string; meses: IndiceMes[] }) {
  return (
    <Card className="p-6">
      <h3 className="font-serif-display text-2xl text-ink">{titulo}</h3>
      {meses.length === 0 ? (
        <p className="mt-6 text-sm text-muted">
          Hacen falta al menos 24 meses de historia para estimar la estacionalidad.
        </p>
      ) : (
        <ol className="mt-6 space-y-3">
          {meses.map((m) => (
            <li key={m.mes} className="flex items-center justify-between text-sm">
              <span className="text-ink">{MONTHS_SHORT[m.mes - 1]}</span>
              <span className="rounded-full bg-line-soft px-3 py-1 text-xs text-muted">
                {variacion(m.indice)} vs. un mes promedio
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}
