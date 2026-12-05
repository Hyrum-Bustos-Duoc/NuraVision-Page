"""GET /recomendaciones/diseno: contrato, degradacion sin reglas y firma de fotos.

El artefacto real (app/vision/reglas_diseno.json) lo genera la tarea 2.4; aqui se
usa uno sintetico en tmp_path. Storage se simula sustituyendo firma_fotos._enviar:
ningun test necesita la clave real ni red.
"""

import copy
import json
import logging
import threading
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import main
from app.main import app
from app.schemas.recomendaciones import AVISO_DISENO, RecomendacionesDiseno, ReglasDiseno
from app.services import firma_fotos
from app.services.recomendaciones import cargar_reglas
from app.vision import forma_cnn

URL_SUPABASE = "https://proyecto.supabase.co"
# Valor reconocible para buscarlo en respuestas y logs; no es una clave real.
CLAVE = "clave-de-servicio-falsa-0123456789"
CATEGORIAS = ["color_solido", "francesa", "degradado", "glitter", "cromado", "arte_a_mano", "pedreria_3d"]
FORMAS = ["almendra", "cuadrada", "ovalada", "redonda", "stiletto"]


def sha(n: int) -> str:
    return f"{n:064x}"


def rec(categoria: str, fotos: list[str], imagenes: int = 9) -> dict:
    return {"categoria": categoria, "frecuencia": 0.4, "afinidad": 1.2, "imagenes": imagenes, "fotos": fotos}


def reglas_base() -> dict:
    return {
        "version": "2026-12-01+3fa9c01b2d4e",
        "imagenes": {"etiquetadas": 300, "aptas": 250, "con_diseno": 200},
        "categorias": {c: {"nombre": f"Nombre {c}", "descripcion": f"Descripcion {c}"} for c in CATEGORIAS},
        "por_forma": {
            **{f: {"imagenes_con_diseno": 0, "recomendaciones": []} for f in FORMAS},
            "cuadrada": {
                "imagenes_con_diseno": 40,
                "recomendaciones": [
                    rec("francesa", [sha(i) for i in range(1, 7)]),
                    rec("color_solido", [sha(7)]),
                    rec("glitter", []),
                ],
            },
        },
        "general": [rec("color_solido", [sha(1), sha(8)]), rec("degradado", [sha(9)])],
    }


class StorageFalso:
    """Sustituto de firma_fotos._enviar: registra cada peticion y firma lo que le piden."""

    def __init__(self, error: Exception | None = None, cuerpo: bytes | None = None, faltan: tuple[str, ...] = ()):
        self.error, self.cuerpo, self.faltan = error, cuerpo, faltan
        self.llamadas: list[tuple[str, dict, dict]] = []

    def __call__(self, url: str, cabeceras: dict, cuerpo: bytes) -> bytes:
        pedido = json.loads(cuerpo)
        self.llamadas.append((url, cabeceras, pedido))
        if self.error is not None:
            raise self.error
        if self.cuerpo is not None:
            return self.cuerpo
        return json.dumps([
            {"error": "not found", "path": p, "signedURL": None} if p in self.faltan
            else {"error": None, "path": p, "signedURL": f"/object/sign/referencias-diseno/{p}?token=t{i}"}
            for i, p in enumerate(pedido["paths"])
        ]).encode()


@pytest.fixture
def entorno(monkeypatch, tmp_path):
    """Arranca la app con un artefacto de prueba, Storage simulado y las variables de entorno dadas."""

    def arrancar(reglas: dict | str | None = None, storage: StorageFalso | None = None,
                 url: str | None = URL_SUPABASE, clave: str | None = CLAVE) -> tuple[TestClient, StorageFalso]:
        ruta = tmp_path / "reglas_diseno.json"
        if reglas is not None:
            ruta.write_text(reglas if isinstance(reglas, str) else json.dumps(reglas), encoding="utf-8")
        monkeypatch.setattr(main, "RUTA_REGLAS_DISENO", ruta)
        for nombre, valor in (("SUPABASE_URL", url), ("SUPABASE_SERVICE_ROLE_KEY", clave)):
            if valor is None:
                monkeypatch.delenv(nombre, raising=False)
            else:
                monkeypatch.setenv(nombre, valor)
        storage = storage or StorageFalso()
        monkeypatch.setattr(firma_fotos, "_enviar", storage)
        return TestClient(app), storage

    return arrancar


def pedir(cliente: TestClient, consulta: str = ""):
    with cliente as c:
        return c.get("/recomendaciones/diseno" + (f"?{consulta}" if consulta else ""))


# --- Contrato ---------------------------------------------------------------


