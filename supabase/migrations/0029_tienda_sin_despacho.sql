-- ============================================================================
-- NuraVision · 0029 · Tienda sin despacho
-- ============================================================================
-- El estudio deja de despachar productos: solo retiro en el estudio o entrega
-- en la cita. Esta migracion cambia UNICAMENTE el cuerpo de crear_pedido(), que
-- es la unica via de escritura de pedidos (0013). No toca tablas ni datos.
--
-- Que cambia respecto de 0013:
--   · p_entrega = 'despacho' se rechaza con P0001 antes de escribir nada.
--   · Desaparecen la cobertura por comuna y el cobro de envio: costo_envio
--     es siempre 0 y total = subtotal - descuento.
--   · direccion y comuna se insertan siempre NULL. p_direccion y p_comuna
--     siguen en la firma pero se ignoran.
--
-- POR QUE SE CONSERVA LA FIRMA (y los parametros ignorados):
-- El front y PostgREST llaman a crear_pedido por nombre de parametros. Cambiar
-- la firma crearia una sobrecarga nueva en vez de reemplazar la funcion, y la
-- vieja seguiria aceptando despachos. Con la misma firma, `create or replace`
-- reemplaza el cuerpo y conserva dueño, grants (0013:598-603) y comentario.
--
-- QUE SE DESCARTO Y POR QUE:
--   · Borrar direccion, comuna o costo_envio, o el valor 'despacho' /
--     'despachado' de los enums: hay pedidos historicos que los usan, y
--     Postgres no permite quitar un valor de un enum sin recrear el tipo.
--   · check (entrega <> 'despacho') not valid sobre pedidos: NOT VALID solo
--     evita validar las filas existentes al crearlo, pero cualquier UPDATE
--     posterior de la fila vuelve a evaluar el check. El personal no podria
--     cambiar el estado de un pedido historico con despacho (p. ej. marcarlo
--     'entregado'). La funcion es la unica puerta de INSERT, asi que basta
--     con cerrarla aqui.
--
-- Espejo de las reglas de dinero: frontend/src/modules/pedidos/domain/
-- pedido.reglas.ts tambien tiene que dejar de calcular despacho.
-- ============================================================================

create or replace function public.crear_pedido(
  p_items        jsonb,
  p_nombre       text,
  p_email        text,
  p_entrega      public.entrega_pedido,
  p_metodo_pago  public.metodo_pago_pedido,
  p_direccion    text   default null,  -- ignorado desde 0029
  p_comuna       text   default null,  -- ignorado desde 0029
  p_reserva_id   bigint default null,
  p_telefono     text   default null
)
  returns table (
    pedido_id    bigint,
    codigo       text,
    subtotal     integer,
    costo_envio  integer,
    descuento    integer,
    total        integer
  )
  language plpgsql
  security definer
  set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  -- Reglas de dinero. Espejo en pedido.reglas.ts.
  c_descuento_combo   constant numeric := 0.15;
  c_max_lineas        constant integer := 30;
  c_max_pendientes    constant integer := 3;

  v_uid               uuid := auth.uid();
  v_servicio_cita     bigint;
  v_codigo            text;
  v_pedido_id         bigint;
  v_subtotal          integer := 0;
  v_descuento         integer := 0;
  v_linea             record;
