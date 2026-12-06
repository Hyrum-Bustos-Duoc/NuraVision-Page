"""Contrato de GET /reportes/ventas y de la salida de ventas_mensuales() que lo alimenta.

Shape acordado en openspec/changes/reportes-ventas-prediccion/design.md 1.1 y
1.2. El tipo TypeScript del front lo espeja campo a campo: si cambia un campo
aqui, hay que cambiarlo alla.
"""

from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field, StringConstraints

# \z y no $: $ acepta un salto de linea final.
Mes = Annotated[str, StringConstraints(pattern=r"^\d{4}-(0[1-9]|1[0-2])\z")]
Tipo = Literal["servicio", "producto"]
Monto = Annotated[int, Field(ge=0)]
# En el orden en que se listan: design.md 1.2 exige ese orden en `motivos`.
MotivoFiabilidad = Literal[
    "historia_insuficiente", "sin_estacionalidad", "historia_real_corta", "usa_datos_sinteticos",
]


class ErrorReporte(BaseModel):
    codigo: Literal["sin_sesion", "sin_permiso", "datos_no_disponibles"]
    detalle: str


# --- Entrada: lo que devuelve Supabase. Se revalida: es un proveedor externo. ---


class FilaVenta(BaseModel):
    mes: Mes
    tipo: Tipo
    # null solo para un producto borrado (pedido_items.producto_id on delete set null).
    item_id: int | None
    nombre: str
    sintetico: bool
    unidades: int = Field(gt=0)
    monto: Monto


class ProductoStock(BaseModel):
    # La consulta ya filtra activo = true y stock no nulo; por eso aqui no hay activo ni null.
    id: int
    nombre: str
    # Recortado a 0 y no ge=0: el check productos_stock_no_negativo de 0013 es
    # `not valid`, asi que filas antiguas pueden traer stock negativo, y rechazarlas
    # tumbaria todo el reporte con 503. Para reponer, negativo equivale a sin stock.
    stock: Annotated[int, AfterValidator(lambda v: max(0, v))]


# --- Salida ---------------------------------------------------------------


class Fiabilidad(BaseModel):
    nivel: Literal["baja", "normal"]
    motivos: list[MotivoFiabilidad]
    meses_reales: int = Field(ge=0)
    meses_sinteticos: int = Field(ge=0)


class MesHistorico(BaseModel):
    mes: Mes
    monto_real: Monto
    monto_sintetico: Monto
    monto_modelo: Monto


class MesPronostico(BaseModel):
    mes: Mes
    monto: Monto
    monto_min: Monto
    monto_max: Monto


class IndiceMes(BaseModel):
    mes: int = Field(ge=1, le=12)
    indice: float = Field(ge=0)


class VentaItem(BaseModel):
    tipo: Tipo
    item_id: int | None
    nombre: str
    unidades: Monto
    monto: Monto


class ProductoAReponer(BaseModel):
    producto_id: int
    nombre: str
    stock: Monto
    demanda_prevista: Monto
    faltante: int = Field(gt=0)


class ReporteVentas(BaseModel):
    generado_en: str
    ultimo_mes_cerrado: Mes
    fiabilidad: Fiabilidad
    historico: list[MesHistorico] = Field(max_length=36)
    pronostico: list[MesPronostico]
    mejores_meses: list[IndiceMes]
    peores_meses: list[IndiceMes]
    por_item: list[VentaItem]
    a_reponer: list[ProductoAReponer]
