# Spec Delta

## Purpose
Cómo una cuenta del sitio pasa a ser profesional o administración del estudio y
cómo vuelve a ser clienta, qué garantiza el vínculo entre una cuenta y su ficha
del equipo, y qué puede corregir cada quien de esa ficha.

## ADDED Requirements

### Requirement: Cambio de rol efectivo por el personal
El personal del estudio SHALL poder cambiar el rol de cualquier cuenta existente
entre `cliente`, `profesional` y `admin`. El cambio MUST alterar los permisos
reales de esa cuenta: tras volver a iniciar sesión, una cuenta ascendida a
`profesional` SHALL leer las reservas de su ficha y escribir su propio horario, y
una ascendida a `admin` SHALL leer y gestionar todas las reservas. Quien no sea
personal del estudio MUST NOT poder cambiar el rol de ninguna cuenta, incluida la
suya.

#### Scenario: Ascenso de clienta a profesional
- **WHEN** el personal cambia a `profesional` una cuenta con rol `cliente` y le asigna una ficha libre
- **THEN** la cuenta queda con `profesional_id` igual a esa ficha en sus metadatos de autorización, y su fila de `perfiles` pasa a `rol = 'profesional'` con el mismo `profesional_id`

#### Scenario: La profesional ascendida ve su agenda
- **WHEN** esa cuenta vuelve a iniciar sesión y consulta reservas
- **THEN** recibe las reservas cuyo `profesional_id` es el de su ficha, y ninguna otra

#### Scenario: Ascenso a administración
- **WHEN** el personal cambia una cuenta a `admin`
- **THEN** la cuenta queda con `es_staff` verdadero en sus metadatos de autorización y, tras reiniciar sesión, lee todas las reservas

#### Scenario: Una clienta intenta ascenderse
- **WHEN** una cuenta sin `es_staff` solicita el cambio de rol de cualquier cuenta
- **THEN** la petición se rechaza y ningún metadato de autorización cambia

#### Scenario: Petición sin sesión
- **WHEN** se solicita un cambio de rol sin sesión iniciada
- **THEN** la petición se rechaza y ningún metadato cambia

### Requirement: El descenso retira todas las marcas de permiso
Descender una cuenta SHALL dejarla sin ninguna marca de autorización: tras
descender a `cliente`, los metadatos de la cuenta MUST NOT conservar `es_staff`
ni `profesional_id`. Un descenso que deje alguna marca anterior en pie se
considera un fallo, no un cambio parcial.

#### Scenario: De administración a clienta
- **WHEN** el personal desciende a `cliente` una cuenta que tenía `es_staff`
- **THEN** al leer sus metadatos desde el servidor, `es_staff` ya no está presente o es falso, y su fila de `perfiles` pasa a `rol = 'cliente'`

#### Scenario: De profesional a clienta
- **WHEN** el personal desciende a `cliente` una cuenta vinculada a una ficha
- **THEN** sus metadatos quedan sin `profesional_id`, su `perfiles.profesional_id` pasa a `null`, y la ficha queda libre para vincularse a otra cuenta

#### Scenario: De administración a profesional
- **WHEN** el personal cambia a `profesional` una cuenta que tenía `es_staff`, asignándole una ficha
- **THEN** sus metadatos quedan con `profesional_id` y sin `es_staff`, y deja de leer las reservas de las demás

#### Scenario: Una cuenta descendida deja de gestionar
- **WHEN** una cuenta descendida a `cliente` vuelve a iniciar sesión e intenta confirmar una reserva ajena
- **THEN** la operación no modifica ninguna fila

### Requirement: Una ficha del equipo pertenece a una sola cuenta
Una ficha del equipo SHALL estar vinculada a una cuenta como máximo. Un intento
de vincular una ficha que ya tiene cuenta MUST ser rechazado con un motivo que
distinga ese caso del de una ficha inexistente, y MUST NOT modificar ninguna de
las dos cuentas implicadas.

#### Scenario: Ficha ya tomada
- **WHEN** el personal intenta asignar a una segunda cuenta una ficha que ya está vinculada
- **THEN** la petición se rechaza indicando que esa ficha ya tiene cuenta, y ambas cuentas conservan sus metadatos

#### Scenario: La base lo garantiza aunque se escriba por otra vía
- **WHEN** se intenta dejar dos filas de `perfiles` con el mismo `profesional_id` por cualquier medio, incluida una escritura directa con privilegios
- **THEN** la escritura falla

#### Scenario: Varias cuentas sin ficha
- **WHEN** hay muchas cuentas con `profesional_id` nulo
- **THEN** ninguna restricción las impide: la garantía solo aplica a las fichas realmente vinculadas

#### Scenario: La ficha liberada se puede reasignar
- **WHEN** una cuenta vinculada a una ficha se desciende a `cliente` y después se asigna esa misma ficha a otra cuenta
- **THEN** la asignación se acepta

