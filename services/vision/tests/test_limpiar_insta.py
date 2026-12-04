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


# --- QA 2026-12-04 -----------------------------------------------------------
# test pasara, strict lo marcara como XPASS y habra que quitar el marcador.


def png_bytes(semilla: int, tamano=(300, 260)) -> bytes:
    rng = np.random.default_rng(semilla)
    buf = io.BytesIO()
    Image.fromarray(rng.integers(0, 256, (6, 5, 3), dtype=np.uint8)).resize(
        tamano, Image.Resampling.BICUBIC).save(buf, "PNG")
    return buf.getvalue()


def test_carpeta_vacia_no_rompe(tmp_path):
    (tmp_path / "entrada").mkdir()
    registros = li.limpiar(li.leer_entrada(tmp_path / "entrada"), LADO_MINIMO)
    li.normalizar(li.leer_entrada(tmp_path / "entrada"), registros, 224, tmp_path / "salida" / "imagenes")
    assert registros == [] and "Validas: 0 en 0 series" in li.informe(registros, 40)


def test_nombres_maliciosos_del_zip_no_se_usan_como_ruta(tmp_path):
    ruta_zip = tmp_path / "slip.zip"
    with zipfile.ZipFile(ruta_zip, "w") as z:
        z.writestr("../../fuera.png", png_bytes(1))
        z.writestr("/absoluta.png", png_bytes(2))
    salida = tmp_path / "a" / "b" / "imagenes"
    registros = li.limpiar(li.leer_entrada(ruta_zip), LADO_MINIMO)
    li.normalizar(li.leer_entrada(ruta_zip), registros, 224, salida)
    assert sorted(p.name for p in salida.iterdir()) == sorted(f"{r['sha256']}.png" for r in registros)
    assert not (tmp_path / "fuera.png").exists() and not (tmp_path / "a" / "fuera.png").exists()


def test_recorte_va_despues_del_exif_y_antes_del_pad(tmp_path):
    """Margenes rojos donde Instagram dibuja la interfaz (en la orientacion en
    que se ve la foto): tras normalizar no queda rojo puro, y el pad es negro."""
    ancho, alto = 400, 300  # como se ve
    vista = np.full((alto, ancho, 3), 255, dtype=np.uint8)
    vista[..., :2] = np.random.default_rng(0).integers(0, 200, (alto, ancho, 2))  # textura sin rojo puro
    dx, dy = round(ancho * li.RECORTE_LATERAL), round(alto * li.RECORTE_INFERIOR)
    vista[:, :dx - 1] = vista[:, ancho - dx + 1:] = vista[alto - dy + 1:] = (255, 0, 0)
    exif = Image.Exif()
    exif[0x0112] = 6  # se guarda girada; exif_transpose la devuelve a `vista`
    foto = tmp_path / "entrada" / "captura.png"
    foto.parent.mkdir()
    Image.fromarray(vista).transpose(Image.Transpose.ROTATE_90).save(foto, "PNG", exif=exif)
    registros = li.limpiar(li.leer_entrada(foto.parent), LADO_MINIMO)
    li.normalizar(li.leer_entrada(foto.parent), registros, 224, tmp_path / "salida" / "imagenes")
    with Image.open(tmp_path / "salida" / registros[0]["salida"]) as img:
        px = np.asarray(img)
    rojo = (px[..., 0] > 200) & (px[..., 1] < 30) & (px[..., 2] < 30)
    assert rojo.sum() == 0
    # Horizontal tras el EXIF: el pad (negro) va arriba y abajo.
    assert px[0].max() == 0 and px[-1].max() == 0 and px[112].max() > 0


def test_png_de_salida_es_identico_entre_corridas_y_sin_metadatos(tmp_path):
    exif = Image.Exif()
    exif[0x0112] = 1
    exif[0x010F] = "Fabricante"  # Make
    foto = tmp_path / "entrada" / "f.jpg"
    foto.parent.mkdir()
    Image.open(io.BytesIO(png_bytes(5))).save(foto, "JPEG", exif=exif)
    salidas = []
    for n in (1, 2):
        registros = li.limpiar(li.leer_entrada(foto.parent), LADO_MINIMO)
        li.normalizar(li.leer_entrada(foto.parent), registros, 224, tmp_path / f"s{n}" / "imagenes")
        salidas.append((tmp_path / f"s{n}" / registros[0]["salida"]).read_bytes())
    assert salidas[0] == salidas[1]
    with Image.open(io.BytesIO(salidas[0])) as img:
        assert not img.getexif() and "exif" not in img.info


