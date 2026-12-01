import copy

import pytest

from entrenamiento.config import CLASES_CLINICAS, RAIZ_REPO, _validar, cargar_config, exigir_fuera_del_repo, lado_minimo, tarea


@pytest.fixture
def cfg():
    return cargar_config()


def test_config_por_defecto_carga_las_tres_tareas(cfg):
    # Unico test existente que cambia con estado_clinico: cuenta las tareas.
    assert sorted(cfg["tareas"]) == ["estado", "estado_clinico", "forma"]
    assert tarea(cfg, "forma")["clases"] == ["almendra", "cuadrada", "ovalada", "redonda", "stiletto"]
    assert "quebradiza_o_descamada" in tarea(cfg, "estado")["revision_profesional"]


@pytest.mark.parametrize("clase", ["hongos", "Onicomicosis", "posible_melanoma", "psoriasis_ungueal"])
def test_rechaza_clases_clinicas(cfg, clase):
    malo = copy.deepcopy(cfg)
    malo["tareas"]["estado"]["clases"].append(clase)
    with pytest.raises(ValueError, match="clinicas"):
        _validar(malo)


def test_rechaza_arquitectura_sin_preprocesado_interno(cfg):
    malo = copy.deepcopy(cfg)
    malo["entrenamiento"]["arquitecturas"] = ["MobileNetV2"]
    with pytest.raises(ValueError, match="no soportadas"):
        _validar(malo)


@pytest.mark.parametrize("val,test", [(0.5, 0.5), (0, 0.2), (0.2, -0.1)])
def test_rechaza_fracciones_invalidas(cfg, val, test):
    malo = copy.deepcopy(cfg)
    malo["particion"] = {"val": val, "test": test}
    with pytest.raises(ValueError, match="particion"):
        _validar(malo)


def test_rechaza_revision_profesional_de_clase_inexistente(cfg):
    malo = copy.deepcopy(cfg)
    malo["tareas"]["forma"]["revision_profesional"] = ["triangular"]
    with pytest.raises(ValueError, match="inexistentes"):
        _validar(malo)


def test_rechaza_clases_repetidas(cfg):
    malo = copy.deepcopy(cfg)
    malo["tareas"]["forma"]["clases"] = ["almendra", "almendra"]
    with pytest.raises(ValueError, match="sin repetir"):
        _validar(malo)


def test_tarea_desconocida(cfg):
    with pytest.raises(ValueError, match="desconocida"):
        tarea(cfg, "color")


# --- guarda clinica por tarea -------------------------------------------------

@pytest.mark.parametrize("tarea_estetica", ["forma", "estado"])
@pytest.mark.parametrize("clase", CLASES_CLINICAS)
def test_ids_clinicos_rechazados_en_tareas_esteticas(cfg, tarea_estetica, clase):
    # linea_beau, una_terry, mancha_blanca... no contienen ningun TERMINO_CLINICO.
    malo = copy.deepcopy(cfg)
    malo["tareas"][tarea_estetica]["clases"].append(clase)
    with pytest.raises(ValueError, match=f"tarea {tarea_estetica}: clases clinicas.*{clase}"):
        _validar(malo)


