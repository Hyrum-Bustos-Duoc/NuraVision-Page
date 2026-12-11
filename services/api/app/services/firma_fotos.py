"""Firma de las fotos de ejemplo del bucket privado referencias-diseno.

Es el unico sitio que usa la clave de servicio de Supabase, que salta toda la
RLS. Solo firma rutas construidas aqui a partir de sha256 del artefacto de
reglas: el cliente no aporta ninguna ruta, asi que firmar un objeto arbitrario
es imposible por construccion. Va con http.client (biblioteca estandar) para no
anadir un cliente HTTP a la imagen de Render por una sola peticion.
"""

import http.client
import json
import logging
import os
import socket
import threading
import time
import urllib.error
import urllib.parse
from dataclasses import dataclass, field

BUCKET = "referencias-diseno"
VIGENCIA_S = 3600
ESPERA_S = 3
# La respuesta para 6 rutas ocupa unos pocos KB: mas de esto es un fallo, no una firma.
MAX_RESPUESTA = 1024 * 1024

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Storage:
    url: str  # SUPABASE_URL, https y sin barra final
    # repr=False: que un log o una traza con el objeto no imprima la clave.
    clave: str = field(repr=False)


def desde_entorno() -> Storage | None:
    """Se llama una vez al arrancar: sin configuracion valida, todas las fotos salen [] y se avisa aqui."""
    # strip: un espacio o salto de linea pegado al configurar la variable no puede
    # romper la URL (espacio delante) ni la cabecera (http.client rechaza el \n).
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    clave = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not clave:
        log.warning("Falta SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY: las recomendaciones saldran sin fotos")
        return None
    valida = url_https(url)
    if valida is None:
        log.warning("SUPABASE_URL no es una URL https:// con host: las recomendaciones saldran sin fotos")
        return None
    return Storage(valida, clave)


def url_https(url: str) -> str | None:
    """La URL normalizada si es https:// con host; None si no. Tambien la usa app/repositories/ventas.py."""
    try:
        partes = urllib.parse.urlsplit(url)
        _ = partes.port  # un puerto no numerico lanza ValueError aqui y no al pedir
    except ValueError:
        return None
    # Por http la clave viajaria en claro; sin host, http.client fallaria en cada peticion.
    if partes.scheme != "https" or not partes.hostname:
        return None
    # Se devuelve la URL reconstruida, no la cadena original: urlsplit ya bajo el
    # esquema a minusculas y FotoDiseno.url exige ^https:// literal; con
    # "HTTPS://..." la respuesta fallaria al validarse (500).
    return urllib.parse.urlunsplit(partes)


class _Plazo:
    """Corta la peticion entera a los ESPERA_S segundos, no cada operacion de socket.

    El timeout de socket es por operacion: un Storage que gotea un byte cada
    segundo nunca lo dispara y retiene el hilo del pool indefinidamente (y con
    el, /salud). Un temporizador apaga el socket al vencer el plazo: cualquier
    recv bloqueado (cabeceras, cuerpo o TLS) vuelve al instante y la peticion
    falla. Se apaga un dup del socket TCP porque ssl.wrap_socket desengancha el
    original; shutdown actua sobre la conexion, asi que vale cualquier descriptor.

    La conexion TCP no se puede apagar desde otro hilo de forma fiable, asi que
    `conectar` usa como timeout de cada intento el tiempo que queda del plazo y
    no prueba mas IP si ya vencio. Lo que el plazo NO cubre: la resolucion DNS
    (getaddrinfo es bloqueante y no interrumpible); depende del resolver del sistema.
    """

    def __init__(self, espera: float | None = None) -> None:
        # None y no ESPERA_S como valor por defecto: se resuelve al llamar, no al importar.
        self._espera = ESPERA_S if espera is None else espera
        self._candado = threading.Lock()
        self._socket: socket.socket | None = None
        self.vencido = False
        self._fin = 0.0
        self._temporizador = threading.Timer(self._espera, self._vencer)
        self._temporizador.daemon = True

    def _apagar(self) -> None:
        try:
            self._socket.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass  # ya cerrado por el otro extremo

    def _vencer(self) -> None:
        with self._candado:
            self.vencido = True
            if self._socket is not None:
                self._apagar()

    def conectar(self, direccion, timeout=None, source_address=None, **_kwargs) -> socket.socket:
        """Sustituye a socket.create_connection dentro de http.client, con el tiempo restante por intento."""
        self.usado = True
        host, puerto = direccion
        ultimo: OSError = TimeoutError("sin direcciones")
        for familia, tipo, proto, _, destino in socket.getaddrinfo(host, puerto, 0, socket.SOCK_STREAM):
            restante = self._fin - time.monotonic()
            if restante <= 0 or self.vencido:
                raise TimeoutError("plazo vencido al conectar")
            crudo = socket.socket(familia, tipo, proto)
            try:
                crudo.settimeout(restante)
                if source_address:
                    crudo.bind(source_address)
                crudo.connect(destino)
            except OSError as exc:
                crudo.close()
                ultimo = exc
                continue
            crudo.settimeout(timeout)  # el de http.client, por operacion
            break
        else:
            raise ultimo
        with self._candado:
            self._socket = crudo.dup()
            if self.vencido:
                self._apagar()
        return crudo

    def __enter__(self) -> "_Plazo":
        self.usado = False
        self._fin = time.monotonic() + self._espera
        self._temporizador.start()
        return self

    def __exit__(self, *_exc) -> None:
        self._temporizador.cancel()  # el hilo del temporizador termina enseguida
        with self._candado:
            if self._socket is not None:
                self._socket.close()


