"""GET /reportes/ventas: contrato, errores, mezcla real/sintetico, modelo y reposicion.

Escenarios de openspec/changes/reportes-ventas-prediccion/specs/reportes-ventas/spec.md.
Supabase se simula sustituyendo firma_fotos._enviar (o con un servidor local
para el plazo): ningun test usa red ni claves reales. El reloj se fija en el
2026-12-05 de Chile.
"""

import json
import logging
import random
import threading
import time
import urllib.error
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.repositories import ventas
from app.routers import reportes
from app.schemas.reportes import FilaVenta, ProductoStock
from app.services import firma_fotos
from app.services.reportes_ventas import ZONA, generar, ventana

AHORA = datetime(2026, 12, 5, 10, 0, tzinfo=ZONA)
URL_SUPABASE = "https://proyecto.supabase.co"
# Valores reconocibles para buscarlos en respuestas y logs; no son claves reales.
CLAVE_PUBLICA = "clave-publica-falsa-0123456789"
CLAVE_SERVICIO = "clave-de-servicio-falsa-9876543210"
TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.firma-falsa"


def mes_de(indice: int) -> str:
    """indice 0 = 2023-12 (primer mes de la ventana al 2026-12-05)."""
    total = 2023 * 12 + 11 + indice
    return f"{total // 12:04d}-{total % 12 + 1:02d}"


def fila(mes: str, monto: int, sintetico: bool = False, tipo: str = "servicio", item_id: int | None = 1,
         nombre: str = "Manicure", unidades: int = 1) -> FilaVenta:
    return FilaVenta(mes=mes, tipo=tipo, item_id=item_id, nombre=nombre, sintetico=sintetico,
                     unidades=unidades, monto=monto)


def serie(montos: list[float], desde: int = 0, sintetico: bool = False) -> list[FilaVenta]:
    return [fila(mes_de(desde + i), round(m), sintetico) for i, m in enumerate(montos) if m > 0]


# Estacionalidad de la historia sintetica de 0027 (ene..dic), normalizada a promedio 1.
ESTACIONAL = [0.95, 0.72, 0.95, 0.95, 1.40, 0.95, 0.78, 0.92, 1.05, 0.98, 1.05, 1.90]
ESTACIONAL = [x / (sum(ESTACIONAL) / 12) for x in ESTACIONAL]


def generadora(n: int, ruido: float = 0.0, semilla: int = 7) -> tuple[list[float], callable]:
    """n meses desde 2023-12 de tendencia lineal x estacionalidad (x ruido). Devuelve la serie y el valor en t."""
    azar = random.Random(semilla)

    def valor(t: int) -> float:
        return (2_000_000 + 40_000 * t) * ESTACIONAL[(11 + t) % 12]

    return [valor(t) * (1 + azar.uniform(-ruido, ruido)) for t in range(n)], valor


# --- Ventana y corte ----------------------------------------------------------


def test_ventana_al_2026_12_05():
    assert ventana(AHORA) == (date(2023, 12, 1), date(2026, 11, 30))


def test_ventana_usa_la_hora_de_chile():
    # 2026-12-01 02:00 UTC es 2026-11-30 en Chile: el mes en curso aun es noviembre.
    ahora = datetime(2026, 12, 1, 2, 0, tzinfo=timezone.utc).astimezone(ZONA)
    assert ventana(ahora)[1] == date(2026, 10, 31)


def test_corte_del_mes_en_curso():
    r = generar(serie([1_000_000] * 12, desde=24), [], AHORA)
    assert r.ultimo_mes_cerrado == "2026-11"
    assert r.historico[-1].mes == "2026-11"
    assert r.pronostico[0].mes == "2026-12"
    assert [p.mes for p in r.pronostico] == ["2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05"]
    assert r.generado_en.startswith("2026-12-05T10:00:00-03:00")


# --- Serie historica y mezcla ---------------------------------------------------


def test_mes_sin_ventas_aparece_en_cero_y_sin_huecos():
    filas = [fila("2026-06", 500_000), fila("2026-09", 700_000)]
    r = generar(filas, [], AHORA)
    assert [h.mes for h in r.historico] == ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]
    julio = r.historico[1]
    assert (julio.monto_real, julio.monto_sintetico, julio.monto_modelo) == (0, 0, 0)


