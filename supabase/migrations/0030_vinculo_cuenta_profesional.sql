-- ============================================================================
-- NuraVision · 0030 · Una cuenta por ficha, y la profesional corrige su reseña
-- ============================================================================
-- Prepara la base para que el panel pueda ascender y descender cuentas de
-- verdad. El cambio de rol NO vive aqui: ascender es escribir `app_metadata`, y
-- eso solo se puede hacer con la service_role key, desde la Edge Function
-- `admin-cuentas`. Esta migracion pone lo que la base tiene que garantizar para
-- que ese flujo sea seguro:
--
--   1. Que una ficha de `profesionales` tenga como maximo una cuenta. Hoy nada
--      lo impide y ya pasa: la ficha 1 esta vinculada a dos cuentas.
--   2. Que al equipo y al catalogo solo los escriba el personal. Hoy no es asi:
--      dos politicas sin versionar, restos del prototipo, dejan que cualquier
--      cuenta los modifique. Ver el paso 4; es un hallazgo de esta propuesta.
--   3. Que una profesional pueda corregir su reseña y su foto, y solo eso.
--   4. Cerrar el hallazgo que 0017 dejo pendiente, ahora que se puede.
--
-- ----------------------------------------------------------------------------
-- POR QUE LA UNICIDAD SE DECLARA EN `perfiles` Y NO EN `profesionales`
-- ----------------------------------------------------------------------------
-- La fuente de verdad del vinculo es `app_metadata.profesional_id` de
-- `auth.users`, que es un jsonb: no se le puede poner un indice unico sin
-- acoplarse a la forma interna del esquema `auth`. `perfiles.profesional_id` es
-- su replica, la mantiene el trigger `sincronizar_perfil()` de 0010 y es una
-- tabla de `public`, donde si se puede declarar.
--
-- Que la garantia viva en la replica no la debilita, pero NO por el motivo que
-- este archivo afirmaba antes. Decia que `perfiles` solo la escribe ese trigger,
-- y era falso: 0010:265 concedio `insert`, `update` y `delete` DE TABLA a
-- `authenticated`, y «El personal gestiona los perfiles» es `all using
-- es_staff()`. Cualquier sesion con `es_staff` podia borrar la fila de la
-- profesional de la ficha N, y con esa fila fuera la ficha N queda libre a ojos
-- del indice unico Y del `revisarFicha` de `admin-cuentas`, que consulta esta
-- misma replica: se acabaria con dos cuentas con `profesional_id = N` en
-- `app_metadata`, que es justo lo que el indice existe para impedir.
--
-- El paso 6 lo cierra. A partir de el, la afirmacion correcta es: a `perfiles`
-- solo la INSERTA y la BORRA ese trigger, y lo unico que una sesion puede
-- escribir son `nombre` y `telefono`, que no son el vinculo.
--
-- Con eso en pie, si la insercion del trigger viola el indice lo que falla es el
-- UPDATE de `auth.users` que la disparo, es decir la operacion que de verdad
-- concede el permiso. La base rechaza la concesion, no solo la copia.
--
-- Comprobado el 2026-12-08 sobre el proyecto: 16 filas en `perfiles`, 0
-- desincronizadas con `app_metadata` ni en `rol` ni en `profesional_id`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Saneamiento: la ficha compartida por dos cuentas
-- ----------------------------------------------------------------------------
-- Se expresa como REGLA y no como una lista de correos, por dos motivos: no mete
-- datos personales en un archivo versionado, y lleva su justificacion dentro.
--
-- La regla: cuando una cuenta de PERSONAL y una cuenta que no lo es comparten
-- ficha, la que pierde el vinculo es la de personal. No pierde nada con ello,
-- porque `es_staff()` ya le concede todo lo que el vinculo le daba —leer y
-- gestionar las reservas de cualquiera—; la profesional, en cambio, se quedaria
-- sin acceso a su propia agenda.
--
-- Es idempotente por construccion: tras ejecutarla no queda ninguna cuenta de
-- personal compartiendo ficha, asi que una segunda pasada no encuentra filas.
--
-- Si el caso que quedara fuese entre dos cuentas SIN `es_staff`, esta regla no
-- lo toca a proposito: ahi no hay un criterio tecnico para elegir y la guarda
-- del paso 2 lo delata en vez de decidirlo por el estudio.
create temporary table _saneamiento_0030 as
with marcas as (
  select
    u.id,
    lower(coalesce(u.raw_app_meta_data ->> 'es_staff', '')) in ('true', 't', '1') as es_staff,
    -- El cast va protegido, igual que en `mi_profesional_id()` (0007): un
    -- `'abc'::bigint` no devuelve null, lanza un error.
    case
      when coalesce(u.raw_app_meta_data ->> 'profesional_id', '') ~ '^[0-9]+$'
        then (u.raw_app_meta_data ->> 'profesional_id')::bigint
    end as profesional_id
  from auth.users u
)
select m.id as user_id, m.profesional_id
from marcas m
where m.es_staff
  and m.profesional_id is not null
  and exists (
    select 1 from marcas otra
    where otra.profesional_id = m.profesional_id
      and not otra.es_staff
  );

