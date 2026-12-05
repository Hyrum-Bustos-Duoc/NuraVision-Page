"""Pruebas de la CNN de forma en el analisis (tarea 3.1 de recomendaciones-diseno-unas).

El modelo de forma no esta entrenado todavia: la decision se prueba con un
clasificador falso que devuelve probabilidades fijas, y el camino completo con
el detector de manos falso de test_clinico. Nada de esto mide si el modelo
acierta; mide que el servicio decide, se abstiene y degrada como dice design.md.
"""

import json
import logging
import time
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import RUTA_MODELO, app
from app.vision import forma_cnn
from app.vision.esquemas import FormaUnas, Modelo, ResultadoAnalisis
from app.vision.forma_cnn import ClasificadorForma
from app.vision.unas import AnalizadorUnas
from tests.test_clinico import DetectorFalso, _foto, falso
from tests.test_clinico import probs as probs_clinico
from tests.test_primer_plano import UNA_FALSA, con_puerta, foto_lisa
from tests.test_unas import png

# otra_forma en medio a proposito: ningun calculo debe depender de que este al final.
ETIQUETAS = ("almendra", "cuadrada", "otra_forma", "ovalada", "redonda")
FOTO = np.zeros((224, 224, 3), np.uint8)
MODELO = Modelo(nombre="forma_mnv3s", version="2026-12-06")
modelo_presente = RUTA_MODELO.is_file()
requiere_detector = pytest.mark.skipif(not modelo_presente, reason="falta models/hand_landmarker.task")


def probs(principal: str, p: float, dtype=np.float64) -> np.ndarray:
    """`principal` con p y el resto a partes iguales: suma 1."""
    resto = (1.0 - p) / (len(ETIQUETAS) - 1)
    return np.array([p if e == principal else resto for e in ETIQUETAS], dtype=dtype)


def falsa(salida, minimo: float = 0.6, no_fiables=frozenset()) -> ClasificadorForma:
    """`salida`: vector fijo, o funcion (tensor -> vector) para simular fallos."""
    return ClasificadorForma(
        predecir=salida if callable(salida) else (lambda _x: salida),
        etiquetas=ETIQUETAS,
        confianza_minima=minimo,
        modelo=MODELO,
        clases_no_fiables=frozenset(no_fiables),
    )


def nc(motivo: str) -> FormaUnas:
    return FormaUnas(estado="no_concluyente", motivo=motivo, forma=None, confianza=None)


# --- decision y precedencia --------------------------------------------------


def test_forma_reconocida():
    assert forma_cnn.clasificar(falsa(probs("ovalada", 0.91)), FOTO) == FormaUnas(
        estado="ok", motivo=None, forma="ovalada", confianza=0.91
    )


def test_en_el_limite_se_acepta():
    r = forma_cnn.clasificar(falsa(probs("cuadrada", 0.60)), FOTO)
    assert (r.estado, r.forma) == ("ok", "cuadrada")


def test_limite_con_float32_compara_el_valor_redondeado():
    salida = probs("cuadrada", 0.7, dtype=np.float32)
    assert float(salida[1]) < 0.7  # sin esto el test no probaria nada
    assert forma_cnn.clasificar(falsa(salida, minimo=0.7), FOTO) == FormaUnas(
        estado="ok", motivo=None, forma="cuadrada", confianza=0.7
    )


def test_confianza_baja_da_la_forma_mas_cercana_con_aviso():
    assert forma_cnn.clasificar(falsa(probs("ovalada", 0.59)), FOTO) == FormaUnas(
        estado="ok", motivo=None, forma="ovalada", confianza=0.59, baja_confianza=True
    )


def test_forma_segura_no_lleva_aviso():
    assert forma_cnn.clasificar(falsa(probs("ovalada", 0.91)), FOTO).baja_confianza is False


@pytest.mark.parametrize("p", [0.90, 0.40])
def test_otra_forma_da_la_mejor_de_las_cinco_con_aviso(p):
    r = forma_cnn.clasificar(falsa(probs("otra_forma", p)), FOTO)
    assert (r.estado, r.baja_confianza) == ("ok", True)
    assert r.forma in forma_cnn.FORMAS and r.forma != "otra_forma"


@pytest.mark.parametrize("p", [0.50, 0.90])
def test_clase_no_fiable_se_da_con_aviso(p):
    r = forma_cnn.clasificar(falsa(probs("redonda", p), no_fiables={"redonda"}), FOTO)
    assert (r.estado, r.forma, r.baja_confianza) == ("ok", "redonda", True)


