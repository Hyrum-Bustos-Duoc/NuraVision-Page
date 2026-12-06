-- ============================================================================
-- NuraVision · 0027 · Historia de ventas sintetica y ventas_mensuales()
-- ============================================================================
-- Contrato en openspec/changes/reportes-ventas-prediccion/design.md (secciones
-- 1.1 y 3; decisiones del usuario del 2026-12-05). Tareas 1.1 y 1.2.
--
-- Contenido:
--   · public.ventas_sinteticas   ventas FICTICIAS por dia e item, 2023-12-01 a
--                                2026-11-30, para que el pronostico tenga 36
--                                meses que analizar mientras no hay historia
--                                real (proposal.md, «Why»).
--   · semilla determinista       las genera a partir del catalogo ACTIVO al
--                                aplicar (nombres y precios de servicios y
--                                productos; no se inventa ningun item).
--   · public.ventas_mensuales()  ventas reales + sinteticas por mes e item,
--                                solo para el personal.
--
-- Aditiva: NO modifica ninguna tabla, politica ni privilegio existente.
--
-- POR QUE UNA TABLA PROPIA Y NO UNA COLUMNA `sintetico` EN reservas/pedidos
-- (Q1, decidido por el usuario el 2026-12-05): con la columna, decenas de miles
-- de reservas y pedidos falsos tendrian que filtrarse en CADA lector existente
-- (indicadores_panel, panel de reservas, pedidos, clientes, agenda, «mis
-- reservas»); un filtro olvidado muestra 3 años de reservas falsas como reales.
-- Ademas los INSERT pasarian por los triggers de 0019 y descontarian stock.
-- Aqui ningun lector existente cambia y retirar la historia es vaciar una tabla.
--
-- QUE ES UNA VENTA REAL (Q2, decidido el 2026-12-05): una reserva NO cancelada,
-- con la misma regla y la misma expresion de precio acordado que 0022. Ninguna
-- pantalla marca `completada`: filtrar por ese estado daria ~0 servicios.
--
-- Sin `create or replace` ni `if not exists`: si algo ya existe, alguien lo
-- creo a mano y conviene que falle en vez de pisarlo.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Tabla
-- ----------------------------------------------------------------------------
-- Un solo item por fila: servicio O producto (check de abajo). Una tabla y no
-- dos (una por tipo) para que el retiro sea UNA sentencia (spec, «Retiro»).
--
-- `monto` se GUARDA y no se deriva del precio actual: es el precio vigente al
-- generar (design.md 3). Si mañana cambia un precio, la historia no debe
-- cambiar con el, igual que reservas.hora_fin.
--
-- FK con `on delete cascade`: el panel puede borrar productos (0013). Con el
-- `no action` por defecto, una historia ficticia impediria borrar un producto
-- real. Borrar el item se lleva su historia ficticia; no hay nada real que
-- perder. Sin indice en las FK: el cascade recorre unas ~11.000 filas (con 14
-- servicios y 31 productos) en un borrado manual y poco frecuente; no compensa
-- el coste del indice en cada escritura.
--
-- `unique nulls not distinct (fecha, servicio_id, producto_id)`: una fila por
-- dia e item. Hace inequivocas las sumas y, si alguien reejecuta la semilla,
-- falla en vez de duplicar la historia en silencio. Su indice (prefijo `fecha`)
-- es tambien el que usa el filtro `fecha between p_desde and p_hasta` de
-- ventas_mensuales. `nulls not distinct` (Postgres 15+) porque una de las dos
-- FK es siempre NULL y con nulls distintos el unique no impediria nada.
create table public.ventas_sinteticas (
  id           bigint generated always as identity primary key,
  fecha        date    not null,
  servicio_id  bigint  references public.servicios (id) on delete cascade,
  producto_id  bigint  references public.productos (id) on delete cascade,
  unidades     integer not null,
  monto        integer not null,

  constraint ventas_sinteticas_un_item
    check (num_nonnulls(servicio_id, producto_id) = 1),
  -- La historia ficticia no puede pisar meses reales: termina en el ultimo mes
  -- cerrado al 2026-12-05 (design.md 3).
  constraint ventas_sinteticas_rango
    check (fecha between date '2023-12-01' and date '2026-11-30'),
  constraint ventas_sinteticas_unidades_positivas check (unidades > 0),
  constraint ventas_sinteticas_monto_no_negativo  check (monto >= 0),
  constraint ventas_sinteticas_dia_item_unico
    unique nulls not distinct (fecha, servicio_id, producto_id)
);

