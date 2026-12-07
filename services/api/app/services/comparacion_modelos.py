"""Campo `comparacion` de GET /reportes/ventas: valida la ultima corrida guardada y elige ganador.

Referencia: openspec/changes/reportes-ventas-modelos-comparados/design.md 1.2,
1.3, 1.4, 3.5 y 5. Funcion pura como reportes_ventas: la fila llega ya leida.
Nada de aqui lanza: todo problema con la fila degrada modelos, nunca el reporte.

La API no entrena ni importa services/ml/: solo valida lo que el script guardo
y lo compara con la serie que el panel muestra hoy.
"""

import hashlib
from typing import Any, Literal

from pydantic import ValidationError

from ..schemas.reportes import (
    ORDEN_MODELOS, CalculoVentas, ComparacionModelos, FilaEntrenamiento, IdModelo, MesHistorico, ModeloComparado,
    ModeloGuardado, MotivoLectura, MotivoModelo, VentanaBacktest,
)
from .reportes_ventas import HORIZONTE, _mes, _texto

NEURONALES = {"lstm", "tcn"}
# Una red tiene que mejorar en al menos 1 % para ganar a uno mas simple (design.md 3.5).
DESEMPATE = 0.01
NO_DISPONIBLE = {"sin_resultados", "lectura_fallida", "historia_insuficiente"}


def huella(historico: list[MesHistorico]) -> str:
    """sha256 de `YYYY-MM,monto_modelo` por mes, unidas con \\n y sin salto final (design.md 1.4).

    El script de services/ml/ la calcula con su propio codigo; ambos se prueban
    con el mismo vector fijo.
    """
    texto = "\n".join(f"{h.mes},{h.monto_modelo}" for h in historico)
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()


def comparar(calculo: CalculoVentas, lectura: dict[str, Any] | MotivoLectura) -> ComparacionModelos:
    fila, motivo = _fila_vigente(calculo, lectura)
    guardados = {m["id"]: m for m in fila.resultados.modelos} if fila is not None and motivo is None else {}
    ultimo = _mes(calculo.ultimo_mes_cerrado)
    meses = [_texto(ultimo + h) for h in range(1, HORIZONTE + 1)]
    modelos = [
        _estadistico(calculo, guardados.get(id_)) if id_ == "estadistico"
        else _guardado(id_, guardados.get(id_), motivo, meses)
        for id_ in ORDEN_MODELOS
    ]
    ganador, criterio = _ganador(modelos)
    ventana = None
    if fila is not None:
        corte = _mes(fila.corte)
        ventana = VentanaBacktest(primer_origen=_texto(corte - 12), ultimo_origen=_texto(corte - 6),
                                  horizonte_meses=6, puntos=42)
    return ComparacionModelos(
        modelo_ganador=ganador,
        criterio=criterio,
        # Una fila obsoleta es valida: se informa cuando se entreno, aunque no se usen sus valores.
        entrenado_en=fila.entrenado_en.isoformat() if fila else None,
        semilla=fila.semilla if fila else None,
        version=fila.version if fila else None,
        ventana_backtest=ventana,
        modelos=modelos,
    )


def _fila_vigente(
    calculo: CalculoVentas, lectura: dict[str, Any] | MotivoLectura,
) -> tuple[FilaEntrenamiento | None, MotivoModelo | None]:
    """(fila valida o None, motivo por el que los modelos guardados no valen, o None)."""
    if isinstance(lectura, str):
        return None, lectura
    try:
        fila = FilaEntrenamiento.model_validate(lectura)
    except ValidationError:
        return None, "artefacto_invalido"
    # Por huella y no por antiguedad (design.md 5): caduca al cerrar el mes y al
    # corregir una venta de un mes cerrado, y no antes.
    if fila.serie_huella != huella(calculo.historico):
        return fila, "obsoleto"
    return fila, None


def _sin_valores(id_: IdModelo, motivo: MotivoModelo) -> ModeloComparado:
    return ModeloComparado(
        id=id_, tipo=_tipo(id_), estado="no_disponible" if motivo in NO_DISPONIBLE else "degradado",
        motivo=motivo, mae=None, mape=None, pronostico=[],
    )


def _tipo(id_: IdModelo) -> Literal["linea_base", "neuronal"]:
    return "neuronal" if id_ in NEURONALES else "linea_base"


def _validar(crudo: dict[str, Any] | None) -> ModeloGuardado | None:
    if crudo is None:
        return None
    try:
        # Estricto: un "NaN", un "812345" o un true no son un MAE en CLP.
        return ModeloGuardado.model_validate(crudo, strict=True)
    except ValidationError:
        return None


def _estadistico(calculo: CalculoVentas, crudo: dict[str, Any] | None) -> ModeloComparado:
    """Pronostico en vivo (el mismo que el de primer nivel); MAE y MAPE de la fila solo si es vigente y valida."""
    if not calculo.pronostico:
        return _sin_valores("estadistico", "historia_insuficiente")
    # Si sus metricas guardadas no valen, sigue ok sin metricas: su pronostico
    # no depende de la fila (design.md 5, columna estadistico).
    guardado = _validar(crudo)
    return ModeloComparado(
        id="estadistico", tipo="linea_base", estado="ok", motivo=None,
        mae=guardado.mae if guardado else None,
        mape=round(guardado.mape, 2) if guardado and guardado.mape is not None else None,
        pronostico=calculo.pronostico,
    )


def _guardado(
    id_: IdModelo, crudo: dict[str, Any] | None, motivo: MotivoModelo | None, meses: list[str],
) -> ModeloComparado:
    if motivo is not None:
        return _sin_valores(id_, motivo)
    guardado = _validar(crudo)
    # mae null = el modelo fallo al entrenar (design.md 1.2): no hay nada que mostrar.
    if (
        guardado is None
        or guardado.mae is None
        or [p.mes for p in guardado.pronostico] != meses
        or any(not p.monto_min <= p.monto <= p.monto_max for p in guardado.pronostico)
    ):
        return _sin_valores(id_, "valores_invalidos")
    return ModeloComparado(
        id=id_, tipo=_tipo(id_), estado="ok", motivo=None, mae=guardado.mae,
        mape=round(guardado.mape, 2) if guardado.mape is not None else None,
        pronostico=guardado.pronostico,
    )


def _ganador(modelos: list[ModeloComparado]) -> tuple[IdModelo, Literal["menor_mae", "sin_comparacion"]]:
    """Menor MAE entre los ok; a menos del 1 % del menor, gana el mas simple (design.md 3.5)."""
    candidatos = [m for m in modelos if m.estado == "ok" and m.mae is not None]
    if not candidatos:
        return "estadistico", "sin_comparacion"
    menor = min(m.mae for m in candidatos)
    # `modelos` va en ORDEN_MODELOS, de mas simple a mas complejo: el primero dentro del margen gana.
    # `== menor` cubre el MAE 0, donde ningun margen es estrictamente menor que 0.
    ganador = next(m for m in candidatos if m.mae == menor or m.mae - menor < DESEMPATE * menor)
    return ganador.id, "menor_mae"