### Requirement: La ficha destino se valida en el servidor
Al asignar una ficha, el servidor SHALL comprobar que existe antes de escribir
ningún metadato, y MUST rechazar la petición si no existe. Un ascenso a
`profesional` sin ficha indicada MUST ser rechazado. Los motivos de rechazo
—falta la ficha, la ficha no existe, la ficha ya tiene cuenta— SHALL ser
distinguibles entre sí.

#### Scenario: Ficha inexistente
- **WHEN** el personal intenta asignar una ficha con un id que no existe
- **THEN** la petición se rechaza indicando que la ficha no existe y la cuenta no cambia

#### Scenario: Ascenso a profesional sin ficha
- **WHEN** el personal cambia una cuenta a `profesional` sin indicar ficha
- **THEN** la petición se rechaza y la cuenta no cambia

#### Scenario: Ficha inactiva
- **WHEN** el personal asigna una ficha existente con `activo = false`
- **THEN** la asignación se acepta y se advierte que esa ficha no se ofrece para reservar

#### Scenario: Rol desconocido
- **WHEN** se solicita un rol que no es `cliente`, `profesional` ni `admin`
- **THEN** la petición se rechaza y la cuenta no cambia

### Requirement: El cambio de rol surte efecto en la siguiente sesión
Un cambio de rol SHALL aplicarse a las sesiones que se inicien después de él. El
sistema SHALL advertir a quien lo realiza que la persona afectada necesita cerrar
y volver a abrir sesión. Mientras la sesión anterior siga vigente, sus permisos
son los del momento en que se emitió: la ventana queda acotada por la duración
del token de acceso, porque al renovarse se vuelven a leer los metadatos
actuales.

#### Scenario: Aviso al promover
- **WHEN** el personal completa un cambio de rol
- **THEN** la interfaz indica que la persona debe cerrar y volver a abrir sesión para que el cambio tenga efecto

#### Scenario: La sesión abierta no cambia sola
- **WHEN** una cuenta tiene sesión abierta y se cambia su rol
- **THEN** sus permisos no cambian hasta que su token se renueve o vuelva a entrar

#### Scenario: La renovación aplica el rol nuevo
- **WHEN** el token de esa sesión se renueva después del cambio
- **THEN** los permisos pasan a ser los del rol nuevo sin necesidad de volver a escribir nada

### Requirement: Nadie retira sus propios permisos de personal
El sistema MUST rechazar que una cuenta de personal cambie su propio rol. Sin
esta regla, el estudio puede quedarse sin ninguna cuenta capaz de entrar al
panel.

#### Scenario: Autodescenso
- **WHEN** una cuenta con `es_staff` intenta cambiar su propio rol a `cliente` o a `profesional`
- **THEN** la petición se rechaza y sus metadatos no cambian

#### Scenario: Descenso de otro administrador
- **WHEN** una cuenta con `es_staff` desciende a otra cuenta distinta que también tiene `es_staff`
- **THEN** la petición se acepta

### Requirement: Administración y ficha propia pueden coexistir
Una cuenta SHALL poder tener a la vez `es_staff` y una ficha vinculada: es el
caso de quien dirige el estudio y además atiende. Esa combinación es deliberada y
MUST NOT tratarse como un estado inválido.

#### Scenario: Administradora que además atiende
- **WHEN** una cuenta con `es_staff` se vincula a una ficha libre
- **THEN** la vinculación se acepta, y esa cuenta lee todas las reservas y además escribe el horario de su ficha

#### Scenario: Su ficha también es exclusiva
- **WHEN** se intenta vincular esa misma ficha a una segunda cuenta
- **THEN** la petición se rechaza igual que para cualquier otra ficha

#### Scenario: Borrar la réplica no libera la ficha
- **WHEN** una sesión con acceso de administración intenta borrar la fila de
  `perfiles` de la profesional de una ficha para dejar esa ficha libre
- **THEN** el borrado se rechaza y la ficha sigue ocupada

### Requirement: La profesional corrige su reseña y su foto, y nada más
Una cuenta vinculada a una ficha SHALL poder modificar la reseña, la fotografía y
el encuadre de la fotografía de **su** ficha, y los cambios SHALL persistir. MUST
NOT poder modificar ningún otro dato de su ficha —en particular si está activa,
su nombre, su especialidad y sus años de experiencia— ni ningún dato de la ficha
de otra persona.

#### Scenario: Guarda su reseña
- **WHEN** una profesional guarda una reseña nueva en su ficha y recarga la página
- **THEN** la reseña guardada sigue ahí

#### Scenario: Cambia su foto y su encuadre
- **WHEN** una profesional cambia la fotografía de su ficha y ajusta su encuadre
- **THEN** ambos valores quedan guardados, y un encuadre fuera de rango se rechaza sin guardar nada

#### Scenario: Sube la foto desde su propia pantalla
- **WHEN** una profesional sin acceso de administración elige una fotografía nueva en «Mi perfil»
- **THEN** la subida se acepta y el objeto queda bajo el prefijo de su propia ficha

#### Scenario: No puede subir bajo el prefijo de otra ficha
- **WHEN** intenta subir un objeto bajo el prefijo de una ficha que no es la suya
- **THEN** la subida se rechaza

