import { expect, test, type Page } from '@playwright/test'

/**
 * QA (nv-qa) de `fix/flujo-reserva-profesional`: los bordes del callejon sin
 * salida de /reservar que la prevencion NO cubre.
 *
 * El arreglo cierra el camino en que la clienta elige un servicio que su
 * profesional no realiza (filtrando el catalogo) y, si aun asi pasa, vuelve al
 * paso de profesional con un aviso. Estas pruebas atacan lo que queda:
 *
 * - la lista de profesionales del servicio CAIDA o LENTA, que es cuando la
 *   deteccion de incompatibilidad se desactiva a proposito;
 * - el borrador que se vuelve incompatible MIENTRAS el asistente esta abierto;
 * - la ventana en que el catalogo todavia no esta filtrado;
 * - el profesional sin ningun servicio asignado, que con el filtro nuevo deja
 *   el catalogo vacio;
 * - el servicio sin nadie que lo realice;
 * - la profesional dada de baja, que `listarPorIds` devuelve y
 *   `listarPorServicio` no.
 *
 * Toda la API de Supabase va simulada: hacen falta cruces concretos
 * (profesional sin servicios, servicio sin profesionales, consulta que falla,
 * ficha de baja) que no se pueden garantizar contra una base real.
 */

type Vinculo = { profesional_id: number; servicio_id: number }

const profesional = (id: number, nombre: string) => ({
  id,
  nombre,
  especialidad: 'Manicurista',
  avatar_url: null,
  activo: true,
  experiencia_anios: 0,
  biografia: null,
  categoria: null,
})

const PROFESIONALES = [
  profesional(1, 'Berenice'),
  profesional(2, 'Carolina'),
  // Sin ningun vinculo en `profesional_servicios`: el borde del catalogo vacio.
  profesional(3, 'Daniela'),
  // Dada de baja, pero con su vinculo intacto: el borde de los datos sucios.
  { ...profesional(4, 'Elena'), activo: false },
]

const servicio = (id: number, nombre: string) => ({
  id,
  nombre,
  categoria: 'Uñas',
  descripcion: `${nombre}.`,
  imagen_url: null,
  descripcion_larga: null,
  incluye: [],
  variantes: null,
  duracion_minutos: 60,
  duracion_bloques: 1,
  precio_base: 18000,
  activo: true,
  abono: 0,
})

const SERVICIOS = [
  servicio(1, 'Corte de Pelo'),
  servicio(2, 'Manicura Completa'),
  // Sin ningun profesional vinculado: el borde del servicio huerfano.
  servicio(3, 'Pedicura Spa'),
]

/** Berenice (1) realiza solo «Manicura Completa»; «Corte de Pelo», Carolina (2). */
const VINCULOS_INICIALES: Vinculo[] = [
  { profesional_id: 2, servicio_id: 1 },
  { profesional_id: 1, servicio_id: 2 },
  // Elena (4) tambien realiza «Manicura Completa», pero esta dada de baja.
  { profesional_id: 4, servicio_id: 2 },
]

/** Con horario, para que `sinHorario` no tape el paso de fecha. */
const DISPONIBILIDAD = [1, 3, 4].flatMap((pro) =>
  [1, 2, 3, 4, 5, 6].map((d) => ({
    id: pro * 10 + d,
    profesional_id: pro,
    dia_semana: d,
    hora_inicio: '10:00:00',
    hora_fin: '18:00:00',
    activo: true,
    bloques_bloqueados: [],
  })),
)

/**
 * Estado del escenario. Vive en el proceso de la prueba (el manejador de
 * `page.route` corre en Node), asi que cada caso lo ajusta antes o DURANTE la
 * navegacion: es lo que permite simular que el estudio desasigna un servicio
 * con el asistente ya abierto.
 */
