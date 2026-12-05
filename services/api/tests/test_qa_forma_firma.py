"""QA nv-qa 2026-12-04: casos de R1 (clasificador de forma) y R3 (firma de fotos)
que los demas tests no tocan: Storage real que gotea, la clave en logs, modelo
colgado y artefactos rotos."""

import json
import logging
import socket
import threading
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.services import firma_fotos
from app.vision import forma_cnn
from app.vision.esquemas import Modelo
from app.vision.forma_cnn import ClasificadorForma

from .test_recomendaciones import reglas_base

CLAVE = "clave-de-servicio-falsa-QA-9f8e7d"
SHA = "a" * 64
ETIQUETAS = ("almendra", "cuadrada", "otra_forma", "ovalada", "redonda")
FOTO = np.zeros((224, 224, 3), np.uint8)


# --- R3: Storage lento con un servidor real ----------------------------------


def _servidor_goteo(intervalo_s: float, bytes_totales: int):
    """Acepta, manda cabeceras validas y luego 1 byte de cuerpo cada `intervalo_s`.

    Cada operacion de socket termina antes de 3 s, asi que el timeout por operacion
    de urllib nunca salta aunque el total sea mucho mayor.
    """
    srv = socket.socket()
    srv.bind(("127.0.0.1", 0))
    srv.listen(128)
    parar = threading.Event()

    def atender():
        srv.settimeout(0.5)
        while not parar.is_set():
            try:
                conn, _ = srv.accept()
            except OSError:
                continue
            threading.Thread(target=servir, args=(conn,), daemon=True).start()

    def servir(conn):
        with conn:
            conn.recv(65536)
            cuerpo = b"[" + b" " * (bytes_totales - 2) + b"]"
            conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                         + f"Content-Length: {len(cuerpo)}\r\n\r\n".encode())
            for b in cuerpo:
                if parar.is_set():
                    break
                try:
                    conn.sendall(bytes([b]))
                except OSError:
                    break
                time.sleep(intervalo_s)

    hilo = threading.Thread(target=atender, daemon=True)
    hilo.start()
    return srv, parar


def test_storage_que_gotea_no_supera_3_s_en_total():
    srv, parar = _servidor_goteo(intervalo_s=1.0, bytes_totales=8)
    try:
        storage = firma_fotos.Storage(f"http://127.0.0.1:{srv.getsockname()[1]}", CLAVE)
        t0 = time.monotonic()
        resultado = firma_fotos.firmar(storage, [SHA])
        transcurrido = time.monotonic() - t0
    finally:
        parar.set()
        srv.close()
    assert resultado == {}
    # Spec «Firma de fotos»: espera maxima de 3 s. Margen de 1 s.
    assert transcurrido < 4.0, f"la firma tardo {transcurrido:.1f} s"


def test_storage_lento_no_bloquea_salud(monkeypatch, tmp_path):
    """Mas firmas lentas en curso que hilos tiene el pool (40): /salud (def) espera como mucho un plazo.

    Plazo reducido a 1 s para que el caso sea rapido; el plazo real lo cubre el test anterior.
    Sin plazo total, cada firma retendria su hilo 6 s (20 bytes a 0.3 s).
    """
    srv, parar = _servidor_goteo(intervalo_s=0.3, bytes_totales=20)
    rutas = tmp_path / "reglas.json"
    rutas.write_text(json.dumps(reglas_base()))
    monkeypatch.setattr(main, "RUTA_REGLAS_DISENO", rutas)
    monkeypatch.setattr(firma_fotos, "ESPERA_S", 1)
    storage = firma_fotos.Storage(f"http://127.0.0.1:{srv.getsockname()[1]}", CLAVE)
    monkeypatch.setattr(firma_fotos, "desde_entorno", lambda: storage)
    try:
        with TestClient(app) as c:
            respuestas = []
            hilos = [
                threading.Thread(target=lambda: respuestas.append(c.get("/recomendaciones/diseno?forma=cuadrada")))
                for _ in range(45)
            ]
            for h in hilos:
                h.start()
            time.sleep(0.3)
            t0 = time.monotonic()
            salud = c.get("/salud")
            espera_salud = time.monotonic() - t0
            for h in hilos:
                h.join(10)
    finally:
        parar.set()
        srv.close()
    assert salud.status_code == 200
    assert espera_salud < 2.0, f"/salud tardo {espera_salud:.1f} s"
    assert len(respuestas) == 45
    assert all(r.status_code == 200 for r in respuestas)
    assert all(x["fotos"] == [] for r in respuestas for x in r.json()["recomendaciones"])


