"""Sube al bucket privado `referencias-diseno` las copias de las fotos del artefacto de reglas.

  read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
  export SUPABASE_URL=https://<proyecto>.supabase.co
  python -m entrenamiento.subir_referencias --zip insta-dataset.zip \
      [--reglas RUTA]   # por defecto services/api/app/vision/reglas_diseno.json

La clave de servicio salta toda la RLS: solo se lee del entorno de esta
terminal (pegala tras `read -rs`, no queda en el historial). Nunca en un
archivo, nunca en una variable VITE_ y nunca se imprime.

Solo sube los sha256 que aparecen en alguna lista `fotos` del artefacto (como
mucho 108; design.md, decision 17), como `insta/<sha256>.jpg`: JPEG calidad
80, lado mayor <= 1080 px, orientacion EXIF aplicada y sin metadatos (spec
etiquetado-disenos, «Copias comprimidas»). Idempotente: lista lo que ya hay en
el bucket y sube solo lo que falta, sin sobrescribir. Si se regenera el
artefacto, se vuelve a ejecutar; las copias que dejan de usarse no se borran.
"""

import argparse
import hashlib
import io
import json
import os
import urllib.error
import urllib.request
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image, ImageOps

from .preparar_forma import _leer, inventariar_zip
from .reglas_diseno import RUTA_REGLAS, fotos_del_artefacto

BUCKET = "referencias-diseno"
PREFIJO = "insta"
# Valores fijos de design.md (decision 4).
LADO_MAXIMO = 1080
CALIDAD_JPEG = 80
TOPE_TOTAL = 500 * 1024**2
# file_size_limit del bucket (0026_bucket_referencias_diseno.sql): Storage
# rechazaria la copia, mejor saberlo antes de subir ninguna.
MAX_OBJETO = 1048576
# Objetos por pagina del listado. 1000 es lo que acepta Storage por peticion.
PAGINA = 1000
# Una copia pesa del orden de cientos de KB: 30 s solo se agotan si la red falla.
ESPERA_S = 30


class ErrorStorage(Exception):
    """Fallo de Storage. El mensaje es el codigo HTTP o el tipo de error, nunca la URL ni la clave."""


def copia_jpeg(contenido: bytes) -> bytes:
    with Image.open(io.BytesIO(contenido)) as original:
        # La orientacion se aplica antes de tirar el EXIF que la dice.
        img = ImageOps.exif_transpose(original).convert("RGB")
    img.thumbnail((LADO_MAXIMO, LADO_MAXIMO))
    # Pillow reescribe el comentario JPEG desde info (y una PNG puede traer
    # texto en info); sin exif= ni xmp= no escribe EXIF, GPS ni XMP.
    img.info = {}
    salida = io.BytesIO()
    img.save(salida, "JPEG", quality=CALIDAD_JPEG)
    return salida.getvalue()


def copias_del_zip(ruta_zip: Path, shas: list[str]) -> dict[str, bytes]:
    with zipfile.ZipFile(ruta_zip) as z:
        imagenes, _, _ = inventariar_zip(z)
        faltan = [s for s in shas if s not in imagenes]
        if faltan:
            raise ValueError(f"{len(faltan)} sha256 del artefacto no estan en el zip: no se sube nada")
        copias = {}
        for s in shas:
            contenido = _leer(z, imagenes[s][0])
            if contenido is None or hashlib.sha256(contenido).hexdigest() != s:
                raise ValueError("el zip cambio durante la lectura")
            copias[s] = copia_jpeg(contenido)
    return copias


def subir(copias: dict[str, bytes], storage) -> dict:
    """Sube las copias que faltan. Los topes se comprueban antes de enviar ninguna."""
    total = sum(map(len, copias.values()))
    if total > TOPE_TOTAL:
        raise ValueError(f"las copias suman {total} bytes, sobre el tope de {TOPE_TOTAL}: no se sube nada")
    grandes = sum(1 for c in copias.values() if len(c) > MAX_OBJETO)
    if grandes:
        raise ValueError(f"{grandes} copia(s) superan {MAX_OBJETO} bytes, el limite del bucket: no se sube nada")
    print(f"{len(copias)} copias, {total / 1024**2:.1f} MB en total")
    presentes = storage.existentes()
    subidas = fallos = 0
    for s in sorted(set(copias) - presentes):
        try:
            storage.subir(s, copias[s])
        except ErrorStorage as exc:
            fallos += 1
            print(f"FALLO insta/{s}.jpg: {exc}")
        else:
            subidas += 1
    return {"subidas": subidas, "ya_estaban": len(set(copias) & presentes), "fallos": fallos, "bytes": total}


