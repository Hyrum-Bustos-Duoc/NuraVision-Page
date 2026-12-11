# Design

## Context

Ver `proposal.md` — Why para la motivación. Lo que condiciona el diseño:

- **La autorización se evalúa contra el JWT, no contra una tabla.**
  `public.es_staff()` y `public.mi_profesional_id()` son `stable` y leen
  `auth.jwt() -> 'app_metadata'`. No hacen un solo acceso a disco, y de ellas
  dependen las políticas de `reservas`, `disponibilidad` y `perfiles`.
- **`app_metadata` solo se escribe con la `service_role` key**, que no puede
  viajar al navegador. La única pieza del sistema que la tiene es la Edge
  Function `admin-cuentas`, que ya existe y ya valida a quien la llama.
- **Clientela, profesionales y personal son el mismo rol de Postgres:**
  `authenticated`. Todo `grant` se concede a los tres a la vez; lo único que
  acota quién puede hacer qué es la política. La trampa está documentada en
  `0006_admin_staff_policy.sql:140-160` y es la razón por la que todo `grant`
  nuevo de este cambio va por columnas.
- **`perfiles` es una réplica derivada** que mantiene el trigger
  `sincronizar_perfil()` sobre `auth.users`, disparado por
  `perfil_al_cambiar_cuenta` en cada cambio de `raw_app_meta_data`. Verificado el
  2026-12-08: 0 filas desincronizadas de 16. El trigger funciona; este cambio se
  apoya en él en vez de duplicar su trabajo.
- **Estado real de los datos el 2026-12-08:** la ficha 1 está vinculada a dos
  cuentas, una de ellas con `es_staff`. Es el único defecto que bloquea la
  garantía que este cambio introduce.

## Goals / Non-Goals

**Goals:**

- Que exista un camino, usable desde el panel, para cambiar el rol efectivo de
  una cuenta que ya existe.
- Que el vínculo cuenta ↔ ficha sea exclusivo, garantizado por la base y no por
  la disciplina de quien usa el panel.
- Que ninguna pantalla ofrezca un control que no produce el efecto que anuncia.
- Que el descenso sea completo: sin marcas residuales.

**Non-Goals (de diseño, no repetidos del alcance de la propuesta):**

- No se introduce un rol de Postgres propio para el personal. Haría innecesarios
  los `grant` por columnas, pero obliga a replantear los privilegios de las once
  tablas y a revisar las 34 políticas existentes. Es el movimiento correcto el
  día que los `grant` por columnas dejen de alcanzar; hoy alcanzan.
- No se unifica el doble origen de sesión (`useAppState` del prototipo y la real
  de Supabase). Es deuda conocida y ortogonal: este cambio no la empeora ni la
  necesita.
- No se añade auditoría de quién cambió qué rol y cuándo. Vale la pena, pero es
  una capacidad distinta con su propia tabla y sus propias políticas.

## Decisions

### 1. El rol viaja como valor derivado, no como columna

El contrato expone un `rol` de tres valores, pero **no existe ninguna columna
`rol` que conceda permisos**. El servidor lo traduce a las dos marcas:

| `rol` | `es_staff` | `profesional_id` |
|---|---|---|
| `cliente` | ausente | ausente |
| `profesional` | ausente | entero de la ficha |
| `admin` | `true` | ausente, **o** la ficha si además atiende |

La traducción vive en un solo sitio, el servidor, con el mismo criterio que ya
usan `es_staff()` (0007:105), `mi_profesional_id()` (0007:51),
`sincronizar_perfil()` (0010:99-105) y la puerta de `admin-cuentas` (104-107).
Son cinco copias del mismo criterio y ya coinciden; añadir una sexta en el
navegador sería la que tarde o temprano discrepa.

*Alternativa descartada:* que el cliente envíe las marcas directamente
(`{es_staff, profesional_id}`). Deja que el navegador exprese estados que no
corresponden a ningún rol, y convierte la validación en una lista de
combinaciones en vez de en una pertenencia a un conjunto de tres.