comment on table public.ventas_sinteticas is
  'Ventas FICTICIAS (datos de demostracion) por dia e item, 2023-12-01 a '
  '2026-11-30, para el pronostico de Reportes (cambio reportes-ventas-prediccion). '
  'No son reservas ni pedidos: ningun lector operativo las ve. Solo las lee '
  'ventas_mensuales(). Retiro: delete from public.ventas_sinteticas; (ver 0027).';
comment on column public.ventas_sinteticas.monto is
  'unidades x precio vigente al generar, en CLP. Congelado: no sigue los '
  'cambios de precio posteriores.';
comment on column public.ventas_sinteticas.servicio_id is
  'Exactamente una de servicio_id / producto_id no es NULL.';

-- ----------------------------------------------------------------------------
-- RLS y privilegios
-- ----------------------------------------------------------------------------
-- Solo el personal LEE; nadie escribe desde el navegador. La escribe esta
-- migracion (postgres, salta la RLS) y la vacia el retiro, que tambien se
-- ejecuta con postgres/service_role.
--
-- El SELECT hace falta aunque el front no lea la tabla: ventas_mensuales es
-- `security invoker` y corre con la sesion del personal.
alter table public.ventas_sinteticas enable row level security;

create policy "El personal lee las ventas sinteticas"
  on public.ventas_sinteticas for select
  to authenticated
  using (public.es_staff());

-- Supabase concede ALL a anon y authenticated en cada tabla nueva de public.
revoke all on public.ventas_sinteticas from public, anon, authenticated;
grant select on public.ventas_sinteticas to authenticated;

