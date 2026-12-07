"""--fuente supabase: lectura de la serie y escritura de la fila (design.md §2.1 y §6.2). Solo stdlib + pydantic.

Dos credenciales distintas, a proposito:

- **Leer** con la SESION DEL PERSONAL (`SUPABASE_ANON_KEY` + `SUPABASE_ACCESS_TOKEN`).
  `ventas_diarias` y `ventas_mensuales` preguntan `es_staff()`, que mira
  `app_metadata` del JWT de quien llama (0006/0007). El JWT de la service role
  no lleva `app_metadata`: con ella ambas responden 42501. Es la misma forma de
  leer que usa la API (`app/repositories/ventas.py`).
- **Escribir** con `SUPABASE_SERVICE_ROLE_KEY`: 0028 no da `insert` en
  `entrenamientos_ventas` a nadie mas. Solo se usa para ese INSERT.

Ninguna clave aparece en mensajes, excepciones ni `repr`: los errores llevan el
codigo HTTP, la ruta sin query y el `code`/`message` de PostgREST.
"""

import http.client
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import date, timedelta

import numpy as np
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from .puente_api import PESO_SINTETICO, FilaVenta
from .serie import Serie, mes_de, primer_dia

# Offline y una vez al mes: holgado. Sin plazo, una red caida colgaria el script.
ESPERA_S = 60.0
# 3 años de dias x 2 origenes son ~2.200 filas (~150 KB). Mas de 32 MB es un fallo.
MAX_RESPUESTA = 32 * 1024 * 1024
LECTURA = ("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_ACCESS_TOKEN")
# Las 6 columnas de 0028 que escribe el script. `id` lo pone la base y `fuente`
# no es columna (design.md §7 D2): un INSERT con ella fallaria con PGRST204.
COLUMNAS = ("entrenado_en", "semilla", "version", "corte", "serie_huella", "resultados")
# Base local de `supabase start` (tarea 3.8): http solo hacia la propia maquina.
LOCALES = {"localhost", "127.0.0.1", "::1"}


class SinCredenciales(Exception):
    pass


class FalloSupabase(Exception):
    pass


@dataclass(frozen=True)
class Conexion:
    url: str
    clave_publica: str = field(repr=False)
    token: str = field(repr=False)
    service_role: str | None = field(repr=False)


class FilaDia(BaseModel):
    """Una fila de ventas_diarias (design.md 1.1). Estricto: un "12" o un 1.5 no es contrato."""

    model_config = ConfigDict(strict=True)
    dia: date
    sintetico: bool
    monto: int = Field(ge=0)


_DIAS = TypeAdapter(list[FilaDia])
_MESES = TypeAdapter(list[FilaVenta])


def _url_valida(url: str) -> bool:
    try:
        partes = urllib.parse.urlsplit(url)
        _ = partes.port  # puerto no numerico: ValueError aqui y no al pedir
    except ValueError:
        return False
    # Por http las claves viajarian en claro; se admite solo hacia la propia maquina.
    return bool(partes.hostname) and (partes.scheme == "https" or (partes.scheme == "http" and partes.hostname in LOCALES))


def desde_entorno() -> Conexion:
    """Lanza SinCredenciales si falta algo para LEER. Sin service role se sigue (JSON local, §6.2)."""
    valores = {nombre: os.environ.get(nombre, "").strip() for nombre in (*LECTURA, "SUPABASE_SERVICE_ROLE_KEY")}
    faltan = [nombre for nombre in LECTURA if not valores[nombre]]
    if faltan:
        raise SinCredenciales("faltan variables de entorno: " + ", ".join(faltan))
    url = valores["SUPABASE_URL"].rstrip("/")
    if not _url_valida(url):
        raise SinCredenciales("SUPABASE_URL debe ser https:// (o http:// solo hacia localhost)")
    return Conexion(url, valores["SUPABASE_ANON_KEY"], valores["SUPABASE_ACCESS_TOKEN"],
                    valores["SUPABASE_SERVICE_ROLE_KEY"] or None)


class _SinRedirecciones(urllib.request.HTTPRedirectHandler):
    # urllib reenvia Authorization al seguir una redireccion, tambien a otro host.
    def redirect_request(self, *args, **kwargs):
        return None


_ABRIR = urllib.request.build_opener(_SinRedirecciones).open


def _enviar(url: str, ruta: str, clave: str, token: str, cuerpo: dict, extra: dict | None = None) -> bytes:
    peticion = urllib.request.Request(
        url + ruta, data=json.dumps(cuerpo).encode(), method="POST",
        headers={"apikey": clave, "Authorization": f"Bearer {token}", "Content-Type": "application/json",
                 "Accept": "application/json", **(extra or {})},
    )
    try:
        with _ABRIR(peticion, timeout=ESPERA_S) as respuesta:
            crudo = respuesta.read(MAX_RESPUESTA + 1)
    except urllib.error.HTTPError as error:
        raise FalloSupabase(f"HTTP {error.code} en {ruta}{_detalle(error)}") from None
    # OSError: red, DNS, plazo vencido. HTTPException: respuesta cortada. Solo el
    # tipo: str() de algunas puede llevar la URL completa.
    except (OSError, http.client.HTTPException) as error:
        raise FalloSupabase(f"{type(error).__name__} en {ruta}") from None
    if len(crudo) > MAX_RESPUESTA:
        raise FalloSupabase(f"respuesta de mas de {MAX_RESPUESTA} bytes en {ruta}")
    return crudo