-- `- 'clave'` retira la clave del jsonb; no la pone a null, que es distinto:
-- `->> 'profesional_id'` devolveria el texto 'null' y la guarda del regex de
-- `mi_profesional_id()` lo rechazaria igual, pero una clave ausente es lo que
-- significa "esta cuenta no tiene ficha".
--
-- Escribir `raw_app_meta_data` dispara `perfil_al_cambiar_cuenta` (0010:171), de
-- modo que `perfiles` se sincroniza sola. NO se escribe `perfiles` aqui: hacerlo
-- duplicaria el criterio del trigger y seria la copia que acaba discrepando.
update auth.users u
   set raw_app_meta_data = u.raw_app_meta_data - 'profesional_id'
 where u.id in (select user_id from _saneamiento_0030);

-- El registro de lo desvinculado se emite AQUI, y no solo en el `comment on
-- index` del paso 3, porque tiene que salir ANTES de la guarda del paso 2.
--
-- Si este archivo se aplica por el editor SQL del panel —que no abre
-- transaccion explicita, y es el tipo de camino manual por el que llegaron las
-- dos politicas del paso 4—, el UPDATE de arriba queda confirmado, la guarda aborta
-- el resto y el `comment` no se escribe nunca: el `profesional_id` retirado se
-- habria perdido y el rollback que este mismo archivo documenta se quedaria sin
-- el valor que debe restituir. El CLI envuelve cada migracion en una
-- transaccion, asi que el riesgo es solo del camino manual, pero es el camino
-- que este proyecto ya uso.
do $$
declare
  v_pares text;
begin
  select pg_catalog.string_agg(
           pg_catalog.format('cuenta %s -> ficha %s', s.user_id, s.profesional_id),
           '; ' order by s.user_id)
    into v_pares
  from _saneamiento_0030 s;

  raise notice 'Saneamiento 0030: %',
    coalesce(v_pares, 'no hubo que desvincular ninguna cuenta');
end $$;

-- ----------------------------------------------------------------------------
-- 2. Guarda: si queda algun duplicado, esta migracion NO sigue
-- ----------------------------------------------------------------------------
-- Un indice no unico, o un `on conflict do nothing`, convertirian un dato
-- incoherente en un silencio. Falla nombrando las fichas para que el estudio
-- pueda decidir cual cuenta conserva cada una.
do $$
declare
  v_fichas text;
begin
  select pg_catalog.string_agg(t.profesional_id::text, ', ' order by t.profesional_id)
    into v_fichas
  from (
    select profesional_id
    from public.perfiles
    where profesional_id is not null
    group by profesional_id
    having pg_catalog.count(*) > 1
  ) t;

  if v_fichas is not null then
    raise exception
      'No se puede crear el indice: estas fichas tienen mas de una cuenta: %. '
      'Decide que cuenta conserva cada ficha y retira profesional_id de su '
      'app_metadata en las demas (la Edge Function admin-cuentas lo hace) antes '
      'de volver a aplicar esta migracion.', v_fichas
      using errcode = 'P0001';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. Una cuenta como maximo por ficha
-- ----------------------------------------------------------------------------
-- Parcial: las cuentas sin ficha son la mayoria y todas tienen `profesional_id`
-- nulo. Un indice unico normal las dejaria pasar igual —null no colisiona con
-- null en un unique de Postgres—, pero el parcial ademas no las indexa, que es
-- lo correcto: no se consultan por esa columna.
create unique index if not exists perfiles_una_cuenta_por_ficha
  on public.perfiles (profesional_id)
  where profesional_id is not null;

-- El comentario se escribe con `execute` porque incorpora QUE se desvinculo al
-- aplicar. No es decoracion: un jsonb al que se le quito una clave no guarda su
-- valor anterior, asi que sin este registro el rollback no sabria que restituir.
--
-- Dice lo mismo que el `raise notice` del paso 1 a proposito: el NOTICE es el
-- que sobrevive si la guarda aborta la aplicacion, y este es el que sobrevive al
-- cierre de la consola.
do $$
declare
  v_pares text;