### 2. Las marcas se escriben completas y explícitas, con sus nulos

GoTrue combina las claves de `app_metadata` en lugar de reemplazar el objeto, de
modo que enviar `{}` para descender **no borra nada**. Decisión: el servidor
**siempre** envía las dos claves, con `null` la que no corresponda al rol
destino, en vez de enviar solo las presentes.

Esto es correcto tanto si la semántica es combinar como si es reemplazar, así que
el diseño no depende de averiguarlo. Pero la implementación **sí tiene que
comprobarlo empíricamente**: tras un descenso, releer los metadatos *desde el
servidor* y verificar que la marca ya no está. Es el criterio de aceptación de
«El descenso retira todas las marcas de permiso», y es falsable: si GoTrue
combinara y el código enviara solo lo presente, el test se pone rojo.

### 3. El vínculo exclusivo se garantiza sobre la réplica, no con una columna nueva

Índice único parcial sobre `perfiles (profesional_id) where profesional_id is not
null`. El motivo de no añadir `profesionales.user_id` está en
`proposal.md` — Alternativas descartadas.

Dónde queda la garantía importa: `perfiles` lo escribe **solo** el trigger
`security definer`, así que una violación aparece como el fallo de la escritura
de `auth.users`, que es la operación que de verdad concede el permiso. El efecto
es que la base rechaza la concesión, no solo la réplica.

Eso basta para la integridad, pero produce un error opaco. Por eso la Edge
Function comprueba **antes** si la ficha está tomada y devuelve un motivo
legible. El índice es la red de seguridad, no el mecanismo de validación: dos
capas con dos propósitos distintos, no una duplicada.

*Alternativa descartada:* validar solo en la Edge Function. Deja la garantía a
merced de que todo camino futuro recuerde comprobarla, que es exactamente cómo
apareció el duplicado que hay hoy.

### 4. El saneamiento se expresa como regla, no como una lista de personas

La migración desvincula la ficha de **las cuentas que tienen `es_staff` y
comparten ficha con una cuenta que no lo tiene**, retirando la clave del jsonb de
sus metadatos. Esa regla describe exactamente la situación encontrada el
2026-12-08 y lleva su justificación dentro: cuando una cuenta de personal y una
de profesional comparten ficha, la que pierde el vínculo es la de personal,
porque `es_staff()` ya le concede todo lo que el vínculo le daba.

Al tocar `raw_app_meta_data` se dispara `perfil_al_cambiar_cuenta` y la réplica
se actualiza sola. No hay que escribir `perfiles`.

*Alternativas descartadas:* (a) nombrar la cuenta por su correo, que mete un dato
personal en un archivo versionado y no explica por qué esa y no la otra; (b)
desvincular «la más reciente», que acierta por casualidad y falla en cuanto el
caso se repita al revés; (c) sanear a mano desde el panel nuevo antes de aplicar
la migración, que deja una migración dependiente de un paso manual que nadie
escribió.

Tras el saneamiento, y **antes** de crear el índice, la migración comprueba que
no queda ningún duplicado y **falla con un mensaje que nombra las fichas
afectadas** si queda alguno. Un índice no único, o un `on conflict do nothing`,
convertirían un dato incoherente en un silencio.

### 5. La auto-edición de la ficha va por una función, no por un `grant` por columnas

**Corrección de la decisión aprobada el 2026-12-08.** El plan original era una
política más `grant update (biografia, avatar_url, avatar_encuadre)`. No
funciona, y se comprobó contra la base antes de escribir el SQL:

| Comprobación | Resultado |
|---|---|
| `has_table_privilege('authenticated','public.profesionales','UPDATE')` | `true` |
| `has_column_privilege(... ,'activo','UPDATE')` | `true` |
| Columnas que `information_schema.column_privileges` reporta actualizables | 10 de 10 |