def test_historico_maximo_36_meses():
    r = generar(serie([1_000_000] * 36) + [fila("2023-11", 9, True)], [], AHORA)
    assert len(r.historico) == 36 and r.historico[0].mes == "2023-12"


def test_mes_con_ambos_origenes():
    filas = [fila("2026-09", 900_000), fila("2026-11", 1_000_000), fila("2026-11", 2_300_000, True)]
    nov = generar(filas, [], AHORA).historico[-1]
    assert (nov.monto_real, nov.monto_sintetico, nov.monto_modelo) == (1_000_000, 2_300_000, 1_300_000)


def test_mes_anterior_a_la_primera_venta_real():
    filas = [fila("2025-03", 1_800_000, True), fila("2026-09", 500_000), fila("2026-09", 900_000, True)]
    r = generar(filas, [], AHORA)
    marzo = next(h for h in r.historico if h.mes == "2025-03")
    assert marzo.monto_modelo == 1_800_000


def test_mes_real_sin_sintetico_usa_el_real():
    filas = [fila("2026-08", 900_000, True), fila("2026-08", 100_000), fila("2026-10", 400_000)]
    octubre = next(h for h in generar(filas, [], AHORA).historico if h.mes == "2026-10")
    assert octubre.monto_modelo == 400_000


# --- Pronostico ----------------------------------------------------------------


def test_serie_sin_ruido():
    montos, valor = generadora(36)
    r = generar(serie(montos), [], AHORA)
    assert len(r.pronostico) == 6
    for h, p in enumerate(r.pronostico, start=1):
        esperado = valor(35 + h)
        assert abs(p.monto - esperado) / esperado < 0.01
        assert p.monto_max - p.monto_min < 0.01 * p.monto


def test_rango_creciente_y_ordenado():
    montos, _ = generadora(36, ruido=0.08)
    r = generar(serie(montos), [], AHORA)
    anchos = [(p.monto_max - p.monto_min) / p.monto for p in r.pronostico]
    assert anchos[0] > 0 and anchos[-1] >= anchos[0]
    assert all(anchos[i + 1] >= anchos[i] for i in range(5))
    assert all(0 <= p.monto_min <= p.monto <= p.monto_max for p in r.pronostico)


def test_diciembre_como_mejor_mes():
    montos, _ = generadora(36, ruido=0.08)
    r = generar(serie(montos, sintetico=True), [], AHORA)
    assert r.mejores_meses[0].mes == 12
    assert {12, 5} & {m.mes for m in r.peores_meses} == set()
    assert len(r.mejores_meses) == len(r.peores_meses) == 3
    assert [m.indice for m in r.mejores_meses] == sorted((m.indice for m in r.mejores_meses), reverse=True)


def test_historia_corta():
    r = generar(serie([1_000_000 + 10_000 * i for i in range(10)], desde=26), [], AHORA)
    assert len(r.historico) == 10 and len(r.pronostico) == 6
    assert r.mejores_meses == [] and r.peores_meses == []
    assert "sin_estacionalidad" in r.fiabilidad.motivos


def test_historia_insuficiente():
    r = generar(serie([1_000_000] * 4, desde=32), [], AHORA)
    assert r.pronostico == []
    assert "historia_insuficiente" in r.fiabilidad.motivos


def test_tendencia_negativa_no_da_montos_negativos():
    r = generar(serie([6_000_000 - 1_000_000 * i for i in range(6)], desde=30), [], AHORA)
    assert all(0 <= p.monto_min <= p.monto <= p.monto_max for p in r.pronostico)
    assert r.pronostico[-1].monto == 0


def test_sin_ninguna_venta():
    r = generar([], [ProductoStock(id=1, nombre="Base", stock=0)], AHORA)
    assert r.historico == [] and r.pronostico == [] and r.por_item == [] and r.a_reponer == []
    assert r.fiabilidad.model_dump() == {
        "nivel": "baja", "meses_reales": 0, "meses_sinteticos": 0,
        "motivos": ["historia_insuficiente", "sin_estacionalidad", "historia_real_corta"],
    }


# --- Fiabilidad ----------------------------------------------------------------