-- ----------------------------------------------------------------------------
-- Semilla determinista
-- ----------------------------------------------------------------------------
-- Items: servicios y productos con activo = true AL APLICAR. Precio:
-- `precio_base` del servicio, `precio` del producto (design.md 3: sin
-- inflacion simulada).
--
-- Unidades esperadas de un item en un dia (lambda):
--
--   objetivo(tipo) * cuota(item) * F(dia) / sum(F de noviembre 2026) * ruido(tipo, mes)
--
--   · objetivo: 250 atenciones y 120 unidades de producto en 2026-11 (Q3,
--     supuesto aceptado el 2026-12-05). Calibrar contra la suma de F de
--     noviembre 2026 hace que ese mes de exactamente el objetivo antes del
--     ruido, tenga el catalogo los items que tenga.
--   · F(dia) = tendencia * estacionalidad * dia_de_semana:
--       tendencia  1,17 ^ (meses desde 2023-12 / 12): +17 % anual, dentro del
--                  1,10-1,25 exigido con margen para el ruido.
--       estacional por mes calendario (ene..dic). Diciembre 1,90 y mayo 1,40
--                  (Dia de la Madre) con margen: diciembre cae al inicio del
--                  año dic-nov, donde la tendencia es ~7 % menor, y aun asi
--                  supera a mayo en > 20 %. Febrero 0,72 y julio 0,78 quedan
--                  ~30 % bajo el promedio (1,05).
--       semana     lun..dom. Promedio sab-dom 1,40 frente a 0,90 lun-vie
--                  (1,56x; se exige >= 1,3x).
--   · cuota: peso del item dentro de su tipo, 0,5 a 1,5 segun un hash de su
--     NOMBRE (no del id: los ids cambian entre bases; los nombres del
--     catalogo, no). Suma 1 por tipo.
--   · ruido: factor por (tipo, mes) entre 0,92 y 1,08 (σ ≈ 0,046, dentro del
--     0,03-0,15 exigido). ACOTADO a proposito: con ruido sin cota (Poisson por
--     dia) la propiedad «diciembre es el mejor mes» fallaba en algun año segun
--     los ids. Con la cota, ningun valor del ruido rompe las propiedades. No
--     depende del catalogo, asi que es identico en toda base.
--
-- De lambda a unidades enteras: muestreo sistematico sobre el acumulado de
-- cada item, unidades(dia) = floor(acum(dia) + fase) - floor(acum(dia-1) + fase),
-- con `fase` fija por item. Cada mes recibe sus unidades esperadas +-1 por item
-- y el ruido mensual es el de arriba, no el del redondeo. Todo en `numeric`
-- para que `acum(dia-1)` sea exacto y el resultado no dependa de la plataforma.
--
-- Pseudoaleatorio sin random(): hash01(t) = primeros 32 bits de md5(t) / 2^32,
-- en [0, 1). md5 es estable entre versiones y plataformas (hashtext no lo
-- garantiza). Se repite tres veces inline en lugar de crear una funcion: una
-- funcion para una semilla de un solo uso es superficie que queda para siempre.
--
-- Determinismo: dos bases con el mismo catalogo activo (nombres y precios)
-- producen exactamente las mismas filas. Con otro catalogo cambian las cuotas,
-- no la forma de la serie.
--
-- No toca stock, no crea pagos ni pedidos, no dispara triggers ni correos:
-- solo inserta en esta tabla.
with dias as (
  select
    d::date                                                     as fecha,
    -- meses desde 2023-12 (0..35)
    ((extract(year from d) - 2023) * 12 + extract(month from d) - 12)::integer
                                                                as m,
    extract(month from d)::integer                              as mes,
    extract(isodow from d)::integer                             as dow
  from generate_series(timestamp '2023-12-01', timestamp '2026-11-30',
                       interval '1 day') as d
),
factores as (
  select
    fecha, m,
    power(1.17::numeric, m / 12.0)
      * (array[0.95, 0.72, 0.95, 0.95, 1.40, 0.95,
               0.78, 0.92, 1.05, 0.98, 1.05, 1.90]::numeric[])[mes]
      * (array[0.70, 0.85, 0.90, 0.95, 1.10, 1.70, 1.10]::numeric[])[dow]
                                                                as f
  from dias
),
calibracion as (
  select sum(f) as f_nov from factores where fecha >= date '2026-11-01'
),
items as (
  select 'servicio'::text as tipo, s.id as servicio_id, null::bigint as producto_id,
         s.nombre, s.precio_base::numeric as precio
    from public.servicios s
   where s.activo
  union all
  select 'producto', null, p.id, p.nombre, p.precio::numeric
    from public.productos p
   where p.activo
),
pesos as (
  select
    i.*,
    0.5 + ('x' || left(md5('peso|' || i.tipo || '|' || i.nombre), 8))::bit(32)::bigint
          / 4294967296.0                                        as peso,
    ('x' || left(md5('fase|' || i.tipo || '|' || i.nombre), 8))::bit(32)::bigint
          / 4294967296.0                                        as fase
  from items i
),
lambdas as (
  select
    p.tipo, p.servicio_id, p.producto_id, p.precio, p.fase, x.fecha,
    case p.tipo when 'servicio' then 250 else 120 end
      * p.peso / sum(p.peso) over (partition by p.tipo, x.fecha)
      * x.f / c.f_nov
      * (0.92 + 0.16 * ('x' || left(md5('mes|' || p.tipo || '|' || x.m), 8))::bit(32)::bigint
                       / 4294967296.0)                          as lambda
  from pesos p
  cross join factores x
  cross join calibracion c
),
acumulado as (
  select
    l.*,
    sum(l.lambda) over (partition by l.tipo, l.servicio_id, l.producto_id
                        order by l.fecha)                       as acum
  from lambdas l
),
unidades as (
  select
    a.*,
    (floor(a.acum + a.fase) - floor(a.acum - a.lambda + a.fase))::integer as u
  from acumulado a
)
insert into public.ventas_sinteticas (fecha, servicio_id, producto_id, unidades, monto)
select fecha, servicio_id, producto_id, u, round(u * precio)::integer
  from unidades
 where u > 0;

