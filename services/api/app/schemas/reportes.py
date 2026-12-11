"""Contrato de GET /reportes/ventas y de las lecturas de Supabase que lo alimentan.

Shape acordado en openspec/changes/reportes-ventas-prediccion/design.md 1.1 y
1.2, y `comparacion` en openspec/changes/reportes-ventas-modelos-comparados/
design.md 1.2 y 1.3. El tipo TypeScript del front lo espeja campo a campo: si
cambia un campo aqui, hay que cambiarlo alla.
"""

from typing import Annotated, Any, Literal

from pydantic import AfterValidator, AwareDatetime, BaseModel, Field, StringConstraints, field_validator

# \z y no $: $ acepta un salto de linea final.
Mes = Annotated[str, StringConstraints(pattern=r"^\d{4}-(0[1-9]|1[0-2])\z")]
Tipo = Literal["servicio", "producto"]
Monto = Annotated[int, Field(ge=0)]
# En el orden en que se listan: design.md 1.2 exige ese orden en `motivos`.
MotivoFiabilidad = Literal[
    "historia_insuficiente", "sin_estacionalidad", "historia_real_corta", "usa_datos_sinteticos",
]
IdModelo = Literal["naive_estacional", "estadistico", "lstm", "tcn"]
# Orden obligatorio de `modelos`, en la fila y en la respuesta: tambien es el
# orden de simplicidad con que se desempata el ganador (design.md 3.5).
ORDEN_MODELOS: tuple[IdModelo, ...] = ("naive_estacional", "estadistico", "lstm", "tcn")
MotivoLectura = Literal["sin_resultados", "lectura_fallida"]
MotivoModelo = Literal[
    "historia_insuficiente", "sin_resultados", "lectura_fallida", "obsoleto", "artefacto_invalido", "valores_invalidos",
]
Porcentaje = Annotated[float, Field(ge=0, allow_inf_nan=False)]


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


class ResultadosGuardados(BaseModel):
    # Cada modelo se valida aparte (ModeloGuardado): uno con valores invalidos
    # degrada solo ese modelo, no la fila. rmse, direccion y busqueda se ignoran.
    modelos: list[dict[str, Any]]

    @field_validator("modelos")
    @classmethod
    def _cuatro_en_orden(cls, modelos: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if tuple(m.get("id") for m in modelos) != ORDEN_MODELOS:
            raise ValueError("modelos debe tener los 4 id, sin repetir y en orden")
        return modelos


class FilaEntrenamiento(BaseModel):
    """Ultima fila de entrenamientos_ventas (design.md 1.2). No cumplirlo es artefacto_invalido."""
    entrenado_en: AwareDatetime
    semilla: int
    version: str
    corte: Mes
    serie_huella: str
    resultados: ResultadosGuardados


class ModeloGuardado(BaseModel):
    """Un elemento de resultados.modelos. Se valida en modo estricto: "NaN" o "812345" no son un MAE."""
    mae: Monto | None
    mape: Porcentaje | None
    # estadistico no lo trae: la API usa el que calcula en vivo.
    pronostico: list["MesPronostico"] = []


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


class VentanaBacktest(BaseModel):
    primer_origen: Mes  # corte - 12
    ultimo_origen: Mes  # corte - 6
    horizonte_meses: Literal[6]
    puntos: Literal[42]  # 7 origenes x 6 meses


class ModeloComparado(BaseModel):
    id: IdModelo
    tipo: Literal["linea_base", "neuronal"]
    # ok = se muestra; degradado = habia resultado y se descarto; no_disponible = no habia nada.
    estado: Literal["ok", "degradado", "no_disponible"]
    motivo: MotivoModelo | None  # null si y solo si estado = ok
    mae: Monto | None
    mape: Porcentaje | None
    pronostico: list[MesPronostico]


class ComparacionModelos(BaseModel):
    modelo_ganador: IdModelo
    criterio: Literal["menor_mae", "sin_comparacion"]
    # De la fila leida; null si no hay fila valida.
    entrenado_en: str | None
    semilla: int | None
    version: str | None
    ventana_backtest: VentanaBacktest | None
    modelos: list[ModeloComparado] = Field(min_length=4, max_length=4)


class CalculoVentas(BaseModel):
    """Lo que calcula reportes_ventas.generar. services/ml/ lo importa para el backtest (design.md 7, D4)."""
    generado_en: str
    ultimo_mes_cerrado: Mes
    fiabilidad: Fiabilidad
    historico: list[MesHistorico] = Field(max_length=36)
    pronostico: list[MesPronostico]
    mejores_meses: list[IndiceMes]
    peores_meses: list[IndiceMes]
    por_item: list[VentaItem]
    a_reponer: list[ProductoAReponer]


class ReporteVentas(CalculoVentas):
    # Obligatorio y aditivo: ningun campo de CalculoVentas cambia (design.md 1.3).
    comparacion: ComparacionModelos
