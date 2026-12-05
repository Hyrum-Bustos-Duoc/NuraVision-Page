-- ============================================================================
-- 0026 · Bucket privado `referencias-diseno` (fotos de ejemplo de disenos)
-- ============================================================================
-- Copias comprimidas de las fotos de disenos de unas (dataset de Instagram,
-- solo las `apta` y `publicable`) que acompanan a cada recomendacion de
-- GET /recomendaciones/diseno. Objeto: `insta/<sha256>.jpg`.
-- Requisito «Bucket privado de referencias» del cambio OpenSpec
-- recomendaciones-diseno-unas.
--
-- Quien accede: SOLO la service_role. La sube el script de copias (tarea 2.5)
-- y la API la usa en el servidor para firmar URLs de 3600 s de los sha256 que
-- ella misma elige del artefacto. La clave vive solo en variables de entorno
-- de la API (Render) y nunca va en el front. La service_role salta la RLS, asi
-- que no necesita ninguna politica.
--
-- POR QUE SIN NINGUNA POLITICA (ni para anon ni para authenticated, tampoco el
-- personal) -- mismo criterio que 0025:
--   · Una politica SELECT deja a esa sesion listar el bucket y firmar URLs con
--     la caducidad que quiera (hasta 10 anos): enlaces permanentes que se
--     pueden indexar o incrustar fuera, y que impiden retirar una foto solo
--     borrando su objeto antes de que caduque la URL.
--   · Las politicas de storage.objects se suman por OR entre buckets (0014):
--     un INSERT/UPDATE aqui se combinaria con los de `contenido`.
--   · Ni el front ni el panel leen este bucket: las URLs llegan ya firmadas en
--     la respuesta de la API. Una politica sin consumidor es solo superficie.
-- Lo que esto NO compra: cualquiera que abra la pagina recibe URLs validas.
-- Impide listar y enlazar para siempre; no restringe quien ve la foto.
--
-- Mismo patron que 0014/0025: `on conflict do update`. Aqui no esconde un
-- estado a medias: si el bucket se hubiera creado antes a mano (p. ej. publico
-- desde el dashboard), lo fuerza a privado con los limites de este archivo en
-- vez de dejarlo como estaba.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Bucket
-- ----------------------------------------------------------------------------
-- public = false: sin URL publica. Sin politicas, solo la service_role lee.
--
-- 1 MB (1048576): las copias son JPEG calidad 80 con lado mayor <= 1080 px y
-- el script garantiza <= 1 MB por objeto; el limite en la base hace que
-- Storage rechace cualquier otra cosa aunque el script falle.
--
-- MIME: solo image/jpeg, sin application/octet-stream (a diferencia de 0025).
-- El script de subida debe mandar `Content-Type: image/jpeg` explicito; si no,
-- Storage responde 415. Es lo buscado: un PNG o un archivo sin tipo no entra.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'referencias-diseno', 'referencias-diseno', false, 1048576,
  array['image/jpeg']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ⚠ Que este archivo no cree politicas no basta. Una politica de
-- storage.objects creada desde el dashboard sin filtrar por `bucket_id`
-- (p. ej. un SELECT con `using (true)` o «Allow authenticated uploads» con
-- `with check (true)`) abriria tambien este bucket. Comprobar antes y despues
-- de aplicar con la consulta de supabase/README.md (debe devolver 0 filas).
-- La auditoria contra el proyecto real es la tarea 5.2 (nv-rls-auditor).

-- ----------------------------------------------------------------------------
-- Rollback (manual; no se ejecuta)
-- ----------------------------------------------------------------------------
-- 1. Nada que conservar: los objetos son copias regenerables por el script de
--    subida a partir del dataset. La API deja de mostrar fotos (`fotos: []`)
--    en cuanto el bucket no existe; no produce 5xx.
-- 2. Vaciar y borrar el bucket desde el dashboard (Storage ->
--    referencias-diseno -> Empty bucket, despues Delete bucket) o por la API
--    de Storage. No por SQL: las versiones recientes de Supabase rechazan el
--    `delete` directo sobre storage.objects y storage.buckets, y un bucket con
--    objetos no se borra.
-- No hay politicas que revertir: este archivo no crea ninguna.
-- ============================================================================
