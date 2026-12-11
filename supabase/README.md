# Base de datos

Todo lo necesario para levantar la base de NuraVision desde cero. Si clonas el
repo y sigues esta guía, vas a terminar con la misma estructura que espera el
frontend y con datos de ejemplo para recorrer el flujo de reserva completo.

## Qué hay aquí

| Archivo | Qué hace |
| --- | --- |
| `migrations/0001_esquema_inicial.sql` | Crea las 4 tablas del catálogo, con claves e índices. |
| `migrations/0002_rls.sql` | Activa Row Level Security y abre la lectura pública de esas 4. |
| `migrations/0003_reservas.sql` | Crea `reservas` y permite reservar sin cuenta. **Empieza con un `DROP TABLE`.** |
| `migrations/0004_auth_reservas_policy.sql` | Deja que cada persona lea sus propias reservas, con Supabase Auth. |
| `migrations/0013_tienda.sql` | Tienda: `productos`, `pedidos`, `pedido_items`, newsletter y las funciones `crear_pedido` y `suscribir_newsletter`. Aditiva y reaplicable. |
| `migrations/0014_contenido_sitio.sql` | Contenido editable desde Panel → Contenido: tabla `contenido_sitio` (una fila) y bucket de Storage `contenido` para las fotos. Aditiva y reaplicable. |
| `seed.sql` | Carga el catálogo y el equipo reales. Opcional, pero recomendado. |

El contrato de nombres y tipos de columna vive en
[`frontend/src/shared/types/supabase.ts`](../frontend/src/shared/types/supabase.ts).
Si cambias una columna aquí, tienes que cambiarla allí: de ese archivo sale el
tipado del cliente de Supabase.

## Paso 1 · Crear el proyecto

