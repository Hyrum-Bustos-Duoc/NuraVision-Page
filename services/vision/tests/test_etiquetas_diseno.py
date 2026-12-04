"""Registro de etiquetas (spec etiquetado-disenos, «Registro de etiquetas»).

Registros sinteticos: ningun test abre el zip ni las capturas. El unico
archivo real que se lee es el de etiquetas versionado, que no tiene imagenes.
"""

import json
from pathlib import Path

import pytest

from entrenamiento.etiquetas_diseno import FORMAS, bien_hecha, cargar, validar

VERSIONADO = Path(__file__).resolve().parent.parent / "datasets" / "instagram_disenos" / "etiquetas.json"
CALIDAD_OK = {"esmalte_parejo": True, "cuticula_limpia": True, "bordes_limpios": True, "forma_simetrica": True}


def registro(n: int = 0, **cambios) -> dict:
    r = {
        "sha256": f"{n:064x}",
        "lote": "muestra",
        "apta": True,
        "motivo_no_apta": None,
        "forma": "ovalada",
        "diseno": "con_diseno",
        "categorias": ["francesa"],
        "calidad": dict(CALIDAD_OK),
        "publicable": False,
        "etiquetado_por": "claude",
        "criterios": "2026-12-01",
    }
    r.update(cambios)
    return r


def no_apta(n: int = 0, **cambios) -> dict:
    base = dict(apta=False, motivo_no_apta="sin_unas_visibles", forma=None, diseno=None, categorias=[], calidad=None)
    return registro(n, **{**base, **cambios})


def test_registro_valido_y_formas_del_producto():
    validar([registro(0), registro(1, forma="otra_forma"), registro(2, forma="no_determinable")])
    assert FORMAS == ("almendra", "cuadrada", "ovalada", "redonda", "stiletto")


# --- Imagen no apta ------------------------------------------------------------

def test_no_apta_con_todo_nulo_se_acepta():
    validar([no_apta()])


@pytest.mark.parametrize("cambio", [
    {"forma": "ovalada"},
    {"diseno": "con_diseno"},
    {"calidad": CALIDAD_OK},
    {"categorias": ["francesa"]},
    {"motivo_no_apta": None},
    {"motivo_no_apta": "borrosa"},
])
def test_no_apta_con_algun_campo_de_apta_se_rechaza(cambio):
    with pytest.raises(ValueError, match="no apta"):
        validar([no_apta(**cambio)])


def test_apta_con_motivo_se_rechaza():
    with pytest.raises(ValueError, match="motivo_no_apta debe ser null"):
        validar([registro(motivo_no_apta="collage")])


# --- Con diseno sin categoria --------------------------------------------------

@pytest.mark.parametrize("categorias", [
    [],
    ["francesa", "glitter", "cromado", "degradado"],
    ["francesa", "francesa"],
    ["bailarina"],
])
def test_con_diseno_con_categorias_invalidas_se_rechaza(categorias):
    with pytest.raises(ValueError, match="con_diseno: categorias"):
        validar([registro(categorias=categorias)])


def test_sin_diseno_con_categorias_se_rechaza():
    with pytest.raises(ValueError, match="sin_diseno: categorias"):
        validar([registro(diseno="sin_diseno", calidad={**CALIDAD_OK, "esmalte_parejo": None})])


# --- Sin diseno con esmalte evaluado -------------------------------------------

@pytest.mark.parametrize("esmalte", [True, False])
def test_sin_diseno_con_esmalte_evaluado_se_rechaza(esmalte):
    r = registro(diseno="sin_diseno", categorias=[], calidad={**CALIDAD_OK, "esmalte_parejo": esmalte})
    with pytest.raises(ValueError, match="esmalte_parejo debe ser null"):
        validar([r])


def test_sin_diseno_con_esmalte_nulo_se_acepta():
    validar([registro(diseno="sin_diseno", categorias=[], calidad={**CALIDAD_OK, "esmalte_parejo": None})])