begin
  select pg_catalog.string_agg(
           pg_catalog.format('cuenta %s -> ficha %s', s.user_id, s.profesional_id),
           '; ' order by s.user_id)
    into v_pares
  from _saneamiento_0030 s;

  execute pg_catalog.format(
    'comment on index public.perfiles_una_cuenta_por_ficha is %L',
    'Una cuenta como maximo por ficha de profesionales. La fuente de verdad del '
    'vinculo sigue siendo app_metadata.profesional_id; esta replica es donde la '
    'unicidad se puede declarar. Saneamiento al aplicar 0030: '
    || coalesce(v_pares, 'no hubo que desvincular ninguna cuenta') || '.'
  );
end $$;

drop table _saneamiento_0030;

-- ----------------------------------------------------------------------------
-- 4. Quita la escritura publica sobre el equipo y el catalogo
-- ----------------------------------------------------------------------------
-- HALLAZGO ENCONTRADO AL IMPLEMENTAR ESTA PROPUESTA, el 2026-12-09. No estaba
-- en el diseño original porque estas dos politicas NO existen en ninguna
-- migracion: son restos del prototipo creados a mano en el proyecto.
--
--   profesionales · "Permitir modificacion solo a autenticados"      all / true
--   servicios     · "Permitir modificacion solo a usuarios autenticados"  all / true
--
-- El nombre dice "solo a autenticados" como si acotara algo, pero clientela,
-- profesionales y personal son todos `authenticated`: lo que concede es a
-- cualquiera con cuenta. Y como las politicas permisivas del mismo comando se
-- combinan con OR, estas anulan por completo "El personal gestiona el equipo" y
-- "El personal gestiona los servicios", que son las que exigen `es_staff()`.
--
-- Comprobado sobre el proyecto, dentro de una transaccion revertida, con una
-- sesion `authenticated` sin `es_staff` y sin ficha (asignacion a si misma, que
-- no cambia ningun valor pero revela si la politica deja pasar el UPDATE):
--
--   update profesionales        -> 7 filas   <- pasaba: TODO el equipo
--   update servicios            -> 18 filas  <- pasaba: TODO el catalogo
--   update perfiles ajenos      -> 0 filas   <- control: la RLS si bloquea
--   update reservas ajenas      -> 0 filas   <- control: la RLS si bloquea
--
-- Esas dos primeras cifras son las filas que hay en cada tabla, no una muestra:
-- este bloque decia «1 fila» y se quedaba corto describiendo su propio hallazgo.
-- Una sola clienta registrada alcanzaba las 7 fichas del equipo y los 18
-- servicios de una sentencia.
--
-- Los dos controles son lo que lo hace concluyente: la misma sesion es incapaz
-- de tocar `perfiles` y `reservas`, asi que no es que la prueba tenga permisos
-- de mas. Cualquier cuenta podia desactivar al equipo, borrar servicios o poner
-- `precio_base` y `abono` a cero. Lo segundo es cobrable: el trigger de 0019
-- congela en la reserva el precio que el servicio tenga en ese momento.
--
-- Se cierra aqui, en la misma migracion, porque sin esto el escenario «una
-- clienta intenta editar una ficha -> ninguna fila se modifica» de esta
-- propuesta NO se cumple, y la funcion del paso 5 no serviria de nada: seria
-- una puerta con cerradura al lado de una pared abierta.
--
-- ----------------------------------------------------------------------------
-- POR QUE SE SUSTITUYEN POR UNA DE SELECT Y NO SE BORRAN SIN MAS
-- ----------------------------------------------------------------------------
-- Siendo `for all`, estas politicas tambien concedian la LECTURA de las filas
-- con `activo = false`, que las de lectura publica no cubren (filtran por
-- `activo = true`). Y esa lectura se usa: `BookingDetail.tsx` resuelve el nombre
-- de la profesional de una reserva ya hecha con `listarPorIds`, que a proposito
-- no filtra por `activo` —una reserva pasada apunta a quien la atendio, aunque
-- hoy ya no este—. Borrarlas a secas dejaria el historial de la clienta sin
-- nombre de profesional ni de servicio.
--
-- La de SELECT mantiene la lectura EXACTAMENTE como esta hoy y deja fuera
-- insert, update y delete. Asi este paso no cambia ni una pantalla: lo unico
-- que desaparece es un permiso que nadie usaba de forma legitima.
drop policy if exists "Permitir modificacion solo a autenticados"
  on public.profesionales;

create policy "Cualquier sesion lee el equipo completo"
  on public.profesionales
  for select
  to authenticated
  using (true);

comment on policy "Cualquier sesion lee el equipo completo" on public.profesionales is
  'Sustituye a "Permitir modificacion solo a autenticados" (resto del prototipo, '
  'all/true, sin migracion), que concedia escritura a cualquier cuenta. Conserva '
  'la lectura de fichas inactivas, que el detalle de una reserva pasada necesita.';

drop policy if exists "Permitir modificacion solo a usuarios autenticados"
  on public.servicios;

