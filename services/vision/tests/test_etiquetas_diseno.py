"""Registro de etiquetas (spec etiquetado-disenos, «Registro de etiquetas»).

Registros sinteticos: ningun test abre el zip ni las capturas. El unico
archivo real que se lee es el de etiquetas versionado, que no tiene imagenes.
"""

import json
from collections import Counter
from pathlib import Path

import pytest

from entrenamiento.etiquetas_diseno import (
    FORMAS, FORMAS_ETIQUETA, bien_hecha, cargar, clases_raras, conteo_aptas, convertir, escribir, incorporar, main,
    validar,
)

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


def test_registro_valido_con_formas_de_etiqueta():
    validar([registro(0), registro(1, forma="otra_forma"), registro(2, forma="no_determinable")])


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


# --- Publicable solo exige apta ------------------------------------------------

def test_publicable_en_no_apta_se_rechaza():
    with pytest.raises(ValueError, match="publicable exige apta"):
        validar([no_apta(publicable=True)])


@pytest.mark.parametrize("r", [
    registro(publicable=True),
    # Una apta sin_diseno puede ser publicable: no sale en ninguna lista `fotos`
    # porque no tiene categorias, pero el registro es valido.
    registro(publicable=True, diseno="sin_diseno", categorias=[], calidad={**CALIDAD_OK, "esmalte_parejo": None}),
])
def test_publicable_solo_exige_apta(r):
    validar([r])


# --- Etiquetado por y lote -----------------------------------------------------

def test_etiquetado_por_usuario_se_rechaza():
    with pytest.raises(ValueError, match="etiquetado_por"):
        validar([registro(etiquetado_por="usuario")])


@pytest.mark.parametrize("lote", ["muestra", "a", "b"])
def test_lotes_validos_se_aceptan(lote):
    validar([registro(lote=lote)])


@pytest.mark.parametrize("lote", ["resto", "A", "c", None])
def test_lote_fuera_de_dominio_se_rechaza(lote):
    with pytest.raises(ValueError, match="lote fuera"):
        validar([registro(lote=lote)])


# --- Formas --------------------------------------------------------------------

def test_formas_siguen_siendo_cinco():
    assert FORMAS == ("almendra", "cuadrada", "ovalada", "redonda", "stiletto")
    assert len(set(FORMAS_ETIQUETA)) == 7
    assert set(FORMAS_ETIQUETA) == set(FORMAS) | {"otra_forma", "no_determinable"}


def test_el_validador_no_excluye_clases_raras():
    validar([registro(i, forma="stiletto") for i in range(3)])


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
    lotes = Counter(r["lote"] for r in registros)
    # Al 2026-12-04 solo esta la muestra: los lotes A y B no estan en el repo (U.9).
    assert lotes["muestra"] == 100 and set(lotes) <= {"muestra", "a", "b"}
    assert all(r["etiquetado_por"] == "claude" for r in registros)
    # Toda apta es publicable salvo las retiradas a mano; al menos esta.
    assert {r["sha256"][:8] for r in registros if r["apta"] and not r["publicable"]} >= {"32a668eb"}


# --- Conversion al formato del 2026-12-03 --------------------------------------

def antiguo(n: int, **cambios) -> dict:
    """Registro como los del PR #59: publicable false en todas."""
    return registro(n, **{"lote": "resto", "publicable": False, **cambios})


def test_conversion_fija_lote_publicable_y_etiquetado_por():
    entrada = [antiguo(1), antiguo(2, etiquetado_por="usuario"), no_apta(3, lote="resto"), antiguo(4)]
    salida = convertir(entrada, "a", retiradas={f"{4:064x}"})
    assert [r["lote"] for r in salida] == ["a"] * 4
    assert [r["etiquetado_por"] for r in salida] == ["claude"] * 4
    assert [r["publicable"] for r in salida] == [True, True, False, False]
    assert entrada[0]["lote"] == "resto"  # no modifica la entrada
    validar(salida)


def test_conversion_es_idempotente():
    entrada = [antiguo(1), antiguo(2, etiquetado_por="usuario"), no_apta(3), antiguo(4)]
    una = convertir(entrada, "muestra", retiradas={f"{4:064x}"})
    assert convertir(una, "muestra", retiradas={f"{4:064x}"}) == una


def test_conversion_no_cambia_un_registro_de_otro_lote():
    # Convertir el archivo equivocado reetiquetaria A como B sin aviso.
    with pytest.raises(ValueError, match="1 registro"):
        convertir([antiguo(1), registro(2, lote="a")], "b")


# --- Incorporar un lote --------------------------------------------------------