#### Scenario: No puede pisar ni borrar una foto que ya existe
- **WHEN** intenta reemplazar o borrar un objeto que ya está en el bucket
- **THEN** la operación se rechaza

#### Scenario: Una dirección de foto desmedida se rechaza
- **WHEN** se intenta guardar una `avatar_url` de más de 500 caracteres
- **THEN** la petición se rechaza con un mensaje propio y ninguna fila se modifica

#### Scenario: Su sesión ya no está vinculada a esa ficha
- **WHEN** una cuenta cuyo token todavía lleva la ficha N, pero cuyo vínculo ya se
  retiró o se reasignó a otra persona, intenta guardar la reseña de la ficha N
- **THEN** la petición se rechaza pidiéndole cerrar sesión y volver a entrar, y ninguna fila se modifica

#### Scenario: Intenta darse de baja
- **WHEN** una profesional intenta cambiar el estado activo de su ficha
- **THEN** el valor no cambia

#### Scenario: Intenta inflar su experiencia
- **WHEN** una profesional intenta cambiar los años de experiencia o el nombre de su ficha
- **THEN** los valores no cambian

#### Scenario: Intenta editar la ficha de otra
- **WHEN** una profesional intenta modificar la reseña de una ficha que no es la suya
- **THEN** ninguna fila se modifica

#### Scenario: Una clienta intenta editar una ficha
- **WHEN** una cuenta sin ficha vinculada intenta modificar la reseña de cualquier ficha
- **THEN** ninguna fila se modifica

#### Scenario: El personal sigue gestionando el equipo completo
- **WHEN** el personal edita cualquier dato de cualquier ficha
- **THEN** el cambio se guarda

### Requirement: El rol no se cambia escribiendo la réplica
La columna de rol de `perfiles` SHALL ser un valor derivado de los metadatos de
autorización de la cuenta. Escribirla directamente MUST NOT conceder ni retirar
ningún permiso, y el sistema MUST NOT ofrecer esa escritura como si fuera un
cambio de rol. El personal SHALL seguir pudiendo corregir el nombre y el teléfono
de cualquier perfil.

#### Scenario: Corrección de datos de contacto
- **WHEN** el personal corrige el nombre o el teléfono de un perfil
- **THEN** el cambio se guarda y el rol de esa cuenta no se altera

#### Scenario: El rol no viaja con los datos de contacto
- **WHEN** se guarda una corrección de perfil desde el panel
- **THEN** la operación no incluye el rol entre lo que escribe

#### Scenario: Escritura directa de la réplica
- **WHEN** se escribe la columna de rol de `perfiles` por cualquier vía con privilegios suficientes
- **THEN** los permisos efectivos de esa cuenta no cambian, y el valor vuelve al derivado en cuanto los metadatos de la cuenta se modifiquen

#### Scenario: Una clienta intenta corregir su propio perfil por la vía del panel
- **WHEN** una cuenta sin `es_staff` intenta escribir su fila de `perfiles` directamente
- **THEN** ninguna fila se modifica

### Requirement: Solo el personal escribe el equipo y el catálogo

El sistema SHALL permitir crear, modificar, desactivar y borrar fichas del equipo
y servicios únicamente a cuentas de personal. Una cuenta con sesión válida y sin
`es_staff` MUST NOT modificar ninguna fila de ninguna de las dos tablas, ni
siquiera la ficha vinculada a ella misma: su única vía es la operación acotada de
reseña y fotografía. El sistema SHALL seguir permitiendo a cualquier cuenta con
sesión LEER las fichas y los servicios ya desactivados, porque el detalle de una
reserva pasada muestra a quien la atendió y qué servicio fue, aunque hoy ya no se
ofrezcan.

Este requisito recoge un hallazgo encontrado al implementar la propuesta, el
2026-12-09, y no una capacidad nueva: en el proyecto existían dos políticas de
escritura abierta a cualquier cuenta autenticada que ninguna migración declaraba.

#### Scenario: Una clienta intenta editar una ficha del equipo
- **WHEN** una cuenta sin `es_staff` intenta modificar una ficha de `profesionales`
- **THEN** ninguna fila se modifica

#### Scenario: Una clienta intenta cambiar el precio de un servicio
- **WHEN** una cuenta sin `es_staff` intenta modificar un servicio
- **THEN** ninguna fila se modifica, y el precio y el abono quedan como estaban

#### Scenario: Una profesional intenta editar su ficha por la vía directa
- **WHEN** una cuenta con ficha vinculada y sin `es_staff` intenta escribir su propia fila de `profesionales` sin pasar por la operación acotada
- **THEN** ninguna fila se modifica

#### Scenario: El historial de una reserva con un servicio ya retirado
- **WHEN** una clienta abre el detalle de una reserva cuyo servicio o cuya profesional se desactivaron después
- **THEN** sigue viendo el nombre del servicio y de la profesional

#### Scenario: El personal conserva la gestión
- **WHEN** una cuenta de personal modifica una ficha del equipo o un servicio
- **THEN** el cambio se guarda