create policy "Cualquier sesion lee el catalogo completo"
  on public.servicios
  for select
  to authenticated
  using (true);

comment on policy "Cualquier sesion lee el catalogo completo" on public.servicios is
  'Sustituye a "Permitir modificacion solo a usuarios autenticados" (resto del '
  'prototipo, all/true, sin migracion), que permitia a cualquier cuenta cambiar '
  'precio_base y abono. Conserva la lectura de servicios inactivos.';

-- ----------------------------------------------------------------------------
-- 5. La profesional corrige su reseña y su foto
-- ----------------------------------------------------------------------------
-- VA POR UNA FUNCION Y NO POR UNA POLITICA CON `grant` POR COLUMNAS, y conviene
-- dejar escrito por que, porque lo contrario parece lo natural:
--
-- 0010:414 concedio `update` DE TABLA sobre `profesionales` a `authenticated`.
-- Un `grant` por columna se SUMA al de tabla, no lo acota, asi que
-- `grant update (biografia, avatar_url, avatar_encuadre)` no restringiria nada.
-- Comprobado el 2026-12-08: `has_column_privilege('authenticated',
-- 'public.profesionales', 'activo', 'UPDATE')` devuelve true.
--
-- Y revocar el de tabla para que el de columna signifique algo le quitaria al
-- panel la edicion de `nombre`, `especialidad`, `activo`, `experiencia_anios` y
-- `categoria`: clientela, profesionales y personal son el MISMO rol
-- `authenticated`. Es la trampa que 0006:140-160 documenta, y alli esta la
-- salida: un rol propio para el personal, o una funcion `security definer` que
-- haga ese cambio concreto. Se elige la funcion, que es ademas lo que 0020 ya
-- hace para el perfil de la clienta.
--
-- La consecuencia buena: lo que una profesional puede tocar queda fijado en el
-- CUERPO de esta funcion. Un `grant` se amplia con una linea y sin que se note;
-- esto no.
--
-- No se crea ninguna politica sobre `profesionales` ni se toca ninguno de sus
-- grants: el panel sigue exactamente como estaba.
create function public.actualizar_mi_ficha(
  p_biografia       text,
  p_avatar_url      text,
  p_avatar_encuadre jsonb
)
  returns table (
    biografia       text,
    avatar_url      text,
    avatar_encuadre jsonb
  )
  language plpgsql
  security definer
  set search_path = public, pg_temp
as $$
declare
  -- Lee `app_metadata` del JWT de QUIEN LLAMA. `security definer` cambia con
  -- que privilegios se ejecuta, no de quien es la sesion: `auth.jwt()` sigue
  -- devolviendo las claims de la peticion.
  v_ficha     bigint := public.mi_profesional_id();
  -- Cadena vacia a null: la columna es nullable y `null` es lo que significa
  -- "no hay reseña". Guardar '' dejaria un valor que el front tiene que tratar
  -- aparte. Mismo criterio que el mapper ya aplica al leer.
  v_biografia text   := nullif(pg_catalog.btrim(coalesce(p_biografia, '')), '');
  v_avatar    text   := nullif(pg_catalog.btrim(coalesce(p_avatar_url, '')), '');
