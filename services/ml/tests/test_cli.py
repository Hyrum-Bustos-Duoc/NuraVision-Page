"""Linea de comandos: --fuente obligatoria, artefacto JSON local y ningun secreto en la salida.

`ejecutar` se sustituye por un resultado fijo: la corrida completa tarda decenas
de minutos y se ejecuta aparte (README.md). Aqui se prueba lo que hace la CLI
alrededor de ella.
"""

import io
import json
import re
import subprocess
import urllib.error
from datetime import date
from pathlib import Path

import pytest

from ventas_ml import __main__ as cli
from ventas_ml import fuente_supabase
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


# --- --fuente supabase: HTTP sustituido en fuente_supabase._ABRIR (sin red) ---

DESDE, HASTA = date(2023, 12, 1), date(2026, 11, 30)  # 36 meses cerrados hasta 2026-11
TOKEN, ANON, SERVICE = SECRETO + "-sesion", SECRETO + "-anon", SECRETO + "-service"


class _Respuesta:
    def __init__(self, cuerpo: bytes):
        self.cuerpo = cuerpo

    def read(self, n=-1):
        return self.cuerpo

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _meses_y_dias():
    """Un mes sintetico de 3.000.000 por mes, todo vendido el dia 1: cuadra por construccion."""
    meses, dias = [], []
    for i in range(36):
        mes = f"{2023 + (11 + i) // 12}-{(11 + i) % 12 + 1:02d}"
        meses.append({"mes": mes, "tipo": "servicio", "item_id": 1, "nombre": "x", "sintetico": True,
                      "unidades": 1, "monto": 3_000_000})
        dias.append({"dia": f"{mes}-01", "sintetico": True, "monto": 3_000_000})
    return meses, dias


@pytest.fixture
def supabase(salidas, monkeypatch):
    """Entorno completo y un servidor falso. `estado['respuestas']` decide por ruta: bytes o codigo HTTP."""
    monkeypatch.setenv("SUPABASE_URL", "https://proyecto.supabase.co/")
    monkeypatch.setenv("SUPABASE_ANON_KEY", ANON)
    monkeypatch.setenv("SUPABASE_ACCESS_TOKEN", TOKEN)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", SERVICE)
    monkeypatch.setattr(cli, "ventana", lambda ahora: (DESDE, HASTA))
    monkeypatch.setattr(cli, "ejecutar", lambda *a: _resultados())
    meses, dias = _meses_y_dias()
    estado = {"peticiones": [], "respuestas": {
        "/rest/v1/rpc/ventas_diarias": json.dumps(dias).encode(),
        "/rest/v1/rpc/ventas_mensuales": json.dumps(meses).encode(),
        "/rest/v1/entrenamientos_ventas": b"",
    }}

    def abrir(peticion, timeout):
        assert timeout > 0
        ruta = peticion.full_url.removeprefix("https://proyecto.supabase.co")
        estado["peticiones"].append((ruta, dict(peticion.header_items()), json.loads(peticion.data)))
        respuesta = estado["respuestas"][ruta]
        if isinstance(respuesta, int):
            cuerpo = io.BytesIO(json.dumps({"code": "XX000", "message": "fallo de prueba"}).encode())
            raise urllib.error.HTTPError(peticion.full_url, respuesta, "error", {}, cuerpo)
        return _Respuesta(respuesta)

    monkeypatch.setattr(fuente_supabase, "_ABRIR", abrir)
    return estado


def _sin_secretos(salidas, capsys):
    salida = capsys.readouterr()
    archivos = [p.read_text() for p in salidas.rglob("*") if p.is_file()]
    for contenido in (salida.out, salida.err, *archivos):
        assert SECRETO not in contenido
    return salida


