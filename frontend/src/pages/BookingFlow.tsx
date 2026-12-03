import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAppState } from '@/shared/state/AppState'
import { categoryLabel } from '@/modules/servicios/domain/serviceCategories'
import type { Servicio, VarianteServicio } from '@/modules/servicios/domain/servicio.types'
import { useServicioDetalle } from '@/modules/servicios/ui/useServicioDetalle'
import { useServicios } from '@/modules/servicios/ui/useServicios'
import { fotoDeServicio } from '@/modules/servicios/ui/servicio.imagenes'
import { ServiceVariantStep } from '@/modules/servicios/ui/ServiceVariantStep'
import { useProfesionalesPorServicio } from '@/modules/profesionales/ui/useProfesionalesPorServicio'
import { useProfesionalesPorIds } from '@/modules/profesionales/ui/useProfesionalesPorIds'
import { useServiciosDeProfesional } from '@/modules/servicios/ui/useServiciosDeProfesional'
import { useDisponibilidad } from '@/modules/profesionales/ui/useDisponibilidad'
import { getMonthDays, mesActualEnElEstudio, esMesActual, getSlotsForDate, minutesToTime, timeToMinutes } from '@/shared/lib/availability'
import { useCrearReserva } from '@/modules/reservas/ui/useCrearReserva'
import { PasoAbono } from '@/modules/reservas/ui/PasoAbono'
import { usePagoWebpay } from '@/modules/pagos/ui/usePagoWebpay'
import { abonoACobrar, saldoTrasAbono } from '@/shared/lib/abono'
import {
  leerReservaSinPagar,
  olvidarReservaSinPagar,
  recordarReservaSinPagar,
  type ReservaSinPagar,
} from '@/shared/lib/reserva-sin-pagar'
import { useAuth } from '@/modules/auth/ui/useAuth'
import { Stepper } from '@/shared/ui/Stepper'
import { useScrollToTopOnChange } from '@/shared/components/ScrollToTop'
import { Calendar } from '@/shared/components/Calendar'
import { TimeSlotGrid } from '@/shared/components/TimeSlotGrid'
import { AppImage, Avatar, Button, Kicker } from '@/shared/ui/ui'
import { formatLongDate, formatPrice, formatWeekdayLong, monthLabel } from '@/shared/lib/format'
import { TextField } from '@/shared/ui/form'
import { pointsForPrice } from '@/shared/lib/loyalty'
import type { Booking, Encuadre, Professional, ServiceCategoryId } from '@/shared/types'
import type { Profesional } from '@/modules/profesionales/domain/profesional.types'
import { etiquetaDePrecio } from '@/modules/servicios/ui/precio'

type Step = 'service' | 'variant' | 'professional' | 'date' | 'time' | 'confirm'

/** Datos de quien reserva: de la cuenta si hay sesión, del formulario si no. */
type Contact = { name: string; email: string; phone: string }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Los datos de contacto como parte de la identidad de una reserva sin pagar:
 * si la clienta corrige su correo tras un fallo de Webpay, es otra reserva, y
 * reutilizar la anterior cobraria y avisaria al correo equivocado.
 */
function claveContacto(contact: Contact): string {
  return [contact.name, contact.email.toLowerCase(), contact.phone].join('|')
}

/**
 * Lo que el asistente necesita del servicio. Se construye desde la entidad de
 * dominio con valores por defecto para lo que la tabla aun no tiene, de modo
 * que una columna faltante nunca deje el resumen del borrador a medias.
 */
interface ServicioReservaVista {
  id: string
  nombre: string
  categoria: ServiceCategoryId
  duracionMinutos: number
  precioBase: number
  /** Pregunta que altera el precio, o `null` si el servicio no pregunta nada. */
  variantes: VarianteServicio | null
  /**
   * La tabla `servicios` aun no tiene columna de imagen: la resuelve
   * `fotoDeServicio`, que siempre devuelve una. Por eso no es opcional y la
   * tarjeta nunca cae en el marcador a rayas.
   */
  imagenUrl: string
  /** Encuadre guardado con la foto; `null` = centrado. */
  imagenEncuadre: Encuadre | null
  /**
   * CLP; > 0 agrega el paso «Abono» tras «Confirmar», que se paga con Webpay
   * sin alternativa. Con 0 la clienta elige entre pagar todo con Webpay o en el
   * estudio. Ver `Servicio.abono`.
   */
  abono: number
}

function toVista(servicio: Servicio): ServicioReservaVista {
  return {
    id: servicio.id,
    nombre: servicio.nombre,
    categoria: servicio.categoria,
    duracionMinutos: servicio.duracionMinutos,
    precioBase: servicio.precioBase,
    variantes: servicio.variantes,
    imagenUrl: fotoDeServicio(servicio),
    imagenEncuadre: servicio.imagenEncuadre,
    abono: servicio.abono,
  }
}

function generateCode(dateISO: string): string {
  const [, m, d] = dateISO.split('-')
  const random = Math.floor(1000 + Math.random() * 9000)
  return `NV-${d}${m}-${random}`
}

function Aviso({
  titulo,
  descripcion,
  accion,
}: {
  titulo: string
  descripcion: string
  accion?: { label: string; onClick: () => void }
}) {
  return (
    <div className="rounded-2xl border border-dashed border-line p-10 text-center">
      <p className="font-medium text-ink">{titulo}</p>
      <p className="mt-2 text-sm text-muted">{descripcion}</p>
      {accion && (
        <button
          onClick={accion.onClick}
          className="mt-5 rounded-full border border-line px-5 py-2.5 text-sm font-medium text-ink hover:bg-ivory"
        >
          {accion.label}
        </button>
      )}
    </div>
  )
}