def test_fiabilidad_al_2026_12_05():
    montos, _ = generadora(36, ruido=0.05)
    filas = serie(montos, sintetico=True) + [fila(m, 300_000) for m in ("2026-09", "2026-10", "2026-11")]
    f = generar(filas, [], AHORA).fiabilidad
    assert f.nivel == "baja"
    assert f.motivos == ["historia_real_corta", "usa_datos_sinteticos"]
    assert (f.meses_reales, f.meses_sinteticos) == (3, 36)


def test_historia_real_suficiente_sin_sinteticos():
    montos, _ = generadora(24, ruido=0.05)
    f = generar(serie(montos, desde=12), [], AHORA).fiabilidad
    assert (f.nivel, f.motivos, f.meses_reales, f.meses_sinteticos) == ("normal", [], 24, 0)


# --- Por item y reposicion --------------------------------------------------------


def test_por_item_ultimos_12_meses_ordenado_y_con_producto_borrado():
    filas = [
        fila("2025-11", 9_000_000, nombre="Fuera de ventana", item_id=9),  # 13 meses atras: no cuenta
        fila("2026-10", 100_000, nombre="Esmalte", tipo="producto", item_id=3, unidades=10),
        fila("2026-11", 100_000, nombre="Base", tipo="producto", item_id=4, unidades=5),
        fila("2026-11", 40_000, nombre="Lima vieja", tipo="producto", item_id=None, unidades=2),
        fila("2026-11", 500_000, nombre="Manicure", item_id=1, unidades=25),
    ]
    r = generar(filas, [], AHORA)
    assert [(i.nombre, i.item_id, i.unidades, i.monto) for i in r.por_item] == [
        ("Manicure", 1, 25, 500_000), ("Base", 4, 5, 100_000), ("Esmalte", 3, 10, 100_000),
        ("Lima vieja", None, 2, 40_000),
    ]


def test_por_item_usa_valores_del_modelo():
    filas = [fila("2026-11", 1_000_000, unidades=10), fila("2026-11", 2_300_000, True, unidades=36)]
    item = generar(filas, [], AHORA).por_item[0]
    assert (item.unidades, item.monto) == (16, 1_300_000)  # (10 + 0,3*36)/1,3 = 16


def test_stock_insuficiente_y_suficiente():
    filas = [fila(mes_de(24 + i), 80_000, tipo="producto", item_id=5, nombre="Aceite", unidades=10) for i in range(12)]
    filas += [fila(mes_de(24 + i), 80_000, tipo="producto", item_id=6, nombre="Crema", unidades=10) for i in range(12)]
    productos = [ProductoStock(id=5, nombre="Aceite", stock=3), ProductoStock(id=6, nombre="Crema", stock=10)]
    r = generar(filas, productos, AHORA)
    assert [(p.producto_id, p.demanda_prevista, p.faltante, p.stock) for p in r.a_reponer] == [(5, 10, 7, 3)]


def test_producto_sin_stock_controlado_o_inactivo_no_se_pide():
    # Lo filtra la base: la consulta exige activo y stock no nulo, y un null que llegara igual no valida.
    assert "activo=eq.true" in ventas.CONSULTA_PRODUCTOS and "stock=not.is.null" in ventas.CONSULTA_PRODUCTOS
    with pytest.raises(ValueError):
        ProductoStock(id=1, nombre="Sin control", stock=None)
    filas = [fila("2026-11", 900_000, tipo="producto", item_id=8, nombre="Muy vendido", unidades=90)]
    assert generar(filas, [], AHORA).a_reponer == []


# --- Endpoint ---------------------------------------------------------------------


class SupabaseFalso:
    """Sustituto de firma_fotos._enviar: registra cada peticion y responde segun la ruta."""

    def __init__(self, filas: list | None = None, productos: list | None = None,
                 error: Exception | None = None, crudo: bytes | None = None):
        self.filas = filas if filas is not None else [
            {"mes": "2026-11", "tipo": "producto", "item_id": 5, "nombre": "Aceite", "sintetico": False,
             "unidades": 10, "monto": 80_000},
        ]
        self.productos = productos if productos is not None else [{"id": 5, "nombre": "Aceite", "stock": 3}]
        self.error, self.crudo = error, crudo
        self.llamadas: list[dict] = []

    def __call__(self, url, cabeceras, cuerpo, metodo="POST", espera=None, maximo=None) -> bytes:
        self.llamadas.append({"url": url, "cabeceras": cabeceras, "cuerpo": cuerpo, "metodo": metodo, "espera": espera})
        if self.error is not None:
            raise self.error
        if self.crudo is not None:
            return self.crudo
        return json.dumps(self.filas if "/rpc/" in url else self.productos).encode()


