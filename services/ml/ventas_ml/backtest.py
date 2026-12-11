"""Backtest de origen rodante, lineas base y metricas (design.md §3). Sin torch.

Un `Predictor` recibe un origen `o` (mes entero) y devuelve los montos
mensuales previstos para `o+1 … o+6`. Es responsabilidad de cada predictor no
mirar datos posteriores al ultimo dia de `o`; los tests de no fuga lo
comprueban perturbando lo posterior.
"""

import math
import statistics
from collections.abc import Callable
from datetime import datetime

from .puente_api import MAX_MESES, ZONA, FilaVenta, generar
from .serie import Serie, primer_dia, texto

HORIZONTE = 6
Z_80 = 1.2816
# Orden de simplicidad para el desempate (design.md §3.5) y orden del artefacto (1.2).
MODELOS = ("naive_estacional", "estadistico", "lstm", "tcn")
MARGEN_GANADOR = 0.01

Predictor = Callable[[int], list[float]]


class HistoriaInsuficiente(Exception):
    pass


def origenes(ultimo: int, desde: int, hasta: int) -> list[int]:
    """`U−desde … U−hasta`: backtest (12, 6) o busqueda (24, 18)."""
    return list(range(ultimo - desde, ultimo - hasta + 1))


def filas_sinteticas(serie: Serie) -> list[FilaVenta]:
    """Una fila mensual `sintetico = true` por mes, como las de ventas_mensuales de 0027."""
    return [
        FilaVenta(mes=texto(m), tipo="servicio", item_id=1, nombre="sintetico", sintetico=True,
                  unidades=1, monto=monto)
        for m, monto in sorted(serie.por_mes().items())
    ]


def _reporte(filas: list[FilaVenta], ultimo: int):
    """La logica de la API con las filas <= `ultimo` y el reloj en el primer instante del mes siguiente."""
    tope = texto(ultimo)
    ahora = datetime.combine(primer_dia(ultimo + 1), datetime.min.time(), tzinfo=ZONA)
    return generar([f for f in filas if f.mes <= tope], [], ahora)


def historico(filas: list[FilaVenta], ultimo: int) -> list[tuple[str, int]]:
    """`historico[].monto_modelo` de la API al cierre de `ultimo`. Es la verdad del backtest (§2.1)."""
    serie = [(h.mes, h.monto_modelo) for h in _reporte(filas, ultimo).historico]
    if len(serie) < MAX_MESES:
        raise HistoriaInsuficiente(f"historico tiene {len(serie)} meses; se necesitan {MAX_MESES}")
    return serie


def estadistico(filas: list[FilaVenta]) -> Predictor:
    return lambda o: [p.monto for p in _reporte(filas, o).pronostico]


def naive_estacional(verdad: dict[int, int]) -> Predictor:
    return lambda o: [verdad[o + h - 12] for h in range(1, HORIZONTE + 1)]


def backtest(predictor: Predictor, orig: list[int]) -> dict[int, list[float]]:
    return {o: predictor(o) for o in orig}


def _redondear(valor: float) -> int:
    # Mitad hacia arriba, como la API.
    return math.floor(valor + 0.5)


def metricas(predicciones: dict[int, list[float]], verdad: dict[int, int]) -> dict:
    """MAE (rige), RMSE y MAPE sobre los pares (origen, mes) (design.md §3.3)."""
    pares = [(verdad[o + h], p) for o, fila in predicciones.items() for h, p in enumerate(fila, start=1)]
    errores = [real - previsto for real, previsto in pares]
    relativos = [abs(real - previsto) / real for real, previsto in pares if real > 0]
    return {
        "mae": _redondear(statistics.fmean(abs(e) for e in errores)),
        "rmse": _redondear(math.sqrt(statistics.fmean(e * e for e in errores))),
        "mape": round(statistics.fmean(relativos) * 100, 2) if relativos else None,
    }


def direccion(predicciones: dict[int, list[float]], verdad: dict[int, int]) -> dict:
    """Precision/recall/F1 de «el mes siguiente sube» (design.md §3.4). Empate = no sube."""
    vp = fp = fn = pares = 0
    for o, fila in predicciones.items():
        for h, previsto in enumerate(fila, start=1):
            real_sube = verdad[o + h] > verdad[o + h - 1]
            prev_sube = previsto > (verdad[o] if h == 1 else fila[h - 2])
            vp += real_sube and prev_sube
            fp += prev_sube and not real_sube
            fn += real_sube and not prev_sube
            pares += 1
    precision = vp / (vp + fp) if vp + fp else None
    recall = vp / (vp + fn) if vp + fn else None
    if precision is None or recall is None:
        f1 = None
    else:
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {
        "precision": None if precision is None else round(precision, 2),
        "recall": None if recall is None else round(recall, 2),
        "f1": None if f1 is None else round(f1, 2),
        "pares": pares,
    }


def ganador(maes: dict[str, int | None]) -> str | None:
    """Menor MAE; si otro mas simple esta a menos del 1 % del menor, gana el mas simple (§3.5).

    Lo decide la API con los modelos que sobreviven a su validacion; aqui solo
    se usa para el documento de la tabla conjunta. None = sin comparacion.
    """
    validos = {m: v for m, v in maes.items() if v is not None}
    if not validos:
        return None
    menor = min(validos.values())
    # `== menor` cubre el MAE 0: ningun margen es estrictamente menor que 0 y next() se agotaria.
    return next(m for m in MODELOS if m in validos and (validos[m] == menor or validos[m] - menor < MARGEN_GANADOR * menor))


def rango(predicciones: dict[int, list[float]], verdad: dict[int, int], pronostico: list[float],
          ultimo: int) -> list[dict]:
    """Pronostico final con rango del 80 % por horizonte, desde los errores del backtest (§3.6)."""
    meses = []
    for h, monto in enumerate(pronostico, start=1):
        # Un previsto de 0 no define error relativo; se omite ese origen.
        relativos = [verdad[o + h] / fila[h - 1] - 1 for o, fila in predicciones.items() if fila[h - 1] > 0]
        sigma = statistics.pstdev(relativos) if len(relativos) >= 2 else 0.0
        meses.append({
            "mes": texto(ultimo + h),
            "monto": _redondear(monto),
            "monto_min": _redondear(max(0.0, monto * (1 - Z_80 * sigma))),
            "monto_max": _redondear(monto * (1 + Z_80 * sigma)),
        })
    return meses
