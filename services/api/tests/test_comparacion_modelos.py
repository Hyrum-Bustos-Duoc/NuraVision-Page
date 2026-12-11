"""Campo `comparacion` de GET /reportes/ventas: huella, validacion, ganador y degradacion.

Escenarios de openspec/changes/reportes-ventas-modelos-comparados/specs/
comparacion-modelos-ventas/spec.md («Huella de la serie», «Comparacion en el
endpoint», «Degradacion sin errores» y la parte de «Metricas y ganador» que
aplica la API). La tabla entrenamientos_ventas se simula: ningun test usa red
ni claves reales.
"""

import ast
import json
import threading
import time
import urllib.error
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.repositories import ventas
from app.routers import reportes
from app.schemas.reportes import MesHistorico
from app.services.comparacion_modelos import comparar, huella
from app.services.reportes_ventas import ZONA, generar
from tests.test_reportes_ventas import (  # noqa: F401 (entorno es un fixture)
    AHORA, CLAVE_PUBLICA, CLAVE_SERVICIO, TOKEN, URL_SUPABASE, SupabaseFalso, entorno, generadora, pedir, serie,
)

API = Path(__file__).resolve().parent.parent
ORDEN = ["naive_estacional", "estadistico", "lstm", "tcn"]
MESES = ["2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05"]
MAES = {"naive_estacional": 812_345, "estadistico": 640_120, "lstm": 701_002, "tcn": 905_000}


@pytest.fixture(autouse=True)
def tabla_de_entrenamientos_vacia():
    """Anula el de conftest.py: aqui se prueba la lectura real de la tabla."""


def pronostico_guardado(base: int = 9_000_000, meses: list[str] = MESES) -> list[dict]:
    return [{"mes": m, "monto": base, "monto_min": base - 500_000, "monto_max": base + 500_000} for m in meses]


def fila_entrenamiento(historico: list[MesHistorico], maes: dict | None = None, corte: str = "2026-11") -> dict:
    """Fila de entrenamientos_ventas con el shape de design.md 1.2, vigente para `historico`."""
    modelos = []
    for id_, mae in (maes or MAES).items():
        modelo = {"id": id_, "mae": mae, "rmse": mae, "mape": 4.87,
                  "direccion": {"precision": 0.71, "recall": 0.62, "f1": 0.66, "pares": 42}}
        if id_ != "estadistico":
            modelo["pronostico"] = pronostico_guardado()
        modelos.append(modelo)
    return {
        "entrenado_en": "2026-12-06T13:00:00+00:00", "semilla": 20261206,
        "version": "python 3.12.8; torch 2.9.1; optuna 4.6.0; abc1234", "corte": corte,
        "serie_huella": huella(historico),
        "resultados": {"modelos": modelos, "busqueda": {"ventana": {}, "lstm": {}, "tcn": {}}},
    }


@pytest.fixture
def calculo():
    montos, _ = generadora(36, ruido=0.05)
    return generar(serie(montos), [], AHORA)


def por_id(comparacion) -> dict:
    return {m.id: m for m in comparacion.modelos}


def estados(comparacion) -> dict:
    return {m.id: (m.estado, m.motivo) for m in comparacion.modelos}


# --- Huella ------------------------------------------------------------------------


def test_huella_vector_fijo():
    historico = [MesHistorico(mes="2023-12", monto_real=0, monto_sintetico=0, monto_modelo=4_100_000),
                 MesHistorico(mes="2024-01", monto_real=0, monto_sintetico=0, monto_modelo=3_900_000)]
    assert huella(historico) == "8fffdce1afe2f1c56eae5859643bf6f7f8ea38dac91b3d3f5cb49f4660049094"


def test_huella_cambia_con_un_peso(calculo):
    otro = [h.model_copy() for h in calculo.historico]
    otro[10] = otro[10].model_copy(update={"monto_modelo": otro[10].monto_modelo + 1})
    assert huella(otro) != huella(calculo.historico)
    assert len(huella(calculo.historico)) == 64


# --- Fila vigente ------------------------------------------------------------------