-- ----------------------------------------------------------------------------
-- ventas_mensuales(p_desde, p_hasta)
-- ----------------------------------------------------------------------------
-- Mismo patron de seguridad que indicadores_panel (0022), y por las mismas
-- razones, documentadas alli:
--   · `security invoker`: el personal ya lee todo por RLS (reservas 0006,
--     pedidos/pedido_items 0013, ventas_sinteticas arriba); `security definer`
--     saltaria la RLS sin necesidad.
--   · es_staff() EXPLICITO y ANTES de leer: la RLS filtra, no rechaza. Sin
--     esta comprobacion una clienta recibiria las ventas de SUS pedidos (0013)
--     con aspecto de reporte valido (spec, «Clienta con pedidos propios»).
--   · `search_path = ''`: cubre funciones y operadores plantados en public
--     (auditoria de 0020, ver 0022). Toda relacion va calificada.
--   · plpgsql para poder lanzar los errores antes de leer nada.
--   · Devuelve UN jsonb y no un set de filas: PostgREST corta en 1.000 filas
--     SIN error (spec, «Mas de 1.000 filas»).
--
-- Errores (la API los distingue por codigo y hint):
--   · 42501 si la sesion no es del personal (anon sin execute ya falla antes).
--   · 22023, hint 'rango_invalido', si falta un extremo o p_desde > p_hasta.
--
-- Salida: arreglo con una fila por (mes, tipo, item, origen) CON ventas; los
-- meses vacios no aparecen (los rellena la API). Arreglo vacio si no hay nada.
--
-- Que cuenta como venta REAL (design.md 1.1):
--   · Servicio: reserva con estado <> 'cancelada' y `fecha` en el rango;
--     1 unidad; monto = precio acordado con EXACTAMENTE la expresion de 0022
--     (alli esta el por que del `case` y del rango 0..99999999.99). Si se
--     cambia aqui, se cambia en 0022 y viceversa: los dos numeros deben cuadrar.
--   · Producto: pedido_items de un pedido pagado, preparando, listo,
--     despachado o entregado (fuera pendiente_pago y cancelado), con el dia de
--     `creado_en` EN HORA DE CHILE en el rango; monto = greatest(0,
--     precio_unitario * cantidad - descuento) del item. El despacho y el
--     descuento del pedido no son venta de un producto.
--     Por que greatest(0, ...): 0013 solo exige descuento >= 0, no
--     descuento <= precio_unitario * cantidad, asi que un item puede valer
--     menos que cero. La API valida monto >= 0 y UN solo mes negativo tumbaba
--     todo el reporte con 503. Un item regalado vende 0, no resta ventas de
--     otros items. Se recorta POR ITEM, antes de sumar, por esa misma razon.
--     No se añade el check en pedido_items: es otra migracion, con limpieza
--     previa de filas, y no corresponde a un cambio aditivo de reportes.
--   · Producto borrado (pedido_items.producto_id es on delete set null, 0013):
--     item_id NULL y el nombre copiado en el item. Si existe, nombre ACTUAL.
--
-- Reservas: join inner con servicios, igual que 0022 (servicio_id NOT NULL con
-- FK; servicios es de lectura publica). Sinteticas: left join con ambos
-- catalogos porque una de las dos FK es NULL; el cascade garantiza que la otra
-- existe.
--
-- Mes: `timestamp` sin zona para no depender del TimeZone de la sesion (0022).
create function public.ventas_mensuales(p_desde date, p_hasta date)
  returns jsonb
  language plpgsql
  stable
  security invoker
  set search_path = ''
as $$
declare
  v_resultado jsonb;