`0010:414` concedió `update` **de tabla** a `authenticated`. Un `grant` por
columna se **suma** al de tabla, no lo acota, así que no restringiría nada. Y
revocar el de tabla para que signifique algo le quitaría al panel la edición de
`nombre`, `especialidad`, `activo`, `experiencia_anios` y `categoria`, porque
clientela, profesionales y personal son el mismo rol `authenticated`. Es la
trampa de `0006:140-160`, que además prescribe la salida: *«la solucion NO es
ampliar este grant, sino un rol propio para el personal o una funcion `security
definer` que haga ese cambio concreto»*.

Decisión: **una función `security definer`**, `public.actualizar_mi_ficha(...)`,
que escribe `biografia`, `avatar_url` y `avatar_encuadre` de la fila
`id = mi_profesional_id()`. Ni política nueva sobre `profesionales` ni cambio de
`grant`: el panel sigue exactamente como está. Lo que una profesional puede tocar
queda fijado **en el cuerpo de la función**, que es un sitio que no se amplía por
descuido, en vez de en un `grant` que sí. Es el patrón que `0020` ya usa para el
perfil de la clienta, con la misma convención de errores `P0001` con mensaje
listo para pantalla.

`avatar_encuadre` entra entre las tres columnas —no estaba en el plan original,
porque la columna la añadió `0024` después— por una razón concreta: su propio
comentario dice que el encuadre se pone a `null` al cambiar la foto, así que sin
él una profesional cambiaría su retrato y el nuevo heredaría el recorte del
anterior. No afloja nada: el `check` `profesionales_avatar_encuadre_valido`
rechaza cualquier valor que no sea `null` o un `{x,y,zoom}` exacto en rango.

*Alternativa descartada:* un rol de Postgres propio para el personal. Es la
solución de fondo y elimina la trampa para siempre, pero obliga a revisar los
privilegios de las once tablas y las 34 políticas existentes. Merece su propia
propuesta; esta no la necesita para cumplir su spec.

### 6. El cambio de rol es una operación aparte en la interfaz

No un campo más del formulario de perfil. Son dos operaciones con dos permisos
(RLS frente a `service_role`), dos modos de fallo (rechazo por política frente a
404 de función no desplegada) y dos efectos (corregir un dato frente a conceder
acceso). Mezclarlas en un «Guardar» es precisamente lo que produjo el control que
miente, porque un fallo silencioso de una parte se leía como éxito de la otra.

Separarlas tiene un segundo efecto, que es el que cierra el hallazgo de 0017:
cuando el panel deja de escribir `rol`, el `grant` de `perfiles` se puede acotar a
`(nombre, telefono)`.

### 7. Las dos políticas abiertas se sustituyen por lectura, no se borran

Decisión tomada el 2026-12-09, **al implementar**, no al diseñar. Al probar la
decisión 5 contra el proyecto apareció que un `UPDATE` directo sobre
`profesionales` desde una sesión sin `es_staff` afectaba a una fila. La causa no
estaba en ninguna migración: dos políticas creadas a mano en el prototipo,

    profesionales · "Permitir modificacion solo a autenticados"           all / true
    servicios     · "Permitir modificacion solo a usuarios autenticados"  all / true

cuyo nombre sugiere un límite que no existe, porque clientela, profesionales y
personal son todos `authenticated`. Combinándose con OR, anulaban
`es_staff()`. Los controles son lo que lo hace concluyente: la misma sesión
simulada no podía tocar `perfiles` ni `reservas` (0 filas), así que no era una
prueba con privilegios de más.

**Se sustituyen por políticas de solo `select` en lugar de borrarse.** Siendo
`for all`, también concedían la lectura de las filas con `activo = false`, que
las políticas de lectura pública no cubren. Y esa lectura se usa:
`BookingDetail.tsx` resuelve el nombre de la profesional de una reserva ya hecha
con `listarPorIds`, que deliberadamente no filtra por `activo` —una reserva
pasada apunta a quien la atendió, aunque hoy ya no esté en el equipo—. Borrarlas
a secas habría dejado el historial de la clienta sin nombre de profesional ni de
servicio: un fallo de interfaz introducido por un arreglo de seguridad, que es la
forma más segura de que el arreglo se revierta.