def test_forma_con_datos(entorno):
    cliente, _ = entorno(reglas_base())
    r = pedir(cliente, "forma=cuadrada")
    assert r.status_code == 200
    cuerpo = r.json()
    assert (cuerpo["estado"], cuerpo["base"], cuerpo["motivo_general"], cuerpo["forma"]) == ("ok", "forma", None, "cuadrada")
    assert [x["categoria"] for x in cuerpo["recomendaciones"]] == ["francesa", "color_solido", "glitter"]
    assert all(x["nombre"] and x["descripcion"] for x in cuerpo["recomendaciones"])
    assert cuerpo["recomendaciones"][0]["nombre"] == "Nombre francesa"
    assert cuerpo["aviso"] == AVISO_DISENO
    assert cuerpo["version_reglas"] == "2026-12-01+3fa9c01b2d4e"


def test_forma_con_pocos_datos_cae_a_general(entorno):
    cliente, _ = entorno(reglas_base())
    cuerpo = pedir(cliente, "forma=stiletto").json()
    assert (cuerpo["estado"], cuerpo["base"], cuerpo["motivo_general"], cuerpo["forma"]) == ("ok", "general", "pocos_datos_forma", "stiletto")
    assert [x["categoria"] for x in cuerpo["recomendaciones"]] == ["color_solido", "degradado"]


def test_sin_forma(entorno):
    cliente, _ = entorno(reglas_base())
    cuerpo = pedir(cliente).json()
    assert (cuerpo["estado"], cuerpo["base"], cuerpo["motivo_general"], cuerpo["forma"]) == ("ok", "general", "sin_forma", None)


@pytest.mark.parametrize("consulta", [
    "forma=bailarina", "forma=otra_forma", "forma=", "forma=CUADRADA", "forma=%20ovalada",
    "forma=ovalada&forma=cuadrada", "forma=ovalada&forma=ovalada",
])
def test_forma_invalida_es_400_forma_invalida(entorno, consulta):
    cliente, storage = entorno(reglas_base())
    r = pedir(cliente, consulta)
    assert r.status_code == 400
    cuerpo = r.json()
    assert cuerpo["codigo"] == "forma_invalida"
    assert isinstance(cuerpo["detalle"], str) and cuerpo["detalle"].strip()
    assert set(cuerpo) == {"codigo", "detalle"}
    assert storage.llamadas == []


def test_parametros_extra_se_ignoran_y_no_llegan_a_storage(entorno):
    cliente, storage = entorno(reglas_base())
    con_extra = pedir(cliente, "forma=cuadrada&ruta=otro-bucket/x.jpg").json()
    sin_extra = pedir(cliente, "forma=cuadrada").json()
    assert con_extra == sin_extra
    assert all("otro-bucket" not in json.dumps(pedido) for _, _, pedido in storage.llamadas)


def _ok_valida(**cambios) -> dict:
    base = {
        "estado": "ok", "base": "forma", "motivo_general": None, "forma": "cuadrada", "version_reglas": "v",
        "recomendaciones": [{"categoria": "francesa", "frecuencia": 0.5, "afinidad": 1.0, "imagenes": 5,
                             "nombre": "N", "descripcion": "D", "fotos": []}],
    }
    return {**base, **cambios}


def test_la_respuesta_valida_se_construye():
    RecomendacionesDiseno(**_ok_valida())


@pytest.mark.parametrize("datos", [
    _ok_valida(base=None),
    _ok_valida(estado="sin_datos", base=None),  # sin_datos con recomendaciones
    _ok_valida(recomendaciones=_ok_valida()["recomendaciones"] * 4),
    _ok_valida(recomendaciones=[]),
    _ok_valida(recomendaciones=[{**_ok_valida()["recomendaciones"][0], "categoria": "otro"}]),
    _ok_valida(recomendaciones=[{**_ok_valida()["recomendaciones"][0],
                                 "fotos": [{"sha256": sha(i), "url": "https://x/y"} for i in range(7)]}]),
    _ok_valida(recomendaciones=[{**_ok_valida()["recomendaciones"][0], "nombre": "   "}]),
    _ok_valida(forma=None),  # base forma sin forma
    _ok_valida(base="general", motivo_general=None),
    _ok_valida(base="general", motivo_general="sin_forma"),  # sin_forma con forma
    _ok_valida(base="general", motivo_general="pocos_datos_forma", forma=None),
    _ok_valida(version_reglas=None),
    _ok_valida(aviso=""),
    _ok_valida(aviso="   "),
])
def test_invariantes_del_contrato(datos):
    with pytest.raises(ValidationError):
        RecomendacionesDiseno(**datos)