export default function BookingFlow() {
  const { currentUser, bookingDraft, setBookingDraft, addBooking, bookings } = useAppState()
  const { usuario } = useAuth()
  // Reservar no exige cuenta. Si hay sesión, sus datos se completan solos; si
  // no, se piden en el paso de confirmación.
  //
  // La sesión de Supabase tiene prioridad sobre el usuario de demostración:
  // es la única que corresponde a una cuenta real, y por tanto la única que
  // puede quedar asociada a la reserva en la base.
  const cuenta: Contact | null = usuario
    ? {
        name: usuario.nombre ?? '',
        email: usuario.email,
        phone: usuario.telefono ?? '',
      }
    : currentUser?.role === 'cliente'
      ? { name: currentUser.name, email: currentUser.email, phone: currentUser.phone }
      : null
  const reserva = useCrearReserva()
  const webpay = usePagoWebpay()
  const [calendarView, setCalendarView] = useState(() => mesActualEnElEstudio())
  // Los nombres se guardan junto a la reserva porque la pantalla final ya no
  // puede resolverlos: la reserva referencia ids de la base y los datos de
  // ejemplo no los conocen.
  const [confirmado, setConfirmado] = useState<{
    booking: Booking
    servicioNombre: string
    profesionalNombre: string
  } | null>(null)
  /**
   * Para que borrador se pulso «Continuar al abono», o `null` si no se pulso.
   *
   * Se guarda la clave del borrador y no un booleano para que el paso de pago
   * se cierre solo si el borrador cambia por otra via (Nuria lo reemplaza, o se
   * vuelve a un paso anterior): un booleano dejaria a la persona pagando una
   * reserva distinta de la que reviso.
   */
  const [pagoPara, setPagoPara] = useState<string | null>(null)
  /**
   * Contacto escrito en «Confirmar». Vive aqui y no en `ConfirmStep` porque ese
   * paso se desmonta al pasar al abono, y volver desde el pago no debe obligar a
   * escribirlo otra vez.
   */
  const [contactoEscrito, setContactoEscrito] = useState<Contact | null>(null)
  /**
   * Clave del borrador cuyo intento de reserva fallo. El error de
   * `useCrearReserva` solo se muestra mientras el borrador sea ese: si cambia
   * por cualquier via (Nuria lo reemplaza, se elige otro servicio u otra hora),
   * el aviso del intento anterior no corresponde a lo que se ve. Derivarlo asi
   * evita tener que limpiar el error en cada camino que cambia el borrador.
   */
  const [fallidoPara, setFallidoPara] = useState<string | null>(null)
  /**
   * La reserva que ya se guardo para un borrador cuyo cobro no llego a abrirse.
   *
   * El cobro va DESPUES de crear la reserva (Webpay la identifica por su
   * codigo), asi que puede fallar con la reserva ya en la base. Reintentar debe
   * cobrar esa misma reserva, no crear otra por la misma hora. Va atada a la
   * clave del borrador por la misma razon que `fallidoPara`: si el borrador
   * cambia, ese codigo ya no corresponde a lo que se ve. Y al contacto: ver
   * `claveContacto`.
   *
   * Arranca desde sessionStorage: volver de Webpay sin pagar recarga esta
   * pagina, y elegir de nuevo la misma hora debe cobrar la misma reserva.
   */
  const [reservaGuardada, setReservaGuardada] = useState<ReservaSinPagar | null>(
    leerReservaSinPagar,
  )
  /**
   * Sin abono: si se paga ahora con Webpay o en el estudio.
   *
   * Vive aqui y no en `ConfirmStep` porque ese paso se desmonta cuando la
   * disponibilidad se recarga, y la eleccion se perderia en silencio. Por
   * defecto, en el estudio: es como funciona hoy el salon.
   */
  const [pagarAhora, setPagarAhora] = useState(false)

  // Servicio, profesionales y horario salen de la base, no de los seeds.
  const servicioState = useServicioDetalle(bookingDraft.serviceId)
  const profesionalesState = useProfesionalesPorServicio(bookingDraft.serviceId)
  const disponibilidad = useDisponibilidad(bookingDraft.professionalId)

  /**
   * El profesional que llega preseleccionado, resuelto POR SU ID.
   *
   * Hace falta aparte porque `profesionalesState` lista a quienes realizan el
   * servicio, y en el paso de servicio todavia no hay servicio: ese hook
   * devuelve `[]` y el prop `preselectedProfessional` llegaba siempre
   * `undefined`. El filtro del catalogo existia desde el principio y era
   * inalcanzable.
   *
   * Solo se consulta cuando falta el servicio, que es cuando sirve para filtrar.
   */
  const idsPreseleccion = useMemo(
    () =>
      bookingDraft.professionalId && !bookingDraft.serviceId
        ? [bookingDraft.professionalId]
        : [],
    [bookingDraft.professionalId, bookingDraft.serviceId],
  )
  const preseleccionState = useProfesionalesPorIds(idsPreseleccion)
  // Los servicios que esa persona realiza: sin ellos el filtro no tiene con que
  // comparar. Antes el `Professional` se armaba con `serviceIds: []`, asi que
  // aun llegando definido habria vaciado la lista entera.
  const serviciosDelPreseleccionado = useServiciosDeProfesional(
    bookingDraft.serviceId ? undefined : bookingDraft.professionalId,
  )

  /**
   * El calculo de horas (getMonthDays, getSlotsForDate) espera el `Professional`
   * del prototipo. En vez de duplicar esa logica, se arma uno con los datos de
   * la base y el horario ya convertido: asi la agenda sigue siendo el mismo
   * codigo, probado, y solo cambia de donde salen los datos.
   */
  const professional: Professional | undefined = useMemo(() => {
    const elegido = profesionalesState.profesionales.find((p) => p.id === bookingDraft.professionalId)
    if (!elegido) return undefined
    return {
      id: elegido.id,
      name: elegido.nombre,
      role: elegido.especialidad,
      experienceYears: 0,
      bio: '',
      serviceIds: [],
      imageUrl: elegido.avatarUrl ?? undefined,
      imageEncuadre: elegido.avatarEncuadre,
      availability: disponibilidad.horario,
    }
  }, [profesionalesState.profesionales, bookingDraft.professionalId, disponibilidad.horario])


  /**
   * El preseleccionado, en la forma que espera `ServiceStep`, con sus servicios
   * de verdad. `undefined` mientras se resuelve: filtrar con la lista a medias
   * esconderia servicios que esa persona si realiza.
   */
  const preseleccionado: Professional | undefined = useMemo(() => {
    const ficha = bookingDraft.professionalId
      ? preseleccionState.porId.get(bookingDraft.professionalId)
      : undefined
    if (!ficha || preseleccionState.cargando || serviciosDelPreseleccionado.cargando) {
      return undefined
    }
    return {
      id: ficha.id,
      name: ficha.nombre,
      role: ficha.especialidad,
      experienceYears: 0,
      bio: '',
      serviceIds: serviciosDelPreseleccionado.servicios.map((s) => s.id),
      imageUrl: ficha.avatarUrl ?? undefined,
      imageEncuadre: ficha.avatarEncuadre,
      availability: disponibilidad.horario,
    }
  }, [
    bookingDraft.professionalId,
    preseleccionState.porId,
    preseleccionState.cargando,
    serviciosDelPreseleccionado.servicios,
    serviciosDelPreseleccionado.cargando,
    disponibilidad.horario,
  ])

  const service = servicioState.estado === 'listo' ? toVista(servicioState.servicio) : undefined

  /**
   * El paso de la pregunta solo existe para los servicios que tienen una.
   *
   * Mientras el servicio se carga, `service` es undefined y esto da `false`, asi
   * que el asistente calcula un paso de mas —'professional'— durante un render.
   * No se ve: `esperandoServicio` tapa todo lo que hay bajo el indicador hasta
   * que el servicio llega. Lo unico que parpadea es el numero resaltado.
   */
  const preguntaAlgo = service?.variantes != null

  /**
   * El profesional del borrador NO realiza el servicio elegido.
   *
   * Pasaba de verdad: entrando por "Ver agenda completa" el borrador trae solo
   * `professionalId`, y al elegir despues un servicio que esa persona no hace,
   * `step` valia 'date' —porque hay professionalId— pero `professional` quedaba
   * `undefined` al no estar en la lista del servicio. Ningun bloque cumplia su
   * condicion y la pantalla se quedaba con el indicador de pasos y NADA debajo.
   *
   * Se exige que la lista este resuelta (`!cargando` y sin error) antes de
   * juzgar: mientras carga esta vacia, y darla por incompatible mandaria a todo
   * el mundo al paso de profesional durante un render.
   *
   * Tambien cubre el caso de que el estudio desasigne el servicio con el
   * asistente abierto, que es el mismo callejon por otra via.
   */
  const profesionalNoRealizaElServicio =
    Boolean(bookingDraft.serviceId) &&
    Boolean(bookingDraft.professionalId) &&
    !profesionalesState.cargando &&
    profesionalesState.error === null &&
    !profesionalesState.profesionales.some((p) => p.id === bookingDraft.professionalId)

  const step: Step = !bookingDraft.serviceId
    ? 'service'
    : preguntaAlgo && !bookingDraft.varianteOpcionId
      ? 'variant'
      : // Un profesional que no realiza el servicio se trata como si no
        // estuviera elegido: asi el asistente vuelve a preguntar en vez de
        // intentar pintar una agenda de alguien que no esta.
        !bookingDraft.professionalId || profesionalNoRealizaElServicio
        ? 'professional'
        : !bookingDraft.dateISO
          ? 'date'
          : !bookingDraft.time
            ? 'time'
            : 'confirm'

  /**
   * Los pasos de agenda (fecha, hora, confirmacion) necesitan `professional`.
   *
   * Si no se resuelve y la incompatibilidad no se puede juzgar —la consulta
   * fallo, o aun va en camino—, ningun bloque del render cumple su condicion y
   * la pantalla se queda con el indicador de pasos y NADA debajo. Era el hueco
   * original y tenia tres entradas, no una: la incompatibilidad la cierra
   * `profesionalNoRealizaElServicio`, y estas dos las cubre el aviso de abajo.
   */
  const pasoDeAgenda = step === 'date' || step === 'time' || step === 'confirm'
  const sinProfesionalQuePintar = pasoDeAgenda && professional === undefined

  /**
   * La opcion elegida, resuelta contra el servicio que hay AHORA.
   *
   * Puede no encontrarse: si el estudio edita las opciones mientras alguien
   * tiene el asistente abierto, el id del borrador deja de existir. En ese caso
   * vale `undefined` y el paso vuelve a preguntar, que es preferible a reservar
   * con un precio que ya no esta en el catalogo.
   */
  const opcionElegida = service?.variantes?.opciones.find(
    (o) => o.id === bookingDraft.varianteOpcionId,
  )

  /**
   * Lo que se va a cobrar. Es el precio de la opcion elegida y, si el servicio
   * no pregunta nada, su `precioBase`.
   *
   * Se calcula una sola vez y se usa en el resumen, en la confirmacion y en los
   * puntos: tres sitios que antes leian `precioBase` por separado y que con
   * variantes habrian mostrado tres cifras distintas de la real.
   */
  const precioTotal = opcionElegida ? opcionElegida.precio : (service?.precioBase ?? 0)

  /**
   * La regla unica de abono-servicios-unas: `abono > 0` agrega el paso de pago;
   * con 0 el flujo es exactamente el de antes. No se mira la categoria.
   *
   * Se mira el abono que de verdad se cobra, no el configurado: una opcion de
   * precio 0 deja el abono en 0 en la base, y forzar el paso llevaria a un
   * cobro que el servidor rechaza sin salida para la clienta.
   */
  const conAbono = abonoACobrar(precioTotal, service?.abono ?? 0) > 0
  const claveBorrador = [
    bookingDraft.serviceId,
    bookingDraft.varianteOpcionId,
    bookingDraft.professionalId,
    bookingDraft.dateISO,
    bookingDraft.time,
  ].join('|')
  const enPagoAbono = step === 'confirm' && conAbono && pagoPara === claveBorrador
  const errorVigente = fallidoPara === claveBorrador ? reserva.error : null
  // El error de Webpay solo existe tras guardar la reserva de ESTE borrador.
  const errorDePago = reservaGuardada?.clave === claveBorrador ? webpay.error : null

  /** El codigo ya guardado para este borrador y este contacto, si lo hay. */
  function codigoGuardadoPara(contact: Contact): string | null {
    return reservaGuardada?.clave === claveBorrador &&
      reservaGuardada.contacto === claveContacto(contact)
      ? reservaGuardada.codigo
      : null
  }

  // Cada paso del asistente vuelve al inicio de la pantalla.
  useScrollToTopOnChange(confirmado ? 'success' : enPagoAbono ? 'abono' : step)

  if (confirmado) {
    return (
      <SuccessScreen
        booking={confirmado.booking}
        servicioNombre={confirmado.servicioNombre}
        profesionalNombre={confirmado.profesionalNombre}
        registered={!confirmado.booking.guest}
        correoEnviado={reserva.correoEnviado}
      />
    )
  }

  // Las etiquetas del indicador se arman segun haya o no pregunta, de modo que
  // el numero resaltado corresponda con lo que se esta viendo.
  const etiquetasPasos = [
    ...(preguntaAlgo
      ? ['Servicio', 'Opción', 'Profesional', 'Fecha', 'Hora', 'Confirmación']
      : ['Servicio', 'Profesional', 'Fecha', 'Hora', 'Confirmación']),
    ...(conAbono ? ['Abono'] : []),
  ]

  const stepIndex =
    (preguntaAlgo
      ? { service: 0, variant: 1, professional: 2, date: 3, time: 4, confirm: 5 }[step]
      : { service: 0, variant: 1, professional: 1, date: 2, time: 3, confirm: 4 }[step]) +
    (enPagoAbono ? 1 : 0)

  function clearFrom(field: 'service' | 'variant' | 'professional' | 'date' | 'time') {
    setBookingDraft((d) => {
      const next = { ...d }
      if (field === 'service') {
        delete next.serviceId
        // La eleccion pertenece al servicio: conservarla al cambiar de servicio
        // aplicaria la opcion de uno a otro.
        delete next.varianteOpcionId
        delete next.professionalId
        delete next.dateISO
        delete next.time
      } else if (field === 'variant') {
        // Cambiar la respuesta cambia el precio, asi que se vuelve a preguntar
        // desde ahi: lo elegido despues sigue siendo valido y no se borra.
        delete next.varianteOpcionId
      } else if (field === 'professional') {
        delete next.professionalId
        delete next.dateISO
        delete next.time
      } else if (field === 'date') {
        delete next.dateISO
        delete next.time
      } else {
        delete next.time
      }
      return next
    })
  }

  // Pasados el primer paso, todo depende del servicio: si aún no llega, no se
  // puede pintar nada coherente debajo del Stepper.
  const esperandoServicio = step !== 'service' && servicioState.estado !== 'listo'

  // De la fecha en adelante todo depende del horario del profesional: si aún
  // no llega, falta o falló, no hay fechas que ofrecer.
  const pasosConAgenda = step === 'date' || step === 'time' || step === 'confirm'
  const esperandoHorario =
    !esperandoServicio &&
    pasosConAgenda &&
    (disponibilidad.cargando || disponibilidad.error !== null || disponibilidad.sinHorario)

  /**
   * Guarda la reserva del borrador y devuelve su codigo, o `null` si la base la
   * rechazo (el error queda en `reserva.error` y lo muestra el paso que la
   * pidio, conservando lo elegido para reintentar).
   *
   * Si ya hay una guardada para este borrador y este contacto —el cobro fallo
   * despues, o la clienta volvio de Webpay sin pagar— se devuelve esa y no se
   * crea otra.
   *
   * `conCorreo` es falso en el camino de Webpay: el aviso sale al aprobarse el
   * pago, no al guardar una reserva que todavia no esta pagada.
   */
  async function guardarReserva(contact: Contact, conCorreo: boolean): Promise<string | null> {
    const previo = codigoGuardadoPara(contact)
    if (previo !== null) return previo
    const fecha = bookingDraft.dateISO
    const horaInicio = bookingDraft.time
    if (!service || !professional || !fecha || !horaInicio) return null

    const codigo = generateCode(fecha)
    // La del momento de pedirla: si el borrador cambia mientras viaja, el
    // resultado no se le atribuye al nuevo.
    const clave = claveBorrador
    // La hora de término se calcula al reservar y se guarda: si mañana
    // cambia la duración del servicio, esta reserva conserva el bloque
    // que realmente se tomó.
    const horaFin = minutesToTime(timeToMinutes(horaInicio) + service.duracionMinutos)

    const guardada = await reserva.crear({
      servicioId: service.id,
      profesionalId: professional.id,
      fecha,
      horaInicio,
      horaFin,
      clienteNombre: contact.name,
      clienteEmail: contact.email,
      clienteTelefono: contact.phone,
      codigo,
      // Con sesión la reserva queda asociada a la cuenta, y es lo
      // único que después permite leerla: la política de RLS
      // entrega las filas cuyo cliente_id coincide con auth.uid().
      // Sin sesión va NULL, que es lo que la política de inserción
      // exige del rol anónimo.
      clienteId: usuario?.id ?? null,
      /**
       * COPIA de lo elegido, no su id. El estudio va a editar estas
       * opciones: guardar solo el id dejaria que un cambio de precio
       * reescribiera lo cobrado en reservas ya hechas. Y pesa mas
       * porque `reservas` no tiene columna de precio.
       *
       * `null` cuando el servicio no pregunta nada, que es el caso de
       * los 17 actuales.
       */
      varianteElegida: opcionElegida
        ? {
            pregunta: service.variantes?.pregunta ?? '',
            opcionId: opcionElegida.id,
            etiqueta: opcionElegida.etiqueta,
            precio: opcionElegida.precio,
          }
        : null,
    }, { conCorreo })

    if (!guardada) {
      setFallidoPara(clave)
      return null
    }
    const guardadaAhora = { clave, contacto: claveContacto(contact), codigo }
    setReservaGuardada(guardadaAhora)
    recordarReservaSinPagar(guardadaAhora)
    return codigo
  }

  /**
   * Reserva y lleva a Webpay. Es el unico camino con abono, y el de «pagar
   * ahora» sin el.
   *
   * Se manda solo el codigo: el monto (abono o total) lo decide el servidor
   * con la reserva. No se limpia el borrador ni se pinta la pantalla de exito:
   * eso lo hace /confirmacion-pago al volver. Si el cobro no llega a abrirse,
   * el paso sigue en pantalla con el aviso y el boton reintenta solo el cobro.
   */
  async function pagarConWebpay(contact: Contact) {
    const codigo = await guardarReserva(contact, false)
    if (codigo === null) return
    await webpay.pagar({ tipo: 'reserva', codigo })
  }

  /** Reserva sin cobrar nada: solo para servicios sin abono. */
  async function reservarYPagarEnEstudio(contact: Contact) {
    const fecha = bookingDraft.dateISO
    const horaInicio = bookingDraft.time
    if (!service || !professional || !fecha || !horaInicio) return
    // Si ya quedo guardada camino a Webpay, se guardo sin aviso: se manda ahora.
    const veniaDeWebpay = codigoGuardadoPara(contact) !== null
    const codigo = await guardarReserva(contact, true)
    if (codigo === null) return
    if (veniaDeWebpay) reserva.avisar(codigo)
    // Queda reservada sin cobro en linea: ya no hay nada que reintentar.
    olvidarReservaSinPagar()

    const booking: Booking = {
      id: `b-${Date.now()}`,
      code: codigo,
      serviceId: service.id,
      professionalId: professional.id,
      clientName: contact.name,
      clientEmail: contact.email,
      clientPhone: contact.phone,
      // Invitada es quien reserva sin cuenta de Supabase: solo esa
      // sesión deja la reserva asociada a un perfil. El usuario de
      // demostración no crea ninguna.
      guest: usuario === null,
      dateISO: fecha,
      time: horaInicio,
      durationMin: service.duracionMinutos,
      price: precioTotal,
      // Este camino solo existe sin abono: con abono se paga en Webpay y el
      // comprobante lo muestra /confirmacion-pago.
      abono: 0,
      // La base la guarda como 'pendiente': confirmarla es decisión
      // del estudio, no de quien reserva.
      status: 'confirmada',
    }

    // El estado local sigue siendo el modelo de LECTURA: las
    // políticas no otorgan SELECT sobre `reservas`, así que
    // "mis reservas" no puede leerlas de la base todavía.
    addBooking(booking)
    setBookingDraft(() => ({}))
    setConfirmado({
      booking,
      servicioNombre: service.nombre,
      profesionalNombre: professional.name,
    })
  }

  return (
    // pb-28: deja libre la franja del boton flotante de Nuria (fixed, abajo a
    // la derecha), que si no tapa el final del resumen lateral.
    <div className="mx-auto max-w-5xl px-6 pb-28 pt-12">
      {/* Sin scroll horizontal: el Stepper pasa solo a la linea compacta si la
          fila no cabe. */}
      <div className="mb-10">
        <Stepper currentIndex={stepIndex} labels={etiquetasPasos} />
      </div>

      {esperandoServicio && servicioState.estado === 'cargando' && (
        <Aviso titulo="Cargando el servicio…" descripcion="Estamos leyendo los datos de tu reserva." />
      )}

      {esperandoServicio && servicioState.estado === 'error' && (
        <Aviso
          titulo="No pudimos cargar el servicio"
          descripcion={servicioState.mensaje}
          accion={{ label: 'Elegir otro servicio', onClick: () => clearFrom('service') }}
        />
      )}

      {esperandoServicio && servicioState.estado === 'no-encontrado' && (
        <Aviso
          titulo="Ese servicio ya no está disponible"
          descripcion="Puede que haya cambiado de nombre o se haya dado de baja del catálogo."
          accion={{ label: 'Elegir otro servicio', onClick: () => clearFrom('service') }}
        />
      )}

      {/* La consulta de profesionales fallo. Antes esto dejaba la pantalla
          muda; ahora se dice y se ofrece salida, igual que ya se hacia con el
          servicio y con la agenda. */}
      {sinProfesionalQuePintar && profesionalesState.error !== null && (
        <Aviso
          titulo="No pudimos cargar los profesionales"
          descripcion={profesionalesState.error}
          accion={{ label: 'Elegir otro servicio', onClick: () => clearFrom('service') }}
        />
      )}

      {/* La consulta aun va en camino. Con red lenta son segundos, no un
          parpadeo, y sin esto el hueco parece una pantalla rota. */}
      {sinProfesionalQuePintar &&
        profesionalesState.error === null &&
        !profesionalNoRealizaElServicio && (
          <Aviso
            titulo="Cargando la agenda…"
            descripcion="Estamos recuperando los datos de la profesional."
          />
        )}

      {step === 'service' && (
        <ServiceStep
          preselectedProfessional={preseleccionado}
          onSelect={(serviceId) => setBookingDraft((d) => ({ ...d, serviceId }))}
          /* Soltar la preseleccion y ver el catalogo entero. Sin esto, una
             ficha sin servicios asignados dejaba el catalogo vacio y sin
             ninguna salida dentro de la aplicacion: el filtro es nuevo, y antes
             el catalogo se veia completo porque el prop nunca llegaba. */
          onVerTodos={() =>
            setBookingDraft((d) => {
              const siguiente = { ...d }
              delete siguiente.professionalId
              return siguiente
            })
          }
        />
      )}

      {/* Solo para los servicios que preguntan algo. `service.variantes` no es
          null aqui: es lo que puso el paso en 'variant'. */}
      {step === 'variant' && service?.variantes && (
        <ServiceVariantStep
          servicioNombre={service.nombre}
          variante={service.variantes}
          opcionElegidaId={bookingDraft.varianteOpcionId}
          onSelect={(varianteOpcionId) =>
            setBookingDraft((d) => ({ ...d, varianteOpcionId }))
          }
          onBack={() => clearFrom('service')}
        />
      )}

      {step === 'professional' && service && (
        <ProfessionalStep
          service={service}
          profesionales={profesionalesState.profesionales}
          cargando={profesionalesState.cargando}
          error={profesionalesState.error}
          avisoIncompatible={profesionalNoRealizaElServicio}
          onBack={() => clearFrom('service')}
          onSelect={(professionalId) => setBookingDraft((d) => ({ ...d, professionalId }))}
        />
      )}

      {esperandoHorario && disponibilidad.cargando && (
        <Aviso titulo="Cargando la agenda…" descripcion="Estamos leyendo el horario del profesional." />
      )}

      {esperandoHorario && disponibilidad.error && (
        <Aviso
          titulo="No pudimos cargar la agenda"
          descripcion={disponibilidad.error}
          accion={{ label: 'Elegir otro profesional', onClick: () => clearFrom('professional') }}
        />
      )}

      {/* El profesional existe pero no tiene ni un bloque en `disponibilidad`:
          sin horario no hay fechas que ofrecer. Sin este aviso los pasos
          siguientes no renderizarian nada y la pantalla quedaria en blanco. */}
      {esperandoHorario && disponibilidad.sinHorario && (
        <Aviso
          titulo="Este profesional todavía no tiene agenda"
          descripcion="Aún no tiene horarios cargados, así que no podemos mostrar fechas ni horas disponibles."
          accion={{ label: 'Elegir otro profesional', onClick: () => clearFrom('professional') }}
        />
      )}

      {step === 'date' && !esperandoHorario && service && professional && (
        <DateStep
          service={service}
          precio={precioTotal}
          professional={professional}
          days={getMonthDays(calendarView.year, calendarView.month, professional, bookings)}
          calendarView={calendarView}
          onChangeView={setCalendarView}
          onBack={() => clearFrom('professional')}
          onSelect={(dateISO) => setBookingDraft((d) => ({ ...d, dateISO }))}
        />
      )}

      {step === 'time' && !esperandoHorario && service && professional && bookingDraft.dateISO && (
        <TimeStep
          dateISO={bookingDraft.dateISO}
          professional={professional}
          slots={getSlotsForDate(bookingDraft.dateISO, professional, bookings)}
          onBack={() => clearFrom('date')}
          onChangeDate={() => clearFrom('date')}
          onSelect={(time) => setBookingDraft((d) => ({ ...d, time }))}
        />
      )}

      {step === 'confirm' && !enPagoAbono && !esperandoHorario && service && professional && bookingDraft.dateISO && bookingDraft.time && (
        <ConfirmStep
          service={service}
          precio={precioTotal}
          eleccion={
            opcionElegida
              ? {
                  pregunta: service.variantes?.pregunta ?? '',
                  etiqueta: opcionElegida.etiqueta,
                }
              : null
          }
          onChangeEleccion={() => clearFrom('variant')}
          professionalName={professional.name}
          dateISO={bookingDraft.dateISO}
          time={bookingDraft.time}
          cuenta={cuenta}
          contactoEscrito={contactoEscrito}
          conSesion={usuario !== null}
          onBack={() => clearFrom('time')}
          guardando={reserva.guardando}
          abriendoPago={webpay.enviando}
          // Con abono este paso no crea nada ni cobra: un fallo se vio en el
          // paso «Abono» y repetirlo aqui al volver confundiria.
          errorAlGuardar={conAbono ? null : errorVigente}
          errorDePago={conAbono ? null : errorDePago}
          pagarAhora={pagarAhora}
          onPagarAhora={setPagarAhora}
          onConfirm={(contact) => {
            setContactoEscrito(contact)
            // Con abono, «Continuar al abono» no crea nada: la reserva se crea
            // al pulsar pagar en el paso «Abono», justo antes de ir a Webpay.
            // El error de un intento anterior se limpia: avisar de un fallo
            // que no corresponde a lo que se ve confunde.
            if (conAbono) {
              reserva.limpiarError()
              setPagoPara(claveBorrador)
            } else if (pagarAhora) void pagarConWebpay(contact)
            else void reservarYPagarEnEstudio(contact)
          }}
        />
      )}

      {enPagoAbono && !esperandoHorario && service && professional && bookingDraft.dateISO && bookingDraft.time && contactoEscrito && (
        <PasoAbono
          servicioNombre={service.nombre}
          profesionalNombre={professional.name}
          dateISO={bookingDraft.dateISO}
          time={bookingDraft.time}
          precio={precioTotal}
          abono={abonoACobrar(precioTotal, service.abono)}
          guardando={reserva.guardando}
          abriendoPago={webpay.enviando}
          errorAlGuardar={errorVigente}
          errorDePago={errorDePago}
          onBack={() => {
            reserva.limpiarError()
            setPagoPara(null)
          }}
          onPagar={() => void pagarConWebpay(contactoEscrito)}
        />
      )}
    </div>
  )
}

