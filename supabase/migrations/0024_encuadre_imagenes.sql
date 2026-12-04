-- ============================================================================
-- 0024 · Encuadre de las fotos de servicios, productos y profesionales
-- ============================================================================
-- Cambio OpenSpec: mejoras-visuales-cliente-2026-12 (T1, spec encuadre-imagenes).
--
-- El estudio elige que parte de cada foto se ve: un punto focal (x, y en % de
-- la foto original) y un zoom. Se guarda junto a la foto porque es una decision
-- editorial sobre esa foto concreta, no algo que el front pueda deducir.
--
-- Aditiva y no destructiva: tres columnas nullable sin default. `null` equivale
-- a {x: 50, y: 50, zoom: 1}, que es exactamente lo que se ve hoy, asi que las
-- filas existentes no necesitan backfill (design.md §1).
--
-- Idempotente a peticion del cambio (mismo patron que 0010/0013): `if not
-- exists` en columnas y `drop ... if exists` antes de cada constraint.
--
-- RLS y grants: sin cambios. Los grants de las tres tablas son por tabla, no
-- por columna (0002: select a anon/authenticated en servicios y profesionales;
-- 0010: insert/update/delete a authenticated y revocados a anon; 0013: lo mismo
-- en productos), asi que cubren las columnas nuevas. Las politicas existentes
-- filtran filas, no columnas: el personal ya puede actualizar estas filas y
-- anon no puede. Unico grant nuevo: EXECUTE de la funcion validadora (abajo).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Validador comun
-- ----------------------------------------------------------------------------
-- Por que una funcion y no el `check` inline: la misma regla vive en tres
-- constraints; inline serian tres copias de 10 lineas que tienen que cambiar a
-- la vez. Sigue siendo un `check` (declarativo, sin trigger): la funcion es
-- solo la expresion con nombre.
--
-- Por que los `case` anidados: Postgres no garantiza el orden de evaluacion de
-- un `and`. Sin el `case`, el cast `::numeric` podria ejecutarse sobre `"a"` y
-- devolver un error de cast en vez de una violacion de check; y `jsonb - text[]`
-- sobre un escalar lanza "cannot delete from scalar".
--
-- `jsonb` no admite NaN ni infinito, asi que `jsonb_typeof = 'number'` basta
-- para que el cast sea seguro.
create or replace function public.es_encuadre_valido(e jsonb)
returns boolean
language sql
immutable
parallel safe
set search_path = pg_catalog, pg_temp
as $$
  select case
    when e is null then true
    when jsonb_typeof(e) <> 'object' then false
    when octet_length(e::text) > 128 then false  -- tope: un {x,y,zoom} legitimo ocupa ~40 bytes
    when e - array['x', 'y', 'zoom'] <> '{}'::jsonb then false  -- claves de mas
    when jsonb_typeof(e -> 'x')    is distinct from 'number'
      or jsonb_typeof(e -> 'y')    is distinct from 'number'
      or jsonb_typeof(e -> 'zoom') is distinct from 'number' then false  -- faltan o no son numero
    else (e ->> 'x')::numeric    between 0 and 100
     and (e ->> 'y')::numeric    between 0 and 100
     and (e ->> 'zoom')::numeric between 1 and 3
  end
$$;

comment on function public.es_encuadre_valido(jsonb) is
  'true si el valor es null o {x,y,zoom} exactos y numericos, x/y en [0,100], '
  'zoom en [1,3]. Usada por los check de imagen_encuadre/avatar_encuadre.';

-- Grants: por defecto EXECUTE va a PUBLIC (y Supabase lo da ademas a anon).
-- anon nunca escribe en estas tablas, asi que no necesita evaluar el check.
-- authenticated si: un check se evalua con los privilegios de quien escribe.
-- service_role se concede explicito para no depender de default privileges.
revoke all on function public.es_encuadre_valido(jsonb) from public, anon;
grant execute on function public.es_encuadre_valido(jsonb) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- servicios.imagen_encuadre
-- ----------------------------------------------------------------------------
alter table public.servicios
  add column if not exists imagen_encuadre jsonb;

alter table public.servicios
  drop constraint if exists servicios_imagen_encuadre_valido;

alter table public.servicios
  add constraint servicios_imagen_encuadre_valido
    check (public.es_encuadre_valido(imagen_encuadre));

comment on column public.servicios.imagen_encuadre is
  'Encuadre de imagen_url: {"x":0..100,"y":0..100,"zoom":1..3}. null = centrado '
  'sin zoom. Se pone a null al cambiar o quitar la foto.';

-- ----------------------------------------------------------------------------
-- productos.imagen_encuadre
-- ----------------------------------------------------------------------------
alter table public.productos
  add column if not exists imagen_encuadre jsonb;

alter table public.productos
  drop constraint if exists productos_imagen_encuadre_valido;

alter table public.productos
  add constraint productos_imagen_encuadre_valido
    check (public.es_encuadre_valido(imagen_encuadre));

comment on column public.productos.imagen_encuadre is
  'Encuadre de imagen_url: {"x":0..100,"y":0..100,"zoom":1..3}. null = centrado '
  'sin zoom. Se pone a null al cambiar o quitar la foto.';

-- ----------------------------------------------------------------------------
-- profesionales.avatar_encuadre
-- ----------------------------------------------------------------------------
alter table public.profesionales
  add column if not exists avatar_encuadre jsonb;

alter table public.profesionales
  drop constraint if exists profesionales_avatar_encuadre_valido;

alter table public.profesionales
  add constraint profesionales_avatar_encuadre_valido
    check (public.es_encuadre_valido(avatar_encuadre));

comment on column public.profesionales.avatar_encuadre is
  'Encuadre de avatar_url: {"x":0..100,"y":0..100,"zoom":1..3}. null = centrado '
  'sin zoom. Se pone a null al cambiar o quitar la foto.';

-- ----------------------------------------------------------------------------
-- Rollback (manual; no se ejecuta)
-- ----------------------------------------------------------------------------
-- Pierde los encuadres guardados (las fotos vuelven a verse centradas). Antes,
-- desplegar un front que no lea estas columnas.
--
--   alter table public.servicios     drop constraint if exists servicios_imagen_encuadre_valido,
--                                    drop column if exists imagen_encuadre;
--   alter table public.productos     drop constraint if exists productos_imagen_encuadre_valido,
--                                    drop column if exists imagen_encuadre;
--   alter table public.profesionales drop constraint if exists profesionales_avatar_encuadre_valido,
--                                    drop column if exists avatar_encuadre;
--   drop function if exists public.es_encuadre_valido(jsonb);
-- ============================================================================