# --- Degradacion sin reglas ---------------------------------------------------


def test_sin_artefacto_responde_sin_datos_y_analizar_no_cambia(entorno):
    cliente, _ = entorno(None)
    with cliente as c:
        r = c.get("/recomendaciones/diseno?forma=ovalada")
        analizar = c.post("/vision/analizar", files={"foto": ("f.png", b"no es imagen", "image/png")})
    assert r.status_code == 200
    assert r.json() == {
        "estado": "sin_datos", "base": None, "motivo_general": None, "forma": "ovalada",
        "recomendaciones": [], "aviso": AVISO_DISENO, "version_reglas": None,
    }
    # Mismo resultado que sin esta feature: o 400 por imagen invalida o 503 sin modelo, nunca otra cosa.
    assert (analizar.status_code, analizar.json()["codigo"]) in {(400, "imagen_invalida"), (503, "modelo_no_disponible")}


def _con(**cambios):
    """Copia de reglas_base() con una modificacion aplicada por una funcion."""
    def construir():
        datos = copy.deepcopy(reglas_base())
        for aplicar in cambios.values():
            aplicar(datos)
        return datos
    return construir


def test_una_foto_puede_repetirse_entre_listas_distintas():
    # reglas_base() ya usa sha(1) en cuadrada y en general: debe validar.
    ReglasDiseno(**reglas_base())


ARTEFACTOS_INVALIDOS = {
    "categoria_otro": _con(a=lambda d: d["general"].append(rec("otro", []))),
    "imagenes_3": _con(a=lambda d: d["general"].__setitem__(0, rec("color_solido", [], imagenes=3))),
    "siete_fotos": _con(a=lambda d: d["general"].__setitem__(0, rec("color_solido", [sha(i) for i in range(7)]))),
    "sha_mayusculas": _con(a=lambda d: d["general"].__setitem__(0, rec("color_solido", ["A" * 64]))),
    "sha_corto": _con(a=lambda d: d["general"].__setitem__(0, rec("color_solido", ["a" * 10]))),
    "sha_con_salto": _con(a=lambda d: d["general"].__setitem__(0, rec("color_solido", ["a" * 64 + "\n"]))),
    "foto_repetida": _con(a=lambda d: d["general"].__setitem__(0, rec("color_solido", [sha(1), sha(1)]))),
    "categoria_desconocida": _con(a=lambda d: d["general"].append(rec("acuarela", []))),
    # Misma foto en dos recomendaciones de la misma lista (design.md «Seleccion de fotos»).
    "foto_repetida_entre_recomendaciones": _con(a=lambda d: d["general"].__setitem__(1, rec("degradado", [sha(8)]))),
    "categoria_repetida": _con(a=lambda d: d["general"].append(rec("color_solido", []))),
    "cuatro_recomendaciones": _con(a=lambda d: d["general"].extend([rec("glitter", []), rec("cromado", [])])),
    "version_vacia": _con(a=lambda d: d.__setitem__("version", "")),
    "version_espacios": _con(a=lambda d: d.__setitem__("version", "   ")),
    "version_no_texto": _con(a=lambda d: d.__setitem__("version", 7)),
    "falta_una_forma": _con(a=lambda d: d["por_forma"].pop("redonda")),
    "falta_una_categoria": _con(a=lambda d: d["categorias"].pop("cromado")),
    "texto_vacio": _con(a=lambda d: d["categorias"]["francesa"].__setitem__("nombre", " ")),
}


@pytest.mark.parametrize("nombre", list(ARTEFACTOS_INVALIDOS))
def test_artefacto_invalido_no_carga_y_deja_el_motivo_en_el_log(tmp_path, caplog, nombre):
    ruta = tmp_path / "reglas.json"
    ruta.write_text(json.dumps(ARTEFACTOS_INVALIDOS[nombre]()), encoding="utf-8")
    with caplog.at_level(logging.WARNING):
        assert cargar_reglas(ruta) is None
    assert "reglas de diseno" in caplog.text.lower()


@pytest.mark.parametrize("contenido", ["{no es json", "[]", "null", "\xff"])
def test_artefacto_ilegible_no_carga(tmp_path, contenido):
    ruta = tmp_path / "reglas.json"
    ruta.write_text(contenido, encoding="latin-1")
    assert cargar_reglas(ruta) is None


def test_el_artefacto_de_prueba_si_carga(tmp_path):
    ruta = tmp_path / "reglas.json"
    ruta.write_text(json.dumps(reglas_base()), encoding="utf-8")
    assert isinstance(cargar_reglas(ruta), ReglasDiseno)


