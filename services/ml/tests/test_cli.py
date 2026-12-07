"""Linea de comandos: --fuente obligatoria, artefacto JSON local y ningun secreto en la salida.

`ejecutar` se sustituye por un resultado fijo: la corrida completa tarda decenas
de minutos y se ejecuta aparte (README.md). Aqui se prueba lo que hace la CLI
alrededor de ella.
"""

import json
import re
import subprocess
from pathlib import Path

import pytest

from ventas_ml import __main__ as cli
from ventas_ml.backtest import HistoriaInsuficiente, MODELOS

ML = Path(__file__).resolve().parents[1]
SECRETO = "valor-de-prueba-que-no-debe-salir-0123"


def _resultados():
    modelos = [{"id": m, "mae": 1000, "rmse": 1200, "mape": 1.5,
                "direccion": {"precision": 0.5, "recall": 0.5, "f1": 0.5, "pares": 42}} for m in MODELOS]
    intentos = [{"n": n, "estado": "ok", "mae_interno": 900, "parametros": {}} for n in range(20)]
    return {"modelos": modelos, "busqueda": {"ventana": {}, "lstm": {"elegido": 0, "intentos": intentos},
                                             "tcn": {"elegido": 0, "intentos": intentos}}}, "a" * 64


@pytest.fixture
def salidas(tmp_path, monkeypatch):
    monkeypatch.setattr(cli, "SALIDAS", tmp_path / "salidas")  # inexistente: la CLI la crea
    monkeypatch.setattr(cli, "DOCUMENTO", tmp_path / "docs" / "tabla-conjunta.md")
    return tmp_path


@pytest.mark.parametrize("argumentos", [[], ["--fuente", "otra"]])
def test_sin_fuente_valida(salidas, argumentos):
    with pytest.raises(SystemExit) as salida:
        cli.main(argumentos)
    assert salida.value.code != 0
    assert not any(salidas.iterdir())


def test_supabase_aun_no_implementada(salidas, monkeypatch):
    monkeypatch.setattr(cli, "ejecutar", lambda *a: pytest.fail("no debe entrenar"))
    assert cli.main(["--fuente", "supabase"]) != 0
    assert not any(salidas.iterdir())


def test_historia_corta_no_escribe(salidas, monkeypatch):
    def falla(*a):
        raise HistoriaInsuficiente("historico tiene 30 meses")
    monkeypatch.setattr(cli, "ejecutar", falla)
    assert cli.main(["--fuente", "sintetica"]) == 1
    assert not any(salidas.iterdir())


def test_corrida_sintetica_escribe_json(salidas, monkeypatch, capsys):
    for variable in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ACCESS_TOKEN"):
        monkeypatch.setenv(variable, SECRETO)
    monkeypatch.setattr(cli, "ejecutar", lambda *a: _resultados())
    assert cli.main(["--fuente", "sintetica"]) == 0

    [ruta] = list((salidas / "salidas").iterdir())
    texto = ruta.read_text(encoding="utf-8")
    artefacto = json.loads(texto)
    assert set(artefacto) == {"entrenado_en", "semilla", "version", "corte", "serie_huella", "resultados", "fuente"}
    assert (artefacto["fuente"], artefacto["corte"], artefacto["semilla"]) == ("sintetica", "2026-11", 20261206)
    assert [m["id"] for m in artefacto["resultados"]["modelos"]] == list(MODELOS)
    for parte in ("python ", "torch ", "optuna "):
        assert parte in artefacto["version"]
    # El commit corto tambien es obligatorio; "commit desconocido" lo omitiria en silencio.
    assert re.search(r"; [0-9a-f]{7,}(\+cambios)?$", artefacto["version"])
    salida = capsys.readouterr()
    assert str(ruta) in salida.out
    for contenido in (texto, salida.out, salida.err, (salidas / "docs" / "tabla-conjunta.md").read_text()):
        assert SECRETO not in contenido


def test_salidas_fuera_de_git():
    resultado = subprocess.run(["git", "check-ignore", "-q", "salidas/x.json"], cwd=ML)
    assert resultado.returncode == 0
