-- ============================================================================
-- NuraVision · 0028 · ventas_diarias() y entrenamientos_ventas
-- ============================================================================
-- Contrato en openspec/changes/reportes-ventas-modelos-comparados/design.md
-- (1.1, 1.2 y 7). Tareas 2.1 y 2.2.
--
-- Contenido:
--   · public.ventas_diarias()        ventas reales + sinteticas por DIA y
--                                    origen, solo para el personal. La lee el
--                                    entrenamiento offline (services/ml/,
--                                    --fuente supabase); ni la API ni el front.
--   · public.entrenamientos_ventas   una fila por corrida de entrenamiento:
--                                    metricas, pronosticos y busqueda. La
--                                    escribe solo la service role; el personal
--                                    la lee (la API, con su JWT).
--
-- Aditiva: NO modifica ninguna tabla, funcion, politica ni privilegio
-- existente. ventas_mensuales (0027) queda intacta.
--
-- Sin `create or replace` ni `if not exists`: si algo ya existe, alguien lo
-- creo a mano y conviene que falle en vez de pisarlo.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ventas_diarias(p_desde, p_hasta)
-- ----------------------------------------------------------------------------
-- Seguridad identica a ventas_mensuales (0027) y por las mismas razones,
-- documentadas alli y en 0022: `security invoker` (el personal ya lee todo por
-- RLS), es_staff() EXPLICITO y ANTES de leer (la RLS filtra, no rechaza: sin
-- esto una clienta recibiria las ventas de SUS pedidos con aspecto de serie
-- valida), `search_path = ''` con todo calificado, plpgsql para lanzar los
-- errores antes de leer, y UN jsonb porque PostgREST corta en 1.000 filas sin
-- error (5 años de dias x 2 origenes son ~3.650 filas).
--
-- Errores, los mismos codigos que ventas_mensuales:
--   · 42501 si la sesion no es del personal (anon sin execute ya falla antes).
--   · 22023, hint 'rango_invalido', si falta un extremo o p_desde > p_hasta.
--
-- QUE ES UNA VENTA REAL: EXACTAMENTE la definicion de ventas_mensuales (0027),
-- copiada expresion por expresion: reserva no cancelada con el precio acordado
-- de 0022; item de pedido pagado o posterior con greatest(0, ...) POR ITEM y
-- dia de `creado_en` en hora de Chile; sinteticas por `fecha`. Si una cambia,
-- cambia la otra (design.md 1.1): el backtest compara la suma mensual de estos
-- dias con el monto_modelo que sale de ventas_mensuales.
--
-- Por que una funcion nueva y no un parametro de agrupacion en
-- ventas_mensuales: cambiar su firma rompe a la API desplegada, y un booleano
-- que parte la funcion en dos salidas distintas son dos funciones. La
-- duplicacion de la definicion es el coste; el comentario de arriba la ata.
--
-- Salida: una fila por (dia, origen) CON ventas, ascendente por dia (y origen
-- real antes que sintetico dentro del dia). Los dias vacios no aparecen; el
-- script los rellena con 0. Arreglo vacio si no hay nada.
--
-- No necesita indice nuevo: reservas.fecha, pedidos.creado_en y
-- ventas_sinteticas.fecha se filtran igual que en ventas_mensuales, una vez al
-- mes, offline.
create function public.ventas_diarias(p_desde date, p_hasta date)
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
      false                                      as sintetico,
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
      false,
      greatest(0, i.precio_unitario * i.cantidad - i.descuento)
    from public.pedido_items i
    join public.pedidos pe on pe.id = i.pedido_id
    where pe.estado in ('pagado', 'preparando', 'listo', 'despachado', 'entregado')
      and (pe.creado_en at time zone 'America/Santiago')::date
          between p_desde and p_hasta

    union all

    select v.fecha, true, v.monto
    from public.ventas_sinteticas v
    where v.fecha between p_desde and p_hasta
  )
  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'dia',       to_char(x.dia, 'YYYY-MM-DD'),
               'sintetico', x.sintetico,
               'monto',     x.monto
             )
             order by x.dia, x.sintetico),
           '[]'::jsonb)
    into v_resultado
    from (
      select ve.dia, ve.sintetico,
             -- Entero CLP; se redondea la suma del dia, no cada item, para
             -- desviarse lo minimo de ventas_mensuales.
             round(sum(ve.monto))::bigint as monto
        from ventas ve
       group by ve.dia, ve.sintetico
    ) x;

  return v_resultado;
end;
$$;

comment on function public.ventas_diarias(date, date) is
  'Ventas por dia (hora de Chile) y origen (sintetico true/false) entre p_desde '
  'y p_hasta, para el entrenamiento offline. Contrato en openspec/changes/'
  'reportes-ventas-modelos-comparados/design.md 1.1. Misma definicion de venta '
  'real que ventas_mensuales (0027): si una cambia, cambia la otra. Solo '
  'personal: 42501 si no es_staff(); 22023 hint rango_invalido si falta un '
  'extremo o p_desde > p_hasta.';

-- Mismos privilegios que ventas_mensuales: Postgres concede EXECUTE a PUBLIC y
-- Supabase ademas a anon. `authenticated` incluye clientas y profesionales: los
-- rechaza el es_staff() de dentro.
revoke execute on function public.ventas_diarias(date, date) from public, anon;
grant  execute on function public.ventas_diarias(date, date) to authenticated;