begin
  if v_ficha is null then
    raise exception
      'Tu cuenta no tiene una ficha del equipo vinculada. Pídele al estudio que la vincule.'
      using errcode = 'P0001';
  end if;

  -- El JWT conserva la ficha hasta que el token se renueve, asi que la claim
  -- sola no basta: se cruza con la replica, que `sincronizar_perfil()` actualiza
  -- en la misma transaccion en que cambia `app_metadata`, y que desde esta
  -- migracion es ademas donde vive la unicidad del vinculo. El `select` corre
  -- como dueña por el `security definer`, de modo que no depende de que alguna
  -- politica de lectura de `perfiles` cubra el caso.
  --
  -- Sin este cruce, una cuenta degradada a cliente —o borrada— puede seguir
  -- reescribiendo la reseña y la foto PUBLICAS de la ficha N durante lo que le
  -- quede de token, y a esas alturas la ficha N puede ser ya de otra persona.
  -- Medido el 2026-12-09 en transaccion revertida: con un `sub` inexistente en
  -- `auth.users` y la claim de la ficha 1, la funcion sin el cruce escribia y
  -- devolvia 1 fila; con el cruce da P0001. Y sin `sub` en el token, `auth.uid()`
  -- es null, el cruce no encuentra nada y niega, que es la direccion segura.
  --
  -- LA CONTRAPARTIDA, que conviene saber antes de depurar el primer reporte: si
  -- la replica se desincronizara, una profesional legitima quedaria bloqueada
  -- con este mensaje. Hoy hay 0 desincronizadas de 16 filas de `perfiles`
  -- (comprobado el 2026-12-09 cruzandolas con `raw_app_meta_data`).
  --
  -- Y esto NO cierra la ventana del token en general: la lectura de reservas de
  -- 0007 y la escritura de disponibilidad de 0009 se siguen resolviendo solo por
  -- la claim. Eso es la deuda declarada en `proposal.md` («Limite conocido que
  -- este cambio NO resuelve»), no un descuido de aqui.
  if not exists (
    select 1 from public.perfiles p
     where p.id = auth.uid()
       and p.profesional_id = v_ficha
  ) then
    raise exception
      'Tu sesión ya no está vinculada a esa ficha. Cierra sesión y vuelve a entrar.'
      using errcode = 'P0001';
  end if;

  -- Tope de la reseña. Sin el, nada impide guardar megabytes en una columna que
  -- se pinta en la ficha publica. El panel no lo aplica, asi que el personal
  -- puede escribir una mas larga; es deliberado, no una asimetria olvidada.
  if pg_catalog.char_length(coalesce(v_biografia, '')) > 2000 then
    raise exception 'La reseña admite hasta 2.000 caracteres.' using errcode = 'P0001';
  end if;

  -- Mismo motivo para la direccion de la foto, que no tenia ningun tope. No es
  -- XSS: en `frontend/src` no hay un solo `dangerouslySetInnerHTML` y el valor
  -- se usa unicamente como `src` de un `<img>`. Lo que acota es una cadena de
  -- longitud arbitraria y, sobre todo, una URL de un tercero cargandose desde la
  -- ficha publica del estudio. 500 sobran para lo que devuelve `getPublicUrl`
  -- del bucket `contenido`, que es de donde sale la unica foto legitima.
  if pg_catalog.char_length(coalesce(v_avatar, '')) > 500 then
    raise exception 'La dirección de la foto es demasiado larga.' using errcode = 'P0001';
  end if;

  -- Se comprueba aqui para dar este mensaje en vez del 23514 del constraint
  -- `profesionales_avatar_encuadre_valido`. El constraint sigue siendo la
  -- garantia: esto es solo la traduccion. Mismo patron que 0020 con la fecha.
  if not public.es_encuadre_valido(p_avatar_encuadre) then
    raise exception 'El encuadre de la foto no es válido.' using errcode = 'P0001';
  end if;

  -- Las TRES columnas, fijas. El encuadre se escribe tal como llega, incluido
  -- null: quien decide ponerlo a null al cambiar la foto es el front, igual que
  -- en servicios y productos (0024).
  update public.profesionales p
     set biografia       = v_biografia,
         avatar_url      = v_avatar,
         avatar_encuadre = p_avatar_encuadre
   where p.id = v_ficha
  returning p.biografia, p.avatar_url, p.avatar_encuadre
       into biografia, avatar_url, avatar_encuadre;

  -- El vinculo apunta a una ficha que no existe. Pasa de verdad: `perfiles`
  -- .profesional_id no tiene clave foranea a proposito (0010:65-67), asi que
  -- borrar una ficha deja el vinculo colgando.
  if not found then
    raise exception
      'La ficha vinculada a tu cuenta ya no existe. Escríbele al estudio para que la revise.'
      using errcode = 'P0001';
  end if;

  return next;
end;
$$;

comment on function public.actualizar_mi_ficha(text, text, jsonb) is
  'Unica via por la que una profesional corrige su propia ficha: reemplaza '
  'biografia, avatar_url y avatar_encuadre de la fila mi_profesional_id() y '
  'devuelve lo guardado. Existe en vez de un grant por columnas porque 0010 '
  'concedio update de tabla y los tres perfiles comparten el rol authenticated '
  '(ver 0006:140-160). Cruza la claim del JWT con perfiles antes de escribir: la '
  'claim sobrevive a la degradacion de la cuenta hasta que caduque el token. '
  'Errores P0001 para mostrar.';

-- Dueño explicito, por lo mismo que 0020: el UPDATE de esta funcion se apoya en
-- los privilegios de `postgres`. Si quien aplica es otro rol, falla aqui en vez
-- de dejar una funcion que revienta al primer uso.
alter function public.actualizar_mi_ficha(text, text, jsonb) owner to postgres;

