"""Copias comprimidas y subida al bucket referencias-diseno (spec
etiquetado-disenos, «Copias comprimidas»).

Storage simulado y zip sintetico: ningun test necesita la clave ni sale a la red.
"""

import hashlib
import io
import json
import urllib.error
import zipfile

import pytest
from PIL import Image

from entrenamiento import subir_referencias as sr
from entrenamiento.reglas_diseno import fotos_del_artefacto

CLAVE = "clave-de-prueba-no-real"


def png(n: int) -> bytes:
    salida = io.BytesIO()
    Image.new("RGB", (8, 8), (n % 256, n // 256 % 256, 7)).save(salida, "PNG")
    return salida.getvalue()


def sha(contenido: bytes) -> str:
    return hashlib.sha256(contenido).hexdigest()


def reglas_con(fotos_por_lista: list[list[str]]) -> dict:
    """Artefacto minimo: la primera lista va a `general`, el resto a formas."""
    listas = [[{"categoria": "francesa", "fotos": f}] for f in fotos_por_lista]
    formas = ["almendra", "cuadrada", "ovalada", "redonda", "stiletto"]
    return {
        "general": listas[0],
        "por_forma": {f: {"recomendaciones": listas[i + 1] if i + 1 < len(listas) else []} for i, f in enumerate(formas)},
    }


class StorageFalso:
    def __init__(self, existentes=()):
        self.objetos = dict.fromkeys(existentes, b"")
        self.subidas: list[str] = []

    def existentes(self) -> set[str]:
        return set(self.objetos)

    def subir(self, sha256: str, datos: bytes) -> None:
        self.subidas.append(sha256)
        self.objetos[sha256] = datos


@pytest.fixture
def zip_50(tmp_path):
    """Zip con 50 imagenes; devuelve (ruta, sha256 en orden)."""
    imagenes = [png(i) for i in range(50)]
    ruta = tmp_path / "insta.zip"
    with zipfile.ZipFile(ruta, "w") as z:
        for i, contenido in enumerate(imagenes):
            z.writestr(f"capturas/{i}.png", contenido)
    return ruta, [sha(c) for c in imagenes]


# --- que se sube


def test_shas_del_artefacto_sin_repetir_y_ordenados():
    a, b, c = "c" * 64, "a" * 64, "b" * 64
    assert fotos_del_artefacto(reglas_con([[a, b], [b, c], []])) == [b, c, a]


def test_sha_mal_formado_se_rechaza():
    # Acaba en una ruta de Storage: "../x" o mayusculas no pueden pasar.
    with pytest.raises(ValueError, match="sha256"):
        fotos_del_artefacto(reglas_con([["A" * 64]]))


def test_solo_las_fotos_del_artefacto(zip_50, tmp_path):
    ruta_zip, shas = zip_50
    usados = shas[:12]
    ruta_reglas = tmp_path / "reglas.json"
    ruta_reglas.write_text(json.dumps(reglas_con([usados[:6], usados[6:], usados[:3]])))
    storage = StorageFalso()
    resumen = sr.subir(sr.preparar(ruta_reglas, ruta_zip), storage)
    assert sorted(storage.subidas) == sorted(usados)
    assert resumen["subidas"] == 12 and resumen["ya_estaban"] == 0 and resumen["fallos"] == 0


def test_reejecucion_no_vuelve_a_subir(zip_50, tmp_path):
    ruta_zip, shas = zip_50
    ruta_reglas = tmp_path / "reglas.json"
    ruta_reglas.write_text(json.dumps(reglas_con([shas[:5]])))
    storage = StorageFalso()
    sr.subir(sr.preparar(ruta_reglas, ruta_zip), storage)
    storage.subidas.clear()
    resumen = sr.subir(sr.preparar(ruta_reglas, ruta_zip), storage)
    assert storage.subidas == []
    assert resumen == {"subidas": 0, "ya_estaban": 5, "fallos": 0, "bytes": resumen["bytes"]}
    assert len(storage.objetos) == 5


def test_regenerar_sube_solo_las_nuevas(zip_50, tmp_path):
    ruta_zip, shas = zip_50
    ruta_reglas = tmp_path / "reglas.json"
    ruta_reglas.write_text(json.dumps(reglas_con([shas[:6]])))
    storage = StorageFalso(existentes=shas[:4])
    sr.subir(sr.preparar(ruta_reglas, ruta_zip), storage)
    assert sorted(storage.subidas) == sorted(shas[4:6])


def test_foto_del_artefacto_que_no_esta_en_el_zip(zip_50, tmp_path):
    ruta_zip, shas = zip_50
    ruta_reglas = tmp_path / "reglas.json"
    ruta_reglas.write_text(json.dumps(reglas_con([shas[:2] + ["d" * 64]])))
    storage = StorageFalso()
    with pytest.raises(ValueError, match="1 sha256 del artefacto no estan en el zip"):
        sr.subir(sr.preparar(ruta_reglas, ruta_zip), storage)
    assert storage.subidas == []


def test_carpeta_identifica_por_contenido_no_por_nombre(tmp_path):
    # La extraccion del zip conserva los nombres de captura: el sha256 sale del contenido.
    carpeta = tmp_path / "insta-dataset"
    carpeta.mkdir()
    imagenes = [png(i) for i in range(5)]
    for i, contenido in enumerate(imagenes):
        (carpeta / f"Screenshot {i}.png").write_bytes(contenido)
    ruta_reglas = tmp_path / "reglas.json"
    usados = [sha(c) for c in imagenes[:3]]
    ruta_reglas.write_text(json.dumps(reglas_con([usados])))
    copias = sr.preparar(ruta_reglas, carpeta)
    assert sorted(copias) == sorted(usados)
    assert all(Image.open(io.BytesIO(c)).format == "JPEG" for c in copias.values())


def test_carpeta_sin_una_foto_del_artefacto_falla(tmp_path):
    carpeta = tmp_path / "insta-dataset"
    carpeta.mkdir()
    (carpeta / "a.png").write_bytes(png(1))
    ruta_reglas = tmp_path / "reglas.json"
    ruta_reglas.write_text(json.dumps(reglas_con([[sha(png(1)), "e" * 64]])))
    with pytest.raises(ValueError, match="1 sha256 del artefacto no estan en"):
        sr.preparar(ruta_reglas, carpeta)


def test_mas_de_108_fotos_aborta_antes_de_leer_las_fotos(tmp_path):
    assert sr.MAX_FOTOS == 108
    shas = [f"{i:064x}" for i in range(109)]
    ruta_reglas = tmp_path / "reglas.json"
    ruta_reglas.write_text(json.dumps(reglas_con([shas[:60], shas[60:]])))
    # El origen no existe: si la comprobacion no fuera la primera, fallaria por otra cosa.
    with pytest.raises(ValueError, match="109 fotos distintas"):
        sr.preparar(ruta_reglas, tmp_path / "no-existe.zip")


# --- dry-run


def test_dry_run_escribe_fuera_del_repo_sin_clave_y_sin_red(zip_50, tmp_path, monkeypatch):
    ruta_zip, shas = zip_50
    ruta_reglas = tmp_path / "reglas.json"
    ruta_reglas.write_text(json.dumps(reglas_con([shas[:4]])))
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)

    def sin_red(*_a, **_k):
        raise AssertionError("el dry-run no debe abrir conexiones")

    monkeypatch.setattr(sr._abridor, "open", sin_red)
    salida = tmp_path / "copias"
    monkeypatch.setattr("sys.argv", ["x", "--zip", str(ruta_zip), "--reglas", str(ruta_reglas),
                                     "--dry-run", str(salida)])
    sr.main()
    assert sorted(p.name for p in salida.iterdir()) == sorted(f"{s}.jpg" for s in shas[:4])


def test_dry_run_dentro_del_repo_se_rechaza():
    with pytest.raises(ValueError, match="fuera del repo"):
        sr.escribir({"a" * 64: b"x"}, sr.RAIZ_REPO / "services" / "copias")
    assert not (sr.RAIZ_REPO / "services" / "copias").exists()


# --- topes, antes de subir nada


def test_tope_total_aborta_antes_del_primer_objeto(monkeypatch):
    monkeypatch.setattr(sr, "TOPE_TOTAL", 10)
    storage = StorageFalso()
    with pytest.raises(ValueError, match="tope"):
        sr.subir({"a" * 64: b"123456", "b" * 64: b"123456"}, storage)
    assert storage.subidas == []


def test_tope_de_500_mb():
    assert sr.TOPE_TOTAL == 500 * 1024**2
    assert sr.MAX_OBJETO == 1048576  # file_size_limit del bucket en 0026


def test_objeto_mayor_que_el_limite_del_bucket_aborta(monkeypatch):
    monkeypatch.setattr(sr, "MAX_OBJETO", 5)
    storage = StorageFalso()
    with pytest.raises(ValueError, match="1 copia"):
        sr.subir({"a" * 64: b"123", "b" * 64: b"123456"}, storage)
    assert storage.subidas == []


def test_un_fallo_no_corta_el_resto():
    class StorageQueFalla(StorageFalso):
        def subir(self, sha256, datos):
            if sha256 == "a" * 64:
                raise sr.ErrorStorage("HTTP 500")
            super().subir(sha256, datos)

    storage = StorageQueFalla()
    resumen = sr.subir({"a" * 64: b"1", "b" * 64: b"2"}, storage)
    assert storage.subidas == ["b" * 64]
    assert resumen["fallos"] == 1


# --- la copia


def _jpeg_con_metadatos(tamano=(2000, 1500), orientacion=6) -> bytes:
    img = Image.new("RGB", tamano, (200, 50, 50))
    exif = Image.Exif()
    exif[0x0112] = orientacion  # Orientation
    exif[0x8825] = {1: "S", 2: (33.0, 26.0, 0.0)}  # GPSInfo
    salida = io.BytesIO()
    img.save(salida, "JPEG", exif=exif, comment=b"usuario_de_instagram",
             xmp=b"<x:xmpmeta>autor</x:xmpmeta>")
    return salida.getvalue()


def test_copia_sin_metadatos_y_lado_maximo():
    entrada = _jpeg_con_metadatos()
    # Que el test no pase en vacio: la entrada si trae todo lo que hay que quitar.
    assert {"exif", "xmp", "comment"} <= set(Image.open(io.BytesIO(entrada)).info)
    copia = Image.open(io.BytesIO(sr.copia_jpeg(entrada)))
    assert copia.format == "JPEG"
    # Orientacion 6 = girada 90 grados: se aplica antes de quitar el EXIF.
    assert copia.size == (810, 1080)
    assert "exif" not in copia.info and "xmp" not in copia.info and "comment" not in copia.info
    assert not copia.getexif()


def test_copia_no_amplia_y_convierte_png_con_transparencia():
    salida = io.BytesIO()
    Image.new("RGBA", (300, 200), (0, 0, 255, 128)).save(salida, "PNG")
    copia = Image.open(io.BytesIO(sr.copia_jpeg(salida.getvalue())))
    assert copia.format == "JPEG" and copia.mode == "RGB" and copia.size == (300, 200)


# --- Storage real con la red simulada


class Respuesta(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


@pytest.fixture
def red(monkeypatch):
    """Sustituye la apertura de URLs; guarda las peticiones y responde por orden."""
    peticiones, respuestas = [], []

    def abrir(peticion, timeout):
        peticiones.append(peticion)
        r = respuestas.pop(0)
        if isinstance(r, Exception):
            raise r
        return Respuesta(r)

    monkeypatch.setattr(sr._abridor, "open", abrir)
    return peticiones, respuestas


def test_subida_lleva_content_type_jpeg_y_no_sobrescribe(red):
    peticiones, respuestas = red
    respuestas.append(b'{"Key": "referencias-diseno/insta/x.jpg"}')
    sr.StorageSupabase("https://p.supabase.co", CLAVE).subir("a" * 64, b"\xff\xd8datos")
    p = peticiones[0]
    assert p.full_url == f"https://p.supabase.co/storage/v1/object/referencias-diseno/insta/{'a' * 64}.jpg"
    assert p.get_method() == "POST"
    # El bucket de 0026 solo admite image/jpeg: sin la cabecera Storage responde 415.
    assert p.get_header("Content-type") == "image/jpeg"
    assert p.get_header("X-upsert") == "false"
    assert p.get_header("Authorization") == f"Bearer {CLAVE}"
    assert p.data == b"\xff\xd8datos"


def test_existentes_pagina_el_listado(red, monkeypatch):
    peticiones, respuestas = red
    monkeypatch.setattr(sr, "PAGINA", 2)
    respuestas += [json.dumps([{"name": "a.jpg"}, {"name": "b.jpg"}]).encode(),
                   json.dumps([{"name": "c.jpg"}, {"name": "otro.png"}]).encode(),
                   b"[]"]
    assert sr.StorageSupabase("https://p.supabase.co", CLAVE).existentes() == {"a", "b", "c"}
    assert peticiones[0].full_url == "https://p.supabase.co/storage/v1/object/list/referencias-diseno"
    cuerpos = [json.loads(p.data) for p in peticiones]
    assert [c["offset"] for c in cuerpos] == [0, 2, 4]
    assert all(c["prefix"] == "insta" for c in cuerpos)


def test_error_http_sin_la_clave_en_el_mensaje(red):
    _, respuestas = red
    respuestas.append(urllib.error.HTTPError(f"https://p.supabase.co/?k={CLAVE}", 415, CLAVE, {}, None))
    with pytest.raises(sr.ErrorStorage) as exc:
        sr.StorageSupabase("https://p.supabase.co", CLAVE).subir("a" * 64, b"x")
    assert str(exc.value) == "HTTP 415"


def test_listado_ilegible(red):
    _, respuestas = red
    respuestas.append(b"<html>")
    with pytest.raises(sr.ErrorStorage, match="ilegible"):
        sr.StorageSupabase("https://p.supabase.co", CLAVE).existentes()


def test_la_clave_no_sale_en_el_repr():
    assert CLAVE not in repr(sr.StorageSupabase("https://p.supabase.co", CLAVE))


# --- entorno


@pytest.mark.parametrize("entorno", [
    {},
    {"SUPABASE_URL": "https://p.supabase.co"},
    {"SUPABASE_SERVICE_ROLE_KEY": CLAVE},
])
def test_sin_variables_falla_con_mensaje_claro(monkeypatch, entorno):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    for k, v in entorno.items():
        monkeypatch.setenv(k, v)
    with pytest.raises(SystemExit) as exc:
        sr.storage_desde_entorno()
    assert "SUPABASE_SERVICE_ROLE_KEY" in str(exc.value) and "read -rs" in str(exc.value)
    assert CLAVE not in str(exc.value)


def test_url_sin_https_falla(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "http://p.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", CLAVE)
    with pytest.raises(SystemExit, match="https://"):
        sr.storage_desde_entorno()


def test_entorno_valido_quita_la_barra_final(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://p.supabase.co/")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", CLAVE)
    assert sr.storage_desde_entorno().url == "https://p.supabase.co"
