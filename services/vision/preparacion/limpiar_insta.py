"""Limpia y normaliza el dataset de Instagram de la clienta (fotos de manos).

  # desde una carpeta o un zip local
  python -I services/vision/preparacion/limpiar_insta.py ~/Desktop/insta-dataset
  # bajando el zip del bucket privado `datasets` (exporta antes SUPABASE_URL y
  # SUPABASE_SERVICE_ROLE_KEY en la terminal; la clave no pasa por este script)
  python -I services/vision/preparacion/limpiar_insta.py --descargar

Que hace, en este orden:
  1. Descarta lo que no se puede usar: no es JPEG/PNG por contenido o esta
     truncado, lado menor < [imagen].lado_minimo, o es una captura vacia.
  2. Deja una sola copia de cada foto identica (sha256).
  3. Agrupa en series las casi-duplicadas (dHash <= DISTANCIA_MAXIMA), para que
     una particion posterior no reparta la misma foto entre train y test.
     NO las borra: en este dataset hay pares a distancia 3 que son manos de
     personas distintas (revision visual del 2026-12-03).
  4. Normaliza cada foto valida con datos.cargar_imagen, la misma funcion que
     usa la inferencia (EXIF, RGB, pad a lado x lado), y la guarda como PNG.
  5. Escribe manifiesto.json (sin pixeles) e informe.txt.

Solo lee la entrada: no modifica el zip ni la carpeta, y no sube nada. La
consola muestra solo conteos: un nombre de archivo puede identificar a una
persona. La salida contiene fotos de manos (biometrico): debe quedar fuera del
repositorio o en una ruta que git ignore; el script se niega si no es asi.
"""

import argparse
import hashlib
import io
import json
import zlib
import statistics
import subprocess
import sys
import zipfile
from collections import Counter
from collections.abc import Iterator
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

if __package__ in (None, ""):  # ejecutado como script (python -I no anade su carpeta)
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from entrenamiento import datos, degradaciones  # noqa: E402
from entrenamiento.casi_duplicados import DISTANCIA_MAXIMA, dhash  # noqa: E402
from entrenamiento.config import RAIZ_REPO, cargar_config  # noqa: E402
from entrenamiento.preparar_clinico import series  # noqa: E402

RUTA_BUCKET = "datasets/crudo/insta-dataset.zip"
# Ambas bajo /datasets/, que el .gitignore de la raiz ya excluye.
ZIP_LOCAL = RAIZ_REPO / RUTA_BUCKET
SALIDA_POR_DEFECTO = RAIZ_REPO / "datasets" / "insta-limpio"
SCRIPT_DESCARGA = RAIZ_REPO / "scripts" / "subir-dataset.sh"
# Todo el dataset es una sola "clase" para datos._deduplicar y series():
# aqui no hay etiquetas, solo fotos.
CLASE = "insta"
# Desviacion estandar del gris (0-255) bajo la cual la foto es una captura
# vacia (carrusel de Instagram sin cargar: gris plano con flechas y puntos).
# Medido el 2026-12-03 sobre las 2.435 capturas, a resolucion completa: las 4
# vacias dan 5,7-7,9 y la foto real menos contrastada 34,7. 15 queda en el
# hueco; cualquier valor entre 8 y 34 separa igual en este dataset.
DESVIACION_MINIMA = 15.0
# Interfaz del carrusel de Instagram en las capturas: flechas a media altura
# en ambos lados (hasta ~6 % del ancho) y puntos abajo al centro (~4 % del
# alto). Se recortan estos margenes, como fraccion de la imagen, antes de
# normalizar. Medido a ojo sobre una muestra el 2026-12-04; el costo es perder
# el borde, donde alguna uña puede quedar cortada: --sin-recorte lo desactiva.
RECORTE_LATERAL = 0.07
RECORTE_INFERIOR = 0.06


def quitar_interfaz(contenido: bytes) -> bytes:
    """PNG sin los margenes donde Instagram dibuja flechas y puntos."""
    with Image.open(io.BytesIO(contenido)) as img:
        rgb = ImageOps.exif_transpose(img).convert("RGB")
    ancho, alto = rgb.size
    dx = round(ancho * RECORTE_LATERAL)
    recorte = rgb.crop((dx, 0, ancho - dx, alto - round(alto * RECORTE_INFERIOR)))
    salida = io.BytesIO()
    recorte.save(salida, "PNG")
    return salida.getvalue()