**Por qué entra en este cambio y no en uno propio.** Es alcance que no se
aprobó al diseñar, y se consultó antes de absorberlo. Lo de `profesionales` no es
opcional: sin ello, el escenario «una clienta intenta editar una ficha → ninguna
fila se modifica» de esta misma propuesta no se cumple, y la función de la
decisión 5 sería una cerradura junto a una pared abierta. Lo de `servicios` es la
misma política con otro nombre, y dejarla viva mientras se despliega una
migración que toca justo esa superficie era peor que un diff algo más ancho.

**Lo que no se hace:** reponerlas en el rollback. Revertir el resto de 0030 es
reversible; devolverle a cualquier cuenta la capacidad de poner los precios a
cero no lo es.

### Decisión 8: tres arreglos que salieron de la auditoría, no del diseño

La auditoría de seguridad de 0030 (2026-12-09) encontró tres cosas que el diseño
original no había previsto. Se plegaron en la misma migración porque todavía no
estaba aplicada, y porque las tres tocan el mismo archivo.

**La función cruza el JWT con la réplica, y no se fía solo de la claim.**
`mi_profesional_id()` lee `app_metadata` del token, y un token ya emitido
conserva su `profesional_id` hasta que se renueve. Eso es deuda declarada para
las reservas (0007) y la disponibilidad (0009), y ahí se queda: no hay forma de
cerrarlo sin invalidar sesiones, que es lo que la Decisión 2 descartó. Pero
`actualizar_mi_ficha` sí puede cerrarlo, porque es `security definer` y puede
leer `perfiles` sin RLS: comprueba que `auth.uid()` siga teniendo esa ficha en la
réplica, que `sincronizar_perfil()` actualiza en la misma transacción en que
cambia `app_metadata`. Sin esa comprobación, una cuenta descendida —o eliminada—
podía reescribir durante la vida de su token la reseña y el retrato públicos de
una ficha que ya era de otra persona.

*Contrapartida aceptada:* si la réplica se desincronizara, una profesional
legítima quedaría bloqueada con un mensaje que le pide volver a entrar. Hoy hay
0 filas desincronizadas de 16. Se prefiere un bloqueo visible a una escritura
ajena silenciosa.

**La réplica deja de ser escribible en alta y en baja.** La Decisión 3 apoyaba la
garantía de unicidad en que `perfiles` «solo la escribe el trigger». Eso era
falso: `authenticated` tenía `insert`, `update` y `delete` de tabla, y la política
del personal es `all using es_staff()`. Una sesión con `es_staff` podía borrar la
fila de una profesional, con lo que la ficha quedaba libre a ojos del índice único
**y** del `revisarFicha` de la Edge Function —que consulta esa misma réplica—, y
acabar con dos cuentas vinculadas a la misma ficha. El paso 6 revoca también
`insert` y `delete`. No se pierde nada: `perfiles_id_fkey` es `on delete cascade`,
así que al borrar la cuenta la fila cae sola, y ningún archivo del repositorio
inserta en esa tabla.

**La profesional puede subir su foto, acotada a su ficha.** El diseño le concedía
escribir `avatar_url` sin notar que las tres políticas del bucket `contenido`
exigen `es_staff()`: podía guardar la columna pero no tenía cómo subir nada, y el
escenario de la foto no se cumplía. En un paso 7 nuevo de 0030 se le concede
`insert` —nunca `update` ni
`delete`— acotado al prefijo de su propia ficha, y «Mi perfil» pasa a subir bajo
`profesionales/<id>`. Las fotos que ya subió el estudio están en `profesionales-*`
(plano) y no hay que moverlas: su URL pública sigue sirviendo.