interface Escenario {
  vinculos: Vinculo[]
  /** 500 en `profesional_servicios?servicio_id=eq.N` (la lista del servicio). */
  fallaListaDelServicio: boolean
  /** Milisegundos de retraso en esa misma consulta. */
  retrasoListaDelServicio: number
  /**
   * Retraso en `profesional_servicios?profesional_id=eq.N` (los servicios de
   * una persona) a partir de la llamada numero `desdeLaLlamada`. La ficha hace
   * la primera; /reservar hace la siguiente, y es esa la que interesa frenar.
   */
  retrasoServiciosDelProfesional: number
  desdeLaLlamada: number
}

function escenarioNuevo(): Escenario {
  return {
    vinculos: [...VINCULOS_INICIALES],
    fallaListaDelServicio: false,
    retrasoListaDelServicio: 0,
    retrasoServiciosDelProfesional: 0,
    desdeLaLlamada: 2,
  }
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function simularApi(page: Page, escenario: Escenario) {
  let llamadasServiciosDelProfesional = 0

  await page.route('**/rest/v1/**', async (route) => {
    const peticion = route.request()
    if (peticion.method() !== 'GET' && peticion.method() !== 'HEAD') {
      return route.fulfill({ status: 405, json: { message: 'no simulado' } })
    }

    const url = new URL(peticion.url())
    const tabla = url.pathname.split('/').pop()
    const eqNum = (columna: string) => {
      const valor = url.searchParams.get(columna)
      return valor?.startsWith('eq.') ? Number(valor.slice(3)) : null
    }
    const inNums = (columna: string) => {
      const valor = url.searchParams.get(columna)
      return valor?.startsWith('in.(') ? valor.slice(4, -1).split(',').map(Number) : null
    }
    const coincide = (id: number, columna: string) => {
      const uno = eqNum(columna)
      const varios = inNums(columna)
      return (uno === null || id === uno) && (varios === null || varios.includes(id))
    }

    if (tabla === 'profesionales') {
      // `activo` se respeta a proposito: `listarPorServicio` lo filtra y
      // `listarPorIds` no, y de esa asimetria sale el caso de Elena.
      const soloActivos = url.searchParams.get('activo') === 'eq.true'
      return route.fulfill({
        json: PROFESIONALES.filter((p) => coincide(p.id, 'id') && (!soloActivos || p.activo)),
      })
    }
    if (tabla === 'servicios') {
      return route.fulfill({ json: SERVICIOS.filter((s) => coincide(s.id, 'id')) })
    }
    if (tabla === 'profesional_servicios') {
      // La direccion de la consulta se deduce de por que columna filtra.
      const esListaDelServicio = url.searchParams.has('servicio_id')

      if (esListaDelServicio) {
        if (escenario.fallaListaDelServicio) {
          return route.fulfill({ status: 500, json: { message: 'caida simulada del puente' } })
        }
        if (escenario.retrasoListaDelServicio > 0) {
          await esperar(escenario.retrasoListaDelServicio)
        }
      } else {
        llamadasServiciosDelProfesional += 1
        if (
          escenario.retrasoServiciosDelProfesional > 0 &&
          llamadasServiciosDelProfesional >= escenario.desdeLaLlamada
        ) {
          await esperar(escenario.retrasoServiciosDelProfesional)
        }
      }

      return route.fulfill({
        json: escenario.vinculos.filter(
          (v) =>
            coincide(v.servicio_id, 'servicio_id') && coincide(v.profesional_id, 'profesional_id'),
        ),
      })
    }
    if (tabla === 'disponibilidad') {
      return route.fulfill({
        json: DISPONIBILIDAD.filter((d) => coincide(d.profesional_id, 'profesional_id')),
      })
    }
    if (tabla === 'contenido_sitio') {
      return route.fulfill({ json: [{ datos: {}, actualizado_en: '2026-10-01T12:00:00Z' }] })
    }
    return route.fulfill({ json: [] })
  })
}

const cuerpo = (page: Page) => page.getByRole('main')
const tituloDelPaso = (page: Page) => cuerpo(page).getByRole('heading', { level: 1 })

/**
 * `true` si bajo el indicador de pasos hay ALGO: un paso, o uno de los avisos
 * ("Cargando la agenda…", "No pudimos cargar…"), que no llevan `h1`.
 *
 * Se mide por el texto y no por un `h1` a proposito: un aviso visible tampoco
 * tiene `h1`, y confundirlo con la pantalla muda daria el caso por bueno.
 * «Confirmación» es la ultima etiqueta del indicador, asi que si el texto de
 * `main` acaba ahi es que debajo no se pinto nada.
 */
async function hayAlgoBajoElIndicador(page: Page): Promise<boolean> {
  const texto = (await cuerpo(page).innerText()).trimEnd()
  return texto !== '' && !texto.endsWith('Confirmación')
}

/** Ficha -> «Ver agenda»: borrador con SOLO el profesional. */
async function verAgendaCompletaDe(page: Page, id: number) {
  await page.goto(`/profesionales/${id}`)
  await page.getByRole('button', { name: 'Ver agenda', exact: true }).click()
  await expect(page).toHaveURL(/\/reservar$/)
}

/** Ficha -> «Reservar» de un servicio: borrador con servicio Y profesional. */
async function reservarDesdeLaFicha(page: Page, id: number, nombreServicio: string) {
  await page.goto(`/profesionales/${id}`)
  const fila = page.locator('div.py-3').filter({ hasText: nombreServicio })
  await fila.getByRole('button', { name: 'Reservar', exact: true }).click()
  await expect(page).toHaveURL(/\/reservar$/)
}

test.use({ timezoneId: 'America/Santiago', locale: 'es-CL' })

/**
 * ---------------------------------------------------------------------------
 * 1. La lista de profesionales del servicio CAE (clase: red)
 *
 * `profesionalNoRealizaElServicio` exige `error === null` para no acusar de
 * incompatible a quien solo sufrio un fallo de red. El efecto secundario es
 * que con la consulta caida el paso vale 'date', `professional` es `undefined`
 * —no esta en la lista, que quedo vacia— y NINGUN bloque del render cumple su
 * condicion: el mismo callejon del hallazgo original, por la via del error.
 *
 * `esperandoHorario` no tapa el hueco: la disponibilidad se lee en otra
 * consulta, que en este escenario responde bien.
 * ---------------------------------------------------------------------------
 */
test(
  'con la lista de profesionales caida se avisa, sin dejar nada que pintar',
  async ({ page }) => {
    const escenario = escenarioNuevo()
    escenario.fallaListaDelServicio = true
    await simularApi(page, escenario)

    await reservarDesdeLaFicha(page, 1, 'Manicura Completa')

    // Ya no queda nada en vuelo: lo que se vea aqui es lo definitivo.
    await page.waitForLoadState('networkidle')

    // Lo esperable: un aviso que explique el fallo y una salida. Lo que hay:
    // solo el indicador de pasos, para siempre.
    expect(await hayAlgoBajoElIndicador(page)).toBe(true)
  },
)

/**
 * ---------------------------------------------------------------------------
 * 2. La misma lista, solo LENTA (clase: red)
 *
 * Mismo agujero sin que nada falle: la disponibilidad llega antes que la lista
 * de profesionales, asi que entre una y otra el paso de fecha no renderiza
 * nada. Con la red del movil esa ventana se ve.
 * ---------------------------------------------------------------------------
 */
test('mientras la lista de profesionales carga se avisa, sin dejar la pantalla en blanco', async ({
  page,
}) => {
  const escenario = escenarioNuevo()
  escenario.retrasoListaDelServicio = 3000
  await simularApi(page, escenario)

  await reservarDesdeLaFicha(page, 1, 'Manicura Completa')

  // 1200 ms esta muy por encima de lo que tardan el servicio y la
  // disponibilidad simulados, y muy por debajo del retraso de la lista: si en
  // ese instante hay algo bajo el indicador, no hubo hueco.
  await page.waitForTimeout(1200)
  expect(await hayAlgoBajoElIndicador(page)).toBe(true)
})

/**
 * ---------------------------------------------------------------------------
 * 3. El estudio DESASIGNA el servicio con el asistente abierto
 *     (clase: datos_sucios)
 *
 * La prevencion no puede cubrirlo: el catalogo ya se filtro con los vinculos
 * de antes. Lo tiene que atrapar la red de seguridad.
 * ---------------------------------------------------------------------------
 */
test('desasignar el servicio con el asistente abierto devuelve al paso de profesional con aviso', async ({
  page,
}) => {
  const escenario = escenarioNuevo()
  await simularApi(page, escenario)

  await verAgendaCompletaDe(page, 1)
  await expect(page.getByRole('button', { name: /Manicura Completa/ })).toBeVisible()

  // El estudio quita a Berenice de «Manicura Completa» y deja a Carolina.
  escenario.vinculos = [
    { profesional_id: 2, servicio_id: 1 },
    { profesional_id: 2, servicio_id: 2 },
  ]

  await page.getByRole('button', { name: /Manicura Completa/ }).click()

  await expect(tituloDelPaso(page)).toHaveText('¿Con quién?')
  await expect(cuerpo(page).getByText(/no realiza Manicura Completa/)).toBeVisible()
  // Y ofrece de verdad a quien si lo realiza, no una lista vacia.
  await expect(cuerpo(page).getByRole('button', { name: /Carolina/ })).toBeVisible()
})

/**
 * ---------------------------------------------------------------------------
 * 4. La ventana en que el catalogo NO esta filtrado todavia (clase: red)
 *
 * `preseleccionado` vale `undefined` mientras cargan los servicios de la
 * persona, y con `undefined` `ServiceStep` pinta el catalogo COMPLETO. O sea:
 * la prevencion tiene una ventana en la que el servicio incompatible esta
 * visible y se puede pulsar.
 *
 * No es un callejon —la red de seguridad lo atrapa— y por eso este caso pasa:
 * documenta que el agujero existe y que el aviso lo cubre. Si alguien quita la
 * red de seguridad confiando en el filtro, este test se pone rojo.
 * ---------------------------------------------------------------------------
 */
test('el catalogo sin filtrar todavia deja elegir un servicio incompatible, y el aviso lo atrapa', async ({
  page,
}) => {
  const escenario = escenarioNuevo()
  escenario.retrasoServiciosDelProfesional = 3000
  await simularApi(page, escenario)

  await verAgendaCompletaDe(page, 1)

  // Berenice no realiza «Corte de Pelo» y aun asi se ofrece: el filtro no ha
  // llegado.
  const incompatible = page.getByRole('button', { name: /Corte de Pelo/ })
  await expect(incompatible).toBeVisible({ timeout: 1500 })
  await incompatible.click()

  await expect(tituloDelPaso(page)).toHaveText('¿Con quién?')
  await expect(cuerpo(page).getByText(/no realiza Corte de Pelo/)).toBeVisible()
})

/**
 * ---------------------------------------------------------------------------
 * 5. Profesional SIN servicios asignados (clase: vacio)
 *
 * Lo introduce el filtro nuevo: antes `preselectedProfessional` llegaba
 * siempre `undefined` y el catalogo se veia entero. Ahora, con una ficha sin
 * vinculos, el catalogo queda vacio y el paso de servicio no ofrece ninguna
 * forma de soltar la preseleccion: el enlace «Reservar» de la cabecera navega
 * a la misma ruta y el borrador sigue puesto.
 * ---------------------------------------------------------------------------
 */
test('un profesional sin servicios asignados conserva la salida al catalogo completo', async ({
  page,
}) => {
  const escenario = escenarioNuevo()
  await simularApi(page, escenario)

  await verAgendaCompletaDe(page, 3)

  await expect(cuerpo(page).getByText('No hay servicios disponibles por ahora.')).toBeVisible()

  // La salida va DENTRO del paso: el enlace «Reservar» de la cabecera navega a
  // la misma ruta sin soltar el borrador, asi que no servia. Este boton si.
  await cuerpo(page).getByRole('button', { name: 'Ver todos los servicios' }).click()

  await expect(page.getByRole('button', { name: /Manicura Completa/ })).toBeVisible({
    timeout: 4000,
  })
  await expect(cuerpo(page).getByText(/Servicios que realiza/)).toHaveCount(0)
})

/**
 * ---------------------------------------------------------------------------
 * 6. Servicio sin ningun profesional vinculado (clase: vacio)
 *
 * `profesionalNoRealizaElServicio` tambien se cumple cuando la lista esta
 * vacia porque NADIE realiza el servicio. Se comprueba que el paso pinta algo
 * y conserva la salida, en vez de dejar la pantalla muda.
 * ---------------------------------------------------------------------------
 */
test('un servicio sin profesionales vinculados no deja la pantalla muda', async ({ page }) => {
  const escenario = escenarioNuevo()
  // Berenice realiza «Pedicura Spa» al entrar, para que el catalogo lo ofrezca.
  escenario.vinculos = [...VINCULOS_INICIALES, { profesional_id: 1, servicio_id: 3 }]
  await simularApi(page, escenario)

  await verAgendaCompletaDe(page, 1)
  await expect(page.getByRole('button', { name: /Pedicura Spa/ })).toBeVisible()

  // Y justo entonces el estudio lo deja sin nadie asignado.
  escenario.vinculos = [...VINCULOS_INICIALES]
  await page.getByRole('button', { name: /Pedicura Spa/ }).click()

  await expect(tituloDelPaso(page)).toHaveText('¿Con quién?')
  await expect(cuerpo(page).getByRole('button', { name: 'cambia de servicio' })).toBeVisible()
})

/**
 * ---------------------------------------------------------------------------
 * 7. Profesional DADA DE BAJA que si realiza el servicio (clase: datos_sucios)
 *
 * `listarPorServicio` filtra `activo = true`; `listarPorIds` —el que resuelve
 * la ficha y el nuevo `preseleccionado`— no. Con una ficha dada de baja, el
 * paso de servicio la anuncia y filtra el catalogo por ella como si estuviera
 * en activo, y al elegir el servicio la deteccion de incompatibilidad se
 * dispara por el motivo equivocado: el aviso dice que no realiza el servicio
 * cuando el vinculo existe y lo que pasa es que esta de baja.
 *
 * Es un falso positivo de la deteccion: no deja callejon, pero diagnostica mal.
 * ---------------------------------------------------------------------------
 */
/**
 * SIGUE MARCADO `test.fail`: el fallo es real y NO lo arregla esta rama.
 *
 * `listarPorServicio` filtra `activo = true` y `listarPorIds` no, asi que la
 * ficha de alguien dado de baja se abre entera y el aviso la acusa de no
 * realizar un servicio que si realiza. El arreglo no es obvio —filtrar en
 * `listarPorIds` romperia la resolucion de nombres en reservas historicas— y es
 * una decision de producto, no un descuido. Queda documentado y con dueno.
 *
 * Ojo al ejecutarlo: aislado falla de forma consistente, pero junto a
 * `profesionales-listado.spec.ts` se ha visto pasar. Si vuelve a dar "expected
 * to fail, but passed", correrlo solo antes de concluir nada.
 */
test.fail(
  'con una profesional dada de baja el aviso la acusa de no realizar el servicio',
  async ({ page }) => {
    const escenario = escenarioNuevo()
    await simularApi(page, escenario)

    // La ficha de una profesional de baja sigue abriendose: `listarPorIds` no
    // mira `activo`.
    await page.goto('/profesionales/4')
    await expect(cuerpo(page).getByRole('heading', { name: 'Elena', level: 1 })).toBeVisible()
    await expect(page.getByText('Servicios que realiza')).toBeVisible()

    await reservarDesdeLaFicha(page, 4, 'Manicura Completa')

    await page.waitForLoadState('networkidle')

    // Lo esperable: no acusarla de algo que no es. Lo que hay: el aviso de
    // incompatibilidad sobre un vinculo que existe.
    await expect(cuerpo(page).getByText(/no realiza Manicura Completa/)).toHaveCount(0)
  },
)
