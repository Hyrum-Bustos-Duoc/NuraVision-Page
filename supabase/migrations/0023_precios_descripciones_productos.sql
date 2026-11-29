-- ============================================================================
-- NuraVision · 0023 · Precios y descripciones reales de los productos de 0021
-- ============================================================================
-- 0021 cargo 21 productos con precios estimados de mercado y textos
-- provisionales, a la espera de que la PO los confirmara. La duena del estudio
-- dio los precios y descripciones definitivos de 20 de ellos (2026-11-28) y
-- este archivo los aplica. Donde dio dos precios para el mismo producto se usa
-- el mas caro.
--
-- Solo datos, sin cambios de esquema ni de RLS. Solo se escriben `precio`,
-- `descripcion` y, cuando hace falta para el check, `precio_anterior`. Nombre,
-- tamano, stock, modo_uso, ingredientes, imagen y categoria quedan como esten.
--
-- ⚠  PISA LO EDITADO DESDE EL PANEL, A PROPOSITO.
--    0021 pedia corregir precios desde Panel → Productos y usaba
--    `on conflict do nothing` para no pisar esas correcciones. Aqui es al
--    reves: si alguien edito precio o descripcion de estos 20 productos en el
--    panel, este update lo sobrescribe, porque estos valores los dio la duena
--    y mandan sobre cualquier estimacion previa. Guarda el estado previo con
--    la consulta de respaldo del rollback ANTES de aplicar.
--
-- Fuera de este archivo:
--   · `pack-mascarillas-kiss-beauty`: la duena no dio precio; conserva el
--     suyo (8990, tachado 9950 en 0021, o lo que el panel haya puesto).
--   · Los 10 productos del seed de 0013.
--
-- precio_anterior (precio tachado):
--   El check de 0013 `productos_precio_anterior_mayor` exige
--   `precio_anterior is null or precio_anterior > precio`. Si es mayor que el
--   nuevo precio se conserva. Si es igual o menor, el update romperia ese
--   check (un tachado igual o por debajo del precio real tampoco tiene
--   sentido), asi que en ese caso se pone a NULL. En 0021 los 20 nacen con
--   NULL; solo cambia algo si el panel puso un tachado.
--
-- IDEMPOTENCIA: reaplicarla deja el mismo resultado. El filtro
-- `is distinct from` evita reescribir filas que ya estan al dia, asi que la
-- segunda pasada afecta 0 filas.
-- ============================================================================

update public.productos p
   set precio          = v.precio,
       descripcion     = v.descripcion,
       precio_anterior = case when p.precio_anterior > v.precio
                              then p.precio_anterior end
  from (
    values
      ('mascarilla-kiss-beauty-strawberry',      1500, 'Mascarilla facial hidratante que ayuda a refrescar y suavizar la piel, dejándola con una sensación agradable y cuidada.'),
      ('mascarilla-kiss-beauty-aloe',            1500, 'Mascarilla facial hidratante que ayuda a refrescar y suavizar la piel, dejándola con una sensación agradable y cuidada.'),
      ('mascarilla-kiss-beauty-orange-vc',       1500, 'Mascarilla facial hidratante que ayuda a refrescar y suavizar la piel, dejándola con una sensación agradable y cuidada.'),
      ('mascarilla-kiss-beauty-grape',           1500, 'Mascarilla facial hidratante que ayuda a refrescar y suavizar la piel, dejándola con una sensación agradable y cuidada.'),
      ('mascarilla-kiss-beauty-bamboo-charcoal', 1500, 'Mascarilla facial hidratante que ayuda a refrescar y suavizar la piel, dejándola con una sensación agradable y cuidada.'),

      ('acondicionador-gohair-reparador-cotton-candy-400ml', 12990, 'Ayuda a hidratar, suavizar y desenredar el cabello, aportando mayor manejabilidad y un aspecto más brillante.'),

      ('exfoliante-manos-pies-gonails-cupcake-250ml', 11990, 'Exfoliante corporal que ayuda a retirar células muertas y dejar la piel más suave, lisa y renovada.'),

      ('crema-manos-pies-gonails-cotton-candy-500ml', 12990, 'Crema hidratante para el cuidado diario de manos y pies. Ayuda a suavizar zonas secas y mantener la piel humectada.'),
      ('crema-manos-pies-gonails-lemon-pie-500ml',    12990, 'Crema hidratante para el cuidado diario de manos y pies. Ayuda a suavizar zonas secas y mantener la piel humectada.'),
      ('crema-manos-pies-gonails-lolipop-500ml',      12990, 'Crema hidratante para el cuidado diario de manos y pies. Ayuda a suavizar zonas secas y mantener la piel humectada.'),
      ('crema-manos-pies-gonails-popcorn-500ml',      12990, 'Crema hidratante para el cuidado diario de manos y pies. Ayuda a suavizar zonas secas y mantener la piel humectada.'),

      ('crema-manos-pies-gonails-cotton-candy-60ml',      5990, 'Hidratación y suavidad para manos y pies en un formato pequeño y práctico, ideal para llevar en la cartera.'),
      ('crema-manos-pies-gonails-lemon-pie-60ml',         5990, 'Hidratación y suavidad para manos y pies en un formato pequeño y práctico, ideal para llevar en la cartera.'),
      ('crema-manos-pies-gonails-cupcake-60ml',           5990, 'Hidratación y suavidad para manos y pies en un formato pequeño y práctico, ideal para llevar en la cartera.'),
      ('crema-manos-pies-gonails-watermelon-gum-60ml',    5990, 'Hidratación y suavidad para manos y pies en un formato pequeño y práctico, ideal para llevar en la cartera.'),
      ('crema-manos-pies-gonails-strawberry-cake-60ml',   5990, 'Hidratación y suavidad para manos y pies en un formato pequeño y práctico, ideal para llevar en la cartera.'),
      ('crema-manos-pies-gonails-hot-chocolate-60ml',     5990, 'Hidratación y suavidad para manos y pies en un formato pequeño y práctico, ideal para llevar en la cartera.'),
      ('crema-manos-pies-gonails-pistacho-caramelo-60ml', 5990, 'Hidratación y suavidad para manos y pies en un formato pequeño y práctico, ideal para llevar en la cartera.'),

      ('iluminador-essence-baby-got-holo-glow', 4990, 'Iluminador que aporta luminosidad y un acabado radiante al maquillaje, ideal para destacar puntos de luz del rostro.'),

      ('aceite-cuticulas-gonails-granada-30ml', 8990, 'Ayuda a hidratar y suavizar las cutículas y la piel alrededor de las uñas, aportando un aspecto más cuidado a la manicura.')
  ) as v (slug, precio, descripcion)
 where p.slug = v.slug
   and (p.precio is distinct from v.precio
        or p.descripcion is distinct from v.descripcion
        or p.precio_anterior <= v.precio);