@pytest.mark.parametrize("calidad", [
    {k: v for k, v in CALIDAD_OK.items() if k != "bordes_limpios"},
    {**CALIDAD_OK, "bien_hecha": True},
    {**CALIDAD_OK, "bordes_limpios": 1},
    None,
])
def test_calidad_mal_formada_se_rechaza(calidad):
    with pytest.raises(ValueError, match="calidad"):
        validar([registro(calidad=calidad)])


# --- Campo extra ---------------------------------------------------------------

@pytest.mark.parametrize("campo", ["archivo", "usuario", "nota", "bien_hecha"])
def test_campo_extra_se_rechaza_sin_mostrar_su_valor(campo):
    with pytest.raises(ValueError, match="campos sobrantes") as e:
        validar([registro(**{campo: "@alguien_ig"})])
    assert "@alguien_ig" not in str(e.value)


def test_campo_faltante_se_rechaza():
    r = registro()
    del r["publicable"]
    with pytest.raises(ValueError, match="faltantes"):
        validar([r])


# --- Bien hecha calculada ------------------------------------------------------

@pytest.mark.parametrize("criterios,esperado", [
    ((True, True, True, True), True),
    ((True, False, None, True), False),
    ((True, None, True, True), None),
])
def test_bien_hecha_se_calcula(criterios, esperado):
    calidad = dict(zip(CALIDAD_OK, criterios))
    assert bien_hecha(calidad) is esperado


# --- Publicable incoherente ----------------------------------------------------

@pytest.mark.parametrize("r", [
    no_apta(publicable=True, etiquetado_por="usuario"),
    registro(publicable=True, etiquetado_por="usuario", diseno="sin_diseno", categorias=[],
             calidad={**CALIDAD_OK, "esmalte_parejo": None}),
    registro(publicable=True, etiquetado_por="claude"),
])
def test_publicable_incoherente_se_rechaza(r):
    with pytest.raises(ValueError, match="publicable exige"):
        validar([r])


def test_publicable_puesto_por_el_usuario_se_acepta():
    validar([registro(publicable=True, etiquetado_por="usuario")])


# --- Archivo -------------------------------------------------------------------

def test_sha256_repetido_rechaza_el_archivo():
    with pytest.raises(ValueError, match="1 sha256 repetido"):
        validar([registro(7), registro(7, forma="redonda")])


@pytest.mark.parametrize("cambio", [
    {"sha256": "A" * 64},
    {"sha256": "abc"},
    {"lote": "otro"},
    {"apta": 1},
    {"publicable": 0},
    {"etiquetado_por": "modelo"},
    {"criterios": "2026-13-01"},
    {"criterios": "17/11/2026"},
    {"criterios": "2026-11-17"},  # Criterios antiguos: fecha valida, version que ya no rige
])
def test_valores_fuera_de_dominio_se_rechazan(cambio):
    with pytest.raises(ValueError, match="registro 0"):
        validar([registro(**cambio)])


def test_archivo_que_no_es_lista_se_rechaza():
    with pytest.raises(ValueError, match="lista JSON"):
        validar({"registros": []})


def test_archivo_vacio_se_rechaza():
    with pytest.raises(ValueError, match="no tiene registros"):
        validar([])


def test_clave_repetida_rechaza_el_archivo_sin_mostrar_valores(tmp_path):
    # Con json.loads normal ganaria el segundo "forma" y el primero se perderia en silencio.
    texto = json.dumps([registro()]).replace('"forma": "ovalada"', '"forma": "ovalada", "forma": "@alguien_ig"')
    ruta = tmp_path / "etiquetas.json"
    ruta.write_text(texto)
    with pytest.raises(ValueError, match="repite una clave") as e:
        cargar(ruta)
    assert "@alguien_ig" not in str(e.value)


def test_archivo_versionado_pasa_el_validador():
    registros = cargar(VERSIONADO)
    assert len(registros) == 100
    assert all(r["lote"] == "muestra" and r["publicable"] is False for r in registros)
