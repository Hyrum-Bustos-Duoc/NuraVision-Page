# Proposal

## Why

El panel de administración tiene hoy un selector de rol que **no concede ningún
permiso**. `AdminUsers.tsx` escribe `perfiles.rol`, pero la autorización
efectiva vive solo en `auth.users.raw_app_meta_data`: `public.es_staff()`
(0007:105) y `public.mi_profesional_id()` (0007:51) leen el JWT, nunca esa
tabla. Ascender a alguien desde el panel cambia la insignia de la lista y nada
más, no crea ni vincula su ficha, y el trigger `perfil_al_cambiar_cuenta`
(0010:171) devuelve el valor a `cliente` en el siguiente cambio de la cuenta.
El riesgo ya estaba anotado en 0017:11-14 y nunca se cerró.

El mismo problema de fondo afecta a «Mi perfil» de la profesional:
`ProProfile.tsx:62` guarda con `updateProfessional` de `useAppState`, que es el
estado en memoria del prototipo. Lo que escribe se pierde al recargar, y su
campo «Teléfono» no tiene columna en `profesionales`.

Consecuencia operativa: **no existe forma de incorporar a una trabajadora nueva
sin ejecutar SQL a mano**. El alta directa por administrador sí funciona
(`admin-cuentas`, desde 2026-10), pero no hay ninguna vía para promover una
cuenta que ya existe, que es el caso normal cuando alguien se registró primero
como clienta.

## What Changes

- **Promoción de una cuenta existente**: nueva acción en la Edge Function
  `admin-cuentas` que reescribe `app_metadata` con la `service_role` key, única
  vía que concede permisos de verdad. Cubre ascenso a `profesional` o `admin` y
  descenso a `cliente`.
- **Vínculo cuenta ↔ ficha garantizado**: una ficha de `profesionales` pasa a
  admitir **como máximo una cuenta**. Hoy nada lo impide y ya ocurre: la ficha 1
  está compartida por dos cuentas (verificado 2026-12-08).
- **Saneamiento previo**: se desvincula la ficha 1 de la cuenta de
  administración, que no pierde nada porque `es_staff()` ya le concede todo.
- **La profesional edita su propia ficha**: `biografia`, `avatar_url` y
  `avatar_encuadre`, y nada más, con política propia y `grant` acotado a esas
  tres columnas.
- **BREAKING (contrato interno, no público)**: `DatosPerfil` pierde `rol`. El
  panel deja de escribir esa columna y el cambio de rol pasa a ser una operación
  distinta, con otro permiso y otros modos de fallo.
- **Endurecimiento del hallazgo de 0017**: al dejar de escribirse `rol` desde el
  navegador, el `grant` de `perfiles` se acota a `(nombre, telefono)`. 0017:20-26
  declara que no pudo hacerlo *porque* el panel escribía `rol`; este cambio lo
  desbloquea.
- **Se retira el campo «Teléfono»** de «Mi perfil» de la profesional: no existe
  en la tabla y nunca se guardó.
- **Se cierra la escritura abierta sobre el equipo y el catálogo**, un hallazgo
  encontrado el 2026-12-09 *al implementar* esta propuesta, no previsto al
  diseñarla. En el proyecto existían dos políticas que ninguna migración declara
  —restos del prototipo, `all` con `using true` para `authenticated`— sobre
  `profesionales` y `servicios`. Como las políticas permisivas del mismo comando
  se combinan con OR, anulaban por completo las que exigen `es_staff()`:
  cualquier cuenta registrada podía desactivar al equipo, borrar servicios o
  poner `precio_base` y `abono` a cero, lo cual es cobrable, porque el trigger de
  0019 congela en la reserva el precio del momento. Entra en este cambio y no en
  otro porque sin ello el requisito «solo el personal escribe el equipo» no se
  cumple y la operación acotada de la profesional no serviría de nada. Se
  sustituyen por políticas de solo lectura, que mantienen las lecturas tal como
  están hoy —incluidas las filas ya desactivadas, que el detalle de una reserva
  pasada necesita— y dejan `es_staff()` como único camino de escritura. La
  auditoría de seguridad del 2026-12-09 midió el alcance real: **7 fichas y 18
  servicios**, es decir todas las filas de las dos tablas, y 0 después del
  arreglo, con `perfiles` y `reservas` en 0 como control en la misma sesión
  simulada.
- **Tres arreglos más salieron de esa auditoría** y se plegaron en la misma
  migración, que todavía no estaba aplicada: la función de la profesional cruza
  el JWT con la réplica en vez de fiarse solo de la claim; `perfiles` pierde
  también `insert` y `delete`, porque es donde vive la garantía de unicidad; y la
  profesional recibe permiso de subida a Storage acotado al prefijo de su ficha,
  sin el cual podía guardar `avatar_url` pero no tenía cómo subir una foto. Están
  razonados en la Decisión 8 del diseño.

Lo que **no** cambia: el modelo de autorización. `app_metadata` sigue siendo la
única fuente de verdad, `perfiles` sigue siendo su réplica legible y el trigger
existente la mantiene. No se añade ninguna columna a `profesionales`.

## Capabilities