-- Comprobacion: deben salir 20 filas al dia (5 mascarillas + 1 acondicionador
-- + 1 exfoliante + 4 cremas 500 ml + 7 cremas 60 ml + 1 iluminador + 1 aceite).
-- Menos de 20 significa que algun slug no existe en la base (0021 sin aplicar
-- o slug cambiado desde el panel). El update de arriba informa en la primera
-- pasada las filas que de verdad cambiaron (hasta 20) y 0 al reaplicarla.
select count(*) as productos_0023_al_dia
from public.productos
where (slug, precio) in (
        ('mascarilla-kiss-beauty-strawberry', 1500),
        ('mascarilla-kiss-beauty-aloe', 1500),
        ('mascarilla-kiss-beauty-orange-vc', 1500),
        ('mascarilla-kiss-beauty-grape', 1500),
        ('mascarilla-kiss-beauty-bamboo-charcoal', 1500),
        ('acondicionador-gohair-reparador-cotton-candy-400ml', 12990),
        ('exfoliante-manos-pies-gonails-cupcake-250ml', 11990),
        ('crema-manos-pies-gonails-cotton-candy-500ml', 12990),
        ('crema-manos-pies-gonails-lemon-pie-500ml', 12990),
        ('crema-manos-pies-gonails-lolipop-500ml', 12990),
        ('crema-manos-pies-gonails-popcorn-500ml', 12990),
        ('crema-manos-pies-gonails-cotton-candy-60ml', 5990),
        ('crema-manos-pies-gonails-lemon-pie-60ml', 5990),
        ('crema-manos-pies-gonails-cupcake-60ml', 5990),
        ('crema-manos-pies-gonails-watermelon-gum-60ml', 5990),
        ('crema-manos-pies-gonails-strawberry-cake-60ml', 5990),
        ('crema-manos-pies-gonails-hot-chocolate-60ml', 5990),
        ('crema-manos-pies-gonails-pistacho-caramelo-60ml', 5990),
        ('iluminador-essence-baby-got-holo-glow', 4990),
        ('aceite-cuticulas-gonails-granada-30ml', 8990))
  and (precio_anterior is null or precio_anterior > precio);

-- ----------------------------------------------------------------------------
-- Rollback (manual; no se ejecuta)
-- ----------------------------------------------------------------------------
-- No se puede reconstruir desde los archivos: el valor previo puede ser el de
-- 0021 o una edicion del panel. Por eso:
--
-- 1. ANTES de aplicar, guarda la salida de:
--      select slug, precio, precio_anterior, descripcion
--        from public.productos
--       where slug in (<los 20 slugs de arriba>)
--       order by slug;
--
-- 2. Para revertir, vuelca esa salida en el mismo patron:
--      update public.productos p
--         set precio = v.precio, precio_anterior = v.precio_anterior,
--             descripcion = v.descripcion
--        from (values (<slug>, <precio>, <precio_anterior>::integer, <descripcion>), ...)
--          as v (slug, precio, precio_anterior, descripcion)
--       where p.slug = v.slug;
--
-- Si no se guardo el respaldo y el panel nunca edito estos productos, los
-- valores previos son los del bloque `values` de 0021 (precio y descripcion;
-- precio_anterior NULL en los 20).
-- ============================================================================