def test_fila_vigente(calculo):
    c = comparar(calculo, fila_entrenamiento(calculo.historico))
    assert [m.id for m in c.modelos] == ORDEN
    assert [m.tipo for m in c.modelos] == ["linea_base", "linea_base", "neuronal", "neuronal"]
    assert all(m.estado == "ok" and m.motivo is None for m in c.modelos)
    modelos = por_id(c)
    assert modelos["estadistico"].pronostico == calculo.pronostico
    assert modelos["estadistico"].mae == 640_120 and modelos["estadistico"].mape == 4.87
    assert [p.mes for p in modelos["lstm"].pronostico] == MESES
    assert (c.modelo_ganador, c.criterio) == ("estadistico", "menor_mae")
    assert (c.entrenado_en, c.semilla) == ("2026-12-06T13:00:00+00:00", 20261206)
    assert c.version.startswith("python 3.12.8")


def test_ventana_informada(calculo):
    c = comparar(calculo, fila_entrenamiento(calculo.historico))
    assert c.ventana_backtest.model_dump() == {
        "primer_origen": "2025-11", "ultimo_origen": "2026-05", "horizonte_meses": 6, "puntos": 42,
    }


def test_campos_extra_ignorados(calculo):
    fila = fila_entrenamiento(calculo.historico)
    del fila["resultados"]["busqueda"]
    for modelo in fila["resultados"]["modelos"]:
        del modelo["rmse"], modelo["direccion"]
    c = comparar(calculo, fila)
    assert all(m.estado == "ok" for m in c.modelos)
    texto = c.model_dump_json()
    assert all(campo not in texto for campo in ("rmse", "direccion", "busqueda"))


def test_estadistico_con_pronostico_guardado_usa_el_en_vivo(calculo):
    fila = fila_entrenamiento(calculo.historico)
    fila["resultados"]["modelos"][1]["pronostico"] = pronostico_guardado(1)
    assert por_id(comparar(calculo, fila))["estadistico"].pronostico == calculo.pronostico


# --- Degradacion -------------------------------------------------------------------


@pytest.mark.parametrize("motivo", ["sin_resultados", "lectura_fallida"])
def test_tabla_vacia_o_ilegible(calculo, motivo):
    c = comparar(calculo, motivo)
    assert estados(c) == {"naive_estacional": ("no_disponible", motivo), "estadistico": ("ok", None),
                          "lstm": ("no_disponible", motivo), "tcn": ("no_disponible", motivo)}
    est = por_id(c)["estadistico"]
    assert (est.mae, est.mape, est.pronostico) == (None, None, calculo.pronostico)
    assert all(m.mae is None and m.mape is None and m.pronostico == [] for m in c.modelos if m.id != "estadistico")
    assert (c.modelo_ganador, c.criterio) == ("estadistico", "sin_comparacion")
    assert (c.entrenado_en, c.semilla, c.version, c.ventana_backtest) == (None, None, None, None)


def test_huella_distinta_es_obsoleto(calculo):
    fila = fila_entrenamiento(calculo.historico)
    fila["serie_huella"] = "0" * 64
    c = comparar(calculo, fila)
    assert estados(c) == {"naive_estacional": ("degradado", "obsoleto"), "estadistico": ("ok", None),
                          "lstm": ("degradado", "obsoleto"), "tcn": ("degradado", "obsoleto")}
    assert por_id(c)["estadistico"].mae is None
    assert (c.modelo_ganador, c.criterio) == ("estadistico", "sin_comparacion")
    # La fila es valida aunque no vigente: se informa cuando y con que se entreno.
    assert c.entrenado_en is not None and c.ventana_backtest is not None