@pytest.fixture
def entorno(monkeypatch):
    def arrancar(supabase: SupabaseFalso | None = None, clave: str | None = CLAVE_PUBLICA):
        monkeypatch.setenv("SUPABASE_URL", URL_SUPABASE)
        monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", CLAVE_SERVICIO)
        if clave is None:
            monkeypatch.delenv("SUPABASE_ANON_KEY", raising=False)
        else:
            monkeypatch.setenv("SUPABASE_ANON_KEY", clave)
        supabase = supabase or SupabaseFalso()
        monkeypatch.setattr(firma_fotos, "_enviar", supabase)
        monkeypatch.setattr(reportes, "ahora", lambda: AHORA)
        return TestClient(app), supabase

    return arrancar


def pedir(cliente: TestClient, cabecera: str | None = f"Bearer {TOKEN}"):
    with cliente as c:
        return c.get("/reportes/ventas", headers={"Authorization": cabecera} if cabecera is not None else {})


def test_personal_recibe_el_reporte_con_su_token_y_sin_service_role(entorno):
    cliente, supabase = entorno()
    r = pedir(cliente)
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["ultimo_mes_cerrado"] == "2026-11"
    assert cuerpo["a_reponer"] == [{"producto_id": 5, "nombre": "Aceite", "stock": 3, "demanda_prevista": 10, "faltante": 7}]
    rpc, productos = supabase.llamadas
    assert rpc["url"] == f"{URL_SUPABASE}/rest/v1/rpc/ventas_mensuales" and rpc["metodo"] == "POST"
    assert json.loads(rpc["cuerpo"]) == {"p_desde": "2023-12-01", "p_hasta": "2026-11-30"}
    assert productos["metodo"] == "GET" and productos["url"] == URL_SUPABASE + ventas.CONSULTA_PRODUCTOS
    for llamada in supabase.llamadas:
        assert llamada["cabeceras"]["Authorization"] == f"Bearer {TOKEN}"
        assert llamada["cabeceras"]["apikey"] == CLAVE_PUBLICA
        assert CLAVE_SERVICIO not in json.dumps(llamada["cabeceras"])
    # El plazo es compartido: la segunda peticion recibe lo que queda, no 10 s nuevos.
    assert rpc["espera"] <= ventas.ESPERA_S and productos["espera"] <= rpc["espera"]


@pytest.mark.parametrize("cabecera", [None, "", "Bearer", "Bearer ", "Basic abc", "Bearer a b", "Bearer a\tb", TOKEN])
def test_sin_cabecera_valida_es_sin_sesion(entorno, cabecera):
    cliente, supabase = entorno()
    r = pedir(cliente, cabecera)
    assert r.status_code == 401
    assert r.json()["codigo"] == "sin_sesion" and "historico" not in r.text
    assert supabase.llamadas == []


def test_esquema_bearer_sin_distinguir_mayusculas(entorno):
    cliente, _ = entorno()
    assert pedir(cliente, f"bearer {TOKEN}").status_code == 200


def http_error(codigo: int) -> urllib.error.HTTPError:
    return urllib.error.HTTPError(URL_SUPABASE, codigo, "x", None, None)


@pytest.mark.parametrize("error, estado, codigo", [
    (http_error(401), 401, "sin_sesion"),            # token vencido
    (http_error(403), 403, "sin_permiso"),           # 42501: profesional o clienta sin es_staff
    (TimeoutError("plazo"), 503, "datos_no_disponibles"),
    (ConnectionRefusedError(), 503, "datos_no_disponibles"),
    (http_error(500), 503, "datos_no_disponibles"),
    (http_error(400), 503, "datos_no_disponibles"),  # 22023: fallo nuestro, no de quien pide
    (ValueError("demasiado grande"), 503, "datos_no_disponibles"),
])
def test_fallos_de_supabase(entorno, caplog, error, estado, codigo):
    cliente, _ = entorno(SupabaseFalso(error=error))
    with caplog.at_level(logging.DEBUG):
        r = pedir(cliente)
    assert r.status_code == estado
    assert r.json()["codigo"] == codigo and "historico" not in r.text
    for secreto in (TOKEN, CLAVE_PUBLICA, CLAVE_SERVICIO, URL_SUPABASE):
        assert secreto not in caplog.text and secreto not in r.text