begin
  if not public.es_staff() then
    raise exception 'Solo el personal del estudio puede ver los reportes de ventas.'
      using errcode = '42501';
  end if;

  if p_desde is null or p_hasta is null or p_desde > p_hasta then
    raise exception 'El rango de fechas no es válido.'
      using errcode = '22023', hint = 'rango_invalido';
  end if;

  with ventas as (
    select
      r.fecha                                    as dia,
      'servicio'::text                           as tipo,
      r.servicio_id                              as item_id,
      s.nombre,
      false                                      as sintetico,
      1                                          as unidades,
      case
        when jsonb_typeof(r.detalles_extra -> 'variante' -> 'precio') = 'number'
         and (r.detalles_extra -> 'variante' ->> 'precio')::numeric
             between 0 and 99999999.99
          then (r.detalles_extra -> 'variante' ->> 'precio')::numeric
        else s.precio_base
      end                                        as monto
    from public.reservas r
    join public.servicios s on s.id = r.servicio_id
    where r.estado <> 'cancelada'
      and r.fecha between p_desde and p_hasta

    union all

    select
      (pe.creado_en at time zone 'America/Santiago')::date,
      'producto',
      i.producto_id,
      coalesce(pr.nombre, i.nombre),
      false,
      i.cantidad,
      greatest(0, i.precio_unitario * i.cantidad - i.descuento)
    from public.pedido_items i
    join public.pedidos pe       on pe.id = i.pedido_id
    left join public.productos pr on pr.id = i.producto_id
    where pe.estado in ('pagado', 'preparando', 'listo', 'despachado', 'entregado')
      and (pe.creado_en at time zone 'America/Santiago')::date
          between p_desde and p_hasta

    union all

    select
      v.fecha,
      case when v.servicio_id is not null then 'servicio' else 'producto' end,
      coalesce(v.servicio_id, v.producto_id),
      coalesce(s.nombre, p.nombre),
      true,
      v.unidades,
      v.monto
    from public.ventas_sinteticas v
    left join public.servicios s on s.id = v.servicio_id
    left join public.productos p on p.id = v.producto_id
    where v.fecha between p_desde and p_hasta
  )
  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'mes',       to_char(x.mes, 'YYYY-MM'),
               'tipo',      x.tipo,
               'item_id',   x.item_id,
               'nombre',    x.nombre,
               'sintetico', x.sintetico,
               'unidades',  x.unidades,
               'monto',     x.monto
             )
             order by x.mes, x.tipo, x.sintetico, x.nombre, x.item_id),
           '[]'::jsonb)
    into v_resultado
    from (
      select
        date_trunc('month', ve.dia::timestamp) as mes,
        ve.tipo, ve.item_id, ve.nombre, ve.sintetico,
        sum(ve.unidades)::integer              as unidades,
        -- bigint: el contrato pide enteros y precio_base es numeric(10,2).
        round(sum(ve.monto))::bigint           as monto
      from ventas ve
      group by 1, ve.tipo, ve.item_id, ve.nombre, ve.sintetico
    ) x;

  return v_resultado;
end;
$$;

comment on function public.ventas_mensuales(date, date) is
  'Ventas por mes (hora de Chile), tipo, item y origen (sintetico true/false) '
  'entre p_desde y p_hasta. Contrato en openspec/changes/reportes-ventas-prediccion/'
  'design.md 1.1. Solo personal: 42501 si no es_staff(); 22023 hint rango_invalido '
  'si falta un extremo o p_desde > p_hasta. Servicio real = reserva NO cancelada '
  'con el precio acordado de 0022; producto real = item de pedido pagado o '
  'posterior, sin pendiente_pago ni cancelado.';

-- Mismo esquema de privilegios que 0022: Postgres concede EXECUTE a PUBLIC y
-- Supabase ademas a anon. `authenticated` incluye clientas y profesionales: los
-- rechaza el es_staff() de dentro.
revoke execute on function public.ventas_mensuales(date, date) from public, anon;
grant  execute on function public.ventas_mensuales(date, date) to authenticated;