def test_bomba_de_descompresion_se_descarta_sin_tumbar_la_limpieza():
    bomba = io.BytesIO()
    Image.new("1", (15000, 15000)).save(bomba, "PNG")  # 27 KB, 225 Mpx
    r = por_nombre(li.limpiar(iter([("ok.png", png_bytes(1)), ("bomba.png", bomba.getvalue())]), LADO_MINIMO))
    assert r["ok.png"]["serie"] and r["bomba.png"]["motivo"] is not None


def test_zip_con_miembro_corrupto_se_descarta_sin_tumbar_la_limpieza(tmp_path):
    ruta_zip = tmp_path / "crc.zip"
    with zipfile.ZipFile(ruta_zip, "w", zipfile.ZIP_STORED) as z:
        z.writestr("maria_perez.png", png_bytes(2))
        z.writestr("ok.png", png_bytes(3))
    datos_zip = bytearray(ruta_zip.read_bytes())
    datos_zip[datos_zip.find(b"IDAT") + 10] ^= 0xFF  # rompe el CRC del primer miembro
    ruta_zip.write_bytes(bytes(datos_zip))
    r = por_nombre(li.limpiar(li.leer_entrada(ruta_zip), LADO_MINIMO))
    assert r["ok.png"]["serie"] and r["maria_perez.png"]["motivo"] == "formato_no_soportado"


def test_zip_con_nombres_repetidos_no_deja_registros_contradictorios(tmp_path):
    ruta_zip = tmp_path / "dup.zip"
    with pytest.warns(UserWarning), zipfile.ZipFile(ruta_zip, "w") as z:
        z.writestr("a.png", png_bytes(4))
        z.writestr("a.png", png_bytes(5))
    registros = li.limpiar(li.leer_entrada(ruta_zip), LADO_MINIMO)
    assert not any(r["motivo"] and r["serie"] for r in registros)
    assert len({r["sha256"] for r in registros}) == 2  # ninguna de las dos fotos se pierde
    assert len({r["archivo"] for r in registros}) == len(registros)  # nombres unicos


def test_sufijo_de_repetido_no_choca_con_un_archivo_real(tmp_path):
    ruta_zip = tmp_path / "dup.zip"
    with pytest.warns(UserWarning), zipfile.ZipFile(ruta_zip, "w") as z:
        z.writestr("a.png", png_bytes(4))
        z.writestr("a.png", png_bytes(5))
        z.writestr("a.png#2", png_bytes(6))
    nombres = [n for n, _ in li.leer_entrada(ruta_zip)]
    assert len(set(nombres)) == 3


def test_recorte_mide_lo_que_queda_en_el_borde(tmp_path):
    img = Image.new("RGB", (260, 300), (120, 90, 60))
    assert li.lado_tras_recorte(img) == 224


def test_cli_escribe_donde_comprobo_y_donde_dice(carpeta, tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    trabajo = tmp_path / "cwd"
    trabajo.mkdir()
    r = subprocess.run([sys.executable, "-I", str(SCRIPT), str(carpeta), "--salida", "~/limpio"],
                       capture_output=True, text=True, cwd=trabajo)
    assert r.returncode == 0, r.stderr
    assert not (trabajo / "~").exists()
    assert (tmp_path / "home" / "limpio" / "manifiesto.json").exists()


def test_recorte_no_deja_validas_bajo_el_lado_minimo(tmp_path):
    (tmp_path / "e").mkdir()
    (tmp_path / "e" / "justa.png").write_bytes(png_bytes(7, (224, 224)))
    r = li.limpiar(li.leer_entrada(tmp_path / "e"), LADO_MINIMO)[0]
    with Image.open(io.BytesIO(li.quitar_interfaz(png_bytes(7, (224, 224))))) as rec:
        assert r["motivo"] == "resolucion_insuficiente" or min(rec.size) >= LADO_MINIMO