### New Capabilities
- `incorporacion-profesionales`: cómo una cuenta pasa a ser profesional o
  administración y vuelve a ser clienta; qué garantiza el vínculo entre una
  cuenta y su ficha del equipo; y qué puede editar cada quien de esa ficha.

### Modified Capabilities

Ninguna. `cumpleanos-clientas` y `abono-reservas` tocan `perfiles` y `reservas`
pero ninguno de sus requisitos cambia de comportamiento. El escenario «La
clienta intenta cambiar su rol» de `cumpleanos-clientas` sigue cumpliéndose por
la misma razón que hoy: no hay política de UPDATE propio sobre `perfiles`.

## Impact

### Contrato de datos (se declara antes de las tareas)

El cambio cruza tres capas. El objeto que viaja es uno solo:

| Campo | SQL / `app_metadata` | TypeScript | Edge Function |
|---|---|---|---|
| cuenta | `auth.users.id uuid` | `userId: string` | `userId` |
| rol | `es_staff` bool + `profesional_id` text en `app_metadata` | `rol: UsuarioRol` | `rol` |
| ficha | `profesionales.id bigint` | `profesionalId: string` | `profesionalId: number` |

`rol` es un valor **derivado** de las dos marcas, no una columna que se envíe:
`admin` = `es_staff` verdadero; `profesional` = `profesional_id` entero;
`cliente` = ninguna de las dos. La conversión `string` → `number` del id ocurre
en la frontera de infraestructura, igual que hoy en
`supabase-cuentas.repository.ts:56`.

### Código afectado

- `supabase/migrations/0030_vinculo_cuenta_profesional.sql` (nuevo)
- `supabase/functions/admin-cuentas/index.ts`
- `frontend/src/modules/usuarios/` (dominio, aplicación, infraestructura)
- `frontend/src/pages/admin/AdminUsers.tsx`
- `frontend/src/pages/professional/ProProfile.tsx`
- `frontend/src/modules/profesionales/` (guardado de la ficha propia)

### Dependencias y sistemas

- Requiere **redespliegue** de `admin-cuentas`. Mientras no se despliegue, el
  panel recibe 404 y ya lo explica en pantalla
  (`supabase-cuentas.repository.ts:34-40`).
- No añade dependencias nuevas.
- `openspec/specs/` gana una capacidad; `profesional_servicios`, `disponibilidad`
  y `reservas` no se tocan: ninguna clave foránea cambia.

### Límite conocido que este cambio NO resuelve

Una cuenta degradada **conserva sus permisos hasta que caduque su access token**
(el valor por defecto de Supabase, 3600 s, porque `jwt_expiry` no está declarado
en `supabase/config.toml`). Se comprobó contra `node_modules` el 2026-12-08:
`@supabase/auth-js@2.109.0` expone `admin.signOut(jwt, scope)`, que autentica
**con el JWT de esa persona**, y el administrador nunca lo tiene; las rutas de
administración que la librería construye son `admin/users`, `admin/users/{id}`,
`factors`, `passkeys`, `generate_link` e `invite`. **No existe revocación de
sesiones por `userId`.** Se documenta la ventana en vez de prometer lo contrario.

## Alternativas descartadas

**Columna `profesionales.user_id uuid references auth.users(id)` como fuente de
autorización.** Descartada por tres motivos. Primero, coste en cada consulta: si
las políticas resolvieran la identidad mirando una tabla de `public`, cada
evaluación de RLS sobre `reservas` haría una consulta por fila, mientras
`mi_profesional_id()` es `stable` y lee el JWT sin tocar disco. Segundo,
recursión: `profesionales` tiene sus propias políticas, así que consultarla
desde una política obligaría a envolverlo en una función `security definer`,
añadiendo más superficie de la que se quería simplificar. Tercero, y decisivo:
una columna de `public` la escribe cualquiera con `es_staff`, que es justo el
permiso que queremos poder conceder y revocar, mientras `app_metadata` solo se
escribe con la `service_role` key. Mover la fuente de verdad ahí degrada la
garantía. Se conserva solo la parte útil de la idea —garantizar una cuenta por
ficha— mediante un índice único parcial sobre la réplica que ya existe y que ya
mantiene un trigger.

**Gestionar el rol en `perfiles` y hacer que las políticas lo lean.** Mismo
problema que el anterior y además circular: `perfiles` se escribe con permisos
que `perfiles` concedería.

**Sanear también los otros dos defectos de datos detectados el 2026-12-08.**
Se dejan deliberadamente fuera: `paula@estudionura.cl` apunta a la ficha 8, que
ya no existe (`perfiles.profesional_id` no tiene clave foránea a propósito,
0010:65-67), y `viviana` y `tiare` apuntan a fichas con `activo = false`. Ninguno
bloquea el índice único. Arreglarlos por SQL a mano sería hacer a escondidas
justo lo que este cambio existe para permitir hacer desde el panel: son los
primeros casos reales con los que verificar el flujo nuevo.

**Bajar `jwt_expiry` del proyecto para acortar la ventana de la degradación.**
Descartada: afectaría a toda la clientela con más refrescos de token para
mitigar un caso que ocurre pocas veces al año. Si el estudio decide que la
ventana es inaceptable, la decisión correcta es un rol de Postgres propio para
el personal, no un ajuste global de sesiones.