def _explota(_x):
    raise RuntimeError("fallo del interprete 0.873")


def _valor_erroneo(_x):
    raise ValueError("salida rara")


@pytest.mark.parametrize(
    "salida",
    [
        np.array([0.05, np.nan, 0.90, 0.03, 0.02]),  # NaN con el maximo en otra_forma: gana el fallo
        np.array([0.5, 0.2, 0.1, 0.1, 0.05]),  # suma 0,95
        np.array([0.6, 0.6, -0.2, 0.0, 0.0]),  # suma 1 pero con negativos
        np.array([0.5, 0.5]),  # menos salidas que etiquetas
        _explota,
        _valor_erroneo,
    ],
    ids=["nan", "suma", "negativos", "forma", "runtime", "value"],
)
def test_salida_ilegible_o_excepcion_es_clasificacion_fallida(salida, caplog):
    with caplog.at_level(logging.DEBUG):
        assert forma_cnn.clasificar(falsa(salida), FOTO) == nc("clasificacion_fallida")
    # Solo el tipo de la excepcion: su mensaje podria arrastrar valores de la salida.
    assert "0.873" not in caplog.text and "salida rara" not in caplog.text


def test_suma_dentro_de_la_tolerancia_se_acepta():
    salida = probs("ovalada", 0.9) * 1.009
    assert forma_cnn.clasificar(falsa(salida), FOTO).estado == "ok"


def test_clasificador_lento_corta_a_los_2_s():
    def lento(_x):
        time.sleep(5)
        return probs("ovalada", 0.9)

    inicio = time.monotonic()
    r = forma_cnn.clasificar(falsa(lento), FOTO)
    assert r == nc("clasificacion_fallida")
    assert time.monotonic() - inicio < 3


def test_sin_modelo_es_modelo_no_entrenado():
    assert forma_cnn.clasificar(None, FOTO) == nc("modelo_no_entrenado")


def test_misma_foto_misma_respuesta():
    c = falsa(probs("almendra", 0.8123))
    assert forma_cnn.clasificar(c, FOTO) == forma_cnn.clasificar(c, FOTO)


# --- contrato ----------------------------------------------------------------


@pytest.mark.parametrize(
    "campos",
    [
        {"estado": "ok", "motivo": None, "forma": None, "confianza": 0.9},
        {"estado": "no_concluyente", "motivo": "confianza_baja", "forma": "ovalada", "confianza": None},
        {"estado": "ok", "motivo": "confianza_baja", "forma": "ovalada", "confianza": 0.9},
        {"estado": "ok", "motivo": None, "forma": "ovalada", "confianza": None},
        {"estado": "ok", "motivo": None, "forma": "otra_forma", "confianza": 0.9},
        {"estado": "ok", "motivo": None, "forma": "ovalada", "confianza": 1.4},
    ],
)
def test_forma_unas_invalida_no_se_construye(campos):
    with pytest.raises(ValidationError):
        FormaUnas(**campos)


BASE_NC = {"estado": "no_concluyente", "motivo": "sin_mano", "modo": None, "manos": 0, "unas": [],
           "modelo": MODELO, "modelo_clinico": None}


def test_no_concluyente_con_forma_unas_no_se_construye():
    with pytest.raises(ValidationError):
        ResultadoAnalisis(**BASE_NC, forma_unas=nc("modelo_no_entrenado"))


@requiere_detector
@pytest.mark.parametrize(
    "forma_unas,modelo_forma",
    [(nc("modelo_no_entrenado"), MODELO), (nc("confianza_baja"), None)],
)
def test_modelo_forma_es_none_si_y_solo_si_no_hay_modelo(forma_unas, modelo_forma):
    ok = _analizador(None).analizar(_foto())
    with pytest.raises(ValidationError):
        ResultadoAnalisis(**{**ok.model_dump(), "forma_unas": forma_unas, "modelo_forma": modelo_forma})


def test_campos_aditivos_por_defecto_none():
    r = ResultadoAnalisis(**BASE_NC)
    assert (r.forma_unas, r.modelo_forma) == (None, None)


# --- carga -------------------------------------------------------------------