-- Supabase concede execute a `anon` por privilegios por defecto, no solo via
-- `public`: hay que nombrarlo. Sin sesion la funcion ya fallaria por
-- `mi_profesional_id()`, pero el permiso no debe depender de eso.
revoke all on function public.actualizar_mi_ficha(text, text, jsonb) from public, anon;
grant execute on function public.actualizar_mi_ficha(text, text, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Cierra el hallazgo que 0017 dejo pendiente
-- ----------------------------------------------------------------------------
-- 0017:20-26 explico que no podia acotar este grant por columnas PORQUE el panel
-- escribia `rol`, y clientela y personal son el mismo rol. Con esta propuesta el
-- panel deja de escribirlo —el rol se cambia por `admin-cuentas`—, asi que ya se
-- puede.
--
-- Lo que queda editable es exactamente lo que el panel escribe: nombre y
-- telefono. `rol`, `email` y `profesional_id` son replicas de `auth.users`; que
-- una sesion pudiera escribirlas solo servia para que el panel mostrara algo que
-- no era verdad.
--
-- `actualizar_mi_perfil` (0020) NO se ve afectada: es `security definer`, escribe
-- como dueña de la tabla y no pasa por este grant. Comprobado antes de acotarlo,
-- porque esa funcion escribe ademas `fecha_nacimiento`, que aqui no se concede.
revoke update on public.perfiles from authenticated;
grant update (nombre, telefono) on public.perfiles to authenticated;

-- Y el `insert` y el `delete` de tabla, que la version anterior de este paso
-- dejaba intactos. La garantia de unicidad del vinculo vive en esta replica (ver
-- la cabecera), asi que una sesion no puede borrar ni crear sus filas:
-- borrar la fila de la profesional de la ficha N la deja libre a ojos del indice
-- del paso 3 Y del `revisarFicha` de `admin-cuentas`.
--
-- No rompe nada, y se comprobo pieza por pieza el 2026-12-09:
--
--   · `perfiles_id_fkey` es `on delete cascade` sobre `auth.users`
--     (`confdeltype = 'c'`), de modo que al borrar la cuenta en `admin-cuentas`
--     la fila cae sola. Esa funcion usa la service_role key, que no pasa por
--     este grant; medido: el DELETE sigue aceptandose como `service_role` y da
--     42501 como `authenticated`.
--   · `eliminarUsuario` borra primero la cuenta y su llamada a `eliminarPerfil`
--     ya va dentro de un `try/catch` que se traga el fallo a proposito
--     (`eliminar-usuario.usecase.ts:24-30`), asi que el panel no pierde nada.
--   · Las altas son del trigger de 0010, que es `security definer` y tampoco
--     pasa por este grant. Ningun archivo de `frontend/src`, `services/` ni
--     `supabase/functions/` inserta en `perfiles`.
revoke insert, delete on public.perfiles from authenticated;

-- ----------------------------------------------------------------------------
-- 7. La profesional sube SU foto, y solo al prefijo de su ficha
-- ----------------------------------------------------------------------------
-- HALLAZGO DE LA MISMA AUDITORIA, el 2026-12-09. El paso 5 le concede escribir
-- `avatar_url`, pero las tres politicas del bucket `contenido` (0014:99-125)
-- exigen `es_staff()`: `ImageUploader` -> `subirFoto` recibia 403 y la pantalla
-- decia «Se requiere una cuenta de personal del estudio para subir fotos». Sin
-- este paso el escenario «cambia su foto y su encuadre -> ambos valores quedan
-- guardados» NO se cumple, y lo que es peor, el paso 5 dejaria guardar la
-- direccion de una foto que no se pudo subir.
--
-- LA FORMA DE LA RUTA ES EL ALCANCE DEL PERMISO, no un detalle de organizacion.
-- `subirFoto` arma el nombre como `${carpeta}-${hora}-${azar}.${ext}`
-- (`fotos.ts:30`) y `ProProfile` pasa `carpeta = 'profesionales/' + ficha.id`,
-- de modo que la ruta que llega es `profesionales/<id>-<hora>-<azar>.<ext>`.
--
-- EL GUION DEL PREFIJO NO ES COSMETICO. `like 'profesionales/7%'` casaria
-- tambien `profesionales/70-...`, o sea la ficha 7 escribiendo en la de la 70;
-- `like 'profesionales/7-%'` no. Medido el 2026-12-09 contra rutas construidas
-- para colisionar: `70-` y `17-` quedan fuera, `7-` dentro. El `%` si cruza `/`,
-- asi que la ficha 7 puede inventarse subcarpetas bajo `profesionales/7-`; es
-- inofensivo, porque ninguna ruta que empiece por su prefijo puede empezar
-- ademas por el de otra.
--
-- `mi_profesional_id()` devuelve `bigint` —comprobado en el proyecto, no
-- supuesto—, asi que el `::text` es explicito y por ahi no puede entrar un `%`
-- ni un `_` de LIKE. Sin ficha devuelve null, el `||` propaga el null y el
-- `like` no es verdadero: una clienta cualquiera se niega sola.
--
-- SOLO INSERT, nunca UPDATE ni DELETE: asi no puede pisar ni borrar una foto que
-- ya existe, y `upload` sin `upsert` falla si la ruta esta ocupada. Las fotos que
-- ya subio el estudio estan en `profesionales-*` (plano, con guion; 5 objetos) y
-- quedan fuera de este prefijo. No hay que migrarlas: su URL publica sigue
-- sirviendo igual.
--
-- LO QUE NO HAY QUE HACER, y queda escrito para que nadie lo "simplifique" mas
-- adelante: `with check (bucket_id = 'contenido')` a secas para `authenticated`.
-- `contenido` es publico y guarda las fotos del sitio; eso dejaria a cualquier
-- clienta registrada llenarlo.
--
-- Comprobado el 2026-12-09 en transaccion revertida, con esta politica puesta:
--
--   insert en profesionales/<la suya>-...   -> paso
--   insert en profesionales/<la ajena>-...  -> 42501, RLS
--   insert en profesionales-<hora>-...      -> 42501, RLS (las fotos de antes)
--   insert en hero-<hora>-...               -> 42501, RLS (una foto del sitio)
--   lo mismo desde una cuenta sin ficha     -> 42501, RLS
create policy "La profesional sube la foto de su ficha"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'contenido'
    and name like 'profesionales/' || public.mi_profesional_id()::text || '-%'
  );

