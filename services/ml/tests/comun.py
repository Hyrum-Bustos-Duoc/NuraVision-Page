"""Constantes y ayudas comunes de los tests.

Escenarios de openspec/changes/reportes-ventas-modelos-comparados/specs/comparacion-modelos-ventas/spec.md.
"""

from datetime import date

from ventas_ml.backtest import filas_sinteticas, historico
from ventas_ml.serie import Serie, mes_de

U = mes_de(date(2026, 11, 1))
ORIGEN = mes_de(date(2025, 11, 1))
CORTE = date(2025, 11, 30)


def perturbar(serie: Serie, desde: date) -> Serie:
    """x10 todas las ventas diarias posteriores a `desde`: la perturbacion de la spec."""
    montos = serie.montos.copy()
    montos[serie.indice(desde) + 1:] *= 10
    return Serie(serie.inicio, montos)


def verdad_de(serie: Serie) -> dict[int, int]:
    return {int(m[:4]) * 12 + int(m[5:]) - 1: v for m, v in historico(filas_sinteticas(serie), U)}