def _carpeta(tmp_path, etiquetas=ETIQUETAS, **metadatos):
    carpeta = tmp_path / "forma"
    carpeta.mkdir(exist_ok=True)
    (carpeta / "etiquetas.json").write_text(json.dumps({str(i): e for i, e in enumerate(etiquetas)}))
    datos = {"tarea": "forma", "confianza_minima_forma": 0.6, "model": {"name": "forma_mnv3s", "version": "2026-12-06"}}
    datos.update(metadatos)
    (carpeta / "metadatos.json").write_text(json.dumps({k: v for k, v in datos.items() if v is not ...}))
    return carpeta


@pytest.fixture
def sin_tflite(monkeypatch):
    monkeypatch.setattr(forma_cnn, "_interprete", lambda _ruta, _n: (lambda _x: probs("ovalada", 0.9)))


def test_sin_carpeta_no_hay_clasificador(tmp_path):
    assert forma_cnn.cargar_opcional(tmp_path / "no_existe") is None


def test_modelo_sin_otra_forma_ni_clases_no_fiables_carga(tmp_path, sin_tflite):
    c = forma_cnn.cargar_opcional(_carpeta(tmp_path, etiquetas=("almendra", "cuadrada", "ovalada", "redonda")))
    assert c is not None
    assert (c.confianza_minima, c.clases_no_fiables, c.modelo) == (0.6, frozenset(), MODELO)


def test_clases_no_fiables_y_minimo_salen_de_metadatos(tmp_path, sin_tflite):
    c = forma_cnn.cargar_opcional(_carpeta(tmp_path, confianza_minima_forma=0.7, clases_no_fiables={"redonda": "pocas"}))
    assert (c.confianza_minima, c.clases_no_fiables) == (0.7, frozenset({"redonda"}))


def test_carga_los_clases_no_fiables_que_escribe_final_forma(tmp_path, sin_tflite):
    # Regresion: literal de services/vision/entrenamiento/final_forma.py. "otra_forma" no
    # es una forma y antes hacia que el modelo no cargara nunca; se ignora.
    no_fiables = {"otra_forma": "excluida_del_entrenamiento", "stiletto": "pocas_fotos"}
    c = forma_cnn.cargar_opcional(_carpeta(tmp_path, clases_no_fiables=no_fiables))
    assert c is not None
    assert c.clases_no_fiables == frozenset({"stiletto"})


def test_claves_desconocidas_en_clases_no_fiables_se_ignoran(tmp_path, sin_tflite):
    c = forma_cnn.cargar_opcional(_carpeta(tmp_path, clases_no_fiables={"bailarina": "x", "redonda": "y"}))
    assert c is not None and c.clases_no_fiables == frozenset({"redonda"})


@pytest.mark.parametrize(
    "etiquetas,metadatos",
    [
        (("almendra", "almendra", "ovalada"), {}),
        (("almendra", "bailarina"), {}),
        (("almendra",), {}),
        (("otra_forma", "no_determinable"), {}),
        (("otra_forma", "otra_forma"), {}),
        (ETIQUETAS, {"confianza_minima_forma": ...}),
        (ETIQUETAS, {"confianza_minima_forma": None}),
        (ETIQUETAS, {"confianza_minima_forma": True}),
        (ETIQUETAS, {"confianza_minima_forma": 1.5}),
        (ETIQUETAS, {"tarea": "estado_clinico"}),
        (ETIQUETAS, {"model": ...}),
        (ETIQUETAS, {"clases_no_fiables": ["redonda"]}),
        (ETIQUETAS, {"clases_no_fiables": "stiletto"}),
    ],
)
def test_un_modelo_que_no_cumple_no_se_carga(tmp_path, sin_tflite, caplog, etiquetas, metadatos):
    with caplog.at_level(logging.WARNING):
        assert forma_cnn.cargar_opcional(_carpeta(tmp_path, etiquetas, **metadatos)) is None
    assert len(caplog.records) == 1  # el motivo, una vez


def test_un_tflite_truncado_no_se_carga(tmp_path, caplog):
    carpeta = _carpeta(tmp_path)
    (carpeta / "modelo.tflite").write_bytes(b"TFL3" + b"\x00" * 10)
    with caplog.at_level(logging.WARNING):
        assert forma_cnn.cargar_opcional(carpeta) is None
    assert "no es un modelo TFLite valido" in caplog.text


# --- analizar() --------------------------------------------------------------


class SinManos:
    def detect(self, _imagen):
        return SimpleNamespace(hand_landmarks=[])