def leer_entrada(ruta: Path) -> Iterator[tuple[str, bytes]]:
    """(nombre relativo, bytes) de cada archivo, en orden de nombre. Acepta una
    carpeta o un zip. El zip se lee en memoria, sin extraerlo a disco."""
    if ruta.is_dir():
        for p in sorted(p for p in ruta.rglob("*") if p.is_file() and not p.name.startswith(".")):
            yield p.relative_to(ruta).as_posix(), p.read_bytes()
        return
    with zipfile.ZipFile(ruta) as z:
        # __MACOSX/ y ._* son metadatos de Finder, no fotos.
        miembros = sorted((i for i in z.infolist() if not i.is_dir()
                           and not i.filename.startswith("__MACOSX/") and not Path(i.filename).name.startswith(".")),
                          key=lambda i: i.filename)
        usados = {i.filename for i in miembros}
        vistos: Counter = Counter()
        for i in miembros:
            vistos[i.filename] += 1
            nombre = i.filename
            if vistos[i.filename] > 1:
                # Dos miembros con el mismo nombre: el segundo lleva un sufijo
                # que no choque con ningun otro nombre del zip.
                n = vistos[i.filename]
                while f"{i.filename}#{n}" in usados:
                    n += 1
                nombre = f"{i.filename}#{n}"
                usados.add(nombre)
            try:
                yield nombre, z.read(i)
            except (zipfile.BadZipFile, OSError, EOFError, zlib.error, RuntimeError, NotImplementedError):
                # CRC roto, miembro cifrado o compresion no soportada: se
                # descarta como ilegible y la corrida sigue.
                yield nombre, b""


def lado_tras_recorte(img: Image.Image) -> float:
    """Lado menor que queda al quitar la interfaz, ya girada la foto segun su EXIF."""
    ancho, alto = img.size
    if img.getexif().get(0x0112) in (5, 6, 7, 8):
        ancho, alto = alto, ancho
    # Mismo redondeo que quitar_interfaz, para medir exactamente lo que queda.
    return min(ancho - 2 * round(ancho * RECORTE_LATERAL), alto - round(alto * RECORTE_INFERIOR))


def inspeccionar(nombre: str, contenido: bytes, lado_minimo: int, recortar: bool = True) -> dict:
    """Registro de una foto: sha256 siempre; medidas y dHash solo si es legible."""
    registro = {"archivo": nombre, "sha256": hashlib.sha256(contenido).hexdigest(),
                "lado_menor": None, "desviacion": None, "motivo": None, "salida": None, "brillo": None}
    # Pillow abre igual un BytesIO que una ruta: asi el zip no se extrae a disco.
    registro["motivo"] = datos._motivo_rechazo(io.BytesIO(contenido), lado_minimo)
    if registro["motivo"] == "formato_no_soportado":
        return registro
    with Image.open(io.BytesIO(contenido)) as img:
        registro["lado_menor"] = min(img.size)
        if registro["motivo"] is None and recortar and lado_tras_recorte(img) < lado_minimo:
            registro["motivo"] = "resolucion_insuficiente"
        registro["desviacion"] = round(float(np.asarray(img.convert("L"), dtype=np.float32).std()), 2)
    if registro["motivo"] is None and registro["desviacion"] < DESVIACION_MINIMA:
        registro["motivo"] = "imagen_vacia"
    if registro["motivo"] is None:
        registro["dhash"] = dhash(io.BytesIO(contenido))
    return registro


def limpiar(fotos: Iterator[tuple[str, bytes]], lado_minimo: int, recortar: bool = True) -> list[dict]:
    """Registros de todas las fotos, ordenados por nombre. Las validas llevan
    `serie`; las descartadas, `motivo`. Determinista: no depende del orden de
    lectura."""
    registros = [inspeccionar(n, c, lado_minimo, recortar) for n, c in fotos]
    candidatas = [{**r, "clase": CLASE} for r in registros if r["motivo"] is None]
    validas, duplicadas = datos._deduplicar(candidatas)
    motivo_de = {d["archivo"]: d["motivo"] for d in duplicadas}

    # series() une pares con similitud >= umbral; con la distancia negada, eso
    # es distancia <= DISTANCIA_MAXIMA. Solo entre validas: una descartada no
    # debe encadenar dos series distintas.
    h = np.array([v["dhash"] for v in validas], dtype=np.uint64)
    distancia = np.bitwise_count(h[:, None] ^ h[None, :]).astype(np.int16)
    raiz = series(-distancia, [CLASE] * len(validas), -DISTANCIA_MAXIMA)
    serie_de = {v["archivo"]: f"s{r:04d}" for v, r in zip(validas, raiz)}

    resultado = []
    for r in sorted(registros, key=lambda r: r["archivo"]):
        r.pop("dhash", None)
        r["motivo"] = r["motivo"] or motivo_de.get(r["archivo"])
        r["serie"] = serie_de.get(r["archivo"])
        resultado.append(r)
    return resultado


def normalizar(fotos: Iterator[tuple[str, bytes]], registros: list[dict], lado: int, carpeta: Path,
               recortar: bool = True) -> None:
    """Guarda cada valida como <sha256>.png normalizada y anota `salida` y
    `brillo`. El nombre por hash no arrastra el nombre original a la carpeta."""
    por_archivo = {r["archivo"]: r for r in registros if r["serie"]}
    carpeta.mkdir(parents=True)
    for nombre, contenido in fotos:
        r = por_archivo.get(nombre)
        if r is None:
            continue
        if recortar:
            contenido = quitar_interfaz(contenido)
        img = datos.cargar_imagen(io.BytesIO(contenido), lado)
        r["salida"] = f"imagenes/{r['sha256']}.png"
        # Mismo gris que brillo_minimo de [busqueda_clinica], medido con el pad.
        r["brillo"] = round(degradaciones.brillo(img), 2)
        Image.fromarray(img).save(carpeta / f"{r['sha256']}.png", "PNG")