@pytest.mark.parametrize("crudo", [
    b"no es json",
    b'{"mes": "2026-11"}',
    json.dumps([{"mes": "2026-13", "tipo": "servicio", "item_id": 1, "nombre": "x", "sintetico": False,
                 "unidades": 1, "monto": 1}]).encode(),
    json.dumps([{"mes": "2026-11", "tipo": "servicio", "item_id": 1, "nombre": "x", "sintetico": False,
                 "unidades": 1, "monto": -5}]).encode(),
])
def test_respuesta_fuera_de_contrato_es_503(entorno, crudo):
    cliente, _ = entorno(SupabaseFalso(crudo=crudo))
    r = pedir(cliente)
    assert r.status_code == 503 and r.json()["codigo"] == "datos_no_disponibles"


def test_stock_negativo_se_recorta_a_cero_sin_503(entorno):
    # 0013 deja el check de stock como `not valid`: puede haber filas antiguas con stock < 0.
    cliente, _ = entorno(SupabaseFalso(productos=[{"id": 5, "nombre": "Aceite", "stock": -3}]))
    r = pedir(cliente)
    assert r.status_code == 200
    assert r.json()["a_reponer"] == [{"producto_id": 5, "nombre": "Aceite", "stock": 0, "demanda_prevista": 10, "faltante": 10}]


def test_producto_con_stock_null_es_503(entorno):
    cliente, _ = entorno(SupabaseFalso(productos=[{"id": 1, "nombre": "x", "stock": None}]))
    assert pedir(cliente).status_code == 503


@pytest.mark.parametrize("clave", [None, ""])
def test_sin_clave_publica_arranca_y_responde_503(entorno, caplog, clave):
    cliente, supabase = entorno(clave=clave)
    with caplog.at_level(logging.INFO):
        r = pedir(cliente)
    assert r.status_code == 503 and r.json()["codigo"] == "datos_no_disponibles"
    assert supabase.llamadas == []
    assert "SUPABASE_ANON_KEY" in caplog.text


def test_supabase_que_no_responde_corta_en_el_plazo_total(monkeypatch):
    """Spec «Supabase caido»: el plazo cubre las DOS peticiones, no cada una."""
    liberar = threading.Event()

    class Manejador(BaseHTTPRequestHandler):
        def do_POST(self):
            # La RPC tarda 0,6 de los 1,0 s de plazo; la consulta de productos no responde nunca.
            # Se lee el cuerpo: cerrar con datos sin leer manda un RST y la prueba fallaria por otra causa.
            self.rfile.read(int(self.headers["Content-Length"]))
            time.sleep(0.6)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b"[]")

        def do_GET(self):
            liberar.wait(5)

        def log_message(self, *_):
            pass

    monkeypatch.setattr(ventas, "ESPERA_S", 1.0)
    servidor = ThreadingHTTPServer(("127.0.0.1", 0), Manejador)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    supabase = ventas.Supabase(f"http://127.0.0.1:{servidor.server_port}", CLAVE_PUBLICA)
    try:
        inicio = time.monotonic()
        with pytest.raises(ventas.FalloDatos) as fallo:
            ventas.leer(supabase, TOKEN, date(2023, 12, 1), date(2026, 11, 30))
        transcurrido = time.monotonic() - inicio
    finally:
        liberar.set()
        servidor.shutdown()
        servidor.server_close()
    assert fallo.value.codigo == "datos_no_disponibles"
    assert 0.9 < transcurrido < 1.6


def test_la_clave_no_aparece_en_la_representacion():
    assert CLAVE_PUBLICA not in repr(ventas.Supabase(URL_SUPABASE, CLAVE_PUBLICA))


def test_redondeo_y_enteros():
    r = generar([fila("2026-11", 1), fila("2026-11", 0, True), fila("2026-10", 2)], [], AHORA)
    # (1 + 0,3*0)/1,3 = 0,77 -> 1: montos enteros, mitad hacia arriba.
    assert r.historico[-1].monto_modelo == 1
    assert all(isinstance(h.monto_modelo, int) for h in r.historico)
