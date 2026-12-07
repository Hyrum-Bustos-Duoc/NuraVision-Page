# Spec Delta

## REMOVED Requirements

### Requirement: Barra de despacho gratis
**Reason**: Desde el 2026-12-07 el estudio no despacha productos (cambio `quitar-despacho-tienda`). No existe umbral de despacho gratis que mostrar.
**Migration**: El drawer no muestra barra ni texto de avance, ni menciona despacho en su pie. Los modos de entrega se informan en el checkout (requisito «Modos de entrega» de `pedidos`).