def informe(registros: list[dict], brillo_minimo: float) -> str:
    validas = [r for r in registros if r["serie"]]
    descartadas = [r for r in registros if r["motivo"]]
    tamanos = Counter(r["serie"] for r in validas)
    lineas = [
        "Limpieza del dataset de Instagram",
        f"Archivos leidos: {len(registros)}",
        f"Validas: {len(validas)} en {len(tamanos)} series "
        f"({sum(1 for n in tamanos.values() if n > 1)} con mas de una foto; mayor: {max(tamanos.values(), default=0)})",
        f"Descartadas: {len(descartadas)}",
        *(f"  {m}: {n}" for m, n in sorted(Counter(r["motivo"] for r in descartadas).items())),
    ]
    if validas:
        brillos = [r["brillo"] for r in validas]
        lineas += [
            f"Brillo de las validas (gris 0-255, con pad): min {min(brillos)}, mediana {statistics.median(brillos)}; "
            f"bajo brillo_minimo ({brillo_minimo}): {sum(b < brillo_minimo for b in brillos)} (no se descartan aqui)",
            f"Desviacion minima entre las validas: {min(r['desviacion'] for r in validas)} (corte: {DESVIACION_MINIMA})",
        ]
    lineas += ["", "Detalle de descartes (motivo, archivo):",
               *(f"  {r['motivo']}\t{r['archivo']}" for r in descartadas)]
    return "\n".join(lineas) + "\n"


def exigir_salida_privada(salida: Path) -> None:
    """La salida tiene fotos de manos y nombres de archivo: fuera del repo, o en
    una ruta que git ignore (un `git add .` no debe poder subirla)."""
    salida = salida.expanduser().resolve()
    if not salida.is_relative_to(RAIZ_REPO):
        return
    ignorada = subprocess.run(["git", "-C", str(RAIZ_REPO), "check-ignore", "-q", str(salida / "manifiesto.json")])
    if ignorada.returncode != 0:
        raise ValueError(f"{salida} esta dentro del repositorio y git no la ignora")


def main() -> None:
    parser = argparse.ArgumentParser(prog="limpiar_insta")
    grupo = parser.add_mutually_exclusive_group(required=True)
    grupo.add_argument("entrada", nargs="?", type=Path, help="carpeta o zip con las fotos")
    grupo.add_argument("--descargar", action="store_true",
                       help=f"baja {RUTA_BUCKET} del bucket a {ZIP_LOCAL} con scripts/subir-dataset.sh")
    parser.add_argument("--sin-recorte", action="store_true",
                        help="no quita la interfaz de Instagram (flechas y puntos) de los bordes")
    parser.add_argument("--salida", type=Path, default=SALIDA_POR_DEFECTO, help="carpeta nueva")
    args = parser.parse_args()
    # Con '~' entre comillas el shell no lo expande: se resuelve una vez y se usa la misma ruta en todo.
    args.salida = args.salida.expanduser().resolve()

    exigir_salida_privada(args.salida)
    if args.salida.exists():
        raise ValueError(f"{args.salida} ya existe: usa una carpeta nueva para no mezclar limpiezas")
    if args.descargar:
        ZIP_LOCAL.parent.mkdir(parents=True, exist_ok=True)
        # La autenticacion es la del script: lee la clave del entorno y no la imprime.
        subprocess.run(["bash", str(SCRIPT_DESCARGA), "--descargar", RUTA_BUCKET, str(ZIP_LOCAL)], check=True)
    entrada = ZIP_LOCAL if args.descargar else args.entrada.expanduser()

    cfg = cargar_config()
    registros = limpiar(leer_entrada(entrada), cfg["imagen"]["lado_minimo"], recortar=not args.sin_recorte)
    normalizar(leer_entrada(entrada), registros, cfg["imagen"]["lado"], args.salida / "imagenes",
              recortar=not args.sin_recorte)
    manifiesto = {
        "lado": cfg["imagen"]["lado"],
        "lado_minimo": cfg["imagen"]["lado_minimo"],
        "distancia_dhash": DISTANCIA_MAXIMA,
        "desviacion_minima": DESVIACION_MINIMA,
        "recorte": None if args.sin_recorte else {"lateral": RECORTE_LATERAL, "inferior": RECORTE_INFERIOR},
        "archivos": registros,
    }
    (args.salida / "manifiesto.json").write_text(json.dumps(manifiesto, indent=1, ensure_ascii=False) + "\n")
    texto = informe(registros, cfg["busqueda_clinica"]["brillo_minimo"])
    (args.salida / "informe.txt").write_text(texto)
    # Solo el resumen (conteos); el detalle con nombres queda en informe.txt.
    print(texto.split("\n\n")[0])
    print(f"Salida: {args.salida}")


if __name__ == "__main__":
    main()
