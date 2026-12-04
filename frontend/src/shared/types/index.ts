export type ServiceCategoryId = 'unas' | 'cabello' | 'piel' | 'diagnostico'

/**
 * Que parte de una foto se ve (0024, design.md §1). `x`, `y`: punto focal en %
 * del ancho y alto de la foto original, 0..100, (0,0) arriba a la izquierda.
 * `zoom`: 1..3. `null` donde se use = centrado sin zoom. Lo valida el `check`
 * `es_encuadre_valido` en SQL y `aEncuadre` (@/shared/lib/encuadre) al leer.
 */
export type Encuadre = { x: number; y: number; zoom: number }

export interface ServiceCategory {
  id: ServiceCategoryId
  label: string
}

export interface Service {
  id: string
  category: ServiceCategoryId
  name: string
  shortDescription: string
  longDescription: string
  durationMin: number
  price: number
  includes: string[]
  imageUrl?: string
  /**
   * Un servicio inactivo se conserva para el historial y las reservas ya
   * tomadas, pero deja de ofrecerse a los clientes para nuevas reservas.
   */
  active: boolean
}

/** 0 = domingo … 6 = sábado (mismo índice que Date.getDay). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

export interface AvailabilityBreak {
  id: string
  start: string
  end: string
  label: string
}

export interface DayAvailability {
  enabled: boolean
  start: string
  end: string
  breaks: AvailabilityBreak[]
}

export type WeeklyAvailability = Record<Weekday, DayAvailability>

export interface Professional {
  id: string
  name: string
  role: string
  experienceYears: number
  bio: string
  specialistBadge?: string
  serviceIds: string[]
  imageUrl?: string
  /**
   * Encuadre de `imageUrl`; ausente o `null` = centrado. Opcional para que los
   * datos de ejemplo (seed) no tengan que declararlo.
   */
  imageEncuadre?: Encuadre | null
  availability: WeeklyAvailability
}

export type BookingStatus = 'confirmada' | 'en_curso' | 'completada' | 'cancelada'

export interface Booking {
  id: string
  code: string
  serviceId: string
  professionalId: string
  clientName: string
  /** Contacto de quien reserva. En las reservas sin cuenta es el único vínculo. */
  clientEmail?: string
  clientPhone?: string
  /**
   * Reserva hecha sin iniciar sesión. Se atiende igual, pero no queda asociada
   * a una cuenta y por tanto no acumula los beneficios de cliente registrado.
   */
  guest?: boolean
  dateISO: string
  time: string
  durationMin: number
  price: number
  /**
   * Abono pagado al reservar, en CLP; 0 = sin abono. Es el que se mostro en el
   * paso de pago: la invitada no puede leer su fila para saber el que fijo la
   * base. Lo guardado antes de este campo se lee como 0 en `loadStoredData`.
   */
  abono: number
  status: BookingStatus
}

export interface AiTip {
  id: string
  title: string
  description: string
}

export interface AiFocusOption {
  id: string
  label: string
  /** Texto que se muestra al subir la fotografía ("Analizaremos …"). */
  analysisLabel: string
  recommendedServiceIds: string[]
  /**
   * Slugs de la tienda para "Y para continuar en casa" (spec §11). Los que no
   * esten en el catalogo se omiten. Opcional: sin productos el bloque no sale.
   */
  productosRecomendados?: string[]
  tips: AiTip[]
  /**
   * Foto de referencia del tutorial: un ejemplo de foto bien tomada, con los
   * consejos numerados al lado. Sin ella, los consejos salen como tarjetas.
   */
  fotoReferencia?: { src: string; alt: string }
  /** Imagen de resultado del análisis. */
  imageUrl?: string
}

export interface SiteContent {
  heroCaption: string
  aiTeaserImage?: string
  aiTeaserCaption: string
  loginImage?: string
  aiFocusOptions: AiFocusOption[]
}

export type Role = 'cliente' | 'profesional' | 'administrador'

/**
 * Usuario registrado en la plataforma. Es distinto de `Professional`: aquí
 * viven las credenciales y el rol, allá la ficha pública del equipo. Un
 * usuario con rol profesional se enlaza con su ficha por `professionalId`.
 */
export interface AppUser {
  id: string
  firstName: string
  lastName: string
  email: string
  phone: string
  role: Role
  /** Un usuario inactivo se conserva, pero no debería poder operar. */
  active: boolean
  createdAt: string
  professionalId?: string
}

export interface CurrentUser {
  role: Role
  name: string
  firstName: string
  lastName: string
  email: string
  phone: string
  initials: string
  clientSince?: string
  professionalId?: string
}

export interface BookingDraft {
  serviceId?: string
  /**
   * Opcion elegida en el paso de variantes, si el servicio pregunta algo.
   *
   * Se guarda el id y no la opcion entera porque el borrador es estado de
   * navegacion: la opcion completa se resuelve del servicio al confirmar, y es
   * ahi —en la reserva— donde se congela una copia.
   */
  varianteOpcionId?: string
  professionalId?: string
  dateISO?: string
  time?: string
}

export interface NextSlotsOptions {
  count?: number
  fromISO?: string
}

export type SlotStatus = 'disponible' | 'reservado' | 'bloqueado' | 'fuera_horario'

export interface DayStatus {
  dateISO: string
  day: number
  status: 'con_cupos' | 'sin_cupos' | 'cerrado' | 'pasado'
  /** Es el dia de hoy en el estudio. */
  esHoy?: boolean
}

/** Datos editables del prototipo, persistidos en el navegador. */
export interface AppData {
  users: AppUser[]
  services: Service[]
  professionals: Professional[]
  bookings: Booking[]
}
