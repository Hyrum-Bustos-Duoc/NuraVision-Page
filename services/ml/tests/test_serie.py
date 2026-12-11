"""Fuente sintetica reproducible, huella de la serie y entorno aislado."""

import statistics
from datetime import date, timedelta
from pathlib import Path

import numpy as np

from comun import U
from ventas_ml import puente_api
from ventas_ml.backtest import filas_sinteticas, historico
from ventas_ml.serie import huella, sintetica

ML = Path(__file__).resolve().parents[1]


def test_forma_de_la_serie(serie):
    assert len(serie.montos) == 1826
    assert serie.inicio == date(2021, 12, 1)
    assert serie.inicio + timedelta(days=1825) == date(2026, 11, 30)
    assert np.all(serie.montos >= 0) and np.all(serie.montos == np.floor(serie.montos))
    assert 100_000 <= serie.montos.mean() <= 200_000

    fechas = [serie.inicio + timedelta(days=i) for i in range(len(serie.montos))]
    por_dia = [statistics.fmean(m for d, m in zip(fechas, serie.montos) if d.weekday() == w) for w in range(7)]
    por_mes = [statistics.fmean(m for d, m in zip(fechas, serie.montos) if d.month == k) for k in range(1, 13)]
    assert max(por_dia) >= 1.3 * min(por_dia)
    assert max(por_mes) >= 1.2 * min(por_mes)

    grupos: dict[tuple, set] = {}
    for d, m in zip(fechas, serie.montos):
        grupos.setdefault((d.year, d.month, d.weekday()), set()).add(m)
    assert all(len(montos) > 1 for montos in grupos.values())


def test_misma_semilla_misma_serie(serie):
    otra = sintetica()
    assert np.array_equal(serie.montos, otra.montos)
    assert huella(historico(filas_sinteticas(serie), U)) == huella(historico(filas_sinteticas(otra), U))


def test_huella_vector_fijo():
    assert huella([("2023-12", 4100000), ("2024-01", 3900000)]) == \
        "8fffdce1afe2f1c56eae5859643bf6f7f8ea38dac91b3d3f5cb49f4660049094"


def test_huella_cambia_con_un_peso():
    base = [("2023-12", 4100000), ("2024-01", 3900000)]
    otra = huella([("2023-12", 4100001), ("2024-01", 3900000)])
    assert otra != huella(base)
    assert len(otra) == 64 and otra == otra.lower()


def test_estadistico_es_el_de_la_api_no_una_copia():
    from app.services import reportes_ventas
    assert puente_api.generar is reportes_ventas.generar
    # Un paquete `app` propio taparia al de la API (tasks.md 1.1).
    assert not (ML / "app").exists()


def test_solo_el_puente_importa_la_api():
    importadores = [p.name for p in (ML / "ventas_ml").glob("*.py")
                    if "from app" in p.read_text(encoding="utf-8") or "import app" in p.read_text(encoding="utf-8")]
    assert importadores == ["puente_api.py"]


def test_hasta_antes_del_inicio_no_devuelve_dias():
    serie = sintetica()
    assert len(serie.hasta(serie.inicio - timedelta(days=1))) == 0
    assert len(serie.hasta(serie.inicio - timedelta(days=400))) == 0
    assert len(serie.hasta(serie.inicio)) == 1
