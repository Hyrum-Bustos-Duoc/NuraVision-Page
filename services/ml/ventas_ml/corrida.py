"""Una corrida completa: busqueda → backtest → pronostico final → `resultados` (design.md 1.2)."""

from .backtest import (
    HORIZONTE, backtest, direccion, estadistico, historico, metricas, naive_estacional, origenes, rango,
)
from .busqueda import buscar, ventana
from .puente_api import FilaVenta
from .redes import EntrenamientoFallido, predictor
from .serie import Serie, huella


def _medido(id_modelo: str, predicciones: dict, verdad: dict) -> dict:
    return {"id": id_modelo, **metricas(predicciones, verdad), "direccion": direccion(predicciones, verdad)}


def _fallido(id_modelo: str) -> dict:
    return {"id": id_modelo, "mae": None, "rmse": None, "mape": None, "direccion": None, "pronostico": []}


def ejecutar(serie: Serie, filas: list[FilaVenta], ultimo: int, informar=print) -> tuple[dict, str]:
    """(resultados, serie_huella). Lanza HistoriaInsuficiente antes de entrenar nada."""
    hist = historico(filas, ultimo)
    verdad = {int(m[:4]) * 12 + int(m[5:]) - 1: monto for m, monto in hist}
    orig = origenes(ultimo, 12, HORIZONTE)

    naive = naive_estacional(verdad)
    preds = backtest(naive, orig)
    modelos = [{**_medido("naive_estacional", preds, verdad), "pronostico": rango(preds, verdad, naive(ultimo), ultimo)},
               # Sin pronostico: la API sirve el suyo en vivo (design.md 1.2).
               _medido("estadistico", backtest(estadistico(filas), orig), verdad)]
    informar(f"lineas base: naive mae {modelos[0]['mae']:,}, estadistico mae {modelos[1]['mae']:,}")

    busqueda = {"ventana": ventana(ultimo)}
    for red in ("lstm", "tcn"):
        informar(f"busqueda {red}")
        busqueda[red] = buscar(red, serie, verdad, ultimo, informar)
        elegido = busqueda[red]["elegido"]
        if elegido is None:
            modelos.append(_fallido(red))
            continue
        prediccion = predictor(red, busqueda[red]["intentos"][elegido]["parametros"], serie)
        try:
            preds = backtest(prediccion, orig)
            final = prediccion(ultimo)
        except EntrenamientoFallido as error:
            informar(f"{red}: fallo al reentrenar la configuracion elegida ({error})")
            modelos.append(_fallido(red))
            continue
        modelos.append({**_medido(red, preds, verdad), "pronostico": rango(preds, verdad, final, ultimo)})
        informar(f"{red}: elegido {elegido}, mae {modelos[-1]['mae']:,}")

    return {"modelos": modelos, "busqueda": busqueda}, huella(hist)