def _detalle(error: urllib.error.HTTPError) -> str:
    """`code` y `message` de PostgREST, p. ej. 42501 o PGRST205 (tabla sin crear). Nunca cabeceras."""
    try:
        cuerpo = json.loads(error.read(4096))
        return f" ({cuerpo.get('code')}: {str(cuerpo.get('message'))[:200]})"
    except (OSError, ValueError, AttributeError):
        return ""


def leer(conexion: Conexion, desde: date, hasta: date) -> tuple[Serie, list[FilaVenta]]:
    """Serie diaria mezclada y filas mensuales de [desde, hasta]. Lanza FalloSupabase."""
    rango = {"p_desde": desde.isoformat(), "p_hasta": hasta.isoformat()}
    crudos = [_enviar(conexion.url, f"/rest/v1/rpc/{funcion}", conexion.clave_publica, conexion.token, rango)
              for funcion in ("ventas_diarias", "ventas_mensuales")]
    try:
        dias, filas = _DIAS.validate_json(crudos[0]), _MESES.validate_json(crudos[1])
    except ValueError as error:  # ValidationError hereda de ValueError
        raise FalloSupabase(f"respuesta fuera de contrato ({type(error).__name__})") from None
    return serie_diaria(dias, filas, desde, hasta), filas


def serie_diaria(dias: list[FilaDia], filas: list[FilaVenta], desde: date, hasta: date) -> Serie:
    """Dias consecutivos de `desde` a `hasta`; un dia sin filas vale 0.

    Cada dia se mezcla con la regla de reportes-ventas-prediccion §2.1 segun su
    mes (design.md §2.1). `primer_real` y los meses con sintetico salen de
    ventas_mensuales, igual que en la API: asi la suma de un mes es su
    `monto_modelo` salvo redondeo. Es lineal y solo mira el mes del dia o
    anteriores: no mete fuga.
    """
    primer_real = min((f.mes for f in filas if not f.sintetico), default=None)
    con_sintetico = {f.mes for f in filas if f.sintetico}
    montos = np.zeros((hasta - desde).days + 1)
    for fila in dias:
        if not desde <= fila.dia <= hasta:
            raise FalloSupabase(f"ventas_diarias devolvio {fila.dia}, fuera de {desde}..{hasta}")
        mes = fila.dia.strftime("%Y-%m")
        if primer_real is None or mes < primer_real:
            peso = 1.0 if fila.sintetico else 0.0
        elif mes in con_sintetico:
            peso = (PESO_SINTETICO if fila.sintetico else 1.0) / (1 + PESO_SINTETICO)
        else:
            peso = 0.0 if fila.sintetico else 1.0
        montos[(fila.dia - desde).days] += peso * fila.monto
    return Serie(desde, montos)


def descuadres(serie: Serie, historico: list[tuple[str, int]]) -> list[str]:
    """Meses cuya suma diaria se aleja de `monto_modelo` mas de 1 peso por dia (spec, «Mezcla diaria cuadra»).

    Las redes entrenan con los dias y se miden contra los meses: si ventas_diarias
    y ventas_mensuales dejaran de tener la misma definicion de venta (0027/0028),
    la comparacion seria falsa sin que nada fallara. Se comprueba antes de entrenar.
    """
    # No Serie.por_mes(): trunca cada dia a entero y los dias mezclados tienen decimales.
    totales: dict[int, float] = {}
    for i, monto in enumerate(serie.montos):
        m = mes_de(serie.inicio + timedelta(days=i))
        totales[m] = totales.get(m, 0.0) + float(monto)
    malos = []
    for texto_mes, monto_modelo in historico:
        m = int(texto_mes[:4]) * 12 + int(texto_mes[5:]) - 1
        dias_mes = (primer_dia(m + 1) - primer_dia(m)).days
        if abs(totales.get(m, 0.0) - monto_modelo) > dias_mes:
            malos.append(texto_mes)
    return malos


def insertar(conexion: Conexion, artefacto: dict) -> None:
    """Una fila nueva en entrenamientos_ventas con la service role (no None). Lanza FalloSupabase.

    Nunca upsert: cada corrida es una fila y la API lee la mas reciente (design.md 1.2).
    """
    fila = {columna: artefacto[columna] for columna in COLUMNAS}
    _enviar(conexion.url, "/rest/v1/entrenamientos_ventas", conexion.service_role, conexion.service_role, fila,
            {"Prefer": "return=minimal"})
