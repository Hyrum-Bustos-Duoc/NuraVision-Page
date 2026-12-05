"""Agregacion de etiquetas en ReglasDiseno (spec etiquetado-disenos, «Agregacion
en reglas»; spec forma-unas, «Exclusion de clases raras»).

Etiquetas sinteticas: ningun test lee el archivo versionado ni una captura.
"""

import hashlib
import json
import re
import subprocess
from itertools import count
from pathlib import Path

import pytest

from entrenamiento import reglas_diseno
from entrenamiento.config import RAIZ_REPO
from entrenamiento.etiquetas_diseno import escribir

UMBRAL = 30
BIEN = {"esmalte_parejo": True, "cuticula_limpia": True, "bordes_limpios": True, "forma_simetrica": True}
REGULAR = {"esmalte_parejo": True, "cuticula_limpia": None, "bordes_limpios": True, "forma_simetrica": True}
MAL = {"esmalte_parejo": True, "cuticula_limpia": False, "bordes_limpios": True, "forma_simetrica": True}
_ids = count(1)


def reg(forma, categorias=("francesa",), calidad=BIEN, publicable=True, sha=None) -> dict:
    """Registro apto. categorias vacio = sin_diseno."""
    cats = list(categorias)
    return {
        "sha256": sha or f"{next(_ids):064x}", "lote": "a", "apta": True, "motivo_no_apta": None,
        "forma": forma, "diseno": "con_diseno" if cats else "sin_diseno", "categorias": cats,
        "calidad": dict(calidad, esmalte_parejo=calidad["esmalte_parejo"] if cats else None),
        "publicable": publicable, "etiquetado_por": "claude", "criterios": "2026-12-01",
    }


def varios(n, forma, categorias=("francesa",), **kw) -> list[dict]:
    return [reg(forma, categorias, **kw) for _ in range(n)]


def agregar(registros, umbral=UMBRAL):
    reglas, _ = reglas_diseno.agregar(registros, "2026-12-01+000000000000", umbral)
    return reglas


def lista(reglas, forma=None) -> list[str]:
    recs = reglas["general"] if forma is None else reglas["por_forma"][forma]["recomendaciones"]
    return [r["categoria"] for r in recs]


def test_soporte_minimo():
    regs = varios(31, "cuadrada", ["francesa"]) + varios(4, "cuadrada", ["francesa", "pedreria_3d"])
    reglas = agregar(regs)
    assert reglas["por_forma"]["cuadrada"]["imagenes_con_diseno"] == 35
    assert lista(reglas, "cuadrada") == ["francesa"]
    assert "pedreria_3d" not in lista(reglas)


def test_forma_con_pocas_imagenes_con_diseno_cuenta_en_general():
    # 40 aptas (no es rara) pero solo 19 con diseno: N(f) < 20.
    regs = varios(19, "redonda", ["francesa"]) + varios(21, "redonda", []) + varios(30, "ovalada", ["glitter"])
    reglas = agregar(regs)
    assert reglas["por_forma"]["redonda"] == {"imagenes_con_diseno": 19, "recomendaciones": []}
    francesa = next(r for r in reglas["general"] if r["categoria"] == "francesa")
    assert francesa["imagenes"] == 19
    assert reglas["imagenes"] == {"etiquetadas": 70, "aptas": 70, "con_diseno": 49}


def test_otro_y_formas_fuera_de_clase():
    regs = varios(30, "ovalada", ["otro"]) + varios(10, "otra_forma", ["glitter"]) + varios(25, "ovalada", ["francesa"])
    reglas = agregar(regs)
    todas = [c for f in reglas["por_forma"] for c in lista(reglas, f)] + lista(reglas)
    assert "otro" not in todas
    assert reglas["por_forma"]["ovalada"]["imagenes_con_diseno"] == 55
    assert sum(f["imagenes_con_diseno"] for f in reglas["por_forma"].values()) == 55
    glitter = next(r for r in reglas["general"] if r["categoria"] == "glitter")
    assert glitter["imagenes"] == 10
    assert glitter["frecuencia"] == round(10 / 65, 3)