# --- R3: la clave no aparece en logs ante cada tipo de fallo ------------------


class _Responder:
    def __init__(self, status, cuerpo=b"", cabeceras=()):
        self.status, self.cuerpo, self.cabeceras = status, cuerpo, cabeceras


def _servidor_http(responder: _Responder):
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    class H(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers.get("Content-Length", 0)))
            self.send_response(responder.status)
            for k, v in responder.cabeceras:
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(responder.cuerpo)))
            self.end_headers()
            self.wfile.write(responder.cuerpo)

        def log_message(self, *a):
            pass

    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


@pytest.mark.parametrize(
    "resp",
    [
        _Responder(500, b'{"error":"' + CLAVE.encode() + b'"}'),
        _Responder(401, b"Invalid JWT " + CLAVE.encode()),
        _Responder(302, b"", (("Location", "http://evil.test/x"),)),
        _Responder(200, b"<html>" + CLAVE.encode()),
        _Responder(200, b'{"error": "x"}'),
        _Responder(200, b'[{"path": "insta/' + SHA.encode() + b'.jpg", "signedURL": "/object/sign/x?token=' + CLAVE.encode() + b'"}]'),
    ],
)
def test_la_clave_no_sale_en_logs_con_storage_real(resp, caplog):
    srv = _servidor_http(resp)
    try:
        storage = firma_fotos.Storage(f"http://127.0.0.1:{srv.server_address[1]}", CLAVE)
        with caplog.at_level(logging.DEBUG):
            firma_fotos.firmar(storage, [SHA])
    finally:
        srv.shutdown()
    assert CLAVE not in caplog.text
    assert CLAVE not in repr(storage)


# --- R3: URL sin host, conexion por IP, tope de cuerpo y enganche del plazo ---

URLS_SIN_HOST = ["https:///storage", "https://:443", "https://?x"]


@pytest.mark.parametrize("url", URLS_SIN_HOST + ["https://h:puerto", "http://proyecto.supabase.co"])
def test_desde_entorno_rechaza_url_sin_host_o_sin_https(monkeypatch, url):
    monkeypatch.setenv("SUPABASE_URL", url)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", CLAVE)
    assert firma_fotos.desde_entorno() is None


@pytest.mark.parametrize("url", URLS_SIN_HOST)
def test_url_sin_host_nunca_da_500(monkeypatch, tmp_path, url):
    """Aunque un Storage asi se colara sin pasar por desde_entorno, firmar no lanza."""
    rutas = tmp_path / "reglas.json"
    rutas.write_text(json.dumps(reglas_base()))
    monkeypatch.setattr(main, "RUTA_REGLAS_DISENO", rutas)
    monkeypatch.setattr(firma_fotos, "desde_entorno", lambda: firma_fotos.Storage(url, CLAVE))
    with TestClient(app) as c:
        r = c.get("/recomendaciones/diseno?forma=cuadrada")
    assert r.status_code == 200
    assert all(x["fotos"] == [] for x in r.json()["recomendaciones"])


