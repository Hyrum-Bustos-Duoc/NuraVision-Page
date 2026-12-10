# Tasks

## 1. Base de datos

- [x] 1.1 `nv-supabase` · En `supabase/migrations/0030_vinculo_cuenta_profesional.sql`, escribir el saneamiento por regla: retirar la clave `profesional_id` de `raw_app_meta_data` de las cuentas que tienen `es_staff` y comparten ficha con una cuenta que no lo tiene. Verificar que es idempotente ejecutándolo dos veces seguidas y comprobando que la segunda no altera ninguna fila.
- [x] 1.2 `nv-supabase` · En el mismo archivo y después del saneamiento, añadir la guarda que cuenta las fichas con más de una cuenta y lanza una excepción nombrando esos `profesional_id` si queda alguna. Verificar que falla introduciendo a propósito un segundo duplicado en una copia de la base y comprobando que la migración aborta con ese mensaje.
- [x] 1.3 `nv-supabase` · Crear el índice único parcial sobre `perfiles (profesional_id) where profesional_id is not null`, con su `comment` explicando que garantiza una cuenta por ficha. Verificar que un `insert` o `update` que deje dos filas con el mismo `profesional_id` falla, y que varias filas con `profesional_id` nulo se admiten sin problema.
- [x] 1.4 `nv-supabase` · Crear la función `security definer` `actualizar_mi_ficha(p_biografia, p_avatar_url, p_avatar_encuadre)`, que escribe esas tres columnas de la fila `id = mi_profesional_id()` y rechaza con `P0001` si la cuenta no tiene ficha; conceder su `execute` solo a `authenticated` y revocarlo de `public` y `anon`. **Sin política nueva sobre `profesionales` y sin tocar ningún `grant` de esa tabla** (ver decisión 5 del diseño). Verificar que una sesión sin ficha recibe el `P0001`, que un encuadre fuera de rango lo rechaza el `check` de `0024`, y que la función no escribe ninguna columna más que las tres.
- [x] 1.5 `nv-supabase` · Acotar el `grant` de `perfiles` a `(nombre, telefono)`, cerrando el hallazgo de `0017`. Verificar que el personal sigue corrigiendo nombre y teléfono y que un intento de escribir `rol`, `email` o `profesional_id` desde una sesión de personal es rechazado por privilegios.
- [x] 1.6 `nv-supabase` · Escribir el bloque de rollback comentado, incluyendo el `profesional_id` que el saneamiento retiró, para que se pueda restituir. Verificar que al ejecutarlo sobre la base saneada se recupera el estado previo, duplicado incluido.
- [x] 1.8 `nv-supabase` · Sustituir en el mismo archivo las dos políticas sin versionar que conceden escritura sobre `profesionales` y `servicios` a cualquier cuenta (`all` / `using true`) por políticas de solo `select`, dejando `es_staff()` como único camino de escritura. Hallazgo encontrado al implementar, no previsto en el diseño original. Verificar que una sesión sin `es_staff` no modifica ninguna fila de ninguna de las dos tablas, que sí sigue leyendo las filas con `activo = false` —el detalle de una reserva pasada las necesita— y que una sesión de personal conserva la escritura.
- [x] 1.9 `nv-supabase` · Plegar en el mismo archivo los seis arreglos de la auditoría de seguridad (2026-12-09), sobre la migración aún sin aplicar: cruzar en `actualizar_mi_ficha` la claim del JWT con la réplica de `perfiles`, para que una cuenta descendida no reescriba durante la vida de su token la ficha que ya es de otra persona; poner tope a `avatar_url`; revocar también `insert` y `delete` de `perfiles`, que es donde vive la garantía de unicidad; emitir el registro del saneamiento **antes** de la guarda, para que no se pierda si el archivo se aplica sin transacción; y contar también las políticas `to public` en la autocomprobación. Verificar cada uno midiendo contra el proyecto en transacciones revertidas, y que la base queda idéntica después.
- [x] 1.10 `nv-supabase` · Añadir en el mismo archivo la política de `storage.objects` que permite a la profesional subir la foto de su ficha, acotada al prefijo `profesionales/<su ficha>-` y solo `insert`. Sin ella puede guardar `avatar_url` pero no tiene cómo subir una foto: las tres políticas del bucket `contenido` exigen `es_staff()`. Verificar que su propia ruta pasa y que la de otra ficha, el prefijo plano antiguo, una foto del sitio y una cuenta sin ficha reciben `42501`, incluidas las rutas construidas para colisionar (`70-` y `17-` contra `7-`).
- [ ] 1.7 `nv-supabase` · Aplicar
 `0030` al proyecto y dejar pegada la salida del comando. Verificar que la consulta de duplicados devuelve 0 y que `perfiles` quedó sincronizada con los metadatos sin haberla escrito directamente. **Va al final de todo, no aquí:** el paso 6 de la migración retira el `grant update` de `rol` en `perfiles`, y el panel que hay hoy en producción todavía lo escribe, así que aplicarla antes de que ese cambio esté desplegado rompería el guardado de nombre y teléfono para el personal.