def test_no_aptas_no_cuentan():
    no_apta = {**reg("ovalada"), "apta": False, "motivo_no_apta": "collage", "forma": None, "diseno": None,
               "categorias": [], "calidad": None, "publicable": False}
    reglas = agregar(varios(30, "ovalada") + [no_apta])
    assert reglas["imagenes"] == {"etiquetadas": 31, "aptas": 30, "con_diseno": 30}
    assert reglas["por_forma"]["ovalada"]["recomendaciones"][0]["imagenes"] == 30


def test_ranking_empate_por_afinidad():
    # En ovalada francesa y glitter tienen n = 10; glitter es mas rara fuera
    # de ovalada, asi que su afinidad es mayor.
    regs = (varios(10, "ovalada", ["francesa"]) + varios(10, "ovalada", ["glitter"]) + varios(10, "ovalada", [])
            + varios(20, "almendra", ["francesa"]))
    recs = agregar(regs)["por_forma"]["ovalada"]["recomendaciones"]
    assert [r["categoria"] for r in recs] == ["glitter", "francesa"]
    assert recs[0]["frecuencia"] == recs[1]["frecuencia"] == 0.5
    assert recs[0]["afinidad"] > recs[1]["afinidad"]


def test_empate_total_desempata_por_categoria():
    regs = varios(15, "ovalada", ["glitter"]) + varios(15, "ovalada", ["francesa"])
    assert lista(agregar(regs), "ovalada") == ["francesa", "glitter"]


def test_ranking_sobre_valores_exactos():
    # cuadrada: degradado y cromado con n = 10 de 40. En general (N = 742)
    # degradado esta en 149 y cromado en 150: afinidades exactas 742/596 =
    # 1,24497 y 742/600 = 1,23667, ambas 1,24 al escribir. Con los valores
    # redondeados el desempate por categoria pondria cromado primero.
    regs = (varios(20, "cuadrada", ["francesa"]) + varios(10, "cuadrada", ["degradado"])
            + varios(10, "cuadrada", ["cromado"]) + varios(139, "otra_forma", ["degradado"])
            + varios(140, "otra_forma", ["cromado"]) + varios(423, "otra_forma", ["color_solido"]))
    recs = agregar(regs)["por_forma"]["cuadrada"]["recomendaciones"]
    assert [r["categoria"] for r in recs] == ["francesa", "degradado", "cromado"]
    assert recs[1]["afinidad"] == recs[2]["afinidad"] == 1.24
    assert recs[1]["frecuencia"] == recs[2]["frecuencia"] == 0.25


def test_maximo_tres_y_redondeo():
    cats = ["color_solido", "francesa", "degradado", "glitter", "cromado"]
    regs = [r for i, c in enumerate(cats) for r in varios(10 - i, "ovalada", [c])]
    recs = agregar(regs)["por_forma"]["ovalada"]["recomendaciones"]
    assert [r["categoria"] for r in recs] == ["color_solido", "francesa", "degradado"]
    assert recs[0]["frecuencia"] == round(10 / 40, 3)
    # afinidad de general = 1 por definicion
    assert {r["afinidad"] for r in agregar(regs)["general"]} == {1.0}


def test_clase_rara_excluida_por_umbral_y_cuenta_en_general():
    # cuadrada con 25 aptas y diseno: N(f) >= 20 pero rara con umbral 30.
    regs = varios(25, "cuadrada", ["degradado"]) + varios(30, "ovalada", ["francesa"])
    reglas, excluidas = reglas_diseno.agregar(regs, "v", 30)
    assert reglas["por_forma"]["cuadrada"] == {"imagenes_con_diseno": 25, "recomendaciones": []}
    assert excluidas == {"almendra": 0, "cuadrada": 25, "redonda": 0, "stiletto": 0}
    assert "degradado" in lista(reglas)
    # Con otro umbral entra sola: ningun nombre de forma esta codificado.
    reglas, excluidas = reglas_diseno.agregar(regs, "v", 20)
    assert lista(reglas, "cuadrada") == ["degradado"]
    assert "cuadrada" not in excluidas