def test_artefacto_invalido_responde_sin_datos(entorno):
    cliente, storage = entorno(ARTEFACTOS_INVALIDOS["categoria_otro"]())
    r = pedir(cliente, "forma=cuadrada")
    assert r.status_code == 200
    assert (r.json()["estado"], r.json()["version_reglas"]) == ("sin_datos", None)
    assert storage.llamadas == []


def test_general_vacia_y_forma_sin_lista_es_sin_datos_con_version(entorno):
    datos = reglas_base()
    datos["general"] = []
    cliente, _ = entorno(datos)
    cuerpo = pedir(cliente, "forma=ovalada").json()
    assert (cuerpo["estado"], cuerpo["base"], cuerpo["recomendaciones"]) == ("sin_datos", None, [])
    assert cuerpo["version_reglas"] == "2026-12-01+3fa9c01b2d4e"
    # La forma con lista sigue funcionando aunque general este vacia.
    assert pedir(cliente, "forma=cuadrada").json()["base"] == "forma"


@pytest.mark.skipif(not main.RUTA_REGLAS_DISENO.is_file(), reason="Falta el artefacto versionado (tarea 2.4)")
def test_artefacto_versionado_sano():
    reglas = cargar_reglas(main.RUTA_REGLAS_DISENO)
    assert reglas is not None
    assert 1 <= len(reglas.general) <= 3
    with TestClient(app) as c:
        cuerpo = c.get("/recomendaciones/diseno").json()
    assert (cuerpo["estado"], cuerpo["base"]) == ("ok", "general")


# --- Firma de fotos -------------------------------------------------------------


def test_fotos_firmadas_en_orden_con_una_sola_peticion(entorno, caplog):
    cliente, storage = entorno(reglas_base())
    with caplog.at_level(logging.DEBUG):
        r = pedir(cliente, "forma=cuadrada")
    francesa = r.json()["recomendaciones"][0]
    assert [f["sha256"] for f in francesa["fotos"]] == [sha(i) for i in range(1, 7)]
    for i, foto in enumerate(francesa["fotos"]):
        assert foto["url"] == f"{URL_SUPABASE}/storage/v1/object/sign/referencias-diseno/insta/{sha(i + 1)}.jpg?token=t{i}"
    assert [f["sha256"] for f in r.json()["recomendaciones"][1]["fotos"]] == [sha(7)]
    assert r.json()["recomendaciones"][2]["fotos"] == []
    assert len(storage.llamadas) == 1
    url, cabeceras, pedido = storage.llamadas[0]
    assert url == f"{URL_SUPABASE}/storage/v1/object/sign/referencias-diseno"
    assert pedido == {"expiresIn": 3600, "paths": [f"insta/{sha(i)}.jpg" for i in range(1, 8)]}
    assert cabeceras["Authorization"] == f"Bearer {CLAVE}"
    assert CLAVE not in r.text and CLAVE not in caplog.text


def test_supabase_url_sin_https_no_llama_a_storage(entorno):
    cliente, storage = entorno(reglas_base(), url="http://proyecto.supabase.co")
    r = pedir(cliente, "forma=cuadrada")
    assert r.status_code == 200
    assert all(x["fotos"] == [] for x in r.json()["recomendaciones"])
    assert storage.llamadas == []


@pytest.mark.parametrize(
    "url, clave",
    [
        ("HTTPS://proyecto.supabase.co", CLAVE),
        ("Https://proyecto.supabase.co/", CLAVE),
        (" https://proyecto.supabase.co", CLAVE),
        ("https://proyecto.supabase.co/\n", CLAVE),
        (URL_SUPABASE, CLAVE + "\n"),
        (URL_SUPABASE, f"  {CLAVE}\r\n"),
    ],
)
def test_variables_con_mayusculas_o_espacios_se_normalizan(entorno, url, clave):
    """Regresion QA 2026-12-05: antes 'HTTPS://' o un espacio delante daban 500 al validar FotoDiseno.url."""
    cliente, storage = entorno(reglas_base(), url=url, clave=clave)
    r = pedir(cliente, "forma=cuadrada")
    assert r.status_code == 200
    fotos = r.json()["recomendaciones"][0]["fotos"]
    assert len(fotos) == 6
    assert all(f["url"].startswith(f"{URL_SUPABASE}/storage/v1/object/sign/") for f in fotos)
    destino, cabeceras, _ = storage.llamadas[0]
    assert destino == f"{URL_SUPABASE}/storage/v1/object/sign/referencias-diseno"
    # Con el \n, http.client real lanzaria ValueError al poner la cabecera.
    assert cabeceras["Authorization"] == f"Bearer {CLAVE}" and cabeceras["apikey"] == CLAVE