## 2. Edge Function de administración de cuentas

- [ ] 2.1 `nv-fastapi` · En `supabase/functions/admin-cuentas/index.ts`, añadir la acción de cambio de rol reutilizando la puerta `es_staff` existente, traduciendo el rol a las dos marcas y enviándolas **siempre las dos**, con `null` la que no corresponda. Verificar con un descenso real que al releer los metadatos desde el servidor la marca anterior ya no está.
- [x] 2.2 `nv-fastapi` · En el mismo archivo, validar la ficha destino antes de escribir nada: que el rol esté en la lista cerrada, que un ascenso a profesional traiga ficha, que la ficha exista y que no tenga ya cuenta. Verificar que los cuatro rechazos devuelven mensajes distinguibles entre sí y que en ninguno de los cuatro cambia ningún metadato.
- [x] 2.3 `nv-fastapi` · En el mismo archivo, rechazar que una cuenta cambie su propio rol. Verificar que una cuenta con `es_staff` recibe el rechazo al intentarlo sobre sí misma y lo acepta al hacerlo sobre otra cuenta que también tiene `es_staff`.
- [x] 2.4 `nv-fastapi` · En el mismo archivo, añadir la comprobación de ficha ya tomada también a la acción de alta, que hoy no la hace. Verificar que crear una cuenta de profesional sobre una ficha ya vinculada se rechaza con el mismo mensaje que el cambio de rol, en vez de fallar por el índice.
- [ ] 2.5 `nv-fastapi` · Desplegar la función y comprobar contra la versión desplegada —no contra la librería local— el comportamiento de los metadatos. Verificar con un ascenso y un descenso sobre una cuenta de prueba, dejando pegada la respuesta del servidor en ambos casos.

## 3. Contrato de datos y dominio

- [x] 3.1 `nv-contracts` · En `frontend/src/modules/usuarios/domain/usuario.types.ts`, quitar `rol` de `DatosPerfil` y añadir el tipo del cambio de rol, con la ficha obligatoria cuando el rol es profesional expresada en el propio tipo. Verificar con `npx tsc --noEmit -p tsconfig.app.json` que el tipo nuevo no admite un ascenso a profesional sin ficha.
- [x] 3.2 `nv-frontend` · En `frontend/src/modules/usuarios/domain/usuario.repository.ts`, declarar la operación de cambio de rol en `CuentasRepository`. Verificar que `tsc` señala la implementación que falta.
- [x] 3.3 `nv-frontend` · Añadir el caso de uso del cambio de rol en `frontend/src/modules/usuarios/application/`, validando lo que el dominio exige antes de llamar al repositorio. Verificar con tests de Vitest que rechaza un rol fuera de la lista y un ascenso a profesional sin ficha, sin llegar a invocar el repositorio.
- [x] 3.4 `nv-frontend` · En `frontend/src/modules/usuarios/infrastructure/supabase-cuentas.repository.ts`, implementar la llamada a la función, reutilizando la traducción del 404 de función no desplegada que ya existe. Verificar que los tests que ya cubren ese archivo (`supabase-cuentas.repository.test.ts`, añadido en `develop` el 2026-12-08) siguen pasando sin modificarlos, y añadir el caso del 404 para la operación nueva.
- [x] 3.5 `nv-frontend` · En `frontend/src/modules/usuarios/infrastructure/supabase-usuario.repository.ts`, quitar `rol` del `update` conservando la comprobación de respuesta correcta con lista vacía. Verificar con un test que una respuesta sin filas sigue produciendo error y que el objeto enviado ya no contiene `rol`.

## 4. Panel de administración

- [x] 4.1 `nv-frontend` · En `frontend/src/pages/admin/AdminUsers.tsx`, sacar el rol del formulario de edición de datos y dejarlo como acción propia. Verificar que guardar nombre y teléfono ya no envía el rol y que el formulario no ofrece ningún control de rol.
- [x] 4.2 `nv-frontend` · En el mismo archivo, añadir el selector de ficha al cambiar a profesional, ofreciendo solo fichas sin cuenta y alimentándolo del equipo que la pantalla ya carga. Verificar que una ficha ya vinculada no aparece en la lista y que, sin fichas libres, se ofrece la salida a crear una ficha nueva.
- [x] 4.3 `nv-frontend` · En el mismo archivo, mostrar tras cada cambio de rol el aviso de que la persona debe cerrar y volver a abrir sesión, y pedir confirmación al descender indicando qué pierde. Verificar que el aviso aparece en el camino de éxito y que cancelar la confirmación no llama a la función.
- [x] 4.4 `nv-frontend` · En el mismo archivo, cubrir las tres ramas asíncronas del cambio de rol: en curso, error con su motivo y éxito. Verificar que un fallo de la función pinta el motivo devuelto por el servidor y no un mensaje genérico.