def test_rara_cuenta_aptas_sin_diseno():
    # El umbral es sobre aptas, no sobre las que tienen diseno.
    regs = varios(20, "redonda", ["francesa"]) + varios(10, "redonda", [])
    assert lista(agregar(regs), "redonda") == ["francesa"]


def test_las_cinco_formas_y_siete_categorias_siempre():
    reglas = agregar(varios(30, "ovalada"))
    assert list(reglas["por_forma"]) == ["almendra", "cuadrada", "ovalada", "redonda", "stiletto"]
    assert list(reglas["categorias"]) == [
        "color_solido", "francesa", "degradado", "glitter", "cromado", "arte_a_mano", "pedreria_3d"]
    for textos in reglas["categorias"].values():
        assert set(textos) == {"nombre", "descripcion"}
        assert textos["nombre"].strip() and textos["descripcion"].strip()


def test_general_con_pocas_imagenes_queda_vacia():
    assert agregar(varios(19, "otra_forma"))["general"] == []


def test_fotos_elegidas_por_calidad_y_sha():
    # Prefijo "f": no choca con los sha256 del contador de reg().
    shas = [f"f{i:063x}" for i in range(9)]
    regs = (
        [reg("ovalada", calidad=BIEN, sha=s) for s in shas[5:]]          # 4 bien_hecha = true
        + [reg("ovalada", calidad=MAL, sha=s) for s in shas[:2]]         # 2 false
        + [reg("ovalada", calidad=REGULAR, sha=s) for s in shas[2:5]]    # 3 null
        + varios(21, "ovalada", ["glitter"])
    )
    francesa = agregar(regs)["por_forma"]["ovalada"]["recomendaciones"][1]
    assert francesa["categoria"] == "francesa"
    assert francesa["fotos"] == shas[5:] + shas[2:4]


def test_foto_no_se_repite_en_la_misma_lista_pero_si_entre_listas():
    compartida = "e" * 64
    regs = ([reg("ovalada", ["francesa", "glitter"], sha=compartida)]
            + varios(15, "ovalada", ["francesa"], calidad=MAL) + varios(14, "ovalada", ["glitter"], calidad=MAL))
    reglas = agregar(regs)
    recs = reglas["por_forma"]["ovalada"]["recomendaciones"]
    assert [r["categoria"] for r in recs] == ["francesa", "glitter"]
    assert compartida in recs[0]["fotos"] and compartida not in recs[1]["fotos"]
    assert len(recs[1]["fotos"]) == 6
    assert compartida in reglas["general"][0]["fotos"]


def test_retirada_cuenta_pero_no_se_muestra():
    retirada = "e" * 64
    regs = [reg("ovalada", sha=retirada, publicable=False)] + varios(29, "ovalada", calidad=MAL)
    reglas = agregar(regs)
    rec = reglas["por_forma"]["ovalada"]["recomendaciones"][0]
    assert rec["imagenes"] == 30
    assert all(retirada not in r["fotos"] for f in reglas["por_forma"].values() for r in f["recomendaciones"])
    assert all(retirada not in r["fotos"] for r in reglas["general"])


def test_fotos_de_general_salen_de_cualquier_forma():
    regs = varios(25, "otra_forma", ["glitter"]) + varios(3, "no_determinable", ["glitter"])
    fotos = agregar(regs)["general"][0]["fotos"]
    assert len(fotos) == 6


@pytest.fixture
def etiquetas(tmp_path) -> Path:
    regs = varios(30, "ovalada", ["francesa", "glitter"]) + varios(30, "almendra", ["arte_a_mano"])
    ruta = tmp_path / "etiquetas.json"
    escribir(ruta, regs)
    return ruta


def test_determinismo_y_version(etiquetas):
    a, _ = reglas_diseno.generar(etiquetas, UMBRAL)
    b, _ = reglas_diseno.generar(etiquetas, UMBRAL)
    assert a == b
    version = json.loads(a)["version"]
    assert re.fullmatch(r"2026-12-01\+[0-9a-f]{12}", version)
    assert version.endswith(hashlib.sha256(etiquetas.read_bytes()).hexdigest()[:12])
    # Sin nada del reloj: ningun valor con forma de fecha salvo los criterios.
    assert re.findall(r"\d{4}-\d{2}-\d{2}", a.decode()) == ["2026-12-01"]