comment on policy "La profesional sube la foto de su ficha" on storage.objects is
  'Unica escritura de Storage que no exige es_staff(). Solo INSERT y solo bajo '
  'el prefijo profesionales/<su ficha>-, que es la ruta que arma subirFoto en el '
  'frontend: no puede pisar ni borrar ninguna foto, ni escribir en la de otra. '
  'Ver 0030 paso 7 antes de ampliarla.';

notify pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- Comprobacion (no modifica nada; la salida va pegada en la tarea 1.7)
-- ----------------------------------------------------------------------------
select
  (select pg_catalog.count(*) from public.perfiles where profesional_id is not null) as cuentas_con_ficha,
  (select pg_catalog.count(distinct profesional_id) from public.perfiles)            as fichas_distintas,
  (select pg_catalog.obj_description(c.oid, 'pg_class')
     from pg_catalog.pg_class c
     where c.relname = 'perfiles_una_cuenta_por_ficha')                              as registro_del_saneamiento,
  pg_catalog.has_function_privilege(
    'authenticated', 'public.actualizar_mi_ficha(text,text,jsonb)', 'EXECUTE')       as profesional_puede_editar,
  pg_catalog.has_column_privilege(
    'authenticated', 'public.perfiles', 'rol', 'UPDATE')                             as rol_aun_editable,
  -- Tiene que dar false: el paso 6 retira el borrado de `perfiles`.
  pg_catalog.has_table_privilege(
    'authenticated', 'public.perfiles', 'DELETE')                                    as perfiles_aun_borrable,
  -- Tiene que dar 1, y responde una sola pregunta: se aplico el paso 7? Por el
  -- NOMBRE, a proposito. La de abajo mide la propiedad —ser la unica escritura de
  -- Storage sin `es_staff()`— y por si sola no distingue «el paso 7 esta puesto»
  -- de «el paso 7 falta y hay otra politica floja en su lugar»: las dos darian 1.
  -- Hacen falta las dos para que el 1 signifique lo que parece.
  (select pg_catalog.count(*)
     from pg_policies p
     where p.schemaname = 'storage'
       and p.tablename = 'objects'
       and p.policyname = 'La profesional sube la foto de su ficha')                  as politica_de_subida,
  -- Tiene que dar 1: la del paso 7 y ninguna mas. Cuenta las politicas de
  -- Storage que conceden ESCRITURA sin exigir `es_staff()`. Si sube a 2, alguien
  -- creo otra a mano —por el dashboard, como las del paso 4— y hay que mirarla
  -- antes que esta consulta.
  (select pg_catalog.count(*)
     from pg_policies p
     where p.schemaname = 'storage'
       and p.tablename = 'objects'
       and p.cmd <> 'SELECT'
       and (p.roles && array['authenticated', 'public']::name[])
       and coalesce(p.qual, '') || coalesce(p.with_check, '') not like '%es_staff%')   as escritura_storage_sin_personal,
  -- Tiene que dar 0. Cuenta las politicas que siguen concediendo ESCRITURA sobre
  -- el equipo o el catalogo sin exigir `es_staff()`. Se mira por la expresion y
  -- no por el nombre: otro resto del prototipo con otro nombre tambien cae aqui.
  --
  -- Y se mira contra `authenticated` Y `public`: una politica `to public` incluye
  -- a `authenticated`, pero en `pg_policies.roles` aparece como `{public}` y un
  -- `'authenticated' = any (roles)` la dejaba pasar sin contarla. No era un hueco
  -- real —los dos restos del paso 4 nombran `authenticated`—, pero las lecturas
  -- publicas del prototipo de estas mismas dos tablas si son `to public`, asi que
  -- el siguiente resto podria serlo tambien. Medido el 2026-12-09 con un
  -- `for all to public using (true)` de prueba: la version anterior contaba 2 y
  -- esta cuenta 3.
  --
  -- Y se concatena `qual` con `with_check` porque mirar solo `qual` daba un FALSO
  -- POSITIVO: una politica `for insert ... with check (es_staff())` tiene `qual`
  -- null, asi que el viejo `coalesce(p.qual, 'true')` la contaba como agujero sin
  -- serlo. Fallaba hacia el ruido, que es el lado menos malo, pero este bloque
  -- promete 0 y quien viera un 1 aflojaria la consulta en vez de ir a mirar la
  -- politica. Medido con dos señuelos: la expresion anterior contaba 2 y esta 1.
  --
  -- Para UPDATE, DELETE y ALL el que manda sigue siendo `qual`, y un
  -- `using (es_staff()) with check (true)` queda fuera con razon: el `using` ya
  -- decide que filas se pueden tocar, asi que no hay nada que el `with check`
  -- pueda abrir.
  (select pg_catalog.count(*)
     from pg_policies p
     where p.schemaname = 'public'
       and p.tablename in ('profesionales', 'servicios')
       and p.cmd <> 'SELECT'
       and (p.roles && array['authenticated', 'public']::name[])
       and coalesce(p.qual, '') || coalesce(p.with_check, '') not like '%es_staff%')   as escritura_sin_personal;