@pytest.mark.parametrize("falta", ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_ACCESS_TOKEN"])
def test_supabase_sin_credenciales_de_lectura(supabase, salidas, monkeypatch, capsys, falta):
    monkeypatch.delenv(falta)
    monkeypatch.setattr(cli, "ejecutar", lambda *a: pytest.fail("no debe entrenar"))
    assert cli.main(["--fuente", "supabase"]) == 2
    assert supabase["peticiones"] == [] and not any(salidas.iterdir())
    assert falta in _sin_secretos(salidas, capsys).err


def test_supabase_url_en_claro_no_local(supabase, salidas, monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "http://proyecto.supabase.co")
    assert cli.main(["--fuente", "supabase"]) == 2
    assert supabase["peticiones"] == [] and not any(salidas.iterdir())


def test_supabase_lee_con_la_sesion_e_inserta_con_la_service_role(supabase, salidas, capsys):
    assert cli.main(["--fuente", "supabase"]) == 0
    lecturas, [(ruta, cabeceras, cuerpo)] = supabase["peticiones"][:2], supabase["peticiones"][2:]
    for _, cab, rango in lecturas:
        # es_staff() mira el JWT: la service role no sirve para leer (fuente_supabase.py).
        assert cab["Authorization"] == f"Bearer {TOKEN}" and cab["Apikey"] == ANON
        assert rango == {"p_desde": "2023-12-01", "p_hasta": "2026-11-30"}
    assert ruta == "/rest/v1/entrenamientos_ventas"
    assert cabeceras["Authorization"] == f"Bearer {SERVICE}" and cabeceras["Prefer"] == "return=minimal"
    assert set(cuerpo) == set(fuente_supabase.COLUMNAS) and "fuente" not in cuerpo
    assert cuerpo["corte"] == "2026-11" and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d", cuerpo["entrenado_en"])
    assert SECRETO not in json.dumps(cuerpo)
    # Insertada: no hay JSON local (design.md 1.2: un artefacto por corrida).
    assert [p.name for p in (salidas / "salidas").iterdir()] == ["tabla-conjunta.md"]
    _sin_secretos(salidas, capsys)


@pytest.mark.parametrize("sin_service_role", [False, True])
def test_supabase_documento_fuera_del_repo(supabase, salidas, monkeypatch, capsys, sin_service_role):
    # Cifras de ventas reales: nunca en docs/ (versionado), si en salidas/ (ignorada por git).
    if sin_service_role:
        monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY")
    assert cli.main(["--fuente", "supabase"]) == 0
    assert not (salidas / "docs").exists()
    documento = salidas / "salidas" / "tabla-conjunta.md"
    assert "Fuente: `supabase`" in documento.read_text(encoding="utf-8")
    assert f"documento: {documento}" in capsys.readouterr().out


def test_sintetica_documento_en_docs(salidas, monkeypatch):
    monkeypatch.setattr(cli, "ejecutar", lambda *a: _resultados())
    assert cli.main(["--fuente", "sintetica"]) == 0
    assert (salidas / "docs" / "tabla-conjunta.md").is_file()
    assert not (salidas / "salidas" / "tabla-conjunta.md").exists()


def test_supabase_sin_service_role_deja_json(supabase, salidas, monkeypatch, capsys):
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY")
    assert cli.main(["--fuente", "supabase"]) == 0
    assert [p[0] for p in supabase["peticiones"]] == ["/rest/v1/rpc/ventas_diarias", "/rest/v1/rpc/ventas_mensuales"]
    [ruta] = list((salidas / "salidas").glob("*.json"))
    assert json.loads(ruta.read_text())["fuente"] == "supabase"
    _sin_secretos(salidas, capsys)


@pytest.mark.parametrize("codigo", [401, 403, 500])
def test_supabase_insercion_fallida_deja_json(supabase, salidas, capsys, codigo):
    supabase["respuestas"]["/rest/v1/entrenamientos_ventas"] = codigo
    assert cli.main(["--fuente", "supabase"]) == 4
    [ruta] = list((salidas / "salidas").glob("*.json"))
    artefacto = json.loads(ruta.read_text())
    assert artefacto["fuente"] == "supabase" and len(artefacto["resultados"]["modelos"]) == 4
    assert f"HTTP {codigo}" in _sin_secretos(salidas, capsys).err


def test_supabase_error_inesperado_al_insertar_deja_json(supabase, salidas, monkeypatch):
    def revienta(*a):
        raise KeyError("inesperado")
    monkeypatch.setattr(fuente_supabase, "insertar", revienta)
    with pytest.raises(KeyError):
        cli.main(["--fuente", "supabase"])
    assert len(list((salidas / "salidas").iterdir())) == 1


@pytest.mark.parametrize("ruta", ["/rest/v1/rpc/ventas_diarias", "/rest/v1/rpc/ventas_mensuales"])
@pytest.mark.parametrize("respuesta", [401, 500, b"no es json", b'[{"dia": "2026-11-01", "sintetico": "si", "monto": 1}]'])
def test_supabase_lectura_fallida_no_entrena(supabase, salidas, monkeypatch, capsys, ruta, respuesta):
    supabase["respuestas"][ruta] = respuesta
    monkeypatch.setattr(cli, "ejecutar", lambda *a: pytest.fail("no debe entrenar"))
    assert cli.main(["--fuente", "supabase"]) == 3
    assert not any(salidas.iterdir())
    _sin_secretos(salidas, capsys)


def test_supabase_respuesta_vacia_es_historia_insuficiente(supabase, salidas, monkeypatch):
    supabase["respuestas"]["/rest/v1/rpc/ventas_diarias"] = b"[]"
    supabase["respuestas"]["/rest/v1/rpc/ventas_mensuales"] = b"[]"
    monkeypatch.setattr(cli, "ejecutar", lambda *a: pytest.fail("no debe entrenar"))
    assert cli.main(["--fuente", "supabase"]) == 1
    assert not any(salidas.iterdir())
    assert len(supabase["peticiones"]) == 2  # ni INSERT


def test_supabase_dias_que_no_cuadran_con_los_meses(supabase, salidas, monkeypatch, capsys):
    meses, dias = _meses_y_dias()
    dias[5]["monto"] += 1_000  # 1.000 pesos de mas en un mes de 31 dias
    supabase["respuestas"]["/rest/v1/rpc/ventas_diarias"] = json.dumps(dias).encode()
    monkeypatch.setattr(cli, "ejecutar", lambda *a: pytest.fail("no debe entrenar"))
    assert cli.main(["--fuente", "supabase"]) == 3
    assert not any(salidas.iterdir())
    assert "2024-05" in capsys.readouterr().err