function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="mb-4 text-sm text-muted hover:text-ink">
      ← {label}
    </button>
  )
}

function ServiceStep({
  preselectedProfessional,
  onSelect,
  onVerTodos,
}: {
  preselectedProfessional?: Professional
  onSelect: (serviceId: string) => void
  /** Suelta la preseleccion para ver el catalogo sin filtrar. */
  onVerTodos: () => void
}) {
  const { servicios, cargando, error } = useServicios()

  // `preselectedProfessional.serviceIds` sale de `useServiciosDeProfesional`,
  // asi que son ids de la base y el cruce funciona. Antes se armaba con
  // `serviceIds: []` y este filtro vaciaba la lista; el comentario que habia
  // aqui lo achacaba a los ids del prototipo, que no era la causa.
  const list = preselectedProfessional
    ? servicios.filter((s) => preselectedProfessional.serviceIds.includes(s.id))
    : servicios

  return (
    <div>
      <h1 className="font-serif-display text-4xl text-ink">¿Qué servicio quieres?</h1>
      <p className="mt-2 text-sm text-muted">
        {preselectedProfessional ? (
          <>
            Servicios que realiza <strong className="text-ink">{preselectedProfessional.name}</strong>.{' '}
            {/* La salida del filtro. Imprescindible: una ficha sin servicios
                asignados deja esta lista vacia, y sin este boton no hay forma
                de volver al catalogo completo sin recargar la pagina. */}
            <button
              type="button"
              onClick={onVerTodos}
              className="font-medium text-ink underline decoration-line underline-offset-4"
            >
              Ver todos los servicios
            </button>
          </>
        ) : (
          'Explora el catálogo y elige el que prefieras.'
        )}
      </p>

      {cargando && (
        <p className="mt-8 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
          Cargando el catálogo…
        </p>
      )}

      {error && (
        <p className="mt-8 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
          No pudimos cargar el catálogo: {error}
        </p>
      )}

      {!cargando && !error && (
        <>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((s) => (
              <button
                key={s.id}
                onClick={() => onSelect(s.id)}
                className="card-hover flex flex-col overflow-hidden rounded-2xl border border-line-soft bg-paper text-left"
              >
                {/* `overflow-hidden` del contenedor recorta la imagen con el
                    mismo radio de la tarjeta, sin redondearla por su cuenta:
                    asi no quedan esquinas dobles. */}
                <AppImage
                  src={fotoDeServicio(s)}
                  encuadre={s.imagenEncuadre}
                  label={s.nombre.split(' ')[0].toUpperCase()}
                  alt={s.nombre}
                  className="aspect-[4/3] w-full"
                />
                <div className="p-5">
                  <Kicker>{categoryLabel(s.categoria)}</Kicker>
                  <h3 className="mt-1 font-serif-display text-lg text-ink">{s.nombre}</h3>
                  <div className="mt-3 flex items-center justify-between text-sm text-ink">
                    <span>{s.duracionMinutos} min</span>
                    <span className="font-medium">{etiquetaDePrecio(s)}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {list.length === 0 && (
            <p className="mt-8 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
              No hay servicios disponibles por ahora.
            </p>
          )}
        </>
      )}
    </div>
  )
}

function ProfessionalStep({
  service,
  profesionales,
  cargando,
  error,
  avisoIncompatible,
  onBack,
  onSelect,
}: {
  service: ServicioReservaVista
  profesionales: Profesional[]
  cargando: boolean
  error: string | null
  /**
   * Se llego aqui porque el profesional que traia el borrador NO realiza este
   * servicio. Sin decirlo, la pregunta parece un paso atras inexplicable.
   */
  avisoIncompatible: boolean
  onBack: () => void
  onSelect: (professionalId: string) => void
}) {
  return (
    <div>
      <BackLink label="Cambiar servicio" onClick={onBack} />
      <h1 className="font-serif-display text-4xl text-ink">¿Con quién?</h1>
      <p className="mt-2 text-sm text-muted">
        Profesionales que realizan <strong className="text-ink">{service.nombre}</strong>.
      </p>

      {/* Explica el salto. Quien venia con una profesional en mente necesita
          saber que no se perdio su eleccion: es que no hace este servicio. */}
      {avisoIncompatible && (
        <p className="mt-4 rounded-xl border border-line bg-paper px-4 py-3 text-sm text-ink">
          La profesional que tenías elegida no realiza {service.nombre}. Elige a alguien de esta
          lista, o{' '}
          <button
            type="button"
            onClick={onBack}
            className="font-medium underline decoration-line underline-offset-4"
          >
            cambia de servicio
          </button>
          .
        </p>
      )}

      {cargando && (
        <p className="mt-8 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
          Cargando profesionales…
        </p>
      )}

      {error && (
        <p className="mt-8 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
          No pudimos cargar los profesionales: {error}
        </p>
      )}

      {!cargando && !error && (
        <>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {profesionales.map((p) => (
              <button
                key={p.id}
                onClick={() => onSelect(p.id)}
                className="flex items-center gap-4 rounded-2xl border border-line-soft bg-paper p-5 text-left hover:shadow-md"
              >
                {p.avatarUrl ? (
                  <AppImage
                    src={p.avatarUrl}
                    encuadre={p.avatarEncuadre}
                    alt={p.nombre}
                    className="h-12 w-12 shrink-0 rounded-full"
                  />
                ) : (
                  <Avatar
                    initials={p.nombre
                      .split(' ')
                      .map((n) => n[0])
                      .join('')}
                  />
                )}
                <div>
                  <p className="font-medium text-ink">{p.nombre}</p>
                  <p className="text-sm text-muted">{p.especialidad}</p>
                </div>
              </button>
            ))}
          </div>

          {profesionales.length === 0 && (
            <p className="mt-8 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
              Este servicio aún no tiene profesionales asignados.
            </p>
          )}
        </>
      )}
    </div>
  )
}

function DateStep({
  service,
  precio,
  professional,
  days,
  calendarView,
  onChangeView,
  onBack,
  onSelect,
}: {
  service: ServicioReservaVista
  /**
   * El precio ya resuelto: el de la opcion elegida, o el base si el servicio no
   * pregunta nada. Llega como prop y no se lee de `service.precioBase` porque
   * ese seria el precio equivocado en cuanto hay variantes.
   */
  precio: number
  professional: Professional
  days: ReturnType<typeof getMonthDays>
  calendarView: { year: number; month: number }
  onChangeView: (v: { year: number; month: number }) => void
  onBack: () => void
  onSelect: (dateISO: string) => void
}) {
  return (
    <div>
      <BackLink label="Cambiar profesional" onClick={onBack} />
      <h1 className="font-serif-display text-4xl text-ink">Elige una fecha</h1>
      <p className="mt-2 text-sm text-muted">
        {service.nombre} con {professional.name} · {service.duracionMinutos} min
      </p>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <Calendar
          monthLabel={monthLabel(calendarView.year, calendarView.month)}
          days={days}
          onSelectDate={onSelect}
          prevDisabled={esMesActual(calendarView)}
          onPrevMonth={() =>
            onChangeView(
              calendarView.month === 0
                ? { year: calendarView.year - 1, month: 11 }
                : { year: calendarView.year, month: calendarView.month - 1 },
            )
          }
          onNextMonth={() =>
            onChangeView(
              calendarView.month === 11
                ? { year: calendarView.year + 1, month: 0 }
                : { year: calendarView.year, month: calendarView.month + 1 },
            )
          }
        />

        <div className="h-fit rounded-2xl bg-line-soft/60 p-6">
          <Kicker>Tu reserva</Kicker>
          <dl className="mt-4 space-y-4 text-sm">
            <div>
              <dt className="text-muted">Servicio</dt>
              <dd className="mt-0.5 font-medium text-ink">{service.nombre}</dd>
            </div>
            <div>
              <dt className="text-muted">Profesional</dt>
              <dd className="mt-0.5 font-medium text-ink">{professional.name}</dd>
            </div>
            <div>
              <dt className="text-muted">Duración</dt>
              <dd className="mt-0.5 font-medium text-ink">{service.duracionMinutos} min</dd>
            </div>
          </dl>
          <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
            <span className="text-sm text-muted">Total</span>
            <span className="font-serif-display text-2xl text-ink">
              {formatPrice(precio)}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function TimeStep({
  dateISO,
  professional,
  slots,
  onBack,
  onChangeDate,
  onSelect,
}: {
  dateISO: string
  professional: Professional
  slots: ReturnType<typeof getSlotsForDate>
  onBack: () => void
  onChangeDate: () => void
  onSelect: (time: string) => void
}) {
  return (
    <div>
      <BackLink label="Cambiar fecha" onClick={onBack} />
      <h1 className="font-serif-display text-4xl text-ink">Elige tu hora</h1>
      <p className="mt-2 text-sm text-muted first-letter:uppercase">
        {formatWeekdayLong(dateISO)} · {professional.name}
      </p>

      <div className="mt-8">
        {slots.length > 0 ? (
          <TimeSlotGrid slots={slots} onSelect={onSelect} />
        ) : (
          <p className="rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">
            {professional.name} no atiende este día.
          </p>
        )}
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-line p-6">
        <div>
          <p className="font-medium text-ink">¿Ninguna hora te sirve?</p>
          <p className="text-sm text-muted">
            Revisa otro día o cambia de profesional. Solo mostramos bloques realmente disponibles.
          </p>
        </div>
        <button
          onClick={onChangeDate}
          className="rounded-full border border-line px-5 py-2.5 text-sm font-medium text-ink hover:bg-ivory"
        >
          Ver otra fecha
        </button>
      </div>
    </div>
  )
}

function ConfirmStep({
  service,
  precio,
  eleccion,
  onChangeEleccion,
  professionalName,
  dateISO,
  time,
  cuenta,
  contactoEscrito,
  conSesion,
  onBack,
  onConfirm,
  guardando,
  errorAlGuardar,
  abriendoPago,
  errorDePago,
  pagarAhora,
  onPagarAhora,
}: {
  service: ServicioReservaVista
  /** Precio ya resuelto. Ver la nota en `DateStep`. */
  precio: number
  /**
   * Lo respondido en el paso de la pregunta, si hubo uno.
   *
   * Se muestra en el total porque es lo que explica la cifra: sin esto, alguien
   * que reservo "Largo" veria $22.000 sin saber de donde sale.
   */
  eleccion: { pregunta: string; etiqueta: string } | null
  /** Vuelve al paso de la pregunta para cambiar la respuesta. */
  onChangeEleccion: () => void
  professionalName: string
  dateISO: string
  time: string
  /** Datos de la cuenta con sesión, si los hay, para rellenar el formulario. */
  cuenta: Contact | null
  /** Lo escrito antes de pasar al abono, para no pedirlo de nuevo al volver. */
  contactoEscrito: Contact | null
  /** Sesión real de Supabase: es lo que decide si la reserva queda asociada. */
  conSesion: boolean
  onBack: () => void
  onConfirm: (contact: Contact) => void
  guardando: boolean
  errorAlGuardar: string | null
  /** Se esta abriendo Webpay: la pagina esta a punto de cambiar sola. */
  abriendoPago: boolean
  /** El cobro no se pudo abrir. La reserva SI quedo guardada. */
  errorDePago: string | null
  /** Sin abono: si se paga ahora con Webpay. Con abono no se usa. */
  pagarAhora: boolean
  onPagarAhora: (valor: boolean) => void
}) {
  // Lo que de verdad se cobra: la base lo limita al precio (ver abonoACobrar).
  const abono = abonoACobrar(precio, service.abono)
  const conAbono = abono > 0
  const [contact, setContact] = useState<Contact>(
    () => contactoEscrito ?? cuenta ?? { name: '', email: '', phone: '' },
  )
  const [showErrors, setShowErrors] = useState(false)

  // Una cuenta de Supabase puede no tener nombre ni teléfono: al registrarse
  // solo el correo es obligatorio. Si falta algo se piden los datos igual, ya
  // rellenados con lo que se sepa, en vez de mandar a la base una reserva sin
  // nombre que la restricción CHECK va a rechazar.
  const datosCompletos = Boolean(
    cuenta && cuenta.name.trim() && cuenta.email.trim() && cuenta.phone.trim(),
  )

  const errors = useMemo(() => {
    const next: Partial<Record<keyof Contact, string>> = {}
    if (!contact.name.trim()) next.name = 'Necesitamos tu nombre.'
    if (!contact.email.trim()) next.email = 'Necesitamos un correo para enviarte el detalle.'
    else if (!EMAIL_RE.test(contact.email.trim())) next.email = 'El formato del correo no es válido.'
    if (!contact.phone.trim()) next.phone = 'Necesitamos un teléfono de contacto.'
    return next
  }, [contact])

  return (
    <div>
      <BackLink label="Cambiar hora" onClick={onBack} />
      <h1 className="font-serif-display text-4xl text-ink">Revisa y confirma</h1>
      <p className="mt-2 text-sm text-muted">
        Aún no está reservado. Verificamos la disponibilidad al confirmar.
      </p>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-2xl border border-line-soft bg-paper">
          <div className="flex items-center gap-4 p-6">
            <AppImage
              src={service.imagenUrl}
              encuadre={service.imagenEncuadre}
              label={service.nombre.split(' ')[0].toUpperCase()}
              alt={service.nombre}
              className="h-16 w-16 shrink-0 rounded-xl"
            />
            <div>
              <p className="font-serif-display text-xl text-ink">{service.nombre}</p>
              <p className="text-sm text-muted">{categoryLabel(service.categoria)}</p>
            </div>
          </div>
          <div className="space-y-4 border-t border-line-soft p-6 text-sm">
            <Row label="Servicio" value={service.nombre} />
            <Row label="Profesional" value={professionalName} />
            <Row label="Fecha" value={formatLongDate(dateISO)} />
            <Row label="Hora" value={`${time} h`} />
            <Row label="Duración" value={`${service.duracionMinutos} min`} />
            <Row label="Lugar" value="Calle Ramón de la Cerda 22, Limache" />
          </div>

          {/* Sin cuenta, el correo y el teléfono son el único vínculo con la
              reserva: no hay perfil donde consultarla después. */}
          <div className="border-t border-line-soft p-6">
            <Kicker>{datosCompletos ? 'Tus datos' : 'Tus datos de contacto'}</Kicker>
            {datosCompletos && cuenta ? (
              <p className="mt-3 text-sm text-muted">
                Reservas como <span className="text-ink">{cuenta.name}</span> ({cuenta.email}).
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                <TextField
                  label="Nombre y apellido"
                  value={contact.name}
                  onChange={(name) => setContact({ ...contact, name })}
                  error={showErrors ? errors.name : undefined}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label="Correo electrónico"
                    value={contact.email}
                    onChange={(email) => setContact({ ...contact, email })}
                    error={showErrors ? errors.email : undefined}
                  />
                  <TextField
                    label="Teléfono"
                    value={contact.phone}
                    onChange={(phone) => setContact({ ...contact, phone })}
                    error={showErrors ? errors.phone : undefined}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="h-fit rounded-2xl bg-line-soft/60 p-6">
          <p className="text-sm text-muted">
            {conAbono
              ? 'Total del servicio'
              : pagarAhora
                ? 'Total a pagar ahora'
                : 'Total a pagar en el salón'}
          </p>
          <p className="mt-1 font-serif-display text-4xl text-ink">
            {formatPrice(precio)}
          </p>

          {conAbono && (
            <dl className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Abono hoy con Webpay</dt>
                <dd className="text-ink">{formatPrice(abono)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Saldo en el local</dt>
                <dd className="text-ink">{formatPrice(saldoTrasAbono(precio, abono))}</dd>
              </div>
            </dl>
          )}

          {eleccion && (
            <div className="mt-4 border-t border-line pt-4 text-sm">
              <p className="text-muted">{eleccion.pregunta}</p>
              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="text-ink">{eleccion.etiqueta}</p>
                <button
                  onClick={onChangeEleccion}
                  className="shrink-0 text-xs text-muted underline decoration-line underline-offset-4 hover:text-ink"
                >
                  Cambiar
                </button>
              </div>
            </div>
          )}
          {/* Solo sin abono hay eleccion: con abono el pago en linea es
              obligatorio y se hace en el paso siguiente. */}
          {!conAbono && (
            <fieldset className="mt-6 border-t border-line pt-5">
              <legend className="text-xs uppercase tracking-[0.12em] text-muted">
                Cómo quieres pagar
              </legend>
              <div className="mt-3 space-y-2">
                <OpcionPago
                  activa={!pagarAhora}
                  onElegir={() => onPagarAhora(false)}
                  titulo="Pagar en el estudio"
                  detalle="El día de tu hora, en efectivo o tarjeta"
                />
                <OpcionPago
                  activa={pagarAhora}
                  onElegir={() => onPagarAhora(true)}
                  titulo="Pagar ahora con Webpay"
                  detalle={`${formatPrice(precio)} con tarjeta de débito, crédito o prepago`}
                />
              </div>
            </fieldset>
          )}

          <Button
            full
            className="mt-6"
            disabled={guardando || abriendoPago}
            onClick={() => {
              setShowErrors(true)
              if (Object.keys(errors).length > 0) return
              onConfirm({
                name: contact.name.trim(),
                email: contact.email.trim(),
                phone: contact.phone.trim(),
              })
            }}
          >
            {conAbono
              ? 'Continuar al abono'
              : abriendoPago
                ? 'Redirigiendo a Webpay…'
                : guardando
                  ? 'Guardando…'
                  : pagarAhora
                    ? `Pagar ${formatPrice(precio)} con Webpay`
                    : 'Confirmar reserva'}
          </Button>

          {/* La reserva YA quedo guardada: si no se dice, parecera que se
              perdio y se intentara reservar otra vez. Sin abono, pagar en el
              estudio sigue siendo valido: la reserva no guarda medio de pago. */}
          {errorDePago && (
            <p role="alert" className="mt-3 rounded-xl border border-line px-4 py-3 text-sm text-ink">
              {errorDePago}
              <span className="mt-1 block text-xs text-muted">
                Tu hora quedó reservada. Puedes reintentar el pago o elegir pagar en el estudio.
              </span>
            </p>
          )}

          {/* La reserva no quedó guardada: se informa aquí y el botón sigue
              disponible para reintentar, sin perder lo que ya se eligió. */}
          {errorAlGuardar && (
            <p className="mt-3 rounded-xl border border-line px-4 py-3 text-sm text-ink">
              {errorAlGuardar}
            </p>
          )}
          <p className="mt-3 text-center text-xs text-muted">
            Puedes cancelar sin costo hasta 24 h antes de tu hora.
          </p>

          {!conSesion && (
            <div className="mt-5 border-t border-line pt-5 text-xs text-muted">
              <p>
                Estás reservando sin cuenta. Tu hora queda igual de confirmada, pero no quedará
                guardada en un perfil ni sumará los{' '}
                <span className="text-ink">
                  {pointsForPrice(precio)} puntos
                </span>{' '}
                que corresponden a este servicio.
              </p>
              <Link
                to="/registro"
                className="mt-2 inline-block font-medium text-ink underline underline-offset-2"
              >
                Crear una cuenta
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Una opcion de pago: radio nativo envuelto en su etiqueta. El navegador se
 * encarga de la exclusion mutua, el foco y las flechas del teclado, y de esta
 * eleccion depende que se cobre o no: cuanto menos comportamiento propio,
 * menos puede fallar.
 */
function OpcionPago({
  activa,
  onElegir,
  titulo,
  detalle,
}: {
  activa: boolean
  onElegir: () => void
  titulo: string
  detalle: string
}) {
  return (
    <label
      className={`flex w-full cursor-pointer items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
        activa ? 'border-ink bg-ink/[0.03]' : 'border-line-soft hover:border-line'
      }`}
    >
      <input
        type="radio"
        name="pago-reserva"
        checked={activa}
        onChange={onElegir}
        className="mt-0.5 h-4 w-4 shrink-0 accent-ink"
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{titulo}</span>
        <span className="mt-0.5 block text-xs text-muted">{detalle}</span>
      </span>
    </label>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted">{label}</span>
      <span className="text-ink">{value}</span>
    </div>
  )
}

function SuccessScreen({
  booking,
  servicioNombre,
  profesionalNombre,
  registered,
  correoEnviado,
}: {
  booking: Booking
  servicioNombre: string
  /**
   * Llega ya resuelto desde el asistente, igual que el nombre del servicio.
   * Antes se buscaba con getProfessional() en los datos de ejemplo, pero la
   * reserva guarda el id de la base: ahi no existe y se mostraba un guion.
   * Consultarlo de nuevo seria una peticion de mas, porque el asistente ya
   * tiene el profesional en la mano al confirmar.
   */
  profesionalNombre: string
  registered: boolean
  /** `null` mientras el correo viaja, `true` si salio, `false` si fallo. */
  correoEnviado: boolean | null
}) {
  const navigate = useNavigate()

  return (
    <div className="mx-auto max-w-xl px-6 py-16 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-olive-50 text-2xl text-olive-700">
        ✓
      </div>
      <h1 className="mt-6 font-serif-display text-4xl text-ink">Tu reserva está confirmada</h1>
      {/* Lo que dice depende de si el correo SALIO de verdad.
          Antes afirmaba "te enviamos el detalle" sin que existiera ningun envio,
          y ademas prometia un recordatorio 24 h antes que nadie manda. Ahora el
          envio existe, puede fallar, y en ese caso no se promete. */}
      <p className="mt-3 text-sm text-muted">
        {correoEnviado === false
          ? 'No pudimos enviarte el correo de confirmación, pero tu hora está tomada.'
          : correoEnviado === null
            ? `Estamos enviando el detalle a ${booking.clientEmail}.`
            : `Enviamos el detalle a ${booking.clientEmail}.`}
        {!registered &&
          ' Guarda tu código: es lo que necesitas para consultar o modificar tu hora.'}
      </p>

      <div className="mt-8 rounded-2xl border border-line-soft bg-paper p-6 text-left">
        <p className="text-xs font-medium tracking-wide text-muted-light">{booking.code}</p>
        <div className="mt-4 space-y-3 divide-y divide-line-soft text-sm [&>div]:pt-3 [&>div:first-child]:pt-0">
          <Row label="Servicio" value={servicioNombre} />
          <Row label="Profesional" value={profesionalNombre} />
          <Row label="Fecha" value={formatLongDate(booking.dateISO)} />
          <Row label="Hora" value={`${booking.time} h`} />
          <Row label="Duración" value={`${booking.durationMin} min`} />
          <Row label="Lugar" value="Calle Ramón de la Cerda 22, Limache" />
        </div>
      </div>

      {/* Sin cuenta no hay perfil donde volver a ver la reserva; el registro
          es lo único que convierte esta hora en historial. */}
      {!registered && (
        <div className="mt-6 rounded-2xl border border-line-soft bg-line-soft/50 p-6 text-left">
          <p className="font-medium text-ink">Crea tu cuenta y no vuelvas a escribir tus datos</p>
          <p className="mt-2 text-sm text-muted">
            Con una cuenta ves tu historial completo, reprogramas o cancelas con un clic y acumulas
            puntos con cada atención — esta habría sumado{' '}
            <span className="text-ink">{pointsForPrice(booking.price)}</span>.
          </p>
          <Button className="mt-4" onClick={() => navigate('/registro')}>
            Crear mi cuenta
          </Button>
        </div>
      )}

      <div className="mt-8 flex flex-wrap justify-center gap-4">
        {/* Al detalle de ESTA reserva, no al listado: es lo que se acaba de
            confirmar y lo que la persona quiere ver. */}
        {registered && (
          <Button onClick={() => navigate(`/mis-reservas/${booking.id}`)}>Ver mi reserva</Button>
        )}
        <Button variant={registered ? 'outline' : 'solid'} onClick={() => navigate('/')}>
          Volver al inicio
        </Button>
      </div>
    </div>
  )
}