*Lo que se descartó, y por qué conviene que quede escrito:* conceder
`with check (bucket_id = 'contenido')` a secas para `authenticated`. Es la
variante de una línea y la que alguien propondrá al simplificar. `contenido` es
público y guarda las fotos del sitio: eso dejaría a cualquier cuenta registrada
llenarlo.

## Risks / Trade-offs

**[Una cuenta degradada conserva sus permisos hasta que caduque su token]** →
Sin mitigación disponible en esta versión. Comprobado contra `node_modules` el
2026-12-08: `@supabase/auth-js@2.109.0` expone `admin.signOut(jwt, scope)`, que
autentica con el JWT de la persona afectada —que el administrador no tiene— y las
rutas de administración que construye son `admin/users`, `admin/users/{id}`,
`factors`, `passkeys`, `generate_link` e `invite`. No hay revocación por
`userId`. La ventana está acotada por la vida del token de acceso (3600 s, el
valor por defecto de Supabase, porque `jwt_expiry` no se declara en
`supabase/config.toml`) y **no** por la del token de refresco, porque al
renovarse se vuelven a leer los metadatos actuales. Se documenta en la spec y se
advierte en pantalla. Si el estudio decide que es inaceptable, la salida es un
rol de Postgres propio para el personal, no un ajuste global de sesiones.

**[La Edge Function corre con una versión de `supabase-js` distinta a la del
frontend]** → `admin-cuentas` importa `@supabase/supabase-js@2.49.4` desde
esm.sh (línea 42), mientras el frontend fija `^2.109.0`. La verificación sobre
`node_modules` describe la versión del frontend, no la de la función. Mitigación:
confirmar el comportamiento contra la función desplegada, no contra la librería
local, antes de dar por buena cualquier afirmación sobre sesiones o metadatos.

**[La migración modifica `auth.users`]** → `0008` advierte que escribir ahí a
mano queda acoplado al esquema interno de Supabase. El riesgo aquí es menor que
el que describe 0008: aquella insertaba filas con el formato que espera GoTrue,
esta solo retira una clave de una columna `jsonb`. Mitigación: la sentencia es
idempotente y el rollback la reconstruye.

**[El índice único puede romper un alta futura por una vía no prevista]** → Es el
efecto buscado, pero conviene anticiparlo: cualquier camino que vincule fichas
—incluido el alta directa de `admin-cuentas`, que hoy no comprueba si la ficha
está tomada— empezará a fallar en ese caso. Mitigación: la comprobación previa se
añade a **las dos** acciones, no solo a la nueva.

**[Quitar `rol` de `DatosPerfil` rompe en compilación todo lo que lo construya]**
→ Es deseable: `tsc` señala cada sitio. Mitigación: ninguna necesaria; el riesgo
sería lo contrario, que compilara y dejara un camino vivo.

**[Al perder su vínculo, la cuenta de administración deja de ver el panel de
profesional]** → Consecuencia aceptada del saneamiento. Esa cuenta conserva todo
lo demás y el panel de profesional ya ofrece elegir ficha a mano cuando no hay
vínculo declarado, que es exactamente para lo que existe ese selector.

## Migration Plan

El orden no es negociable: la Edge Function tiene que estar desplegada antes de
que el panel la llame, los datos tienen que estar sanos antes de que exista el
índice, y **la migración va al final, no al principio**.

**Por qué la migración va última, que es lo contrario de lo que decía este plan
hasta el 2026-12-09.** El paso 6 de `0030` revoca el `update` de tabla sobre
`perfiles` y lo vuelve a conceder solo en `(nombre, telefono)`. El bundle que hay
hoy en producción todavía manda `rol` en ese `UPDATE`, y PostgREST no ignora la
columna que sobra: responde `42501` y **tumba la escritura entera**. Con el orden
anterior, «guardar usuario» del panel quedaba roto con un 403 durante toda la
ventana entre aplicar la migración y desplegar el frontend. Lo encontró
`nv-rls-auditor` el 2026-12-09 (hallazgo G1), y el propio repositorio ya lo
describía en `supabase-usuario.repository.ts:36-40`.

