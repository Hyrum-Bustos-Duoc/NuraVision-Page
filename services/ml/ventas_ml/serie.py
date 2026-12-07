"""Serie diaria de ventas, fuente sintetica y huella (design.md §1.4 y §2.2).

Meses como entero `año * 12 + (mes - 1)`, igual que la API: restar meses es
restar enteros. Se reimplementan aqui las dos conversiones (dos lineas) en
vez de importar las funciones privadas `_mes`/`_texto` de la API.
"""

import hashlib
import math
from dataclasses import dataclass
from datetime import date, timedelta

import numpy as np

SEMILLA = 20261206


def mes_de(d: date) -> int:
    return d.year * 12 + d.month - 1


def texto(mes: int) -> str:
    return f"{mes // 12:04d}-{mes % 12 + 1:02d}"


def primer_dia(mes: int) -> date:
    return date(mes // 12, mes % 12 + 1, 1)


def ultimo_dia(mes: int) -> date:
    return primer_dia(mes + 1) - timedelta(days=1)


@dataclass(frozen=True)
class Serie:
    """Ventas diarias consecutivas desde `inicio`; un dia sin ventas vale 0."""

    inicio: date
    montos: np.ndarray  # float64, un valor por dia

    def indice(self, d: date) -> int:
        return (d - self.inicio).days

    def hasta(self, d: date) -> np.ndarray:
        """Dias <= d. Es la unica puerta de las redes a los datos: el corte de no fuga vive aqui."""
        # max(0, ...): con d anterior a `inicio` el corte seria negativo y contaria desde el final.
        return self.montos[: max(0, self.indice(d) + 1)]

    def por_mes(self) -> dict[int, int]:
        totales: dict[int, int] = {}
        for i, monto in enumerate(self.montos):
            m = mes_de(self.inicio + timedelta(days=i))
            totales[m] = totales.get(m, 0) + int(monto)
        return totales


def sintetica() -> Serie:
    """1.826 dias del 2021-12-01 al 2026-11-30: nivel x semana x año x ruido, sin tendencia.

    Factores elegidos para cumplir los criterios observables de design.md §2.2
    con holgura: sabado / domingo = 2,3 (pide >= 1,3) y diciembre / junio ~ 1,5
    (pide >= 1,2). Pico en diciembre: fiestas, como la historia de 0027.
    """
    inicio, fin = date(2021, 12, 1), date(2026, 11, 30)
    n = (fin - inicio).days + 1
    azar = np.random.default_rng(SEMILLA)
    semana = np.array([0.80, 0.90, 0.95, 1.05, 1.25, 1.40, 0.60])  # lunes..domingo
    semana = semana / semana.mean()
    montos = np.empty(n)
    ruido = azar.normal(1.0, 0.15, n)
    for i in range(n):
        d = inicio + timedelta(days=i)
        # Coseno con maximo a mediados de diciembre (dia 350 del año).
        anual = 1 + 0.2 * math.cos(2 * math.pi * (d.timetuple().tm_yday - 350) / 365.25)
        montos[i] = max(0.0, 150_000 * semana[d.weekday()] * anual * ruido[i])
    return Serie(inicio, np.floor(montos + 0.5))


def huella(historico: list[tuple[str, int]]) -> str:
    """sha256 de `YYYY-MM,monto_modelo` por linea, unidas con \\n y sin salto final (design.md §1.4)."""
    texto_serie = "\n".join(f"{mes},{monto}" for mes, monto in historico)
    return hashlib.sha256(texto_serie.encode("utf-8")).hexdigest()