def test_generar_se_niega_sin_general(tmp_path):
    ruta = tmp_path / "etiquetas.json"
    escribir(ruta, varios(10, "ovalada"))
    with pytest.raises(ValueError, match="general"):
        reglas_diseno.generar(ruta, UMBRAL)


def test_generar_rechaza_etiquetas_invalidas(tmp_path):
    ruta = tmp_path / "etiquetas.json"
    escribir(ruta, [{**reg("ovalada"), "criterios": "2026-11-17"}] + varios(30, "ovalada"))
    with pytest.raises(ValueError, match="etiquetas invalidas"):
        reglas_diseno.generar(ruta, UMBRAL)


def test_describir_lista_excluidas_con_conteo_y_umbral(etiquetas):
    _, texto = reglas_diseno.generar(etiquetas, UMBRAL)
    assert "cuadrada: 0 aptas -> excluida (clase rara: menos de 30)" in texto
    assert "ovalada: 30 con diseno -> francesa, glitter" in texto


def test_stiletto_con_7_excluida_cuenta_en_general_y_sale_en_el_resumen():
    # Escenario «Stiletto con 7 fotos» de forma-unas, lado de la agregacion.
    regs = varios(7, "stiletto", ["pedreria_3d"]) + varios(30, "almendra", ["francesa"])
    reglas, excluidas = reglas_diseno.agregar(regs, "v", UMBRAL)
    assert reglas["por_forma"]["stiletto"] == {"imagenes_con_diseno": 7, "recomendaciones": []}
    assert next(r for r in reglas["general"] if r["categoria"] == "pedreria_3d")["imagenes"] == 7
    assert "stiletto: 7 aptas -> excluida (clase rara: menos de 30)" in reglas_diseno.describir(reglas, excluidas, UMBRAL)


def test_main_toma_el_umbral_de_config_toml(etiquetas, tmp_path, monkeypatch, capsys):
    # Cambiar el umbral en config.toml basta para excluir otras formas: el CLI
    # no tiene umbral propio.
    cfg = reglas_diseno.cargar_config()
    cfg["tareas"]["forma"]["umbral_clase_rara"] = 200
    monkeypatch.setattr(reglas_diseno, "cargar_config", lambda: cfg)
    salida = tmp_path / "reglas.json"
    monkeypatch.setattr("sys.argv", ["reglas_diseno", str(etiquetas), "--salida", str(salida)])
    reglas_diseno.main()
    reglas = json.loads(salida.read_bytes())
    assert all(f["recomendaciones"] == [] for f in reglas["por_forma"].values())
    assert reglas["general"]
    assert "ovalada: 30 aptas -> excluida (clase rara: menos de 200)" in capsys.readouterr().out


def test_ruta_por_defecto_es_la_que_lee_la_api():
    assert reglas_diseno.RUTA_REGLAS == RAIZ_REPO / "services/api/app/vision/reglas_diseno.json"


PYTHON_API = RAIZ_REPO / "services/api/.venv/bin/python"


@pytest.mark.skipif(not PYTHON_API.exists(), reason="sin el entorno de services/api")
def test_la_salida_pasa_la_validacion_de_la_api(etiquetas, tmp_path):
    """El mismo ReglasDiseno de Pydantic con que la API (4.1) carga el artefacto."""
    salida = tmp_path / "reglas.json"
    salida.write_bytes(reglas_diseno.generar(etiquetas, UMBRAL)[0])
    codigo = ("import sys; from app.schemas.recomendaciones import ReglasDiseno; "
              "ReglasDiseno.model_validate_json(open(sys.argv[1], 'rb').read())")
    r = subprocess.run([PYTHON_API, "-c", codigo, salida], cwd=RAIZ_REPO / "services/api",
                       capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