@pytest.mark.parametrize("tarea_estetica", ["forma", "estado"])
@pytest.mark.parametrize("clase", [
    # variantes de los ids clinicos
    "Mancha_Blanca", "mancha blanca", "linea_oscura ", "Línea-Oscura", "Una Terry",
    # carpetas de Nail.zip tal cual
    "white spot", "black line", "beau_s line", "terry_s nail", "mees_ line",
    "clubbing", "onycholysis", "normal", "other",
    # sinonimos de linea_oscura y terminos con acento
    "melanoniquia", "Melanonychia", "infección",
    # QA 2026-11-12: nombres compuestos
    "posible_linea_beau", "linea_beau_leve", "con_mancha_blanca", "linea_oscura2", "melanoniquia_estriada",
    "otra_2", "otras", "sin_senales_x",
    # separadores y caracteres que la normalizacion anterior no cubria
    "linea.oscura", "Línea—Oscura", "linea​_oscura", "li​nea_oscura", "lınea_oscura", "ot​ra",
    # variantes de las carpetas de Kaggle
    "beau_s lines", "Beau's lines", "beau line", "terry nail", "white spots", "black lines", "Mees' lines",
    # carpetas de archive (2).zip
    "Healthy_Nail", "Onychogryphosis", "blue_finger", "pitting",
    # otras condiciones con la raiz de "una"
    "leukonychia", "koilonychia", "leuconiquia",
])
def test_variantes_y_equivalentes_clinicos_rechazados(cfg, tarea_estetica, clase):
    malo = copy.deepcopy(cfg)
    malo["tareas"][tarea_estetica]["clases"].append(clase)
    with pytest.raises(ValueError, match=f"tarea {tarea_estetica}: clases clinicas"):
        _validar(malo)


@pytest.mark.parametrize("tarea_estetica", ["forma", "estado"])
def test_clases_esteticas_legitimas_siguen_aceptandose(cfg, tarea_estetica):
    # Lee las clases del config.toml real: si una se volviera falso positivo de
    # la guarda, el entrenamiento real no arrancaria. Cada clase por separado,
    # para que el fallo nombre a su culpable.
    for clase in tarea(cfg, tarea_estetica)["clases"]:
        ok = copy.deepcopy(cfg)
        ok["tareas"][tarea_estetica]["clases"] = [clase, "estetica_x"]
        ok["tareas"][tarea_estetica]["revision_profesional"] = []
        _validar(ok)


@pytest.mark.parametrize("clase", ["beauty", "forma_normalizada", "nosotras", "sanador"])
def test_las_palabras_cortas_no_se_buscan_como_subcadena(cfg, clase):
    # "beau", "normal", "otra" y "sana" solo cuentan como palabra entera.
    ok = copy.deepcopy(cfg)
    ok["tareas"]["estado"]["clases"].append(clase)
    _validar(ok)


def test_estado_clinico_tiene_las_9_clases_y_revision_en_las_7_senales(cfg):
    t = tarea(cfg, "estado_clinico")
    assert set(t["clases"]) == set(CLASES_CLINICAS) and len(t["clases"]) == 9
    assert set(t["revision_profesional"]) == set(CLASES_CLINICAS) - {"sin_senales", "otra"}


def test_estado_clinico_no_admite_una_clase_extra(cfg):
    malo = copy.deepcopy(cfg)
    malo["tareas"]["estado_clinico"]["clases"].append("melanoma")
    with pytest.raises(ValueError, match="exactamente"):
        _validar(malo)


def test_estado_clinico_no_admite_quitar_una_clase(cfg):
    malo = copy.deepcopy(cfg)
    malo["tareas"]["estado_clinico"]["clases"].remove("otra")
    with pytest.raises(ValueError, match="exactamente"):
        _validar(malo)


def test_otra_tarea_con_las_clases_clinicas_se_rechaza(cfg):
    malo = copy.deepcopy(cfg)
    malo["tareas"]["clinica2"] = copy.deepcopy(malo["tareas"]["estado_clinico"])
    with pytest.raises(ValueError, match="tarea clinica2: clases clinicas"):
        _validar(malo)


# --- lado minimo por tarea ----------------------------------------------------

def test_lado_minimo_por_tarea_y_global(cfg):
    assert lado_minimo(cfg, "estado_clinico") == 64
    assert lado_minimo(cfg, "forma") == lado_minimo(cfg, "estado") == 224


def test_lado_minimo_invalido(cfg):
    malo = copy.deepcopy(cfg)
    malo["tareas"]["forma"]["lado_minimo"] = 0
    with pytest.raises(ValueError, match="lado_minimo"):
        _validar(malo)