-- ----------------------------------------------------------------------------
-- Rollback (no se ejecuta; copiar a mano si hace falta revertir)
-- ----------------------------------------------------------------------------
-- Antes de revertir, el front tiene que dejar de llamar a `actualizar_mi_ficha`
-- y el panel volver a escribir `rol`, o «Mi perfil» de la profesional fallara
-- con "function not found" y el cambio de rol dejara de verse en la lista.
--
-- El `profesional_id` que retiro el saneamiento esta en el comentario del
-- indice: LEELO PRIMERO, porque el jsonb no guarda el valor que se le quito y
-- el `drop index` del paso siguiente se lleva tambien el comentario. Si la
-- aplicacion no llego a crear el indice —la guarda del paso 2 aborta— el dato
-- esta en el `NOTICE` que emitio el paso 1, en la salida de `supabase db push`.
--
--   select obj_description(c.oid, 'pg_class')
--     from pg_class c where c.relname = 'perfiles_una_cuenta_por_ficha';
--
-- EL ORDEN DE LOS DOS PASOS QUE VIENEN NO ES INTERCAMBIABLE. Primero se borra
-- el indice y despues se restituye el vinculo, nunca al reves: el vinculo que
-- hay que devolver es exactamente el duplicado que el indice prohibe, asi que
-- restituirlo con el indice en pie falla con 23505 desde `sincronizar_perfil()`.
-- Comprobado el 2026-12-09 ejecutando este bloque al reves.
--
--   drop index if exists public.perfiles_una_cuenta_por_ficha;
--   drop function if exists public.actualizar_mi_ficha(text, text, jsonb);
--
--   -- Ahora si (sustituye los valores por los que diga el texto de antes):
--   update auth.users
--      set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('profesional_id', <ficha>)
--    where id = '<cuenta>';
--
--   -- Vuelve a 0010:265, es decir reabre el hallazgo de 0017 y el de esta
--   -- auditoria sobre el borrado de filas de `perfiles`:
--   grant insert, update, delete on public.perfiles to authenticated;
--
--   notify pgrst, 'reload schema';
--
-- EL PASO 4 NO SE REVIERTE. Deliberadamente: reponer esas dos politicas es
-- devolverle a cualquier cuenta registrada la capacidad de desactivar al equipo
-- y de poner los precios a cero. Si algo se rompe al aplicarlas, lo que falta es
-- una politica para ese caso concreto, no el `all / true` de vuelta. Las de
-- lectura que las sustituyen si se pueden quitar sin riesgo:
--
--   drop policy if exists "Cualquier sesion lee el equipo completo" on public.profesionales;
--   drop policy if exists "Cualquier sesion lee el catalogo completo" on public.servicios;
--
-- EL PASO 7 SI SE REVIERTE, y no deja nada inconsistente, pero devuelve el
-- sintoma que arregla: al elegir una foto, Storage responde 403 y la pantalla le
-- dice «Se requiere una cuenta de personal del estudio para subir fotos»
-- (`fotos.ts:40-42`). Las fotos ya subidas con su prefijo NO se borran: sus URLs
-- publicas estan guardadas en `profesionales.avatar_url`.
--
--   drop policy if exists "La profesional sube la foto de su ficha" on storage.objects;
-- ============================================================================