def _analizador(forma, clinico=None, detector=None) -> AnalizadorUnas:
    a = AnalizadorUnas(RUTA_MODELO, None, clinico, forma)
    a._detector = detector or DetectorFalso()
    return a


def _lento(_x):
    time.sleep(5)
    return probs("ovalada", 0.9)


ESCENARIOS = {
    "ok": lambda: falsa(probs("ovalada", 0.91)),
    "ausente": lambda: None,
    "excepcion": lambda: falsa(_explota),
    "nan": lambda: falsa(np.array([0.05, np.nan, 0.90, 0.03, 0.02])),
    "lento": lambda: falsa(_lento),
}
MOTIVO = {"ok": None, "ausente": "modelo_no_entrenado", "excepcion": "clasificacion_fallida",
          "nan": "clasificacion_fallida", "lento": "clasificacion_fallida"}


@pytest.fixture
def rapido(monkeypatch):
    """El tope real (2 s) lo prueba test_clasificador_lento_corta_a_los_2_s; aqui se acorta."""
    monkeypatch.setattr(forma_cnn, "TIEMPO_MAXIMO_S", 0.05)


@requiere_detector
@pytest.mark.parametrize("escenario", ESCENARIOS)
def test_todo_ok_trae_forma_unas_y_modelo_forma_coherente(escenario, rapido):
    r = _analizador(ESCENARIOS[escenario]()).analizar(_foto())
    assert r.estado == "ok"
    assert r.forma_unas is not None and r.forma_unas.motivo == MOTIVO[escenario]
    assert (r.modelo_forma is None) == (escenario == "ausente")


@requiere_detector
def test_primer_plano_tambien_trae_forma_unas():
    r = _analizador(falsa(probs("almendra", 0.8)), con_puerta(UNA_FALSA), SinManos()).analizar(foto_lisa())
    assert r.modo == "primer_plano"
    assert (r.forma_unas.forma, r.modelo_forma) == ("almendra", MODELO)


@requiere_detector
def test_no_concluyente_no_ejecuta_la_forma_y_informa_el_modelo():
    llamadas = []
    c = falsa(lambda x: llamadas.append(1) or probs("ovalada", 0.9))
    r = _analizador(c, detector=SinManos()).analizar(foto_lisa())
    assert (r.estado, r.motivo, r.forma_unas, r.modelo_forma) == ("no_concluyente", "sin_mano", None, MODELO)
    assert llamadas == []


@requiere_detector
@pytest.mark.parametrize("escenario", ["excepcion", "nan", "lento"])
def test_un_fallo_de_la_forma_no_cambia_el_resto_del_analisis(escenario, rapido):
    clinico = falso(probs_clinico("linea_beau", 0.9))
    con = _analizador(ESCENARIOS[escenario](), clinico).analizar(_foto())
    sin = _analizador(None, clinico).analizar(_foto())
    excluir = {"forma_unas", "modelo_forma"}
    assert con.model_dump(exclude=excluir) == sin.model_dump(exclude=excluir)


@requiere_detector
def test_el_analizador_informa_si_clasifica_forma():
    assert _analizador(falsa(probs("ovalada", 0.9))).clasifica_forma is True
    assert _analizador(None).clasifica_forma is False


@requiere_detector
@pytest.mark.parametrize("escenario", ESCENARIOS)
def test_ninguna_entrada_valida_termina_en_5xx_por_la_forma(escenario, rapido):
    """Barrido HTTP: fotos de la suite actual de POST /vision/analizar con cada estado del modelo."""
    fotos = {"mano": (_foto(), DetectorFalso()), "sin_mano": (foto_lisa(), SinManos()), "pequena": (png(100, 100), SinManos())}
    esperado = {"mano": "ok", "sin_mano": "no_concluyente", "pequena": "no_concluyente"}
    with TestClient(app) as c:
        anterior = app.state.analizador
        try:
            for nombre, (foto, detector) in fotos.items():
                app.state.analizador = _analizador(ESCENARIOS[escenario](), detector=detector)
                r = c.post("/vision/analizar", files={"foto": ("f.png", foto, "image/png")})
                assert r.status_code == 200, nombre
                cuerpo = r.json()
                assert cuerpo["estado"] == esperado[nombre]
                if nombre == "mano":
                    assert cuerpo["forma_unas"]["motivo"] == MOTIVO[escenario]
                else:
                    assert cuerpo["forma_unas"] is None
        finally:
            app.state.analizador = anterior
