"""limpiar_insta con imagenes sinteticas: ninguna foto real de manos."""

import hashlib
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from entrenamiento import datos
from entrenamiento.config import RAIZ_REPO
from preparacion import limpiar_insta as li

SCRIPT = Path(li.__file__)
LADO_MINIMO = 224


def textura(ruta: Path, semilla: int, tamano=(300, 260), formato="PNG", **kw) -> Path:
    """Manchas suaves al azar: un color plano daria siempre el mismo dHash y
    ademas caeria como imagen_vacia."""
    rng = np.random.default_rng(semilla)
    chica = rng.integers(0, 256, (6, 5, 3), dtype=np.uint8)
    ruta.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(chica).resize(tamano, Image.Resampling.BICUBIC).save(ruta, formato, **kw)
    return ruta


@pytest.fixture
def carpeta(tmp_path) -> Path:
    raiz = tmp_path / "insta"
    for i in range(4):
        textura(raiz / f"foto_{i}.png", i)
    # duplicado exacto de foto_0
    (raiz / "foto_0_copia.png").write_bytes((raiz / "foto_0.png").read_bytes())
    # casi duplicado de foto_1: recorte de 2,5 % por lado (ver test_casi_duplicados)
    with Image.open(raiz / "foto_1.png") as img:
        img.crop((8, 6, 292, 254)).save(raiz / "foto_1_recorte.png")
    (raiz / "corrupta.png").write_bytes(b"no soy una imagen")
    truncada = (raiz / "foto_2.png").read_bytes()
    (raiz / "truncada.png").write_bytes(truncada[: len(truncada) // 2])
    textura(raiz / "chica.png", 10, tamano=(300, 200))
    # captura vacia: gris plano con un poco de ruido, como un carrusel sin cargar
    ruido = np.random.default_rng(0).normal(40, 3, (300, 300)).clip(0, 255).astype(np.uint8)
    Image.fromarray(ruido).convert("RGB").save(raiz / "vacia.png")
    (raiz / ".DS_Store").write_bytes(b"metadatos")
    return raiz


def por_nombre(registros):
    return {r["archivo"]: r for r in registros}


def test_descarta_con_motivo_y_agrupa_casi_duplicados(carpeta):
    r = por_nombre(li.limpiar(li.leer_entrada(carpeta), LADO_MINIMO))
    assert ".DS_Store" not in r
    assert r["corrupta.png"]["motivo"] == "formato_no_soportado"
    assert r["truncada.png"]["motivo"] == "formato_no_soportado"
    assert r["chica.png"]["motivo"] == "resolucion_insuficiente" and r["chica.png"]["lado_menor"] == 200
    assert r["vacia.png"]["motivo"] == "imagen_vacia"
    # se conserva la primera por nombre
    assert r["foto_0.png"]["motivo"] is None and r["foto_0_copia.png"]["motivo"] == "duplicado_exacto"
    # el casi duplicado se queda, pero en la misma serie que su original
    assert r["foto_1_recorte.png"]["motivo"] is None
    assert r["foto_1.png"]["serie"] == r["foto_1_recorte.png"]["serie"]
    validas = [x for x in r.values() if x["serie"]]
    assert len(validas) == 5 and len({x["serie"] for x in validas}) == 4
    assert all(x["serie"] is None for x in r.values() if x["motivo"])
    assert all(len(x["sha256"]) == 64 for x in r.values())


def test_un_formato_valido_se_detecta_por_contenido_no_por_extension(tmp_path):
    textura(tmp_path / "en_verdad_png.jpg", 1)
    textura(tmp_path / "en_verdad_gif.png", 2, formato="GIF")
    r = por_nombre(li.limpiar(li.leer_entrada(tmp_path), LADO_MINIMO))
    assert r["en_verdad_png.jpg"]["motivo"] is None
    assert r["en_verdad_gif.png"]["motivo"] == "formato_no_soportado"


def test_normaliza_con_cargar_imagen_y_aplica_exif(tmp_path):
    exif = Image.Exif()
    exif[0x0112] = 6  # girar 90 grados: el retrato de 260x300 pasa a 300x260
    foto = textura(tmp_path / "entrada" / "girada.jpg", 3, tamano=(260, 300), formato="JPEG", exif=exif, quality=95)
    registros = li.limpiar(li.leer_entrada(foto.parent), LADO_MINIMO)
    li.normalizar(li.leer_entrada(foto.parent), registros, 224, tmp_path / "salida" / "imagenes", recortar=False)
    r = registros[0]
    assert r["salida"] == f"imagenes/{r['sha256']}.png" and r["brillo"] > 0
    with Image.open(tmp_path / "salida" / r["salida"]) as img:
        guardada = np.asarray(img)
    assert guardada.shape == (224, 224, 3)
    assert np.array_equal(guardada, datos.cargar_imagen(foto, 224))
    # Ya en horizontal, el pad negro va arriba y abajo, no a los lados.
    assert guardada[0].max() == 0 and guardada[:, 0].max() > 0


def test_zip_da_lo_mismo_que_la_carpeta_y_no_se_modifica(carpeta, tmp_path):
    ruta_zip = tmp_path / "insta.zip"
    with zipfile.ZipFile(ruta_zip, "w") as z:
        for p in sorted(carpeta.iterdir()):
            z.write(p, f"insta/{p.name}")
        z.writestr("__MACOSX/insta/._foto_0.png", b"finder")
    antes = hashlib.sha256(ruta_zip.read_bytes()).hexdigest()
    desde_zip = li.limpiar(li.leer_entrada(ruta_zip), LADO_MINIMO)
    desde_carpeta = li.limpiar(li.leer_entrada(carpeta), LADO_MINIMO)
    assert [{**r, "archivo": r["archivo"].removeprefix("insta/")} for r in desde_zip] == desde_carpeta
    assert hashlib.sha256(ruta_zip.read_bytes()).hexdigest() == antes


def test_salida_dentro_del_repo_solo_si_git_la_ignora():
    li.exigir_salida_privada(RAIZ_REPO / "datasets" / "insta-limpio")  # /datasets/ en .gitignore
    with pytest.raises(ValueError, match="git no la ignora"):
        li.exigir_salida_privada(RAIZ_REPO / "services" / "vision" / "limpio")


def test_cli_es_reproducible_y_la_consola_no_muestra_nombres(carpeta, tmp_path):
    (carpeta / "maria_perez.png").write_bytes((carpeta / "foto_3.png").read_bytes())
    manifiestos = []
    for n in (1, 2):
        salida = tmp_path / f"limpio_{n}"
        r = subprocess.run([sys.executable, "-I", str(SCRIPT), str(carpeta), "--salida", str(salida)],
                           capture_output=True, text=True, check=True)
        assert "maria" not in r.stdout + r.stderr and "Descartadas: 6" in r.stdout
        manifiestos.append((salida / "manifiesto.json").read_text())
        assert "maria_perez.png" in (salida / "informe.txt").read_text()
        assert len(list((salida / "imagenes").iterdir())) == 5
    assert manifiestos[0] == manifiestos[1]
    assert all(
        set(a) == {"archivo", "sha256", "lado_menor", "desviacion", "motivo", "serie", "salida", "brillo"}
        for a in json.loads(manifiestos[0])["archivos"])


def test_cli_no_pisa_una_salida_existente(carpeta, tmp_path):
    (tmp_path / "limpio").mkdir()
    r = subprocess.run([sys.executable, "-I", str(SCRIPT), str(carpeta), "--salida", str(tmp_path / "limpio")],
                       capture_output=True, text=True)
    assert r.returncode != 0 and "ya existe" in r.stderr


def test_quitar_interfaz_recorta_bordes_laterales_e_inferior():
    img = Image.new("RGB", (100, 100), "white")
    buf = io.BytesIO()
    img.save(buf, "PNG")
    with Image.open(io.BytesIO(li.quitar_interfaz(buf.getvalue()))) as r:
        assert r.size == (86, 94)