1. Entra a [supabase.com/dashboard](https://supabase.com/dashboard) y crea un
   proyecto nuevo.
2. Elige una contraseña para la base de datos y guárdala donde corresponda. No
   va en el repo.
3. Espera a que el proyecto termine de aprovisionarse (uno o dos minutos).

## Paso 2 · Aplicar el esquema

Dos caminos. Si es tu primera vez, usa el dashboard.

### Opción A · Dashboard (sin instalar nada)

En el menú lateral, **SQL Editor** → **New query**. Luego, **en este orden**:

1. Pega el contenido completo de `migrations/0001_esquema_inicial.sql` y dale
   **Run**.
2. Nueva query: pega `migrations/0002_rls.sql` y **Run**.
3. Nueva query: pega `migrations/0003_reservas.sql` y **Run**.
4. Nueva query: pega `migrations/0004_auth_reservas_policy.sql` y **Run**.
5. Sigue igual con el resto de `migrations/`, en orden numérico, hasta
   `0014_contenido_sitio.sql`. `0013` deja cargados los 10 productos de la
   tienda y al final devuelve cuántos quedaron vinculados a un servicio.
6. Nueva query: pega `seed.sql` y **Run**. Al final te devuelve un recuento de
   filas por tabla.

El orden importa: 0002 referencia las tablas que crea 0001, 0003 apunta con
claves foráneas a esas mismas tablas, 0004 modifica las políticas que crea
0003, y el seed necesita el catálogo ya creado.

> **0013 en el proyecto actual.** Allí `productos` ya existía, creada a mano
> y con otra forma. La migración no la borra: le agrega las columnas que
> faltan. Antes de aplicarla conviene revisar que nada más la use:
>
> ```sql
> select column_name, data_type, is_nullable, column_default
>   from information_schema.columns
>  where table_schema = 'public' and table_name = 'productos';
> select count(*) from public.productos;
> ```
>
> Si aparece una columna `NOT NULL` sin valor por defecto que no esté en
> 0013, el `insert` del catálogo fallará. Los archivos no traen `begin` /
> `commit` propio: envuélvelos en `begin; … commit;` para que un error no
> deje la migración a medias.

> **0014 y el contenido del sitio.** Sin esta migración el sitio se ve igual
> que antes (usa los textos y fotos originales del código) y Panel → Contenido
> avisa que no se puede guardar. Al aplicarla, la fila queda con `datos = '{}'`,
> que el frontend completa con esos mismos originales: nada cambia hasta que
> alguien publique desde el panel. Para comprobarla:
>
> ```sql
> select id, datos, actualizado_en from public.contenido_sitio;   -- 1 fila
> select id, public, file_size_limit from storage.buckets where id = 'contenido';
> select policyname, cmd from pg_policies
>  where tablename in ('contenido_sitio', 'objects') and policyname ilike '%contenido%';
> ```
>
> **Antes de aplicarla**, revisa las políticas que ya tenga Storage. Se suman
> por OR con las de 0014: una creada desde el dashboard que no filtre por
> `bucket_id` (por ejemplo, con `with check (true)`) dejaría a cualquier cuenta
> subir fotos al bucket `contenido`.
>
> ```sql
> select policyname, cmd, roles, qual, with_check
>   from pg_policies
>  where schemaname = 'storage' and tablename = 'objects'
>  order by cmd;
> ```

> **Ojo con 0003 en una base que ya está en uso.** Empieza con
> `drop table if exists public.reservas cascade`, así que borra las reservas
> que hubiera. Es lo que permite reaplicarla, pero respáldalas antes si te
> importan.

## Paso 2c · Pagos con Webpay (0015–0019 y Edge Functions)

No hay `config.toml` en el repo, así que el despliegue de las funciones se
hace a mano. **El orden importa:**

1. Migraciones `0015` → `0019`, en orden. `0018` crea `pagos` y `0019`
   reemplaza el trigger de abono de `0015` por `reservas_fijar_precio` (fija la
   variante y topa el abono). Las funciones leen `reservas.abono` y escriben
   `pagos.monto_total`: desplegadas antes que las migraciones, fallan.
   Peor aún: sin `0019` el precio de la variante lo sigue escribiendo el
   navegador, y la función cobraría lo que este diga.

   **En el proyecto actual (producción)** ya están aplicados a mano el
   `0015_pagos_webpay.sql` y el `0016_reserva_abono.sql` del PR #28: existen
   `pagos` (con pagos de prueba) y `servicios.cobrar_abono` / `monto_abono`.
   No hay que hacer nada distinto: en el SQL Editor, una query nueva por
   archivo, pega y **Run** `0015_abono_servicios.sql`,
   `0016_cumpleanos_perfiles.sql`, `0017_perfiles_sin_autoedicion.sql`,
   `0018_pagos_webpay.sql` y `0019_reservas_precio_variante.sql`, en ese
   orden. `0018` detecta la tabla existente y la ajusta sin borrar filas (FKs a
   `on delete restrict`, índices, política), copia el `monto_abono` de los
   servicios con `cobrar_abono` a `servicios.abono` y borra esas dos columnas.
   Al terminar, la comprobación de `0018` debe mostrar los pagos previos y
   `fk_restrict = 2`, y Brushing y los tres alisados con `abono = 5000`.

   Las funciones y el front del PR #28, si siguen desplegados, leen
   `cobrar_abono` y dejan de funcionar al aplicar `0018`: despliega las de
   este repo (punto 4) y el front justo después.
2. Reservas previas a `0019`. El trigger solo actúa al insertar, así que una
   reserva creada antes puede traer un `variante.precio` manipulado, y si el
   servicio no tiene abono la función lo cobraría. Ejecuta la consulta de
   comprobación del final de `0019` y cancela a mano las filas que liste:

   ```sql
   update public.reservas set estado = 'cancelada' where id = any(array[/* ids listados */]);
   ```

   No despliegues las funciones hasta que esa consulta devuelva cero filas.
3. Secretos (`supabase secrets set NOMBRE=valor`):
   - `SITIO_URL` — URL pública del sitio, sin `/` final. Obligatorio.
   - `WEBPAY_ENTORNO` — `produccion` para cobrar de verdad; cualquier otro
     valor es integración.
   - `WEBPAY_CODIGO_COMERCIO` y `WEBPAY_API_KEY` — obligatorios en
     producción; en integración se usan las credenciales públicas de prueba.
   - El correo de confirmación usa además los de `enviar-confirmacion-reserva`
     (`RESEND_API_KEY`, `CORREO_REMITENTE`, `ESTUDIO_DIRECCION`).
4. Funciones:

   ```bash
   supabase functions deploy webpay-crear-transaccion
   supabase functions deploy webpay-confirmar-transaccion
   supabase functions deploy webpay-retorno --no-verify-jwt
   ```

   `webpay-retorno` **tiene** que ir con `--no-verify-jwt`: a esa URL llega el
   navegador desde el banco, sin cabecera `Authorization`, y con la
   verificación puesta la clienta vería un 401 en vez de su comprobante.

## Paso 2b · Activar Supabase Auth

`0004` solo sirve de algo si hay sesiones. En **Authentication → Providers**,
deja habilitado **Email**. Para probar en local conviene desactivar
*Confirm email* (en **Authentication → Sign In / Providers → Email**): con la
confirmación activa, al registrarte la cuenta se crea pero no se abre sesión,
y la aplicación te lo dice en vez de dejarte entrar.

### Opción B · CLI de Supabase

```bash
npm install -g supabase
supabase login
supabase link --project-ref <tu-project-ref>   # está en la URL del dashboard
supabase db push                               # aplica migrations/ en orden
```

Para cargar los datos de ejemplo:

```bash
supabase db reset   # recrea la base desde migrations/ y aplica seed.sql
```

> `db reset` **borra** la base remota y la reconstruye. En un proyecto de
> desarrollo es justo lo que quieres; en cualquier otro, no lo ejecutes.

## Paso 3 · Conectar el frontend

Necesitas dos valores del dashboard. Ve a **Project Settings** (el engranaje) →
**API**:

- **Project URL** → va en `VITE_SUPABASE_URL`.
  Se ve así: `https://abcdefghijklm.supabase.co`
- **API Keys** → copia la clave **pública**. Según la antigüedad del proyecto
  aparece como `anon` `public` (un JWT largo que empieza con `eyJ…`) o como
  **Publishable key** (empieza con `sb_publishable_…`). Cualquiera de las dos
  sirve; va en `VITE_SUPABASE_ANON_KEY`.

Después, desde `frontend/`:

```bash
cp .env.example .env.local
# edita .env.local y pega tus dos valores
npm install
npm run dev
```

### Dos errores que cuestan tiempo

**La URL va sin sufijo de ruta.** Tiene que ser
`https://<proyecto>.supabase.co`, **no** `https://<proyecto>.supabase.co/rest/v1/`.
La librería agrega `/rest/v1/` por su cuenta; si lo incluyes, todas las
consultas fallan con `Invalid path specified in request URL`.

**No te saltes `0002_rls.sql`.** Con RLS activado y sin políticas, las
consultas no dan error: devuelven cero filas. La app carga, se ve vacía y no
hay nada en la consola que lo explique. Si la app no muestra datos, esto es lo
primero que hay que revisar.

## Seguridad

La anon key es **pública por diseño**: viaja dentro del bundle de JavaScript y
cualquiera puede extraerla del navegador. Eso no es una filtración, es cómo
funciona. Quien protege los datos son las políticas de RLS, no la clave.

Por eso `0002_rls.sql` abre **solo SELECT**, y solo sobre las cuatro tablas del
catálogo: son datos públicos (servicios, equipo, horarios) y no hay nada que
proteger ahí.

`reservas` sí tiene datos de personas, y se trata distinto:

- **INSERT abierto** (`0003`), porque reservar no exige cuenta. Se acota lo que
  se puede: el estado se fuerza a `pendiente` —nadie se auto-confirma una
  hora—, el nombre y el correo son obligatorios, y desde `0004` la reserva solo
  puede quedar sin dueño o a nombre de quien la crea.
- **SELECT solo de lo propio** (`0004`): `cliente_id = auth.uid()`. Sin sesión
  no se lee nada. Es lo que impide que cualquiera con la anon key se lleve el
  teléfono y el correo de toda la clientela.
- **Ni UPDATE ni DELETE para nadie.** Cancelar y reprogramar todavía no están
  implementados contra la base.

`pedidos` (0013) va un paso más allá: **nadie tiene INSERT**, ni siquiera con
sesión. Un pedido solo nace en la función `crear_pedido`, que recibe productos y
cantidades y calcula en la base el subtotal, el descuento del combo y el total.
Si el navegador pudiera insertar la fila, también podría fijar el precio.
Además:

- **No hay despacho a domicilio** (decisión del 2026-12-07, cambio OpenSpec
  `quitar-despacho-tienda`). Desde `0029_tienda_sin_despacho.sql` la función
  rechaza `p_entrega = 'despacho'` con `P0001` («Los productos se retiran en el
  estudio.») y todo pedido nuevo queda con `costo_envio = 0`. Solo se compra
  con retiro en el estudio o entrega en una cita.
- Las columnas `direccion`, `comuna` y `costo_envio` y los valores de enum
  `despacho` y `despachado` **siguen existiendo a propósito**: los pedidos
  anteriores a 0029 los usan, el reporte de ventas de 0027 cuenta los
  `despachado`, y el personal tiene que poder seguir cambiando el estado de
  esos pedidos. Tampoco se agregó un `check (entrega <> 'despacho') not valid`:
  Postgres lo evaluaría en cada `UPDATE` de estado de un pedido antiguo y lo
  haría fallar. La puerta se cierra en la función, que es la única vía de
  creación.
- La función valida que la «entrega en tu cita» use una reserva propia y
  vigente. «Pagar en el estudio» se acepta con retiro y con cita.
- Si `productos.stock` tiene valor, lo descuenta con bloqueo de fila y rechaza
  la compra si no alcanza.
- Cada cuenta lee sus pedidos; el personal (`es_staff`) lee todos y solo puede
  cambiar `estado`. Para eso 0013 revoca primero el `ALL` que Supabase concede
  por defecto en cada tabla nueva: un `GRANT UPDATE (estado)` encima de ese
  `ALL` no limitaría nada.
- Cancelar un pedido devuelve su stock; un pedido cancelado no se reabre.
- Frenos contra el spam: como mucho 3 pedidos sin pagar por correo y hora, y
  topes de longitud en los textos. Se esquivan rotando correos: el límite real
  (por IP o captcha) queda pendiente.
- Como `productos` existía con políticas creadas a mano, 0013 las elimina todas
  y deja solo las suyas. Las filas anteriores con otra categoría o precio no
  entero no se pueden comprar.
- Las reglas de dinero tienen un espejo en
  `frontend/src/modules/pedidos/domain/pedido.reglas.ts`. Si cambias una,
  cambia la otra.

Una reserva hecha sin cuenta queda con `cliente_id` NULL, así que **ninguna
política la devuelve**: ni a su autora. Su único vínculo con ella es el código
que se le muestra al confirmar.

La **`service_role` key** salta todas las políticas de RLS. Nunca va en el
repo, ni en `.env.local`, ni en ninguna variable `VITE_*` (todo lo que empieza
con `VITE_` termina dentro del bundle). Es solo para backend.

`.env.local` está cubierto por `*.local` en `frontend/.gitignore`. El archivo
versionado es `.env.example`, y va con los valores vacíos.

## Datasets de visión (0025)

Las fotos de manos etiquetadas (`etiquetas.rar` y sucesores) son **datos
biométricos**. No van en el repo (`*.rar` está en `.gitignore`) y viven en el
bucket **privado** `datasets`: sin URL pública, nunca.

**Acceso solo con la `service_role`** (el script de abajo). El bucket no tiene
políticas: ni anon ni ninguna sesión —tampoco el personal— lo lee ni escribe.
Una política para `es_staff` permitiría firmar URLs de hasta 10 años, y el
panel no lo usa. Si algún día el panel necesita leerlo, que sea con una Edge
Function que compruebe `es_staff` y devuelva una URL firmada corta (minutos),
no abriendo políticas.

1. **Antes y después de aplicar**, comprueba que en `storage.objects` no hay
   más políticas que las tres de `contenido` (0014). Se suman por OR: una
   política de más, de cualquier bucket, puede abrir el dataset a cualquier
   cuenta. **Debe dar 0 filas**; si da alguna, corrígela o bórrala primero.

   ```sql
   select policyname, cmd, roles, permissive, qual, with_check
     from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname not in ('El personal sube fotos de contenido',
                             'El personal reemplaza fotos de contenido',
                             'El personal borra fotos de contenido')
    order by cmd;
   ```

   Cualquier fila se revisa a mano: **no basta con que mencione `bucket_id`**.
   Una política puede filtrarlo solo en `qual` o solo en `with_check`, o
   anularlo con `bucket_id <> 'x'` u `... or true`, y seguir abriendo el
   bucket. Por eso la consulta lista todo lo que no sea conocido en vez de
   buscar el texto `bucket_id`.

2. SQL Editor: pega `migrations/0025_bucket_datasets_privado.sql` y **Run**.
   Comprueba `public = false` y que no quede ninguna política del bucket
   (0 filas):

   ```sql
   select id, public, file_size_limit from storage.buckets where id = 'datasets';
   select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (qual like '%datasets%' or with_check like '%datasets%');
   ```

3. Sube o descarga desde la raíz del repo. La clave es la `service_role`
   (Settings → API): solo en tu terminal, nunca en un archivo versionado.

   ```bash
   export SUPABASE_URL="https://<proyecto>.supabase.co"
   read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
   scripts/subir-dataset.sh                       # etiquetas.rar -> datasets/etiquetas/etiquetas.rar
   scripts/subir-dataset.sh --upsert              # reemplaza si ya existe
   scripts/subir-dataset.sh otro.rar v2/otro.rar  # archivo y destino propios
   scripts/subir-dataset.sh --descargar           # baja etiquetas/etiquetas.rar a ./etiquetas.rar
   ```

## Fotos de referencia de diseños (0026)

Bucket **privado** `referencias-diseno`: copias JPEG comprimidas de los diseños
que acompañan a `GET /recomendaciones/diseno`. Límite de 1 MiB por objeto y
solo `image/jpeg`. **Sin políticas**, igual que `datasets`: solo la
`service_role` (script de subida y API) lee y escribe; el front recibe URLs ya
firmadas por la API.

1. **Antes y después de aplicar**, la misma consulta de políticas de la
   sección anterior (0025, paso 1): debe dar 0 filas.
2. SQL Editor: pega `migrations/0026_bucket_referencias_diseno.sql` y **Run**.
   Comprueba el estado del bucket:

   ```sql
   select id, public, file_size_limit, allowed_mime_types
     from storage.buckets where id = 'referencias-diseno';
   -- Esperado: public = false | 1048576 | {image/jpeg}
   ```

## El esquema

```
servicios                       profesionales
  id            bigint  PK        id            bigint  PK
  nombre        text              nombre        text
  categoria     text NULL         especialidad  text
  descripcion   text NULL         avatar_url    text NULL
  duracion_min… integer           activo        boolean
  precio_base   numeric           created_at    timestamptz
  activo        boolean
       ▲                                ▲
       │                                │
       └────────┐              ┌────────┴──────────┐
                │              │                   │
        profesional_servicios              disponibilidad
          profesional_id  FK ──┘             id             bigint PK
          servicio_id     FK ───┐            profesional_id FK
          PK (profesional_id,   │            dia_semana     integer
              servicio_id)      │            hora_inicio    time
                                │            hora_fin       time
                                ▼
                            servicios
```

### Detalles que conviene saber

**`dia_semana` es 0 = domingo … 6 = sábado**, el mismo índice que
`Date.getDay()` en JavaScript. El frontend lo asume en `DIA_SEMANA_BASE`
([`disponibilidad.mapper.ts`](../frontend/src/modules/profesionales/infrastructure/disponibilidad.mapper.ts)).
Si cambias la convención en la base, cámbiala también ahí o todos los horarios
quedarán corridos un día.

**Un día puede tener varios bloques de disponibilidad.** El hueco entre dos
bloques consecutivos se interpreta como colación: `10:00-13:00` más
`14:00-19:00` se muestra como jornada de 10 a 19 con pausa de 13 a 14.

**`categoria` es texto libre.** El frontend la normaliza (minúsculas, sin
tildes) y acepta tanto los ids del dominio (`unas`, `cabello`, `piel`,
`diagnostico`) como variantes de presentación (`Uñas`, `Estilismo`,
`Estética`). Si viene `NULL` o no se reconoce, cae en una categoría por defecto
y deja un aviso en la consola.

**`profesional_servicios.profesional_id` es `bigint`.** En el proyecto original
era `uuid` mientras `profesionales.id` era `bigint`: los tipos no cruzaban y
preguntar quién realiza un servicio respondía
`invalid input syntax for type uuid`. Aquí queda alineada con la tabla padre y
con clave foránea declarada.

**El filtro de `activo` no está en las políticas de RLS**, está en las
consultas. Es deliberado: el panel de administración necesita ver los
inactivos, y «mis reservas» tiene que poder mostrar el nombre de un servicio
dado de baja.

## Verificar que quedó bien

En el **SQL Editor**:

```sql
-- Deben aparecer las 4 tablas, todas con rowsecurity = true
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;

-- Deben aparecer 4 políticas, todas de tipo SELECT
select tablename, policyname, cmd
from pg_policies
where schemaname = 'public'
order by tablename;
```

Y desde el navegador, con la app corriendo: si `/servicios` muestra el catálogo,
la cadena completa —credenciales, RLS y datos— está funcionando.