def test_exigir_fuera_del_repo(tmp_path):
    exigir_fuera_del_repo(tmp_path / "salida", "la salida")
    with pytest.raises(ValueError, match="fuera del repositorio"):
        exigir_fuera_del_repo(RAIZ_REPO / "services" / "vision" / "x", "la salida")


@pytest.mark.parametrize("clave", ["rotacion", "zoom", "traslacion", "brillo", "contraste"])
@pytest.mark.parametrize("valor", [None, 1.5, "0.1", 0, -0.1, True, False])
def test_aumento_invalido_se_rechaza_al_cargar(cfg, clave, valor):
    malo = copy.deepcopy(cfg)
    if valor is None:
        del malo["aumento"][clave]
    else:
        malo["aumento"][clave] = valor
    with pytest.raises(ValueError, match=f"aumento.{clave}"):
        _validar(malo)


def test_brillo_1_se_rechaza(cfg):
    # Keras lo acepta y puede dejar la foto completamente negra.
    malo = copy.deepcopy(cfg)
    malo["aumento"]["brillo"] = 1.0
    with pytest.raises(ValueError, match=r"aumento.brillo .*\(0, 0.5\]"):
        _validar(malo)


def test_aumento_en_el_limite_se_acepta(cfg):
    bueno = copy.deepcopy(cfg)
    bueno["aumento"].update(rotacion=0.5, zoom=0.5, traslacion=0.5, brillo=0.5, contraste=0.5)
    _validar(bueno)


def test_aumento_clave_desconocida_se_rechaza(cfg):
    malo = copy.deepcopy(cfg)
    malo["aumento"]["rotation"] = 0.05
    with pytest.raises(ValueError, match=r"'rotation'.*validas: .*'rotacion'.*'contraste'"):
        _validar(malo)


@pytest.mark.parametrize("valor", [3, [0.1, 0.2], "0.1"])
def test_aumento_que_no_es_tabla_se_rechaza(cfg, valor):
    malo = copy.deepcopy(cfg)
    malo["aumento"] = valor
    with pytest.raises(ValueError, match="aumento debe ser una tabla"):
        _validar(malo)


# --- cabeza: dropout, capas_ocultas, unidades, activacion ---------------------

@pytest.mark.parametrize("clave,valor", [
    ("dropout", None), ("dropout", 1.0), ("dropout", -0.1), ("dropout", "0.2"), ("dropout", True),
    ("capas_ocultas", None), ("capas_ocultas", 3), ("capas_ocultas", -1), ("capas_ocultas", 1.0),
    ("capas_ocultas", True), ("capas_ocultas", "1"),
    ("unidades", None), ("unidades", 4), ("unidades", 2048), ("unidades", 128.0), ("unidades", True),
    ("activacion", None), ("activacion", "sigmoid"), ("activacion", "ReLU"), ("activacion", 1),
])
def test_cabeza_invalida_se_rechaza_al_cargar(cfg, clave, valor):
    malo = copy.deepcopy(cfg)
    if clave in ("unidades", "activacion"):
        # Con 0 capas no son obligatorias (ver el test siguiente): aqui se usan.
        malo["entrenamiento"]["capas_ocultas"] = 1
    if valor is None:
        del malo["entrenamiento"][clave]
    else:
        malo["entrenamiento"][clave] = valor
    with pytest.raises(ValueError, match=f"entrenamiento.{clave}"):
        _validar(malo)


@pytest.mark.parametrize("cambios", [
    {"dropout": 0, "capas_ocultas": 0, "unidades": 8, "activacion": "relu"},
    {"dropout": 0.5, "capas_ocultas": 2, "unidades": 1024, "activacion": "tanh"},
])
def test_cabeza_en_el_limite_se_acepta(cfg, cambios):
    bueno = copy.deepcopy(cfg)
    bueno["entrenamiento"].update(cambios)
    _validar(bueno)