def test_resultado_de_otro_mes_y_mismo_mes_a_las_23_59():
    montos, _ = generadora(36, ruido=0.05)
    filas = serie(montos)
    fila = fila_entrenamiento(generar(filas, [], AHORA).historico)
    nuevo_mes = generar(filas, [], datetime(2027, 1, 1, 0, 0, tzinfo=ZONA))
    c = comparar(nuevo_mes, fila)
    assert {estados(c)[i] for i in ("naive_estacional", "lstm", "tcn")} == {("degradado", "obsoleto")}
    assert c.modelo_ganador == "estadistico"
    mismo_mes = generar(filas, [], datetime(2026, 12, 31, 23, 59, tzinfo=ZONA))
    assert all(m.estado == "ok" for m in comparar(mismo_mes, fila).modelos)


@pytest.mark.parametrize("cambio", [
    {"mae": "NaN"},
    {"mae": float("nan")},
    {"mae": None},
    {"mae": -1},
    {"mae": 812_345.5},
    {"mae": "812345"},
    {"mae": True},
    {"mape": float("inf")},
    {"mape": -0.5},
    {"pronostico": [{**pronostico_guardado()[0], "monto_min": 9_600_000}] + pronostico_guardado()[1:]},
    {"pronostico": [{**pronostico_guardado()[0], "monto_max": 1}] + pronostico_guardado()[1:]},
    {"pronostico": [{**pronostico_guardado()[0], "monto": -1, "monto_min": -2}] + pronostico_guardado()[1:]},
    {"pronostico": pronostico_guardado()[:5]},
    {"pronostico": pronostico_guardado(meses=["2026-11"] + MESES[:5])},
    {"pronostico": []},
    {"pronostico": None},
], ids=lambda c: next(iter(c)) + ":" + repr(next(iter(c.values())))[:24])
def test_una_red_con_valores_invalidos(calculo, cambio):
    # tcn tendria el menor MAE con margen: si no se descartara, ganaria.
    fila = fila_entrenamiento(calculo.historico, {**MAES, "tcn": 100_000})
    fila["resultados"]["modelos"][3].update(cambio)
    c = comparar(calculo, fila)
    assert estados(c)["tcn"] == ("degradado", "valores_invalidos")
    tcn = por_id(c)["tcn"]
    assert (tcn.mae, tcn.mape, tcn.pronostico) == (None, None, [])
    assert all(estados(c)[i] == ("ok", None) for i in ORDEN[:3])
    assert (c.modelo_ganador, c.criterio) == ("estadistico", "menor_mae")


def test_mape_null_es_valido(calculo):
    # design.md 3.3: null cuando todos los reales valen 0. No invalida el modelo.
    fila = fila_entrenamiento(calculo.historico)
    fila["resultados"]["modelos"][2]["mape"] = None
    lstm = por_id(comparar(calculo, fila))["lstm"]
    assert (lstm.estado, lstm.mape, lstm.mae) == ("ok", None, 701_002)


def test_estadistico_con_metricas_invalidas_sigue_ok_sin_metricas(calculo):
    fila = fila_entrenamiento(calculo.historico)
    fila["resultados"]["modelos"][1]["mae"] = "NaN"
    est = por_id(comparar(calculo, fila))["estadistico"]
    assert (est.estado, est.motivo, est.mae, est.mape, est.pronostico) == ("ok", None, None, None, calculo.pronostico)


def _sin_modelos(f): del f["resultados"]["modelos"]
def _sin_un_id(f): del f["resultados"]["modelos"][2]["id"]
def _tres_modelos(f): f["resultados"]["modelos"].pop()
def _desordenados(f): f["resultados"]["modelos"].reverse()
def _repetido(f): f["resultados"]["modelos"][3]["id"] = "lstm"
def _modelo_no_objeto(f): f["resultados"]["modelos"][0] = "naive_estacional"
def _id_desconocido(f): f["resultados"]["modelos"][3]["id"] = "gru"
def _resultados_lista(f): f["resultados"] = []
def _sin_entrenado_en(f): del f["entrenado_en"]
def _fecha_sin_zona(f): f["entrenado_en"] = "2026-12-06T13:00:00"
def _corte_invalido(f): f["corte"] = "2026-13"


