-- ============================================================================
-- 0025 · Bucket privado `datasets` (fotos de manos etiquetadas)
-- ============================================================================
-- Los archivos de entrenamiento (p. ej. etiquetas.rar) son fotos de manos de
-- personas reales: dato BIOMETRICO. No se versionan en el repo y no pueden
-- tener URL publica. Viven aqui, en un bucket privado.
--
-- Quien accede: SOLO la service_role (scripts/subir-dataset.sh), que salta la
-- RLS por diseno y nunca va en el front. Ni anon ni authenticated -- tampoco
-- el personal -- tienen politica sobre este bucket.
--
-- POR QUE SIN POLITICAS PARA EL PERSONAL (auditoria nv-rls-auditor, 2026-12-03):
--   · Una politica SELECT para `es_staff()` deja a esa sesion firmar URLs del
--     bucket con la caducidad que quiera (hasta 10 anos): un enlace largo a un
--     dato biometrico que ya no se puede revocar salvo borrando el objeto.
--   · Su UPDATE se cruzaba por OR con el de 0014 (`contenido`): Storage evalua
--     USING sobre la fila vieja y WITH CHECK sobre la nueva con politicas
--     distintas, lo que permitia mover objetos entre buckets.
--   · El panel no usa este bucket. Una politica sin consumidor es solo
--     superficie de ataque.
-- Si algun dia el panel necesita leer el dataset: Edge Function que comprueba
-- `es_staff` y devuelve una URL firmada corta (minutos), creada con la
-- service_role en el servidor. No se reabre con politicas.
--
-- Idempotente, mismo patron que 0014: `on conflict do update` en el bucket y
-- `drop policy if exists` para limpiar las politicas de una version previa de
-- este archivo, por si se llego a aplicar.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Bucket
-- ----------------------------------------------------------------------------
-- public = false: sin URL publica. Sin politicas, solo la service_role lee.
--
-- 50 MB: el etiquetas.rar actual pesa ~100 KB; el tope deja sitio a versiones
-- del dataset con mas fotos. Es tambien el maximo por archivo del plan gratuito
-- de Supabase, asi que subirlo no serviria de nada en ese plan.
--
-- MIME: lista explicita de comprimidos y no `null` (que acepta todo). Se
-- incluye application/octet-stream porque es lo que mandan curl y muchos
-- clientes para un .rar; sin el, la subida fallaria con 415.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'datasets', 'datasets', false, 52428800,
  array[
    'application/vnd.rar',
    'application/x-rar-compressed',
    'application/zip',
    'application/octet-stream'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- Limpieza de politicas de una version previa de 0025
-- ----------------------------------------------------------------------------
-- No-op si nunca se aplico esa version.
drop policy if exists "El personal lee datasets"       on storage.objects;
drop policy if exists "El personal sube datasets"      on storage.objects;
drop policy if exists "El personal reemplaza datasets" on storage.objects;
drop policy if exists "El personal borra datasets"     on storage.objects;

-- ⚠ Las politicas de storage.objects se suman por OR (ver 0014). Que este
-- archivo no cree ninguna no basta: una creada desde el dashboard sin filtrar
-- por `bucket_id` (p. ej. un SELECT con `using (true)` o «Allow authenticated
-- uploads» con `with check (true)`) abriria este bucket a cualquier cuenta y
-- expondria el dataset biometrico. Comprobar antes y despues de aplicar con la
-- consulta de supabase/README.md (debe devolver 0 filas).

-- ----------------------------------------------------------------------------
-- Rollback (manual; no se ejecuta)
-- ----------------------------------------------------------------------------
-- 1. Descargar lo que haya en el bucket si se quiere conservar
--    (scripts/subir-dataset.sh --descargar ...).
-- 2. Vaciar y borrar el bucket desde el dashboard (Storage -> datasets ->
--    Empty bucket, despues Delete bucket) o por la API de Storage. No por SQL:
--    las versiones recientes de Supabase rechazan el `delete` directo sobre
--    storage.objects y storage.buckets, y un bucket con objetos no se borra.
-- No hay politicas que revertir: este archivo no crea ninguna.
-- ============================================================================