-- ----------------------------------------------------------------------------
-- entrenamientos_ventas
-- ----------------------------------------------------------------------------
-- Una fila = un artefacto de corrida (design.md 1.2). Se GUARDA y no se
-- recalcula: entrenar tarda y no es determinista entre maquinas; la fila es el
-- registro de lo que se entreno, con que version y sobre que serie.
--
-- Sin columna `fuente` (design.md 7, D2): solo `--fuente supabase` escribe
-- aqui, asi que toda fila diria 'supabase'. Si algun dia la sintetica escribe
-- en la base, se añade la columna en esa migracion.
--
-- Constraints: solo el FORMATO de lo que la API compara o muestra (corte,
-- huella, que resultados sea un objeto). El shape interno de `resultados` NO
-- se valida aqui a proposito: la API lo valida y degrada a
-- `artefacto_invalido` / `valores_invalidos` por modelo (design.md 5); un check
-- profundo duplicaria esa regla en dos sitios y haria fallar la insercion del
-- script en vez de dejar el resultado guardado y visible como degradado.
--
-- entrenado_en no puede ir a futuro (holgura de 1 dia por relojes y zonas):
-- la API toma la fila mas reciente, y una con fecha 2099 quedaria fijada para
-- siempre tapando las corridas reales. `now()` en un CHECK es seguro aqui
-- porque la condicion solo se relaja con el tiempo: una fila valida hoy sigue
-- siendolo en cualquier revalidacion futura.
--
-- Sin indice sobre entrenado_en, aunque la API ordena por el (`order by
-- entrenado_en desc limit 1`): entra una fila al mes. Con decenas de filas un
-- seq scan es lo que elegiria el planificador de todos modos; el indice solo
-- añadiria coste. Revisar si algun dia se entrena a diario.
create table public.entrenamientos_ventas (
  id            bigint generated always as identity primary key,
  entrenado_en  timestamptz not null,
  semilla       integer     not null,
  version       text        not null,
  corte         text        not null,
  serie_huella  text        not null,
  resultados    jsonb       not null,

  constraint entrenamientos_ventas_corte_formato
    check (corte ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  constraint entrenamientos_ventas_huella_formato
    check (serie_huella ~ '^[0-9a-f]{64}$'),
  constraint entrenamientos_ventas_version_no_vacia
    check (btrim(version) <> ''),
  constraint entrenamientos_ventas_resultados_objeto
    check (jsonb_typeof(resultados) = 'object'),
  constraint entrenamientos_ventas_entrenado_no_futuro
    check (entrenado_en <= now() + interval '1 day')
);

comment on table public.entrenamientos_ventas is
  'Resultados de cada corrida del entrenamiento offline de modelos de ventas '
  '(services/ml/). Contrato en openspec/changes/reportes-ventas-modelos-'
  'comparados/design.md 1.2. La escribe solo la service role; el personal la '
  'lee; nunca se actualiza ni se borra desde la aplicacion. La API usa la de '
  'entrenado_en mas reciente. Vaciarla degrada la comparacion, no da error.';
comment on column public.entrenamientos_ventas.entrenado_en is
  'Fin de la corrida.';
comment on column public.entrenamientos_ventas.version is
  'Versiones de Python, torch y optuna y commit corto del codigo ejecutado.';
comment on column public.entrenamientos_ventas.corte is
  'YYYY-MM: ultimo mes cerrado usado para entrenar.';
comment on column public.entrenamientos_ventas.serie_huella is
  'sha256 hex minusculo de la serie historica (design.md 1.4). Si no coincide '
  'con la serie actual, la API marca los resultados como obsoletos.';
comment on column public.entrenamientos_ventas.resultados is
  'Objeto {modelos, busqueda} de design.md 1.2. Su shape lo valida la API, no '
  'la base (ver 0028).';

-- ----------------------------------------------------------------------------
-- RLS y privilegios
-- ----------------------------------------------------------------------------
-- Solo el personal LEE. Nadie escribe desde el navegador ni con JWT de
-- usuario: ni siquiera el personal (spec, «Personal intenta escribir»). Escribe
-- la service role, que salta la RLS y conserva los privilegios que Supabase le
-- concede por defecto en tablas nuevas de public.
--
-- Sin politicas de insert/update/delete a proposito: aunque alguien añadiera
-- despues un grant, la RLS seguiria negando. Doble cierre.
alter table public.entrenamientos_ventas enable row level security;

create policy "El personal lee los entrenamientos de ventas"
  on public.entrenamientos_ventas for select
  to authenticated
  using (public.es_staff());

-- Supabase concede ALL a anon y authenticated en cada tabla nueva de public.
-- NO se usa `grant` sobre otra tabla: ningun privilegio existente cambia.
revoke all on public.entrenamientos_ventas from public, anon, authenticated;
grant select on public.entrenamientos_ventas to authenticated;

notify pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- Rollback (no se ejecuta; copiar a mano si hace falta revertir)
-- ----------------------------------------------------------------------------
-- Destructivo SOLO para las filas de entrenamientos_ventas: son resultados de
-- corridas, regenerables ejecutando de nuevo el script (design.md 6.3). Ningun
-- dato de negocio se pierde. Si se quieren conservar, exportarlas antes:
--   copy (select * from public.entrenamientos_ventas) to stdout with csv header;
-- Mientras la API lea la tabla, su ausencia degrada la comparacion a
-- `lectura_fallida` (design.md 5), no tumba el reporte. En este orden:
--
--   drop table public.entrenamientos_ventas;   -- arrastra su politica
--   drop function public.ventas_diarias(date, date);
--   notify pgrst, 'reload schema';
-- ============================================================================