@pytest.mark.parametrize("corromper", [
    _sin_modelos, _sin_un_id, _tres_modelos, _desordenados, _repetido, _modelo_no_objeto, _id_desconocido,
    _resultados_lista, _sin_entrenado_en, _fecha_sin_zona, _corte_invalido,
])
def test_fila_corrupta(calculo, corromper):
    fila = fila_entrenamiento(calculo.historico)
    corromper(fila)
    c = comparar(calculo, fila)
    assert {estados(c)[i] for i in ("naive_estacional", "lstm", "tcn")} == {("degradado", "artefacto_invalido")}
    assert estados(c)["estadistico"] == ("ok", None)
    assert (c.modelo_ganador, c.criterio) == ("estadistico", "sin_comparacion")
    assert (c.entrenado_en, c.ventana_backtest) == (None, None)


def test_historia_insuficiente():
    corto = generar(serie([1_000_000] * 4, desde=32), [], AHORA)
    assert corto.pronostico == []
    c = comparar(corto, fila_entrenamiento(corto.historico))
    est = por_id(c)["estadistico"]
    assert (est.estado, est.motivo, est.mae, est.pronostico) == ("no_disponible", "historia_insuficiente", None, [])
    # Los guardados dependen de la fila, no del estadistico.
    assert all(estados(c)[i] == ("ok", None) for i in ("naive_estacional", "lstm", "tcn"))
    assert c.modelo_ganador == "lstm"  # 701.002 frente a 812.345 y 905.000


def test_historia_insuficiente_y_tabla_vacia():
    corto = generar([], [], AHORA)
    c = comparar(corto, "sin_resultados")
    assert estados(c)["estadistico"] == ("no_disponible", "historia_insuficiente")
    assert (c.modelo_ganador, c.criterio) == ("estadistico", "sin_comparacion")


# --- Ganador (design.md 3.5) ------------------------------------------------------------


@pytest.mark.parametrize("maes, ganador", [
    ({"naive_estacional": 2_000_000, "estadistico": 1_000_000, "lstm": 995_000, "tcn": 2_000_000}, "estadistico"),
    ({"naive_estacional": 2_000_000, "estadistico": 1_000_000, "lstm": 2_000_000, "tcn": 900_000}, "tcn"),
    # Exactamente 1 %: no es «menor que el 1 %», gana el de menor MAE.
    ({"naive_estacional": 2_000_000, "estadistico": 1_010_000, "lstm": 1_000_000, "tcn": 2_000_000}, "lstm"),
    # Dentro del 1 % del menor, el mas simple de todos los que lo estan.
    ({"naive_estacional": 1_009_000, "estadistico": 1_005_000, "lstm": 2_000_000, "tcn": 1_000_000}, "naive_estacional"),
    ({"naive_estacional": 1_020_000, "estadistico": 2_000_000, "lstm": 1_005_000, "tcn": 1_000_000}, "lstm"),
    # Mismo caso en services/ml/tests/test_backtest.py::test_ganador_igual_que_la_api.
    ({"naive_estacional": 1_009_000, "estadistico": None, "lstm": 1_005_000, "tcn": 1_000_000}, "naive_estacional"),
    ({"naive_estacional": 500_000, "estadistico": 500_000, "lstm": 500_000, "tcn": 500_000}, "naive_estacional"),
    ({"naive_estacional": 10, "estadistico": 10, "lstm": 0, "tcn": 0}, "lstm"),
    ({"naive_estacional": 1_000_000, "estadistico": None, "lstm": 1_200_000, "tcn": 1_300_000}, "naive_estacional"),
])
def test_ganador(calculo, maes, ganador):
    c = comparar(calculo, fila_entrenamiento(calculo.historico, maes))
    assert (c.modelo_ganador, c.criterio) == (ganador, "menor_mae")


def test_ganador_ignora_modelos_degradados(calculo):
    fila = fila_entrenamiento(calculo.historico, {**MAES, "lstm": 10, "tcn": 20})
    fila["resultados"]["modelos"][2]["pronostico"] = []
    assert comparar(calculo, fila).modelo_ganador == "tcn"


# --- Endpoint ----------------------------------------------------------------------


