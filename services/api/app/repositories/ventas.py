"""Lectura de ventas y stock en Supabase con el token de quien pide.

No usa SUPABASE_SERVICE_ROLE_KEY (design.md 5): reenvia el JWT recibido, asi
que es_staff() dentro de ventas_mensuales() y la RLS deciden quien ve que. La
clave publica del proyecto (la misma anon key que ya lleva el front) solo
identifica el proyecto ante PostgREST. Ninguna consulta de aqui puede devolver
datos que esa persona no pudiera leer desde el navegador.

Las peticiones van por firma_fotos._enviar (http.client, sin redirecciones,
plazo total por socket) para no anadir un cliente HTTP a la imagen de Render.
"""

import http.client
import json
import logging
import os
import re
import time
import urllib.error
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Literal

from pydantic import TypeAdapter

from ..schemas.reportes import FilaVenta, MotivoLectura, ProductoStock
from ..services import firma_fotos

# Plazo TOTAL para las tres peticiones (spec: 503, o comparacion en lectura_fallida, en menos de 12 s).
ESPERA_S = 10.0
# 36 meses x ~45 items x 2 origenes son ~3.300 filas, unos 400 KB. Mas de 8 MB es un fallo.
MAX_RESPUESTA = 8 * 1024 * 1024
# Caracteres de un JWT (base64url y puntos). Rechazar el resto evita reenviar
# basura o caracteres de control en la cabecera hacia Supabase.
TOKEN = re.compile(r"^[A-Za-z0-9._~+/=-]+\Z")
# Filtro en la base (activo y stock controlado, design.md 2.3), no en memoria.
CONSULTA_PRODUCTOS = "/rest/v1/productos?select=id,nombre,stock&activo=eq.true&stock=not.is.null&order=id"
# Solo la fila mas reciente: orden y limite en la base. Sin `id` ni filtro por
# usuario: la tabla es del salon y la RLS (es_staff()) decide con el JWT reenviado.
CONSULTA_ENTRENAMIENTO = (
    "/rest/v1/entrenamientos_ventas?select=entrenado_en,semilla,version,corte,serie_huella,resultados"
    "&order=entrenado_en.desc&limit=1"
)

CodigoFallo = Literal["sin_sesion", "sin_permiso", "datos_no_disponibles"]

log = logging.getLogger(__name__)
_FILAS = TypeAdapter(list[FilaVenta])
_PRODUCTOS = TypeAdapter(list[ProductoStock])
# El shape de la fila lo valida services/comparacion_modelos: una fila mal formada
# es artefacto_invalido, no lectura_fallida.
_ENTRENAMIENTOS = TypeAdapter(list[dict[str, Any]])


class FalloDatos(Exception):
    def __init__(self, codigo: CodigoFallo) -> None:
        super().__init__(codigo)
        self.codigo: CodigoFallo = codigo


@dataclass(frozen=True)
class Supabase:
    url: str  # https y sin barra final
    clave_publica: str = field(repr=False)


def desde_entorno() -> Supabase | None:
    """Se llama una vez al arrancar. Sin configuracion valida, /reportes/ventas responde 503."""
    url = firma_fotos.url_https(os.environ.get("SUPABASE_URL", "").strip().rstrip("/"))
    clave = os.environ.get("SUPABASE_ANON_KEY", "").strip()
    if url is None or not clave:
        log.warning("Falta SUPABASE_ANON_KEY o SUPABASE_URL no es https://: /reportes/ventas respondera 503")
        return None
    return Supabase(url, clave)


def token_de(cabecera: str | None) -> str:
    """El token de `Authorization: Bearer <token>`. Cualquier otra forma es sin_sesion."""
    esquema, _, token = (cabecera or "").partition(" ")
    if esquema.lower() != "bearer" or not TOKEN.match(token):
        raise FalloDatos("sin_sesion")
    return token


def leer(
    supabase: Supabase | None, token: str, desde: date, hasta: date,
) -> tuple[list[FilaVenta], list[ProductoStock], dict[str, Any] | MotivoLectura]:
    """Ventas de ventas_mensuales(desde, hasta), productos activos con stock y el ultimo entrenamiento.

    Las tres lecturas comparten un plazo total de ESPERA_S. Las dos primeras
    lanzan FalloDatos; la del entrenamiento nunca (design.md 5).
    """
    if supabase is None:
        raise FalloDatos("datos_no_disponibles")
    fin = time.monotonic() + ESPERA_S
    cuerpo = json.dumps({"p_desde": desde.isoformat(), "p_hasta": hasta.isoformat()}).encode()
    filas = _pedir(supabase, token, fin, "POST", "/rest/v1/rpc/ventas_mensuales", cuerpo, _FILAS)
    productos = _pedir(supabase, token, fin, "GET", CONSULTA_PRODUCTOS, None, _PRODUCTOS)
    return filas, productos, leer_entrenamiento(supabase, token, fin)


def leer_entrenamiento(supabase: Supabase, token: str, fin: float) -> dict[str, Any] | MotivoLectura:
    """La fila mas reciente de entrenamientos_ventas, o por que no la hay.

    Despues de las otras dos lecturas y con lo que quede de su plazo. Cualquier
    fallo (red, HTTP de error, plazo agotado, JSON fuera de contrato) degrada la
    comparacion a lectura_fallida en vez de tumbar el reporte.
    """
    try:
        filas = _pedir(supabase, token, fin, "GET", CONSULTA_ENTRENAMIENTO, None, _ENTRENAMIENTOS)
    except FalloDatos as exc:
        # _pedir no registra 401/403; aqui, tras dos lecturas que si pasaron, un
        # 403 apuntaria a un grant o una politica que falta en la tabla.
        log.warning("Comparacion de modelos degradada: entrenamientos_ventas fallo (%s)", exc.codigo)
        return "lectura_fallida"
    return filas[0] if filas else "sin_resultados"


def _pedir(supabase: Supabase, token: str, fin: float, metodo: str, ruta: str, cuerpo: bytes | None, esquema: TypeAdapter):
    restante = fin - time.monotonic()
    if restante <= 0:
        log.warning("Supabase agoto el plazo de %s s antes de %s", ESPERA_S, ruta.split("?")[0])
        raise FalloDatos("datos_no_disponibles")
    cabeceras = {
        "apikey": supabase.clave_publica,
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    try:
        crudo = firma_fotos._enviar(f"{supabase.url}{ruta}", cabeceras, cuerpo, metodo, restante, MAX_RESPUESTA)
        return esquema.validate_json(crudo)
    except urllib.error.HTTPError as exc:
        # PostgREST: 401 = JWT vencido o invalido; 403 = 42501 con sesion (no es_staff()).
        if exc.code == 401:
            raise FalloDatos("sin_sesion") from None
        if exc.code == 403:
            raise FalloDatos("sin_permiso") from None
        # 5xx, o un 4xx que es un fallo nuestro (p. ej. 22023 rango_invalido): no es culpa de quien pide.
        log.warning("Supabase respondio HTTP %s en %s", exc.code, ruta.split("?")[0])
    # OSError: red y plazo vencido. HTTPException: respuesta cortada. ValueError:
    # sin host, demasiado grande, o ValidationError (que hereda de ValueError): no
    # cumple el contrato de design.md 1.1.
    except (OSError, http.client.HTTPException, ValueError) as exc:
        # Nunca str(exc): podria llevar la URL o el contenido. El tipo basta para diagnosticar.
        log.warning("Lectura de Supabase fallida (%s) en %s", type(exc).__name__, ruta.split("?")[0])
    raise FalloDatos("datos_no_disponibles")