def test_config_por_defecto_es_la_cabeza_original(cfg):
    # capas_ocultas = 0 es Dropout + Dense, la cabeza de siempre.
    assert cfg["entrenamiento"]["capas_ocultas"] == 0


def test_sin_capa_oculta_unidades_y_activacion_no_son_obligatorias(cfg):
    bueno = copy.deepcopy(cfg)
    bueno["entrenamiento"]["capas_ocultas"] = 0
    del bueno["entrenamiento"]["unidades"], bueno["entrenamiento"]["activacion"]
    _validar(bueno)


def test_sin_capa_oculta_unidades_presentes_se_validan_igual(cfg):
    malo = copy.deepcopy(cfg)
    malo["entrenamiento"].update(capas_ocultas=0, unidades=0)
    with pytest.raises(ValueError, match="entrenamiento.unidades"):
        _validar(malo)


def test_entrenamiento_clave_desconocida_se_rechaza(cfg):
    malo = copy.deepcopy(cfg)
    malo["entrenamiento"]["activation"] = "relu"
    with pytest.raises(ValueError, match=r"entrenamiento: claves desconocidas \['activation'\]"):
        _validar(malo)


# --- [busqueda_clinica]: dimensiones de la parrilla de cabezales --------------

def test_parrilla_activacion_desconocida_nombra_clave_y_valor(cfg):
    malo = copy.deepcopy(cfg)
    malo["busqueda_clinica"]["activacion"].append("sigmoid")
    with pytest.raises(ValueError, match=r"busqueda_clinica.activacion .*sigmoid"):
        _validar(malo)


@pytest.mark.parametrize("clave,valor", [
    ("capas_ocultas", [0, -1]), ("capas_ocultas", [True]), ("unidades", [0]), ("unidades", [64.0]),
    ("dropout", [0.2, 1.0]), ("dropout", [float("nan")]), ("early_stopping", [1]), ("early_stopping", []),
    ("activacion", "relu"), ("margen_cabezal", 1.0), ("margen_cabezal", -0.01),
])
def test_parrilla_fuera_de_rango_nombra_la_clave(cfg, clave, valor):
    malo = copy.deepcopy(cfg)
    malo["busqueda_clinica"][clave] = valor
    with pytest.raises(ValueError, match=f"busqueda_clinica.{clave}"):
        _validar(malo)


@pytest.mark.parametrize("semillas", [
    [20261201, 20261201, 20261203], [20261027, 20261202, 20261203], [20261201, 20261202], [1, 2, "3"],
])
def test_parrilla_semillas_de_confirmacion_invalidas(cfg, semillas):
    malo = copy.deepcopy(cfg)
    malo["busqueda_clinica"]["semillas_confirmacion"] = semillas
    with pytest.raises(ValueError, match="busqueda_clinica.semillas_confirmacion"):
        _validar(malo)


def test_parrilla_clave_desconocida_se_rechaza(cfg):
    malo = copy.deepcopy(cfg)
    malo["busqueda_clinica"]["activation"] = ["relu"]
    with pytest.raises(ValueError, match=r"busqueda_clinica: claves desconocidas \['activation'\]"):
        _validar(malo)


def test_parrilla_del_repositorio(cfg):
    b = cfg["busqueda_clinica"]
    assert (b["capas_ocultas"], b["unidades"], b["dropout"], b["early_stopping"]) == \
           ([0, 1, 2], [64, 128, 256, 512], [0.2, 0.3, 0.4, 0.5], [True, False])
    assert b["activacion"] == ["relu", "gelu", "swish", "elu", "tanh"]
    # Los defaults de [entrenamiento] (comparar: forma y estado) no cambian.
    e = cfg["entrenamiento"]
    assert (e["capas_ocultas"], e["dropout"], e["fase1_epocas"], e["paciencia"]) == (0, 0.2, 20, 5)