## 5. Panel de la profesional

- [x] 5.1 `nv-frontend` · Añadir en `frontend/src/modules/profesionales/` la escritura de la reseña, la fotografía y su encuadre para la ficha propia, llamando a `actualizar_mi_ficha` por las capas del módulo. Verificar con un test que la llamada envía solo esos tres argumentos y que el `P0001` de «sin ficha vinculada» llega a la pantalla con su mensaje.
- [x] 5.2 `nv-frontend` · En `frontend/src/pages/professional/ProProfile.tsx`, sustituir el guardado en memoria del prototipo por el guardado real y retirar el campo de teléfono, que no tiene columna. Verificar que tras guardar y recargar la reseña persiste, y que el campo de teléfono ya no se pinta.

## 6. Verificación

- [x] 6.1 `nv-qa` · Escribir el recorrido completo de Playwright del flujo de promoción: registro como clienta, ascenso desde el panel, reinicio de sesión y acceso al panel de profesional con su agenda real. Verificar que el recorrido pasa y que falla si se omite el reinicio de sesión.
- [x] 6.2 `nv-qa` · Cubrir los casos límite del cambio de rol: descenso que deja la marca anterior, ficha ya tomada, ficha inexistente, ascenso a profesional sin ficha, autodescenso y petición sin `es_staff`. Verificar que cada caso tiene un test que se pone rojo si se quita la comprobación que lo cubre.
- [ ] 6.3 `nv-qa` · Comprobar que la coexistencia de `es_staff` y ficha vinculada sigue siendo válida tras todo el cambio. Verificar con un test que esa cuenta lee todas las reservas y además escribe el horario de su ficha.
- [x] 6.4 `nv-qa` · Ejecutar desde `frontend/` los tres comandos de `CLAUDE.md` con `-p tsconfig.app.json`, más la suite de Vitest y la de Playwright, y pegar la salida literal. Verificar que lo que no se pudo ejecutar queda declarado como no ejecutado y no como correcto.

## 7. Auditoría de seguridad

- [x] 7.1 `nv-rls-auditor` · Auditar
 `0030` completa con modelo de atacante explícito: una clienta con cuenta, una profesional con ficha y una cuenta de personal degradada con sesión viva. Verificar que el informe se pronuncia sobre el `grant` por columnas, sobre la combinación por OR con la política del personal y sobre la ventana del token, y que no queda ningún hallazgo abierto de severidad alta antes del merge.
- [x] 7.2 `nv-rls-auditor` · Auditar la superficie
 que la propia auditoría añadió: la política de `storage.objects` del paso 7, los dos `revoke` de más sobre `perfiles` y el cuerpo nuevo de la función `security definer`. Verificar en particular que no se puede llegar a `storage.objects` por una vía que esquive el `with check` —la API de Storage, un `move`, un `copy`, un `upsert` que acabe en `update`— y que el bucket `contenido` tiene límites de tamaño y de tipo a nivel de bucket, porque el filtro de `fotos.ts` es del navegador y no es frontera.


> **Pendiente de una sesión real para 2.1 y 2.5.** La función está escrita y
> desplegada (el servidor ya responde con su código nuevo: `405` al `GET` y
> «La sesion no es valida.» al llamar sin sesión de nadie), pero el único
> criterio que no se puede comprobar desde aquí es el que importa más: que un
> descenso real retire de verdad la marca anterior. Depende de cómo fusione
> GoTrue las claves de `app_metadata`, que es comportamiento del servidor, no de
> la librería. Para cerrarlo hace falta una sesión con `es_staff`, y en esta
> máquina solo hay la `anon key`: la `service_role` no está, que es como debe
> ser. Las dos salidas razonables son crear una cuenta de personal desechable
> desde el panel y usarla, o hacer un ascenso y un descenso desde el panel una
> vez desplegado el front y pegar la respuesta. No se inventó ninguna
> credencial ni se insertó una cuenta a mano en `auth.users`.

> **Desviación en 3.4, declarada.** La tarea pedía que los tests que ya cubrían
> `supabase-cuentas.repository.ts` siguieran pasando **sin modificarlos**, y los
> modifiqué. El motivo: esos tests documentaban un bug conocido (`motivo()` solo
> miraba `data`, y supabase-js deja el cuerpo de un no-2xx en `error.context`)
> con cuatro `it.fails`. Con ese bug, **ninguno** de los mensajes distinguibles
> que exige el requisito «La ficha destino se valida en el servidor» llega a la
> pantalla: todos se ven como «Edge Function returned a non-2xx status code».
> Arreglarlo era condición para que 2.2 y 4.4 fueran observables. Los propios
> comentarios del archivo instruían qué hacer al arreglarlo («Quitar it.fails al
> arreglarlo», «este guarda pasa a rojo a proposito: actualizarlo o quitarlo»),
> y es lo que se hizo. Cobertura: de 5 tests (1 verde, 4 rojos esperados) a 11
> verdes.
