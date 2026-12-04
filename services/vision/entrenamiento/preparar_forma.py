"""Prepara el dataset de la CNN de forma desde el zip de Instagram y las etiquetas.

  python -m entrenamiento.preparar_forma --zip insta-dataset.zip \
      --etiquetas datasets/instagram_disenos/etiquetas.json --salida FUERA_DEL_REPO

Escribe `<salida>/forma/<clase>/<sha256>.png|.jpg`, el layout de datos.py,
con los bytes originales (la normalizacion la hace el pipeline al cargar).
Solo entran las aptas con forma en [tareas.forma].clases_entrenamiento que no
sean clase rara (etiquetas_diseno.clases_raras). Nada se escribe hasta haber
comprobado todo: etiquetas validas, destino, cada sha256 etiquetado presente
en el zip y el tamano total.

El zip no se extrae: se lee entrada por entrada y cada imagen se nombra por su
sha256, nunca por su nombre en el zip. La consola muestra solo conteos.
"""

import argparse
import hashlib
import zipfile
import zlib
from collections import Counter
from pathlib import Path, PurePosixPath

from .config import cargar_config, exigir_fuera_del_repo, tarea
from .etiquetas_diseno import cargar, clases_raras, conteo_aptas

# Las capturas del zip real pesan ~0,5 MB (1,18 GB / 2.435 PNG, FICHA §1).
# 20 MB por entrada es 40 veces eso: deja pasar cualquier captura y corta una
# bomba de descompresion antes de leerla.
TAMANO_MAXIMO_ENTRADA = 20 * 1024**2
# Total descomprimido declarado de lo que se va a escribir. Las PNG ya vienen
# comprimidas, asi que el real ronda el tamano del zip (1,18 GB); 3 GB es 2,5
# veces eso.
TAMANO_MAXIMO_TOTAL = 3 * 1024**3
# Formato por firma, no por extension (mismos formatos que datos.FORMATOS).
FIRMAS = {b"\x89PNG\r\n\x1a\n": ".png", b"\xff\xd8\xff": ".jpg"}


def _ruta_peligrosa(nombre: str) -> bool:
    ruta = PurePosixPath(nombre)
    return ruta.is_absolute() or ".." in ruta.parts or "\\" in nombre or ":" in nombre


def _leer(z: zipfile.ZipFile, info: zipfile.ZipInfo) -> bytes | None:
    """Bytes de la entrada, o None si es ilegible o descomprime mas de lo
    permitido (el tamano declarado puede mentir)."""
    try:
        with z.open(info) as f:
            contenido = f.read(TAMANO_MAXIMO_ENTRADA + 1)
    except (zipfile.BadZipFile, OSError, EOFError, zlib.error, RuntimeError, NotImplementedError):
        return None
    return contenido if len(contenido) <= TAMANO_MAXIMO_ENTRADA else None


def inventariar_zip(z: zipfile.ZipFile) -> tuple[dict[str, tuple[zipfile.ZipInfo, str]], Counter, int]:
    """(sha256 -> (entrada, extension), rechazadas por motivo, duplicados exactos)."""
    imagenes: dict[str, tuple[zipfile.ZipInfo, str]] = {}
    rechazadas: Counter = Counter()
    duplicados = 0
    for info in sorted(z.infolist(), key=lambda i: i.filename):
        if info.is_dir():
            continue
        if info.filename.startswith("__MACOSX/"):
            rechazadas["metadatos_macos"] += 1
        elif _ruta_peligrosa(info.filename):
            rechazadas["ruta_peligrosa"] += 1
        elif info.file_size > TAMANO_MAXIMO_ENTRADA:
            rechazadas["demasiado_grande"] += 1
        elif (contenido := _leer(z, info)) is None:
            rechazadas["ilegible"] += 1
        elif (ext := next((e for f, e in FIRMAS.items() if contenido.startswith(f)), None)) is None:
            rechazadas["no_es_imagen"] += 1
        elif (h := hashlib.sha256(contenido).hexdigest()) in imagenes:
            duplicados += 1
        else:
            imagenes[h] = (info, ext)
    return imagenes, rechazadas, duplicados