def test_conectar_reparte_el_plazo_entre_ip_y_no_reintenta_vencido(monkeypatch):
    """Dos IP que no responden: el total no pasa del plazo (antes, timeout completo por IP)."""
    monkeypatch.setattr(firma_fotos, "ESPERA_S", 0.5)
    timeouts: list[float] = []

    class SocketMudo:
        def __init__(self, *_a):
            self._t = None

        def settimeout(self, t):
            self._t = t

        def connect(self, _destino):
            timeouts.append(self._t)
            time.sleep(self._t)
            raise TimeoutError("timed out")

        def close(self):
            pass

    destinos = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.0.2.1", 443)),
                (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.0.2.2", 443))]
    monkeypatch.setattr(firma_fotos.socket, "getaddrinfo", lambda *_a, **_k: destinos)
    monkeypatch.setattr(firma_fotos.socket, "socket", SocketMudo)
    t0 = time.monotonic()
    with pytest.raises(TimeoutError), firma_fotos._Plazo() as plazo:
        plazo.conectar(("storage.test", 443), 0.5)
    assert time.monotonic() - t0 < 0.8
    assert len(timeouts) == 1 and timeouts[0] <= 0.5


def test_respuesta_de_storage_mayor_de_1_mib_deja_fotos_vacias():
    cuerpo = b"[" + b" " * firma_fotos.MAX_RESPUESTA + b"]"
    srv = _servidor_http(_Responder(200, cuerpo))
    try:
        storage = firma_fotos.Storage(f"http://127.0.0.1:{srv.server_address[1]}", CLAVE)
        assert firma_fotos.firmar(storage, [SHA]) == {}
    finally:
        srv.shutdown()


def test_la_firma_usa_el_enganche_del_plazo(monkeypatch):
    """Si http.client dejara de llamar a _create_connection, el plazo total no cubriria el
    socket y la firma volveria a colgarse en silencio: este test lo detecta."""
    usados: list[bool] = []
    original = firma_fotos._Plazo.__exit__

    def registrar(self, *exc):
        usados.append(self.usado)
        return original(self, *exc)

    monkeypatch.setattr(firma_fotos._Plazo, "__exit__", registrar)
    cuerpo = b'[{"path": "insta/' + SHA.encode() + b'.jpg", "signedURL": "/object/sign/x"}]'
    srv = _servidor_http(_Responder(200, cuerpo))
    try:
        storage = firma_fotos.Storage(f"http://127.0.0.1:{srv.server_address[1]}", CLAVE)
        assert SHA in firma_fotos.firmar(storage, [SHA])
    finally:
        srv.shutdown()
    assert usados == [True]


# --- R3: endpoint real sin reglas_diseno.json ni variables de entorno ---------


def test_api_real_sin_artefacto_responde_sin_datos(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "RUTA_REGLAS_DISENO", tmp_path / "no_existe.json")
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    with TestClient(app) as c:
        for consulta in ("", "?forma=ovalada", "?forma=ovalada&ruta=otro/x.jpg&sha256=" + SHA, "?Forma=CUADRADA"):
            r = c.get("/recomendaciones/diseno" + consulta)
            assert r.status_code == 200, consulta
            assert r.json()["estado"] == "sin_datos"
            assert r.json()["version_reglas"] is None
        assert c.get("/salud").status_code == 200


# --- R1: modelo colgado, concurrencia y /salud --------------------------------


def _colgado():
    candado = threading.Lock()
    nunca = threading.Event()

    def predecir(_x):
        with candado:  # como forma_cnn._interprete
            nunca.wait(30)
            raise RuntimeError

    return ClasificadorForma(predecir, ETIQUETAS, 0.6, Modelo(nombre="m", version="v")), nunca


def test_modelo_colgado_corta_en_cada_peticion_sin_acumular():
    c, nunca = _colgado()
    try:
        tiempos = []
        for _ in range(3):
            t0 = time.monotonic()
            r = forma_cnn.clasificar(c, FOTO)
            tiempos.append(time.monotonic() - t0)
            assert r.motivo == "clasificacion_fallida"
        assert max(tiempos) < 2.6, tiempos
    finally:
        nunca.set()


def test_modelo_colgado_en_paralelo_cada_una_corta_a_2_s():
    c, nunca = _colgado()
    resultados, tiempos = [], []

    def una():
        t0 = time.monotonic()
        resultados.append(forma_cnn.clasificar(c, FOTO).motivo)
        tiempos.append(time.monotonic() - t0)

    try:
        hilos = [threading.Thread(target=una) for _ in range(5)]
        for h in hilos:
            h.start()
        for h in hilos:
            h.join()
    finally:
        nunca.set()
    assert resultados == ["clasificacion_fallida"] * 5
    assert max(tiempos) < 2.6, tiempos


@pytest.mark.parametrize(
    "salida",
    [
        np.array([1.004, 0.0, 0.0, 0.0, 0.0]),  # suma dentro de tolerancia pero p > 1
        np.array([0.6, 0.4, np.nan, 0.0, 0.0]),
        np.array([np.inf, 0, 0, 0, 0]),
        np.array([[0.9, 0.1, 0, 0, 0]]),  # forma (1, n): reshape la aplana y se acepta
        np.array([0.9, 0.1, 0, 0, 0], dtype=np.float16),
        "texto",
        None,
    ],
)
def test_salidas_raras_nunca_lanzan(salida):
    c = ClasificadorForma(lambda _x: salida, ETIQUETAS, 0.6, Modelo(nombre="m", version="v"))
    r = forma_cnn.clasificar(c, FOTO)
    assert r.estado in ("ok", "no_concluyente")


@pytest.mark.parametrize(
    "p,esperado",
    [
        (0.6, "ok"),
        (np.float32(0.6), "ok"),
        (0.5995, None),  # round(0.5995, 3) en float64 = 0.599 -> confianza_baja
        (np.float32(0.5995), None),
        (0.59949, "confianza_baja"),
        (0.6004, "ok"),
    ],
)
def test_limite_0_6(p, esperado):
    resto = (1.0 - float(p)) / 4
    probs = np.array([resto, float(p), resto, resto, resto], dtype=np.float32 if isinstance(p, np.float32) else np.float64)
    c = ClasificadorForma(lambda _x: probs, ETIQUETAS, 0.6, Modelo(nombre="m", version="v"))
    r = forma_cnn.clasificar(c, FOTO)
    publicado = r.confianza
    # Invariante: si sale ok, la confianza publicada es >= minimo; si sale baja, la redondeada < minimo.
    if r.estado == "ok":
        assert publicado >= 0.6
    else:
        assert r.motivo == "confianza_baja"
        assert round(float(probs[1]), 3) < 0.6
    if esperado is not None:
        assert (r.estado if r.estado == "ok" else r.motivo) == esperado


# --- R1: carga con artefactos rotos -------------------------------------------


def _carpeta(tmp_path, metadatos_txt=None):
    carpeta = tmp_path / "forma"
    carpeta.mkdir(exist_ok=True)
    (carpeta / "etiquetas.json").write_text(json.dumps({str(i): e for i, e in enumerate(ETIQUETAS)}))
    (carpeta / "metadatos.json").write_text(
        metadatos_txt
        or json.dumps({"tarea": "forma", "confianza_minima_forma": 0.6, "model": {"name": "m", "version": "v"}})
    )
    return carpeta


@pytest.mark.parametrize("tipo", ["ausente", "vacio", "aleatorio", "directorio", "flatbuffer_falso"])
def test_tflite_roto_no_tumba_el_arranque(tmp_path, tipo):
    carpeta = _carpeta(tmp_path)
    ruta = carpeta / "modelo.tflite"
    if tipo == "vacio":
        ruta.write_bytes(b"")
    elif tipo == "aleatorio":
        ruta.write_bytes(np.random.default_rng(0).bytes(4096))
    elif tipo == "directorio":
        ruta.mkdir()
    elif tipo == "flatbuffer_falso":
        ruta.write_bytes(b"\x1c\x00\x00\x00TFL3" + b"\xff" * 200)
    assert forma_cnn.cargar_opcional(carpeta) is None


@pytest.mark.parametrize(
    "texto",
    [
        '{"tarea": "forma", "confianza_minima_forma": NaN, "model": {"name": "m", "version": "v"}}',
        '{"tarea": "forma", "confianza_minima_forma": Infinity, "model": {"name": "m", "version": "v"}}',
        '{"tarea": "forma", "model": {"name": "m", "version": "v"}}',
        "[" * 100000,
        "\xff\xfe",
    ],
)
def test_metadatos_rotos_no_tumban_el_arranque(tmp_path, texto):
    assert forma_cnn.cargar_opcional(_carpeta(tmp_path, texto)) is None


def test_salud_200_con_modelo_de_forma_roto(monkeypatch, tmp_path):
    carpeta = _carpeta(tmp_path)
    (carpeta / "modelo.tflite").write_bytes(b"basura")
    monkeypatch.setattr(main, "RUTA_FORMA", carpeta)
    with TestClient(app) as c:
        r = c.get("/salud")
    assert r.status_code == 200
    assert r.json()["clasificador_forma_cargado"] is False