Se descartó partir el paso 6 en una migración `0031` aparte para poder aplicar
`0030` primero: complica la historia de migraciones a cambio de ahorrar un orden
de despliegue que de todos modos hay que decidir una vez.

1. **Desplegar `admin-cuentas`.** Hasta que ocurra, el panel recibe 404 y ya lo
   explica (`supabase-cuentas.repository.ts:34-40`).
2. **Frontend**, en el orden dominio → infraestructura → pantallas, para que cada
   commit compile.
3. **Verificación** por `nv-qa` y **auditoría** por `nv-rls-auditor` antes del
   merge.
4. **Merge a `develop` y despliegue del frontend.** Desde aquí el panel ya no
   escribe `rol`, así que la migración deja de poder romperlo.
5. **Migración `0030`**, en una sola transacción y en este orden interno:
   saneamiento por regla → registro de lo desvinculado → comprobación que falla
   si queda algún duplicado → índice único parcial → políticas de solo lectura
   sobre el equipo y el catálogo → función `security definer` de auto-edición →
   `grant` acotado de `perfiles` → política de subida de la foto propia →
   `notify pgrst, 'reload schema'`. Con su rollback comentado, como el resto de
   las migraciones del repositorio. El número es `0030` y no `0023`: `develop`
   incorporó `0023`–`0029` el 2026-12-08, mientras esta propuesta se redactaba
   sobre una rama anterior.

Hay una consecuencia que conviene aceptar en voz alta: entre los pasos 4 y 5, el
panel ya no manda `rol` pero la base todavía lo admite, de modo que el hallazgo
de `0017` sigue abierto esa ventana. Es la dirección segura de las dos: un
permiso de más que nadie ejerce durante unas horas, en vez de una pantalla rota.


La rama parte de `develop` en `fe12a7b` (2026-12-08). `supabase/functions/` quedó
asignado a `nv-fastapi` en `_SHARED.md` §9 ese mismo día, de modo que el grupo de
tareas de la Edge Function ya tiene dueño declarado.

**Rollback.** Por capas, de la más externa a la más interna: el frontend con un
revert; la Edge Function redesplegando la versión anterior; la migración con el
bloque comentado al final del propio archivo, que es donde se mantiene al día
—enumerarlo aquí además sería garantizar que las dos listas divergan—.

Dos cosas de ese bloque que importan antes de necesitarlo. **El orden de sus dos
primeros pasos no es intercambiable**: el índice y la función se borran *antes* de
restituir el vínculo, o `sincronizar_perfil()` falla con un `23505`; está
comprobado ejecutándolo al revés. Y **recuperar el `profesional_id` que el
saneamiento retiró exige haberlo registrado**, porque un jsonb del que se quitó
una clave no guarda su valor anterior: la migración lo deja en el `comment` del
índice y, por si la guarda abortara antes de crearlo, también en un `notice`.
Lee uno de los dos primero; el `drop index` se lleva el comentario consigo.

**Lo que no se revierte, a propósito:** el cierre de la escritura abierta sobre
el equipo y el catálogo. Revertir el resto es reversible; devolverle a cualquier
cuenta registrada la capacidad de poner los precios a cero, no.


## Open Questions

- **Qué hacer con los dos defectos de datos que no bloquean nada**
  (`paula@estudionura.cl` apuntando a una ficha borrada; `viviana` y `tiare`
  apuntando a fichas inactivas). Es deferible por construcción: el flujo que este
  cambio entrega es el que permite resolverlos, y la decisión de cada caso
  —crear la ficha, descender la cuenta o eliminarla— es del estudio. No afecta a
  las specs ni al desglose de tareas.
- **Si la combinación `es_staff` + ficha debe ofrecerse en el panel o solo
  tolerarse.** La spec exige que sea válida; que el formulario la ofrezca
  activamente es una decisión de interfaz que se puede tomar al implementar el
  paso del panel sin cambiar ningún requisito.