def preparar(ruta_zip: Path, ruta_etiquetas: Path, salida: Path, cfg: dict) -> dict:
    salida = salida.expanduser().resolve()
    exigir_fuera_del_repo(salida, "--salida")
    if salida.exists() and any(salida.iterdir()):
        raise ValueError(f"{salida} no esta vacia: usa una carpeta nueva para no mezclar preparaciones")
    # Etiquetas que no pasan el validador oficial: error antes de abrir el zip.
    registros = cargar(ruta_etiquetas)

    t = tarea(cfg, "forma")
    conteos = conteo_aptas(registros, t["clases_entrenamiento"])
    excluidas = clases_raras(conteos, t["umbral_clase_rara"])
    entrenables = [c for c in t["clases_entrenamiento"] if c not in excluidas]
    if len(entrenables) < 2:
        raise ValueError(f"menos de 2 clases con >= {t['umbral_clase_rara']} aptas: no hay nada que entrenar")
    # Las imagenes de una clase excluida se descartan, no se pasan a otra_forma:
    # stiletto no es bailarina ni squoval, y fusionarlas ensenaria al modelo una
    # clase que mezcla geometrias distintas (design.md, decision 9).
    clase_de = {r["sha256"]: r["forma"] for r in registros if r["apta"] and r["forma"] in entrenables}

    with zipfile.ZipFile(ruta_zip) as z:
        imagenes, rechazadas, duplicados = inventariar_zip(z)
        faltan = sum(1 for r in registros if r["sha256"] not in imagenes)
        if faltan:
            raise ValueError(f"{faltan} sha256 de las etiquetas no estan en el zip: no se escribe el dataset")
        total = sum(imagenes[h][0].file_size for h in clase_de)
        if total > TAMANO_MAXIMO_TOTAL:
            raise ValueError(f"tamano descomprimido declarado {total} bytes > {TAMANO_MAXIMO_TOTAL}")

        for clase in entrenables:
            (salida / "forma" / clase).mkdir(parents=True)
        for h in sorted(clase_de):
            info, ext = imagenes[h]
            contenido = _leer(z, info)
            # Ya se leyo una vez; si ahora difiere, el zip cambio entre pasadas.
            if contenido is None or hashlib.sha256(contenido).hexdigest() != h:
                raise ValueError("el zip cambio durante la preparacion")
            (salida / "forma" / clase_de[h] / f"{h}{ext}").write_bytes(contenido)

    return {
        "conteos": conteos,
        "excluidas": excluidas,
        "umbral": t["umbral_clase_rara"],
        "escritas": dict(Counter(clase_de[h] for h in sorted(clase_de))),
        "rechazadas": dict(rechazadas),
        "duplicados_exactos": duplicados,
    }


def describir(resumen: dict) -> str:
    """Resumen para la consola y la FICHA: cada forma con su conteo y el umbral."""
    lineas = []
    for clase, n in resumen["conteos"].items():
        if clase in resumen["excluidas"]:
            lineas.append(f"{clase}: {n} aptas -> excluida (clase rara: menos de {resumen['umbral']})")
        else:
            lineas.append(f"{clase}: {n} aptas -> se entrena ({resumen['escritas'].get(clase, 0)} escritas)")
    lineas.append(f"entradas del zip rechazadas: {resumen['rechazadas'] or 'ninguna'}; "
                  f"duplicados exactos: {resumen['duplicados_exactos']}")
    return "\n".join(lineas)


def main() -> None:
    parser = argparse.ArgumentParser(prog="entrenamiento.preparar_forma")
    parser.add_argument("--zip", type=Path, required=True, help="insta-dataset.zip")
    parser.add_argument("--etiquetas", type=Path, required=True, help="archivo versionado de etiquetas")
    parser.add_argument("--salida", type=Path, required=True, help="carpeta nueva o vacia fuera del repositorio")
    args = parser.parse_args()
    print(describir(preparar(args.zip, args.etiquetas, args.salida, cargar_config())))


if __name__ == "__main__":
    main()