def _enviar(
    url: str,
    cabeceras: dict[str, str],
    cuerpo: bytes | None,
    metodo: str = "POST",
    espera: float | None = None,
    maximo: int = MAX_RESPUESTA,
) -> bytes:
    """Peticion con plazo total (ESPERA_S por defecto). Un estado distinto de 2xx lanza HTTPError.

    Va con http.client y no con urllib: http.client no sigue redirecciones (que
    reenviarian la Authorization a otro host) y deja enganchar el socket al plazo
    total. La reutiliza app/repositories/ventas.py con su propio plazo y tamano.
    """
    partes = urllib.parse.urlsplit(url)
    if not partes.hostname:
        raise ValueError("URL sin host")
    espera = ESPERA_S if espera is None else espera
    ruta = f"{partes.path}?{partes.query}" if partes.query else partes.path
    clase = http.client.HTTPSConnection if partes.scheme == "https" else http.client.HTTPConnection
    conexion = clase(partes.hostname, partes.port, timeout=espera)
    with _Plazo(espera) as plazo:
        conexion._create_connection = plazo.conectar
        try:
            conexion.request(metodo, ruta, body=cuerpo, headers=cabeceras)
            respuesta = conexion.getresponse()
            if not 200 <= respuesta.status < 300:
                raise urllib.error.HTTPError(url, respuesta.status, respuesta.reason, respuesta.headers, None)
            crudo = respuesta.read(maximo + 1)
            if len(crudo) > maximo:
                raise ValueError("respuesta de Supabase demasiado grande")
            return crudo
        except (OSError, http.client.HTTPException):
            if plazo.vencido:
                raise TimeoutError(f"Supabase no respondio en {espera} s") from None
            raise
        finally:
            conexion.close()


def _motivo(exc: Exception) -> str:
    # Nunca str(exc): podria llevar la URL. El codigo HTTP o el tipo bastan para diagnosticar.
    return f"HTTP {exc.code}" if isinstance(exc, urllib.error.HTTPError) else type(exc).__name__


def firmar(storage: Storage | None, shas: list[str]) -> dict[str, str]:
    """sha256 -> URL firmada, en una sola peticion a Storage.

    Un objeto que Storage no encuentra simplemente falta en el resultado. Cualquier
    otro fallo devuelve {} y lo deja en el log: nunca lanza.
    """
    if storage is None or not shas:
        return {}
    rutas = {f"insta/{s}.jpg": s for s in shas}
    try:
        crudo = _enviar(
            f"{storage.url}/storage/v1/object/sign/{BUCKET}",
            {
                "Authorization": f"Bearer {storage.clave}",
                "apikey": storage.clave,
                "Content-Type": "application/json",
            },
            json.dumps({"expiresIn": VIGENCIA_S, "paths": list(rutas)}).encode(),
        )
        respuesta = json.loads(crudo)
    # OSError: red, tiempo agotado y HTTPError. http.client.HTTPException: respuesta
    # cortada. ValueError: no es JSON ni UTF-8, sin host o demasiado grande.
    # RecursionError: JSON muy anidado. Exception al final: la recomendacion sale
    # siempre (Q6), asi que un fallo imprevisto de la firma no puede ser un 500; el
    # tipo queda en el log.
    except Exception as exc:
        log.warning("Firma de fotos fallida (%s): las recomendaciones saldran sin fotos", _motivo(exc))
        return {}
    if not isinstance(respuesta, list) or not all(isinstance(item, dict) for item in respuesta):
        log.warning("Firma de fotos fallida (respuesta ilegible): las recomendaciones saldran sin fotos")
        return {}
    firmadas = {}
    for item in respuesta:
        ruta, firmada = item.get("path"), item.get("signedURL")
        # Sin signedURL es un objeto que no existe (o un error de ese objeto): se omite.
        # Una ruta que no pedimos se ignora.
        if isinstance(ruta, str) and ruta in rutas and isinstance(firmada, str) and firmada.startswith("/"):
            firmadas[rutas[ruta]] = f"{storage.url}/storage/v1{firmada}"
    return firmadas