begin
  -- --- Contacto -------------------------------------------------------------
  if nullif(btrim(coalesce(p_nombre, '')), '') is null then
    raise exception 'Necesitamos tu nombre para el pedido.' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Revisa tu correo: lo necesitamos para avisarte del pedido.'
      using errcode = 'P0001';
  end if;

  -- Freno al spam: como mucho 3 pedidos sin pagar por correo en una hora. Se
  -- esquiva rotando correos; el limite real contra anonimos (IP, captcha) no se
  -- resuelve en SQL y queda pendiente.
  if (select count(*) from public.pedidos x
       where x.cliente_email = lower(btrim(p_email))
         and x.estado = 'pendiente_pago'
         and x.creado_en > now() - interval '1 hour') >= c_max_pendientes then
    raise exception 'Ya tienes pedidos pendientes de pago. Escríbenos si necesitas ayuda.'
      using errcode = 'P0001';
  end if;

  -- --- Productos ------------------------------------------------------------
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Tu carrito está vacío.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > c_max_lineas then
    raise exception 'El pedido tiene demasiadas líneas.' using errcode = 'P0001';
  end if;

  -- Se agrupa por slug: dos lineas del mismo producto suman cantidad en vez de
  -- saltarse el tope por linea.
  drop table if exists pg_temp._lineas;
  create temporary table _lineas on commit drop as  -- siempre en pg_temp
  select
    e ->> 'slug'                          as slug,
    sum((e ->> 'cantidad')::integer)      as cantidad
  from jsonb_array_elements(p_items) as e
  where coalesce(e ->> 'cantidad', '') ~ '^[0-9]{1,3}$'
  group by e ->> 'slug';

  if (select count(*) from pg_temp._lineas) <> (
       select count(distinct e ->> 'slug') from jsonb_array_elements(p_items) e
     ) then
    raise exception 'Hay una cantidad no válida en el carrito.' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_temp._lineas where cantidad < 1 or cantidad > 20) then
    raise exception 'Cada producto admite entre 1 y 20 unidades.' using errcode = 'P0001';
  end if;

  -- --- Entrega --------------------------------------------------------------
  -- 'despacho' sigue en el enum por los pedidos historicos, pero ya no se
  -- ofrece. Se rechaza antes de tocar stock o escribir nada.
  if p_entrega = 'despacho' then
    raise exception 'Los productos se retiran en el estudio.' using errcode = 'P0001';
  elsif p_entrega = 'cita' then
    if v_uid is null then
      raise exception 'Inicia sesión para recibir el pedido en tu cita.' using errcode = 'P0001';
    end if;
    -- La reserva tiene que ser propia, futura y seguir viva.
    select r.servicio_id
      into v_servicio_cita
      from public.reservas r
     where r.id = p_reserva_id
       and r.cliente_id = v_uid
       and r.estado in ('pendiente', 'confirmada')
       and r.fecha >= (now() at time zone 'America/Santiago')::date;
    if not found then
      raise exception 'No encontramos una reserva vigente a tu nombre para entregar el pedido.'
        using errcode = 'P0001';
    end if;
  end if;

  -- --- Precios y stock ------------------------------------------------------
  if exists (
    select 1
      from pg_temp._lineas l
      left join public.productos p
             on p.slug = l.slug and p.activo
            -- Filas anteriores a 0013 (checks NOT VALID) no se venden: solo las
            -- del vocabulario de la tienda y con precio entero positivo.
            and p.categoria in ('unas_manos', 'cabello', 'piel', 'kits', 'gift_cards')
            and p.precio > 0 and p.precio = trunc(p.precio)
     where p.id is null
  ) then
    raise exception 'Un producto de tu carrito ya no está disponible. Revisa el carrito.'
      using errcode = 'P0001';
  end if;

  -- FOR UPDATE bloquea las filas hasta el fin de la transaccion: dos compras
  -- simultaneas del ultimo kit no pueden pasar las dos.
  for v_linea in
    select l.slug, l.cantidad, p.id, p.nombre, p.precio, p.stock,
           p.categoria, p.servicio_id
      from pg_temp._lineas l
      join public.productos p on p.slug = l.slug
     order by p.id
       for update of p
  loop
    if v_linea.stock is not null and v_linea.stock < v_linea.cantidad then
      raise exception 'No nos queda stock suficiente de %.', v_linea.nombre
        using errcode = 'P0001';
    end if;
    v_subtotal := v_subtotal + v_linea.precio * v_linea.cantidad;
    -- Combo: 15 % en los kits vinculados al servicio de la cita.
    if p_entrega = 'cita' and v_linea.categoria = 'kits'
       and v_linea.servicio_id is not null and v_linea.servicio_id = v_servicio_cita then
      v_descuento := v_descuento + round(v_linea.precio * v_linea.cantidad * c_descuento_combo)::integer;
    end if;
  end loop;

  -- --- Codigo ---------------------------------------------------------------
  loop
    v_codigo := 'NV-P-' || lpad((floor(random() * 1000000))::integer::text, 6, '0');
    exit when not exists (select 1 from public.pedidos x where x.codigo = v_codigo);
  end loop;

  -- --- Escritura ------------------------------------------------------------
  -- Sin despacho no hay envio ni direccion: costo_envio 0, direccion y comuna
  -- NULL. Las columnas se mantienen por los pedidos historicos.
  insert into public.pedidos as p (
    codigo, cliente_id, cliente_nombre, cliente_email, cliente_telefono,
    entrega, direccion, comuna, reserva_id, metodo_pago,
    subtotal, costo_envio, descuento, total
  )
  values (
    v_codigo, v_uid, btrim(p_nombre), lower(btrim(p_email)), nullif(btrim(coalesce(p_telefono, '')), ''),
    p_entrega,
    null,
    null,
    case when p_entrega = 'cita' then p_reserva_id end,
    p_metodo_pago,
    v_subtotal, 0, v_descuento, v_subtotal - v_descuento
  )
  returning p.id into v_pedido_id;

  insert into public.pedido_items (pedido_id, producto_id, nombre, precio_unitario, cantidad, descuento)
  select
    v_pedido_id, p.id, p.nombre, p.precio, l.cantidad,
    case
      when p_entrega = 'cita' and p.categoria = 'kits'
           and p.servicio_id is not null and p.servicio_id = v_servicio_cita
        then round(p.precio * l.cantidad * c_descuento_combo)::integer
      else 0
    end
  from pg_temp._lineas l
  join public.productos p on p.slug = l.slug;

  update public.productos p
     set stock = p.stock - l.cantidad
    from pg_temp._lineas l
   where p.slug = l.slug
     and p.stock is not null;

  return query
  select v_pedido_id, v_codigo, v_subtotal, 0, v_descuento,
         v_subtotal - v_descuento;
end;
$$;

-- El comentario de 0013 mencionaba el despacho; se actualiza. Los grants de
-- 0013:598-603 los conserva `create or replace` (misma firma), no se repiten.
comment on function public.crear_pedido is
  'Crea un pedido calculando precios y descuentos en la base. Solo retiro o '
  'entrega en la cita: rechaza despacho (0029). Unica via de escritura de '
  'pedidos y pedido_items.';

notify pgrst, 'reload schema';

-- ============================================================================
-- ROLLBACK
-- ============================================================================
-- Volver a aceptar despachos = restaurar el cuerpo de 0013. Pasos:
--   1. Copiar y ejecutar 0013_tienda.sql lineas 381-596 (create or replace
--      function public.crear_pedido ... y su comment on function). Misma
--      firma: reemplaza esta version y conserva los grants.
--   2. notify pgrst, 'reload schema';
-- No hay datos que revertir: esta migracion no escribe filas. Los pedidos
-- creados mientras rigio 0029 quedan con costo_envio = 0 y direccion NULL,
-- que es correcto para retiro y cita.
-- ============================================================================
