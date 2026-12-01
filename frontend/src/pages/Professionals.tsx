import { Link } from 'react-router-dom'
import { useAppState } from '@/shared/state/AppState'
import { useEquipoConAgenda } from '@/modules/profesionales/ui/useEquipoConAgenda'
import { getNextAvailableSlots } from '@/shared/lib/availability'
import { AppImage, Kicker } from '@/shared/ui/ui'

export default function Professionals() {
  // El equipo sale de la base. Antes venia de `useAppState`, que solo conoce
  // los datos de ejemplo: mostraba personas que no trabajan en el estudio y
  // cuyos ids no existen en la base, asi que el perfil daba "no encontrado".
  const { equipo, cargando, error } = useEquipoConAgenda()

  // Las reservas siguen siendo locales: es lo que hay para marcar las horas ya
  // tomadas al calcular las proximas disponibles.
  const { bookings } = useAppState()

  return (
    <div className="mx-auto max-w-6xl px-6 py-14">
      <Kicker>Equipo</Kicker>
      <h1 className="mt-2 font-serif-display text-5xl text-ink">Profesionales</h1>

      {cargando && (
        <p className="mt-10 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
          Cargando el equipo…
        </p>
      )}

      {!cargando && error && (
        <p className="mt-10 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
          No pudimos cargar el equipo: {error}
        </p>
      )}

      {!cargando && !error && (
        <div className="stagger mt-10 grid gap-6 lg:grid-cols-2">
          {equipo.map((p) => {
            const nextSlots = getNextAvailableSlots(p, bookings, 3)
            return (
              <div
                key={p.id}
                className="card-hover flex gap-5 rounded-2xl border border-line-soft bg-paper p-6"
              >
                <AppImage
                  src={p.imageUrl}
                  label="Retrato"
                  alt={p.name}
                  className="aspect-[3/4] w-32 shrink-0 rounded-xl sm:w-40"
                />
                <div className="flex flex-1 flex-col">
                  <h2 className="font-serif-display text-2xl text-ink">{p.name}</h2>
                  <p className="text-sm text-muted">{p.role}</p>
                  {/* La tabla `profesionales` no tiene columna de biografia. El
                      hueco se deja vacio en vez de rellenarlo con un texto
                      inventado sobre una persona real. */}
                  <div className="flex-1" />

                  <Kicker className="mt-4">Próximas horas</Kicker>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {nextSlots.length === 0 ? (
                      <span className="text-sm text-muted-light">Sin horas disponibles</span>
                    ) : (
                      nextSlots.map((slot) => (
                        <span
                          key={`${slot.dateISO}-${slot.time}`}
                          className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink"
                        >
                          {slot.label}
                        </span>
                      ))
                    )}
                  </div>

                  {/* Sin boton de reservar: los puntos de entrada al flujo son
                      Servicios y /reservar. Aqui se elegia profesional antes de
                      servicio, que es el camino largo —obliga a filtrar el
                      catalogo por quien lo realiza— y duplicaba una entrada que
                      ya existe en la ficha. */}
                  {/* `flex` y no un bloque: con el contenedor en bloque, el
                      enlace `inline-flex` se alinea a la linea base y añade el
                      hueco del descendente —medido: 27,45 px bajo el enlace en
                      vez de los 24 del padding de la tarjeta—. */}
                  <div className="mt-4 flex">
                    <Link
                      to={`/profesionales/${p.id}`}
                      className="inline-flex items-center justify-center rounded-full border border-line px-6 py-3 text-sm font-medium text-ink hover:bg-ivory"
                    >
                      Ver perfil
                    </Link>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {!cargando && !error && equipo.length === 0 && (
        <p className="mt-10 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
          Todavía no hay profesionales publicados.
        </p>
      )}
    </div>
  )
}
