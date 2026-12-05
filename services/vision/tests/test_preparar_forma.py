"""Preparacion del dataset de forma (spec etiquetado-disenos, «Preparacion del
dataset de forma»; spec forma-unas, «Exclusion de clases raras»).

Zip y etiquetas sinteticos: ningun test abre el zip real ni una captura.
"""

import copy
import hashlib
import io
import json
import zipfile

import pytest
from PIL import Image

from entrenamiento import preparar_forma
from entrenamiento.config import RAIZ_REPO, cargar_config
from entrenamiento.etiquetas_diseno import escribir

CALIDAD = {"esmalte_parejo": True, "cuticula_limpia": True, "bordes_limpios": True, "forma_simetrica": True}


def png(n: int) -> bytes:
    """PNG distinto para cada n (el color cambia el sha256)."""
    salida = io.BytesIO()
    Image.new("RGB", (8, 8), (n % 256, n // 256 % 256, 7)).save(salida, "PNG")
    return salida.getvalue()


def sha(contenido: bytes) -> str:
    return hashlib.sha256(contenido).hexdigest()


def etiqueta(contenido: bytes, forma: str | None, **cambios) -> dict:
    r = {"sha256": sha(contenido), "lote": "a", "apta": True, "motivo_no_apta": None, "forma": forma,
         "diseno": "con_diseno", "categorias": ["francesa"], "calidad": dict(CALIDAD), "publicable": True,
         "etiquetado_por": "claude", "criterios": "2026-12-01"}
    if forma is None:
        r.update(apta=False, motivo_no_apta="collage", diseno=None, categorias=[], calidad=None, publicable=False)
    r.update(cambios)
    return r


@pytest.fixture
def cfg():
    return copy.deepcopy(cargar_config())


@pytest.fixture
def entrada(tmp_path):
    """Zip y etiquetas: 3 almendra, 3 ovalada, 2 stiletto, 1 no_determinable y 1 no apta."""
    formas = ["almendra"] * 3 + ["ovalada"] * 3 + ["stiletto"] * 2 + ["no_determinable", None]
    imagenes = [png(i) for i in range(len(formas))]
    ruta_zip = tmp_path / "insta.zip"
    with zipfile.ZipFile(ruta_zip, "w") as z:
        for i, contenido in enumerate(imagenes):
            z.writestr(f"capturas/{i}.png", contenido)
        z.writestr("__MACOSX/capturas/._0.png", b"metadatos")
    ruta_etiquetas = tmp_path / "etiquetas.json"
    escribir(ruta_etiquetas, [etiqueta(c, f) for c, f in zip(imagenes, formas)])
    return ruta_zip, ruta_etiquetas, imagenes


def umbral(cfg, n):
    cfg["tareas"]["forma"]["umbral_clase_rara"] = n
    return cfg


def archivos(raiz):
    return sorted(p.relative_to(raiz).as_posix() for p in raiz.rglob("*") if p.is_file())


def test_escribe_las_aptas_entrenables_por_clase_y_nombradas_por_sha256(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, imagenes = entrada
    salida = tmp_path / "salida"
    resumen = preparar_forma.preparar(ruta_zip, ruta_etiquetas, salida, umbral(cfg, 3))
    esperados = sorted([f"forma/almendra/{sha(c)}.png" for c in imagenes[:3]]
                       + [f"forma/ovalada/{sha(c)}.png" for c in imagenes[3:6]])
    assert archivos(salida) == esperados
    # Bytes originales: la normalizacion la hace el pipeline al cargar.
    assert (salida / esperados[0]).read_bytes() in imagenes
    assert resumen["escritas"] == {"almendra": 3, "ovalada": 3}
    assert resumen["rechazadas"] == {"metadatos_macos": 1}


def test_stiletto_rara_no_se_fusiona_ni_aparece_en_ninguna_clase(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, imagenes = entrada
    salida = tmp_path / "salida"
    resumen = preparar_forma.preparar(ruta_zip, ruta_etiquetas, salida, umbral(cfg, 3))
    nombres = {p.stem for p in salida.rglob("*.png")}
    assert not nombres & {sha(c) for c in imagenes[6:]}  # stiletto, no_determinable y no apta
    assert not (salida / "forma" / "otra_forma").exists()
    assert resumen["excluidas"] == {"cuadrada": 0, "redonda": 0, "stiletto": 2, "otra_forma": 0}
    assert resumen["umbral"] == 3


def test_readmision_por_datos_sin_cambiar_codigo(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, _ = entrada
    resumen = preparar_forma.preparar(ruta_zip, ruta_etiquetas, tmp_path / "salida", umbral(cfg, 2))
    assert "stiletto" in resumen["escritas"] and "stiletto" not in resumen["excluidas"]


def test_el_resumen_lista_cada_forma_con_su_conteo_y_el_umbral(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, _ = entrada
    texto = preparar_forma.describir(preparar_forma.preparar(ruta_zip, ruta_etiquetas, tmp_path / "s", umbral(cfg, 3)))
    linea = next(l for l in texto.splitlines() if "stiletto" in l)
    assert "2" in linea and "3" in linea and "excluida" in linea
    assert all(c in texto for c in cfg["tareas"]["forma"]["clases_entrenamiento"])


@pytest.mark.parametrize("destino", ["dentro_del_repo", "no_vacio"])
def test_destino_invalido_falla_sin_escribir(entrada, tmp_path, cfg, destino):
    ruta_zip, ruta_etiquetas, _ = entrada
    if destino == "dentro_del_repo":
        salida = RAIZ_REPO / "services" / "vision" / "no_debe_existir_forma"
    else:
        salida = tmp_path / "ocupada"
        salida.mkdir()
        (salida / "algo.txt").write_text("x")
    with pytest.raises(ValueError):
        preparar_forma.preparar(ruta_zip, ruta_etiquetas, salida, umbral(cfg, 3))
    if destino == "dentro_del_repo":
        assert not salida.exists()
    else:
        assert archivos(salida) == ["algo.txt"]


def test_directorio_existente_y_vacio_se_acepta(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, _ = entrada
    (tmp_path / "vacia").mkdir()
    preparar_forma.preparar(ruta_zip, ruta_etiquetas, tmp_path / "vacia", umbral(cfg, 3))


def test_entradas_peligrosas_se_cuentan_sin_nombre_y_no_se_escriben(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, _ = entrada
    with zipfile.ZipFile(ruta_zip, "a") as z:
        z.writestr(zipfile.ZipInfo("../fuera.png"), png(900))
        z.writestr(zipfile.ZipInfo("/tmp/x.png"), png(901))
    salida = tmp_path / "salida"
    resumen = preparar_forma.preparar(ruta_zip, ruta_etiquetas, salida, umbral(cfg, 3))
    assert resumen["rechazadas"]["ruta_peligrosa"] == 2
    assert "fuera" not in json.dumps(resumen) and "/tmp" not in json.dumps(resumen)
    assert not (tmp_path / "fuera.png").exists()
    assert {p.stem for p in salida.rglob("*.png")}.isdisjoint({sha(png(900)), sha(png(901))})


def test_entrada_que_declara_un_tamano_excesivo_no_se_lee(entrada, tmp_path, cfg, monkeypatch):
    ruta_zip, ruta_etiquetas, imagenes = entrada
    with zipfile.ZipFile(ruta_zip, "a") as z:
        z.writestr("extra/grande.png", png(902) + b"\0" * 4096)
    monkeypatch.setattr(preparar_forma, "TAMANO_MAXIMO_ENTRADA", 2048)
    resumen = preparar_forma.preparar(ruta_zip, ruta_etiquetas, tmp_path / "salida", umbral(cfg, 3))
    assert resumen["rechazadas"]["demasiado_grande"] == 1


def test_total_declarado_excesivo_aborta_sin_escribir(entrada, tmp_path, cfg, monkeypatch):
    ruta_zip, ruta_etiquetas, _ = entrada
    monkeypatch.setattr(preparar_forma, "TAMANO_MAXIMO_TOTAL", 10)
    with pytest.raises(ValueError, match="tamano"):
        preparar_forma.preparar(ruta_zip, ruta_etiquetas, tmp_path / "salida", umbral(cfg, 3))
    assert not (tmp_path / "salida").exists()


def test_etiqueta_sin_imagen_en_el_zip_falla_sin_escribir(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, imagenes = entrada
    registros = json.loads(ruta_etiquetas.read_text()) + [etiqueta(png(999), "almendra")]
    escribir(ruta_etiquetas, registros)
    with pytest.raises(ValueError, match="1 sha256"):
        preparar_forma.preparar(ruta_zip, ruta_etiquetas, tmp_path / "salida", umbral(cfg, 3))
    assert not (tmp_path / "salida").exists()


def test_duplicados_exactos_se_escriben_una_vez(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, imagenes = entrada
    with zipfile.ZipFile(ruta_zip, "a") as z:
        z.writestr("copias/otra.png", imagenes[0])
    salida = tmp_path / "salida"
    resumen = preparar_forma.preparar(ruta_zip, ruta_etiquetas, salida, umbral(cfg, 3))
    assert resumen["escritas"]["almendra"] == 3
    assert resumen["duplicados_exactos"] == 1


def test_etiquetas_que_no_validan_fallan_sin_escribir(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, _ = entrada
    registros = json.loads(ruta_etiquetas.read_text())
    registros[0]["lote"] = "resto"
    escribir(ruta_etiquetas, registros)
    with pytest.raises(ValueError, match="etiquetas invalidas"):
        preparar_forma.preparar(ruta_zip, ruta_etiquetas, tmp_path / "salida", umbral(cfg, 3))
    assert not (tmp_path / "salida").exists()


def test_menos_de_dos_clases_entrenables_falla_sin_escribir(entrada, tmp_path, cfg):
    ruta_zip, ruta_etiquetas, _ = entrada
    with pytest.raises(ValueError, match="menos de 2"):
        preparar_forma.preparar(ruta_zip, ruta_etiquetas, tmp_path / "salida", umbral(cfg, 4))
    assert not (tmp_path / "salida").exists()


def test_config_conserva_cinco_formas_y_declara_las_de_entrenamiento(cfg):
    forma = cfg["tareas"]["forma"]
    assert forma["clases"] == ["almendra", "cuadrada", "ovalada", "redonda", "stiletto"]
    assert forma["clases_entrenamiento"] == forma["clases"] + ["otra_forma"]
    assert forma["umbral_clase_rara"] == 30
    assert forma["confianza_minima_forma"] == 0.55