-- ----------------------------------------------------------------------------
-- Comprobacion
-- ----------------------------------------------------------------------------
-- Esperado, una fila con todo en true. Si algo sale false, el catalogo activo
-- produjo una historia que no cumple design.md 3: revisar ANTES de seguir.
--   · volumen_*: noviembre 2026 dentro de +-30 % de 250 atenciones / 120 uds.
--   · diciembre_mejor / mayo_15 / feb_jul_bajos / crecimiento: por año dic-nov.
--   · fin_de_semana: monto diario medio sab-dom >= 1,3x el de lun-vie.
--   · seguridad: invoker, stable, search_path vacio, sin execute para anon.
--   · monto_item_no_negativo: la funcion instalada recorta el monto de cada
--     item de pedido con greatest(0, ...). Aqui no se puede llamar a la
--     funcion (postgres no es personal: 42501) ni crear pedidos de prueba en
--     una base real, asi que se comprueba el cuerpo instalado y la expresion
--     sobre el peor caso que 0013 admite (precio 1, cantidad 1, descuento
--     1.000). El caso funcional con pedido real esta probado en local.
with por_mes as (
  select date_trunc('month', fecha::timestamp)                    as mes,
         extract(month from fecha)::integer                       as mes_cal,
         -- año dic-nov: 0 = 2023-12..2024-11
         ((extract(year from fecha) - 2023) * 12
           + extract(month from fecha) - 12)::integer / 12         as anio,
         sum(monto)                                               as monto
    from public.ventas_sinteticas
   group by 1, 2, 3
),
por_anio as (
  select anio,
         avg(monto)                                               as promedio,
         sum(monto)                                               as total,
         max(monto) filter (where mes_cal = 12)                   as dic,
         max(monto) filter (where mes_cal <> 12)                  as resto_max,
         max(monto) filter (where mes_cal = 5)                    as may,
         max(monto) filter (where mes_cal in (2, 7))              as feb_jul_max
    from por_mes
   group by anio
),
por_dia as (
  select g::date as fecha, coalesce(sum(v.monto), 0) as monto
    from generate_series(timestamp '2023-12-01', timestamp '2026-11-30',
                         interval '1 day') g
    left join public.ventas_sinteticas v on v.fecha = g::date
   group by 1
)
select
  (select sum(unidades) from public.ventas_sinteticas
    where servicio_id is not null and fecha >= date '2026-11-01')
    between 175 and 325                                          as volumen_servicios,
  (select sum(unidades) from public.ventas_sinteticas
    where producto_id is not null and fecha >= date '2026-11-01')
    between 84 and 156                                           as volumen_productos,
  (select bool_and(dic > resto_max) from por_anio)                as diciembre_mejor,
  (select bool_and(may >= 1.15 * promedio) from por_anio)         as mayo_15,
  (select bool_and(feb_jul_max < promedio) from por_anio)         as feb_jul_bajos,
  (select bool_and(total between 1.10 * prev and 1.25 * prev)
     from (select total, lag(total) over (order by anio) as prev from por_anio) t
    where prev is not null)                                       as crecimiento,
  (select avg(monto) filter (where extract(isodow from fecha) in (6, 7))
          >= 1.3 * avg(monto) filter (where extract(isodow from fecha) between 1 and 5)
     from por_dia)                                                as fin_de_semana,
  (select not p.prosecdef and p.provolatile = 's'
          and p.proconfig = array['search_path=""']
          and not has_function_privilege('anon', p.oid, 'execute')
          and has_function_privilege('authenticated', p.oid, 'execute')
     from pg_proc p
    where p.oid = 'public.ventas_mensuales(date, date)'::regprocedure) as seguridad,
  (select position('greatest(0, i.precio_unitario * i.cantidad - i.descuento)'
                   in p.prosrc) > 0
          and (select greatest(0, c.precio_unitario * c.cantidad - c.descuento) = 0
                 from (values (1, 1, 1000)) c (precio_unitario, cantidad, descuento))
     from pg_proc p
    where p.oid = 'public.ventas_mensuales(date, date)'::regprocedure) as monto_item_no_negativo;

notify pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- RETIRO de los datos sinteticos (no se ejecuta; manual, con postgres o
-- service_role, cuando haya 24 meses reales — proposal.md, fuera de alcance)
-- ----------------------------------------------------------------------------
-- UNA sentencia. No toca reservas, pedidos, pedido_items, productos ni pagos:
-- la tabla no es referenciada por nadie. La funcion y la tabla se quedan, asi
-- que Reportes sigue funcionando solo con datos reales y el endpoint reporta
-- meses_sinteticos = 0.
--
--   delete from public.ventas_sinteticas;
--
-- Comprobacion: `select count(*) from public.ventas_sinteticas;` -> 0.

-- ----------------------------------------------------------------------------
-- Rollback (no se ejecuta; copiar a mano si hace falta revertir)
-- ----------------------------------------------------------------------------
-- Destructivo SOLO para los datos ficticios de este archivo, que se regeneran
-- reaplicando la semilla. Ningun dato real se pierde. GET /reportes/ventas
-- pasara a responder 503 (la funcion no existe). En este orden:
--
--   drop function public.ventas_mensuales(date, date);
--   drop table public.ventas_sinteticas;   -- arrastra su politica y su unique
--   notify pgrst, 'reload schema';
-- ============================================================================