class _SinRedirecciones(urllib.request.HTTPRedirectHandler):
    # urllib reenvia las cabeceras al destino de una redireccion, incluida la
    # Authorization con la clave. Devolver None convierte el 3xx en HTTPError.
    def redirect_request(self, *_args, **_kwargs):
        return None


_abridor = urllib.request.build_opener(_SinRedirecciones)


@dataclass(frozen=True)
class StorageSupabase:
    """API REST de Storage con la biblioteca estandar: sin dependencia nueva."""

    url: str  # SUPABASE_URL, https y sin barra final
    # repr=False: una traza con el objeto no imprime la clave.
    clave: str = field(repr=False)

    def _post(self, ruta: str, cuerpo: bytes, cabeceras: dict[str, str]) -> bytes:
        peticion = urllib.request.Request(
            f"{self.url}/storage/v1/{ruta}", data=cuerpo, method="POST",
            headers={"Authorization": f"Bearer {self.clave}", "apikey": self.clave, **cabeceras},
        )
        try:
            with _abridor.open(peticion, timeout=ESPERA_S) as respuesta:
                return respuesta.read()
        except urllib.error.HTTPError as exc:
            # Nunca str(exc): podria llevar la URL o el cuerpo de la respuesta.
            raise ErrorStorage(f"HTTP {exc.code}") from None
        except OSError as exc:
            raise ErrorStorage(type(exc).__name__) from None

    def existentes(self) -> set[str]:
        """sha256 que ya tienen copia en el bucket."""
        presentes: set[str] = set()
        offset = 0
        while True:
            crudo = self._post(
                f"object/list/{BUCKET}",
                json.dumps({"prefix": PREFIJO, "limit": PAGINA, "offset": offset,
                            "sortBy": {"column": "name", "order": "asc"}}).encode(),
                {"Content-Type": "application/json"},
            )
            try:
                pagina = json.loads(crudo)
            except ValueError:
                raise ErrorStorage("listado ilegible") from None
            if not isinstance(pagina, list) or not all(isinstance(o, dict) for o in pagina):
                raise ErrorStorage("listado ilegible")
            presentes |= {o["name"].removesuffix(".jpg") for o in pagina
                          if isinstance(o.get("name"), str) and o["name"].endswith(".jpg")}
            if len(pagina) < PAGINA:
                return presentes
            offset += PAGINA

    def subir(self, sha256: str, datos: bytes) -> None:
        # Content-Type explicito: el bucket solo admite image/jpeg y Storage
        # responde 415 sin el. x-upsert false: nunca reemplaza una copia.
        self._post(f"object/{BUCKET}/{PREFIJO}/{sha256}.jpg", datos,
                   {"Content-Type": "image/jpeg", "x-upsert": "false"})


def storage_desde_entorno() -> StorageSupabase:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    clave = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not clave:
        raise SystemExit(
            "Falta SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY. Exportalas solo en esta terminal:\n"
            "  export SUPABASE_URL=https://<proyecto>.supabase.co\n"
            "  read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY"
        )
    if not url.startswith("https://"):
        raise SystemExit("SUPABASE_URL debe empezar por https://: por http la clave viajaria en claro")
    return StorageSupabase(url, clave)


def ejecutar(ruta_reglas: Path, ruta_zip: Path, storage) -> dict:
    shas = fotos_del_artefacto(json.loads(ruta_reglas.read_text()))
    return subir(copias_del_zip(ruta_zip, shas), storage)


def main() -> None:
    parser = argparse.ArgumentParser(prog="entrenamiento.subir_referencias")
    parser.add_argument("--zip", type=Path, required=True, help="insta-dataset.zip")
    parser.add_argument("--reglas", type=Path, default=RUTA_REGLAS, help=f"por defecto {RUTA_REGLAS}")
    args = parser.parse_args()
    # Antes de leer el zip: sin clave no tiene sentido comprimir nada.
    storage = storage_desde_entorno()
    resumen = ejecutar(args.reglas, args.zip, storage)
    print(f"{resumen['subidas']} subidas, {resumen['ya_estaban']} ya estaban, {resumen['fallos']} fallos")
    raise SystemExit(1 if resumen["fallos"] else 0)


if __name__ == "__main__":
    main()