class SupabaseConTabla(SupabaseFalso):
    """SupabaseFalso con respuesta propia para entrenamientos_ventas."""

    def __init__(self, tabla: list | None = None, error_tabla: Exception | None = None,
                 crudo_tabla: bytes | None = None, **kwargs):
        super().__init__(**kwargs)
        self.tabla, self.error_tabla, self.crudo_tabla = tabla or [], error_tabla, crudo_tabla

    def __call__(self, url, cabeceras, cuerpo, metodo="POST", espera=None, maximo=None) -> bytes:
        if "/entrenamientos_ventas" not in url:
            return super().__call__(url, cabeceras, cuerpo, metodo, espera, maximo)
        self.llamadas.append({"url": url, "cabeceras": cabeceras, "cuerpo": cuerpo, "metodo": metodo, "espera": espera})
        if self.error_tabla is not None:
            raise self.error_tabla
        return self.crudo_tabla if self.crudo_tabla is not None else json.dumps(self.tabla).encode()


def ventas_de_36_meses() -> tuple[list[dict], list[MesHistorico]]:
    montos, _ = generadora(36, ruido=0.05)
    filas = serie(montos)
    return [f.model_dump() for f in filas], generar(filas, [], AHORA).historico


def test_endpoint_con_fila_vigente_lee_la_ultima_con_el_token(entorno):
    filas, historico = ventas_de_36_meses()
    cliente, supabase = entorno(SupabaseConTabla(filas=filas, tabla=[fila_entrenamiento(historico)]))
    r = pedir(cliente)
    assert r.status_code == 200
    comparacion = r.json()["comparacion"]
    assert [m["id"] for m in comparacion["modelos"]] == ORDEN
    assert all(m["estado"] == "ok" for m in comparacion["modelos"])
    assert comparacion["modelos"][1]["pronostico"] == r.json()["pronostico"]
    assert comparacion["modelo_ganador"] == "estadistico" and comparacion["criterio"] == "menor_mae"
    rpc, productos, tabla = supabase.llamadas
    assert tabla["metodo"] == "GET" and tabla["url"] == URL_SUPABASE + ventas.CONSULTA_ENTRENAMIENTO
    assert "order=entrenado_en.desc" in tabla["url"] and "limit=1" in tabla["url"]
    assert tabla["cabeceras"]["Authorization"] == f"Bearer {TOKEN}"
    assert tabla["cabeceras"]["apikey"] == CLAVE_PUBLICA
    assert CLAVE_SERVICIO not in json.dumps(tabla["cabeceras"])
    # Mismo plazo total que las otras dos lecturas.
    assert tabla["espera"] <= productos["espera"] <= rpc["espera"] <= ventas.ESPERA_S


def test_campos_actuales_intactos_con_y_sin_filas(entorno):
    filas, historico = ventas_de_36_meses()
    con_fila, _ = entorno(SupabaseConTabla(filas=filas, tabla=[fila_entrenamiento(historico)]))
    a = pedir(con_fila).json()
    sin_fila, _ = entorno(SupabaseConTabla(filas=filas))
    b = pedir(sin_fila).json()
    assert a.pop("comparacion")["criterio"] == "menor_mae"
    assert b.pop("comparacion")["criterio"] == "sin_comparacion"
    assert a == b
    # Y son los que calcula generar(), el mismo calculo de antes del cambio.
    assert a == generar(serie(generadora(36, ruido=0.05)[0]), [ventas.ProductoStock(id=5, nombre="Aceite", stock=3)],
                        AHORA).model_dump()


def http_error(codigo: int) -> urllib.error.HTTPError:
    return urllib.error.HTTPError(URL_SUPABASE, codigo, "x", None, None)