def test_objeto_borrado_se_omite(entorno):
    borrado = f"insta/{sha(3)}.jpg"
    cliente, _ = entorno(reglas_base(), storage=StorageFalso(faltan=(borrado,)))
    francesa = pedir(cliente, "forma=cuadrada").json()["recomendaciones"][0]
    assert [f["sha256"] for f in francesa["fotos"]] == [sha(i) for i in (1, 2, 4, 5, 6)]


@pytest.mark.parametrize("storage", [
    StorageFalso(error=TimeoutError("timed out")),
    StorageFalso(error=urllib.error.HTTPError(URL_SUPABASE, 500, "Internal", {}, None)),
    StorageFalso(error=urllib.error.URLError("sin red")),
    StorageFalso(cuerpo=b"<html>caido</html>"),
    StorageFalso(cuerpo=b'{"error": "x"}'),
    StorageFalso(cuerpo=b'["no soy un objeto"]'),
    StorageFalso(cuerpo=b"[" * 100000),
], ids=["tiempo", "500", "red", "html", "objeto", "item_no_objeto", "anidado"])
def test_storage_caido_deja_fotos_vacias_sin_tocar_lo_demas(entorno, caplog, storage):
    cliente, _ = entorno(reglas_base(), storage=storage)
    with caplog.at_level(logging.INFO):
        r = pedir(cliente, "forma=cuadrada")
    assert r.status_code == 200
    cuerpo = r.json()
    assert all(x["fotos"] == [] for x in cuerpo["recomendaciones"])
    # Despues de la peticion: entorno() sustituye el Storage simulado.
    esperado = pedir(entorno(reglas_base())[0], "forma=cuadrada").json()
    for x in esperado["recomendaciones"]:
        x["fotos"] = []
    assert cuerpo == esperado
    assert "firma de fotos" in caplog.text.lower()
    assert CLAVE not in caplog.text and URL_SUPABASE not in caplog.text and CLAVE not in r.text


@pytest.mark.parametrize("url, clave", [(None, CLAVE), (URL_SUPABASE, None), (URL_SUPABASE, "")])
def test_sin_variables_arranca_lo_registra_y_sin_fotos(entorno, caplog, url, clave):
    cliente, storage = entorno(reglas_base(), url=url, clave=clave)
    with caplog.at_level(logging.INFO), cliente as c:
        primera = c.get("/recomendaciones/diseno?forma=cuadrada")
        c.get("/recomendaciones/diseno")
    assert primera.status_code == 200
    assert all(x["fotos"] == [] for x in primera.json()["recomendaciones"])
    assert storage.llamadas == []
    assert caplog.text.count("SUPABASE_SERVICE_ROLE_KEY") == 1


def test_la_clave_no_aparece_en_la_representacion_de_la_configuracion():
    assert CLAVE not in repr(firma_fotos.Storage(URL_SUPABASE, CLAVE))


def test_enviar_no_sigue_redirecciones():
    """Una redireccion reenviaria la cabecera con la clave de servicio a otro host."""
    visitas: list[str] = []

    class Manejador(BaseHTTPRequestHandler):
        def do_POST(self):
            visitas.append(self.path)
            self.send_response(302)
            self.send_header("Location", "/destino")
            self.end_headers()

        do_GET = do_POST

        def log_message(self, *_):
            pass

    servidor = ThreadingHTTPServer(("127.0.0.1", 0), Manejador)
    hilo = threading.Thread(target=servidor.serve_forever, daemon=True)
    hilo.start()
    try:
        with pytest.raises(urllib.error.HTTPError):
            firma_fotos._enviar(f"http://127.0.0.1:{servidor.server_port}/origen", {}, b"{}")
    finally:
        servidor.shutdown()
        servidor.server_close()
    assert visitas == ["/origen"]


# --- /salud con el modelo de forma -------------------------------------------------


def test_salud_sin_modelo_de_forma(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "RUTA_FORMA", tmp_path / "no_existe")
    with TestClient(app) as c:
        r = c.get("/salud")
    assert r.status_code == 200
    assert (r.json()["ok"], r.json()["clasificador_forma_cargado"]) == (True, False)


@pytest.mark.skipif(not main.RUTA_MODELO.is_file(), reason="Falta el detector de manos")
def test_salud_con_modelo_de_forma_llega_al_analizador(monkeypatch):
    monkeypatch.setattr(forma_cnn, "cargar_opcional", lambda _carpeta: object())
    with TestClient(app) as c:
        r = c.get("/salud")
    assert (r.json()["ok"], r.json()["clasificador_forma_cargado"]) == (True, True)