def test_incorporar_agrega_solo_lo_nuevo_y_es_idempotente():
    versionado = convertir([antiguo(1), antiguo(2)], "muestra")
    versionado[0]["publicable"] = False  # retirada a mano despues de convertir
    lote_a = [antiguo(9), antiguo(1), antiguo(5)]
    resultado, resumen = incorporar(versionado, lote_a, "a")
    assert [r["sha256"][-1] for r in resultado] == ["1", "2", "5", "9"]
    assert resultado[0] == versionado[0]  # lo ya versionado no se toca: la retirada sigue
    assert resumen == {"incorporados": 2, "ya_estaban": 1, "fuera": {}}
    otra_vez, resumen2 = incorporar(resultado, lote_a, "a")
    assert otra_vez == resultado
    assert resumen2 == {"incorporados": 0, "ya_estaban": 3, "fuera": {}}


def test_incorporar_deja_fuera_los_invalidos_y_los_cuenta_por_motivo():
    lote_b = [antiguo(1), antiguo(2, categorias=[]), antiguo(3, nota="@alguien_ig"), antiguo(4), antiguo(4)]
    resultado, resumen = incorporar(convertir([antiguo(7)], "muestra"), lote_b, "b")
    assert sorted(r["sha256"][-1] for r in resultado) == ["1", "4", "7"]
    assert resumen["incorporados"] == 2
    assert sum(resumen["fuera"].values()) == 3
    assert "@alguien_ig" not in json.dumps(resumen)
    validar(resultado)


# --- Clases raras ---------------------------------------------------------------

def aptas(forma: str, n: int, desde: int) -> list[dict]:
    return [registro(desde + i, forma=forma) for i in range(n)]


CLASES_ENTRENAMIENTO = ["almendra", "cuadrada", "ovalada", "redonda", "stiletto", "otra_forma"]


def test_stiletto_con_7_queda_excluida_y_no_determinable_no_cuenta():
    regs = aptas("almendra", 40, 0) + aptas("stiletto", 7, 100) + aptas("no_determinable", 50, 200) + [no_apta(999)]
    conteos = conteo_aptas(regs, CLASES_ENTRENAMIENTO)
    assert conteos == {"almendra": 40, "cuadrada": 0, "ovalada": 0, "redonda": 0, "stiletto": 7, "otra_forma": 0}
    assert clases_raras(conteos, 30) == {"cuadrada": 0, "ovalada": 0, "redonda": 0, "stiletto": 7, "otra_forma": 0}


def test_readmision_por_datos_en_el_umbral_exacto():
    conteos = conteo_aptas(aptas("stiletto", 30, 0) + aptas("almendra", 29, 100), ["almendra", "stiletto"])
    assert clases_raras(conteos, 30) == {"almendra": 29}


def test_umbral_distinto_sin_cambiar_codigo():
    conteos = {"almendra": 568, "ovalada": 257, "redonda": 248, "cuadrada": 141, "otra_forma": 52, "stiletto": 7}
    assert set(clases_raras(conteos, 200)) == {"cuadrada", "otra_forma", "stiletto"}
    assert set(clases_raras(conteos, 30)) == {"stiletto"}


def test_cli_incorpora_un_lote_una_vez_y_escribe_un_registro_por_linea(tmp_path, monkeypatch):
    versionado, lote = tmp_path / "etiquetas.json", tmp_path / "lote_a.json"
    escribir(versionado, convertir([antiguo(1)], "muestra"))
    lote.write_text(json.dumps([antiguo(2), antiguo(3)]))
    argv = ["x", str(versionado), "--incorporar", str(lote), "--lote", "a", "--retirar", f"{3:064x}"]
    monkeypatch.setattr("sys.argv", argv)
    main()
    primera = versionado.read_text()
    monkeypatch.setattr("sys.argv", argv)
    main()
    assert versionado.read_text() == primera
    assert len(primera.splitlines()) == 2 + 3
    assert [r["publicable"] for r in cargar(versionado)] == [True, True, False]


def test_cli_rechaza_un_sha256_de_retirar_que_no_esta_en_el_lote(tmp_path, monkeypatch):
    versionado, lote = tmp_path / "etiquetas.json", tmp_path / "lote_a.json"
    escribir(versionado, convertir([antiguo(1)], "muestra"))
    lote.write_text(json.dumps([antiguo(2)]))
    monkeypatch.setattr("sys.argv", ["x", str(versionado), "--incorporar", str(lote), "--lote", "a",
                                     "--retirar", f"{9:064x}"])
    with pytest.raises(SystemExit):
        main()
    assert len(cargar(versionado)) == 1