@pytest.mark.parametrize("error, crudo", [
    (http_error(401), None), (http_error(403), None), (http_error(404), None), (http_error(500), None),
    (TimeoutError("plazo"), None), (ConnectionRefusedError(), None), (ValueError("demasiado grande"), None),
    (None, b"no es json"), (None, b'{"entrenado_en": "x"}'), (None, b"[1, 2]"),
])
def test_lectura_fallida_responde_200(entorno, caplog, error, crudo):
    cliente, _ = entorno(SupabaseConTabla(error_tabla=error, crudo_tabla=crudo))
    r = pedir(cliente)
    assert r.status_code == 200
    modelos = {m["id"]: (m["estado"], m["motivo"]) for m in r.json()["comparacion"]["modelos"]}
    assert modelos["lstm"] == modelos["tcn"] == modelos["naive_estacional"] == ("no_disponible", "lectura_fallida")
    for secreto in (TOKEN, CLAVE_PUBLICA, CLAVE_SERVICIO, URL_SUPABASE):
        assert secreto not in caplog.text


def test_tabla_vacia_en_el_endpoint(entorno):
    cliente, _ = entorno(SupabaseConTabla())
    r = pedir(cliente)
    assert r.status_code == 200
    comparacion = r.json()["comparacion"]
    assert comparacion["modelo_ganador"] == "estadistico" and comparacion["criterio"] == "sin_comparacion"
    assert {m["motivo"] for m in comparacion["modelos"] if m["id"] != "estadistico"} == {"sin_resultados"}


def test_fila_corrupta_en_el_endpoint(entorno):
    filas, historico = ventas_de_36_meses()
    fila = fila_entrenamiento(historico)
    fila["resultados"] = {"busqueda": {}}
    cliente, _ = entorno(SupabaseConTabla(filas=filas, tabla=[fila]))
    r = pedir(cliente)
    assert r.status_code == 200
    assert {m["motivo"] for m in r.json()["comparacion"]["modelos"] if m["id"] != "estadistico"} == {"artefacto_invalido"}


def test_lectura_lenta_de_la_tabla(monkeypatch):
    """Spec «Lectura lenta»: las dos lecturas actuales responden y la tabla no; 200 dentro del plazo total."""
    liberar = threading.Event()

    class Manejador(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            self._json(b"[]")

        def do_GET(self):
            if "/entrenamientos_ventas" in self.path:
                liberar.wait(5)
                return
            self._json(b"[]")

        def _json(self, cuerpo: bytes):
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(cuerpo)))
            self.end_headers()
            self.wfile.write(cuerpo)

        def log_message(self, *_):
            pass

    servidor = ThreadingHTTPServer(("127.0.0.1", 0), Manejador)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    # Plazo de 1 s en vez de 10 para que el test sea rapido; la proporcion es la misma.
    monkeypatch.setattr(ventas, "ESPERA_S", 1.0)
    monkeypatch.setattr(ventas, "desde_entorno",
                        lambda: ventas.Supabase(f"http://127.0.0.1:{servidor.server_port}", CLAVE_PUBLICA))
    monkeypatch.setattr(reportes, "ahora", lambda: AHORA)
    try:
        with TestClient(app) as c:
            inicio = time.monotonic()
            r = c.get("/reportes/ventas", headers={"Authorization": f"Bearer {TOKEN}"})
            transcurrido = time.monotonic() - inicio
    finally:
        liberar.set()
        servidor.shutdown()
        servidor.server_close()
    assert r.status_code == 200
    assert {m["motivo"] for m in r.json()["comparacion"]["modelos"] if m["id"] != "estadistico"} == {"lectura_fallida"}
    assert 0.9 < transcurrido < 1.6


# --- Sin dependencias de entrenamiento -------------------------------------------------------


def test_la_api_no_importa_el_entrenamiento():
    prohibidos = {"torch", "optuna", "ventas_ml"}
    for archivo in (API / "app").rglob("*.py"):
        for nodo in ast.walk(ast.parse(archivo.read_text())):
            if isinstance(nodo, ast.Import):
                raices = {a.name.split(".")[0] for a in nodo.names}
            elif isinstance(nodo, ast.ImportFrom) and nodo.module and nodo.level == 0:
                raices = {nodo.module.split(".")[0]}
            else:
                continue
            assert not raices & prohibidos, f"{archivo} importa {raices & prohibidos}"
    requisitos = (API / "requirements.txt").read_text().lower()
    assert "torch" not in requisitos and "optuna" not in requisitos
