"""Tabla conjunta ventas + CNN de salud: cifras trazables, sin ranking, sin test no oficial."""

import re
from pathlib import Path

import pytest

from ventas_ml.backtest import MODELOS
from ventas_ml.tabla_conjunta import AVISOS_SALUD, CIFRAS_SALUD, generar_documento

DOCS = Path(__file__).resolve().parents[2] / "vision" / "docs"


def _seccion(archivo: str, titulo: str) -> str:
    texto = (DOCS / archivo).read_text(encoding="utf-8")
    inicio = texto.index(f"\n## {titulo}\n")
    fin = texto.find("\n## ", inicio + 1)
    return texto[inicio: fin if fin >= 0 else None]


def _plano(texto: str) -> str:
    return " ".join(texto.replace("\n>", "\n").split())


def _artefacto(fuente: str) -> dict:
    modelos = [{"id": m, "mae": 812345 + i, "rmse": 990210, "mape": 6.12,
                "direccion": {"precision": 0.71, "recall": 0.62, "f1": 0.66, "pares": 42}}
               for i, m in enumerate(MODELOS)]
    intento = {"n": 0, "estado": "ok", "mae_interno": 812000, "parametros": {"capas": 1}}
    return {"entrenado_en": "2026-12-06T23:00:00-03:00", "semilla": 20261206, "version": "python 3.14.4",
            "corte": "2026-11", "serie_huella": "a" * 64, "fuente": fuente,
            "resultados": {"modelos": modelos, "busqueda": {"lstm": {"elegido": 0, "intentos": [intento]},
                                                            "tcn": {"elegido": None, "intentos": []}}}}


@pytest.mark.parametrize(("modelo", "metrica", "valor", "archivo", "seccion"), CIFRAS_SALUD)
def test_cifras_del_cnn_trazables(modelo, metrica, valor, archivo, seccion):
    assert valor in _seccion(archivo, seccion)
    assert f"| {valor} | `{archivo}`, «{seccion}» |" in generar_documento(_artefacto("sintetica"), 1826)


@pytest.mark.parametrize(("aviso", "archivo"), AVISOS_SALUD)
def test_avisos_literales(aviso, archivo):
    assert _plano(aviso) in _plano((DOCS / archivo).read_text(encoding="utf-8"))


def test_test_no_oficial_excluido():
    tabla = _seccion("experimentos-cabeza.md", "Tabla comparativa (media ± desviacion entre 5 semillas)")
    # Solo la primera tabla de la seccion (la segunda es de recall por clase).
    primera = tabla[tabla.index("\n|"):].split("\n\n")[0]
    filas = [f.split("|")[1:-1] for f in primera.strip().splitlines()]
    cabecera = [c.strip() for c in filas[0]]
    columnas_test = [i for i, c in enumerate(cabecera) if c.startswith("test ")]
    assert len(columnas_test) == 4
    cifras = {re.match(r"\s*([\d.]+)", fila[i]).group(1) for fila in filas[2:] for i in columnas_test}
    documento = generar_documento(_artefacto("sintetica"), 1826)
    assert not [c for c in cifras if c in documento]


def test_sin_ranking_entre_tareas():
    documento = generar_documento(_artefacto("sintetica"), 1826)
    assert "no son comparables" in documento
    tablas = [b for b in documento.split("\n\n") if b.startswith("|")]
    assert len(tablas) == 2
    for tabla in tablas:
        con_ventas = any(n in tabla for n in ("Naive estacional", "LSTM", "TCN", "Estadistico"))
        con_cnn = any(c[0] in tabla for c in CIFRAS_SALUD)
        assert con_ventas != con_cnn


def test_aviso_sintetico():
    assert "demuestra que el metodo de comparacion funciona" in generar_documento(_artefacto("sintetica"), 1826)
    assert "demuestra que el metodo" not in generar_documento(_artefacto("supabase"), 1826)


def test_version_no_reproducible():
    artefacto = _artefacto("sintetica")
    assert "Version no reproducible" not in generar_documento(artefacto, 1826)
    artefacto["version"] = "python 3.14.4; torch 2.9.0; optuna 4.5.0; b807620+cambios"
    documento = generar_documento(artefacto, 1826)
    assert "**Version no reproducible:** la corrida se hizo con cambios sin commitear" in documento
    assert "`cd services/ml && .venv/bin/python -m ventas_ml --fuente sintetica`" in documento
