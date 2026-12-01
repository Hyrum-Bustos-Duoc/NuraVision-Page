"""Parrilla de cabezales (openspec/changes/mejora-cabezal-cnn): forma de la
cabeza, dos fases, tabla, regla de adopcion D3 y exportacion.

Necesita TensorFlow. Lo que usa MobileNetV3Small necesita ademas sus pesos
ImageNet en la cache de Keras; sin ellos se salta. Sin fotos: embeddings
sinteticos.
"""

import json
from pathlib import Path

import numpy as np
import pytest

keras = pytest.importorskip("keras")
pytest.importorskip("tensorflow")

import entrenamiento.busqueda_clinica as bc  # noqa: E402
from entrenamiento import modelo  # noqa: E402
from entrenamiento.config import ACTIVACIONES, cargar_config  # noqa: E402

PESOS = Path.home() / ".keras" / "models" / "weights_mobilenet_v3_small_224_1.0_float_no_top_v2.h5"
con_pesos = pytest.mark.skipif(not PESOS.exists(), reason="sin pesos ImageNet de MobileNetV3Small en cache")
CLASES = cargar_config()["tareas"]["estado_clinico"]["clases"]
REVISION = cargar_config()["tareas"]["estado_clinico"]["revision_profesional"]
D = 576


# --- forma de la cabeza --------------------------------------------------------

def _cfg(**busqueda):
    cfg = cargar_config()
    cfg["busqueda_clinica"] = {**cfg["busqueda_clinica"], "epocas_max_cabeza": 4, "pliegues": 3, **busqueda}
    return cfg


def _embebidos(n=54, vistas=2, semilla=0):
    rng = np.random.default_rng(semilla)
    y = np.arange(n) % len(CLASES)
    centro = rng.normal(size=(len(CLASES), D))
    limpia = centro[y] + rng.normal(size=(n, D))
    emb = np.stack([limpia] + [limpia + rng.normal(scale=0.3, size=limpia.shape) for _ in range(vistas)])
    return emb.astype(np.float32), y


def test_sin_capa_oculta_las_probabilidades_oof_son_las_del_codigo_anterior(monkeypatch):
    # Escenario "Reproduce 0.1.0 sin dataset": la cabeza de antes del cambio,
    # linea por linea, contra la nueva, misma semilla.
    cfg, (emb, y) = _cfg(vistas=[0, 2]), _embebidos()
    # Bloques de 18 fotos: cada pliegue tiene las 9 clases a ambos lados.
    folds = [(np.arange(54)[np.arange(54) // 18 != k], np.arange(54)[np.arange(54) // 18 == k]) for k in range(3)]
    p = {"vistas": 2, **bc.FIJOS_0_1_0, "dropout": 0.5}
    _, nueva = bc.cv_cabeza(emb, y, folds, p, cfg, CLASES)

    def anterior(d, n_clases, p):
        entrada = keras.Input((d,))
        return keras.Model(entrada, keras.layers.Dense(n_clases, activation="softmax")(
            keras.layers.Dropout(p["dropout"])(entrada)))

    monkeypatch.setattr(bc, "_cabeza", anterior)
    _, vieja = bc.cv_cabeza(emb, y, folds, p, cfg, CLASES)
    assert np.abs(nueva - vieja).max() == 0


@pytest.mark.parametrize("capas", [0, 1, 2])
def test_cabeza_sobre_embeddings_es_la_de_modelo_cabeza(capas):
    # Misma red (tipos, configuracion y orden en el grafo); solo cambia el
    # orden de creacion (ver bc._cabeza).
    p = {"dropout": 0.4, "capas_ocultas": capas, "unidades": 32, "activacion": "elu"}
    entrada = keras.Input((D,))
    ref = keras.Model(entrada, modelo.cabeza(entrada, 9, 0.4, capas, 32, "elu"))
    nueva = bc._cabeza(D, 9, p)
    assert [c.get_config() | {"name": None} for c in nueva.layers[1:]] == \
           [c.get_config() | {"name": None} for c in ref.layers[1:]]


@pytest.mark.parametrize("p,parametros", [
    (bc.BASELINE, 944_313),
    ({**bc.BASELINE, "capas_ocultas": 1, "unidades": 128, "activacion": "relu"}, 1_014_137),
])
def test_parametros_de_la_fila(p, parametros):
    # 939.120 = MobileNetV3Small sin cabeza (FICHA de kaggle_nail, seccion 11).
    assert 939_120 + bc._cabeza(D, 9, p).count_params() == parametros


def test_early_stopping_falso_lee_la_ultima_epoca():
    rng = np.random.default_rng(0)
    y = np.arange(18) % 9
    curvas = rng.dirichlet(np.ones(9), size=(6, 18))
    curvas[2, np.arange(18), y] = 0.99  # epoca 3: la de menor log loss
    assert bc._resumen_cv(curvas, y, CLASES, True)["epocas"] == 3
    r = bc._resumen_cv(curvas, y, CLASES, False)
    assert r["epocas"] == 6
    assert r["f1_macro"] == bc.metricas.metricas(y, curvas[-1].argmax(1), CLASES)["f1_macro"]
    assert set(r["recall_por_clase"]) == set(CLASES)


def test_params_de_una_corrida_anterior_es_la_cabeza_de_0_1_0():
    viejo = {"vistas": 0, "dropout": 0.5, **bc.FIJOS_0_1_0, "epocas": 38}
    assert bc._params(viejo) | {} == {"vistas": 0, "dropout": 0.5, **bc.FIJOS_0_1_0, "capas_ocultas": 0,
                                      "unidades": None, "activacion": None, "early_stopping": True}


# --- parrilla: cribado y confirmacion -------------------------------------------

def test_tamano_del_cribado_con_la_config_del_repo():
    b = cargar_config()["busqueda_clinica"]
    configs = bc.configuraciones(b)
    assert len(configs) == 656 and configs[0] == bc.BASELINE
    assert len({bc.config_id(p) for p in configs}) == 656
    assert sum(1 for p in configs if p["capas_ocultas"] == 0) == 16
    assert len(bc.configuraciones({**b, "early_stopping": [True]})) == 328
    assert all(p["unidades"] is None and p["activacion"] is None for p in configs if p["capas_ocultas"] == 0)


def test_cribado_por_ejes_mueve_un_eje_a_la_vez_desde_el_baseline():
    configs = bc.configuraciones_por_eje(cargar_config()["busqueda_clinica"])
    assert configs[0] == bc.BASELINE and len(configs) == 15
    assert len({bc.config_id(p) for p in configs}) == 15
    for p in configs[1:]:
        centro = bc.BASELINE if p["capas_ocultas"] == 0 else {**bc.BASELINE, **bc.OCULTA_CENTRO}
        distintos = [k for k in p if p[k] != centro[k]]
        assert len(distintos) <= 1 or distintos == ["capas_ocultas", "unidades", "activacion"], p


def _manifiesto(n=54, n_test=9):
    pool = [{"archivo": f"{CLASES[i % 9]}/{i}.jpg", "clase": CLASES[i % 9], "serie": f"s{i}",
             "particion": "train" if i % 5 else "val"} for i in range(n)]
    test = [{"archivo": f"{CLASES[i % 9]}/t{i}.jpg", "clase": CLASES[i % 9], "serie": f"t{i}",
             "particion": "test"} for i in range(n_test)]
    return {"huella": "h", "clases": list(CLASES), "archivos": pool + test}


@pytest.fixture
def sin_fotos(monkeypatch):
    """Embeddings sinteticos por semilla; falla si algo pide una foto de test."""
    vistos = {"folds": []}

    def imagenes(raiz, items, lado):
        assert all(i["particion"] != "test" for i in items), "la parrilla cargo fotos de test"
        return np.zeros((len(items), 4, 4, 3), np.float32)

    def embeddings(arq, x, vistas, cfg, *a, **k):
        return _embebidos(len(x), vistas, cfg["semilla"])[0]

    cv_real = bc.cv_cabeza

    def cv_espia(emb, y, folds, p, cfg, clases):
        vistos["folds"].append((cfg["semilla"], bc.config_id(p), [ev.tolist() for _, ev in folds]))
        return cv_real(emb, y, folds, p, cfg, clases)

    monkeypatch.setattr(bc, "_imagenes", imagenes)
    monkeypatch.setattr(bc, "embeddings", embeddings)
    monkeypatch.setattr(bc, "_base", lambda *a: type("Base", (), {"count_params": lambda self: 939_120})())
    monkeypatch.setattr(bc, "cv_cabeza", cv_espia)
    return vistos


CHICA = {"capas_ocultas": [0, 1], "unidades": [16], "activacion": ["relu", "tanh"], "dropout": [0.5],
         "vistas": [0, 2], "early_stopping": [True, False]}


def test_parrilla_dos_fases_pareada_y_sin_test(tmp_path, sin_fotos, capsys):
    informe = bc.parrilla(_cfg(**CHICA), _manifiesto(), tmp_path, tmp_path, "completo")
    salida = capsys.readouterr().out
    # 0 capas: 2 vistas x 2 parada = 4; 1 capa: 2 act x 2 vistas x 2 parada = 8.
    assert "cribado: 12 configuraciones, 36 entrenamientos de cabezal (se corren 18" in salida
    cribado = [f for f in informe["filas"] if f["fase"] == "cribado"]
    conf = [f for f in informe["filas"] if f["fase"] == "confirmacion"]
    assert len(cribado) == 12 and len(conf) == 4 * 3
    assert {f["semilla"] for f in conf} == {20261201, 20261202, 20261203}
    assert {f["particion_huella"] for f in informe["filas"]} == {"h"}
    assert sum(f["es_baseline"] for f in conf) == 3
    # Las 3 candidatas son las 3 mejores del cribado sin el baseline.
    top = bc._top([f for f in cribado if not f["es_baseline"]], None, 3)
    assert {f["config_id"] for f in conf if not f["es_baseline"]} == {f["config_id"] for f in top}
    # Pareada: dentro de una semilla, todas las configuraciones con los mismos pliegues.
    por_semilla = {}
    for s, _, folds in sin_fotos["folds"]:
        por_semilla.setdefault(s, []).append(folds)
    assert all(all(f == fs[0] for f in fs) for fs in por_semilla.values())
    assert len({json.dumps(fs[0]) for fs in por_semilla.values()}) > 1  # la semilla si cambia los pliegues
    # Tabla: columnas del contrato y ninguna de test.
    fila = conf[0]
    for k in ("accuracy", "precision_macro", "recall_macro", "f1_macro", "log_loss", "recall_por_clase",
              "parametros", "epocas", "semilla", "repeticion", "fase", "config_id"):
        assert k in fila
    assert len(fila["recall_por_clase"]) == 9
    disco = json.loads((tmp_path / "parrilla.json").read_text())
    assert not [k for f in disco["filas"] for k in f if "test" in k]
    cabecera = next(lin for lin in (tmp_path / "parrilla.md").read_text().splitlines() if lin.startswith("| fase"))
    assert "test" not in cabecera
    assert informe["veredicto"]["texto"] in (*(f"se adopta {c}" for c in informe["veredicto"]["candidatas"]),
                                            "ninguna supera a 0.1.0")


def test_parrilla_es_reproducible(tmp_path, sin_fotos):
    cfg = _cfg(**{**CHICA, "capas_ocultas": [1], "activacion": ["relu"]})
    a = bc.parrilla(cfg, _manifiesto(), tmp_path / "a", tmp_path / "a")
    b = bc.parrilla(cfg, _manifiesto(), tmp_path / "b", tmp_path / "b")
    quitar = lambda filas: [{k: v for k, v in f.items() if k != "segundos"} for f in filas]  # noqa: E731
    assert quitar(a["filas"]) == quitar(b["filas"])


def test_interrupcion_deja_en_disco_las_filas_terminadas(tmp_path, sin_fotos, monkeypatch):
    llamadas = {"n": 0}
    cv_espia = bc.cv_cabeza

    def corta(*a):
        llamadas["n"] += 1
        if llamadas["n"] == 3:
            raise KeyboardInterrupt
        return cv_espia(*a)

    monkeypatch.setattr(bc, "cv_cabeza", corta)
    with pytest.raises(KeyboardInterrupt):
        bc.parrilla(_cfg(**{**CHICA, "early_stopping": [True]}), _manifiesto(), tmp_path, tmp_path)
    assert len(json.loads((tmp_path / "parrilla.json").read_text())["filas"]) == 2


def test_baseline_que_no_reproduce_0_1_0_para_la_parrilla(tmp_path, sin_fotos):
    m = {**_manifiesto(), "huella": bc.HUELLA_0_1_0}
    with pytest.raises(RuntimeError, match="no reproduce 0.1.0"):
        bc.parrilla(_cfg(**CHICA), m, tmp_path, tmp_path)
    assert len(json.loads((tmp_path / "parrilla.json").read_text())["filas"]) == 1


def test_salida_dentro_del_repo_se_rechaza(monkeypatch):
    monkeypatch.setattr("sys.argv", ["x", "parrilla", "--dataset", "/tmp", "--series", "/tmp/s.csv",
                                     "--salida", str(Path(__file__).parent)])
    with pytest.raises(ValueError, match="fuera del repositorio"):
        bc.main()


# --- regla de adopcion D3 ------------------------------------------------------

SEMILLAS = [20261201, 20261202, 20261203]


def _fila(cid, semilla, f1, recall=None, parametros=944_313, base=False):
    r = {c: 0.5 for c in CLASES} | (recall or {})
    return {"fase": "confirmacion", "config_id": cid, "es_baseline": base, "semilla": semilla, "f1_macro": f1,
            "recall_por_clase": r, "parametros": parametros}


def _filas(candidatas: dict[str, tuple], recall_base=None):
    filas = [_fila("base", s, 0.60, recall_base, base=True) for s in SEMILLAS]
    for cid, (deltas, recall, parametros) in candidatas.items():
        filas += [_fila(cid, s, 0.60 + d, recall, parametros) for s, d in zip(SEMILLAS, deltas)]
    return filas


def test_gana_en_las_tres_semillas():
    v = bc.veredicto(_filas({"v": ((0.012, 0.011, 0.010), None, 1)}), REVISION, 0.01, SEMILLAS)
    assert v["adoptada"] == "v" and v["texto"] == "se adopta v"


def test_falla_una_semilla():
    v = bc.veredicto(_filas({"v": ((0.020, 0.020, 0.009), None, 1)}), REVISION, 0.01, SEMILLAS)
    assert v["adoptada"] is None and v["texto"] == "ninguna supera a 0.1.0"
    assert v["candidatas"]["v"]["motivos"] == ["semilla 20261203: +0,009 < 0,01"]


def test_baja_el_recall_de_una_senal():
    v = bc.veredicto(_filas({"v": ((0.02, 0.02, 0.02), {"onicolisis": 0.500}, 1)}, {"onicolisis": 0.524}),
                     REVISION, 0.01, SEMILLAS)
    assert v["adoptada"] is None
    assert v["candidatas"]["v"]["motivos"] == ["recall medio de onicolisis baja de 0,524 a 0,500"]


def test_recall_de_otra_y_sin_senales_no_veta():
    v = bc.veredicto(_filas({"v": ((0.02, 0.02, 0.02), {"otra": 0.0, "sin_senales": 0.0}, 1)}),
                     REVISION, 0.01, SEMILLAS)
    assert v["adoptada"] == "v"


def test_desempate_por_menos_parametros():
    v = bc.veredicto(_filas({"grande": ((0.02, 0.02, 0.02), None, 2_000_000),
                             "chica": ((0.02, 0.02, 0.02), None, 1_000_000)}), REVISION, 0.01, SEMILLAS)
    assert v["adoptada"] == "chica"


def test_gana_la_de_mayor_f1_medio():
    v = bc.veredicto(_filas({"a": ((0.02, 0.02, 0.02), None, 1), "b": ((0.03, 0.02, 0.02), None, 2)}),
                     REVISION, 0.01, SEMILLAS)
    assert v["adoptada"] == "b"


def _rob(peor):
    return {"elegido": "degradacion", "resultados": [{"aumento": "ninguno", "peor_precision": 0.99},
                                                     {"aumento": "degradacion", "peor_precision": peor}]}


def test_robustez_la_descarta():
    ver = bc.veredicto(_filas({"v": ((0.02, 0.02, 0.02), None, 1)}), REVISION, 0.01, SEMILLAS)
    final = bc.veredicto_con_robustez(ver, _rob(0.84), 0.85)
    assert final["adoptada"] is None and final["texto"] == "ninguna supera a 0.1.0"
    assert "peor_precision 0,840 < 0,85" in final["robustez"]
    assert bc.veredicto_con_robustez(ver, _rob(0.85), 0.85)["adoptada"] == "v"


# --- robustez y final con la variante adoptada ---------------------------------

def _parrilla_json(tmp_path, adoptada, fila_extra=None):
    fila = {"fase": "cribado", "config_id": "c2-u16-relu-d0.3-v0-es1", "capas_ocultas": 2, "unidades": 16,
            "activacion": "relu", "dropout": 0.3, "vistas": 0, "early_stopping": True, "epocas": 3,
            "f1_macro": 0.7, "log_loss": 1.0, **(fila_extra or {})}
    (tmp_path / "parrilla.json").write_text(json.dumps({
        "particion_huella": "h", "aumento": cargar_config()["aumento"], "arquitectura": "MobileNetV3Small",
        "fijos": bc.FIJOS_0_1_0, "filas": [fila],
        "veredicto": {"adoptada": adoptada, "texto": "x", "candidatas": {}}}))
    return fila


def test_robustez_corre_con_un_cabezal_de_dos_capas(tmp_path, monkeypatch):
    _parrilla_json(tmp_path, "c2-u16-relu-d0.3-v0-es1")
    cfg = _cfg(vistas=[0, 2], repeticiones_aumento=1, epocas_max_cabeza=20)
    m = _manifiesto()
    monkeypatch.setattr(bc, "_imagenes", lambda raiz, items, lado: np.zeros((len(items), 4, 4, 3)))
    monkeypatch.setattr(bc, "embeddings", lambda arq, x, vistas, cfg, *a: _embebidos(len(x), vistas, 1)[0])
    monkeypatch.setattr(bc, "conjuntos_degradados", lambda arq, x, cfg: (
        {"oscura": _embebidos(len(x), 0, 1)[0][0] * 0.8}, {"oscura": np.full(len(x), 100.0)}))
    monkeypatch.setattr(bc.dg, "brillo", lambda im: 100.0)
    informe = bc.robustez(cfg, m, tmp_path, tmp_path)
    assert informe["cabeza"]["capas_ocultas"] == 2 and informe["cabeza"]["unidades"] == 16
    assert (tmp_path / "robustez.md").exists()
    assert "veredicto_parrilla" in json.loads((tmp_path / "robustez.json").read_text())


def test_final_exige_que_robustez_confirme_la_adoptada(tmp_path, monkeypatch):
    _parrilla_json(tmp_path, "c2-u16-relu-d0.3-v0-es1")
    monkeypatch.setattr(bc, "_imagenes", lambda *a: pytest.fail("no debe cargar fotos"))
    with pytest.raises(ValueError, match="robustez.json no la confirma"):
        bc.final(_cfg(), _manifiesto(), {}, tmp_path, tmp_path)


def test_parrilla_sin_adoptada_no_lleva_nada_a_robustez(tmp_path):
    _parrilla_json(tmp_path, None)
    with pytest.raises(ValueError, match="no adopta ninguna variante"):
        bc.cabeza_elegida(tmp_path, {"huella": "h"}, _cfg())


# --- base + cabeza y exportacion -------------------------------------------------

def _cabeza_entrenable(p):
    keras.backend.clear_session()
    modelo.fijar_determinismo(7)
    return bc._cabeza(D, 9, p)


@con_pesos
def test_fine_tuning_parte_de_la_misma_funcion_con_dos_capas():
    # Escenarios "Fine-tuning con capas ocultas" y "Exportado igual a lo validado":
    # _modelo_completo es lo que usan entrenar_ft y final.
    p = {"dropout": 0.3, "capas_ocultas": 2, "unidades": 64, "activacion": "gelu"}
    cab = _cabeza_entrenable(p)
    x = np.random.default_rng(0).uniform(0, 255, size=(3, 224, 224, 3)).astype(np.float32)
    m, base = bc._modelo_completo("MobileNetV3Small", cab, cargar_config(), p)
    emb = base.predict(x, verbose=0)
    assert np.abs(m.predict(x, verbose=0) - cab.predict(emb, verbose=0)).max() <= 1e-4


@con_pesos
@pytest.mark.parametrize("activacion", ACTIVACIONES)
def test_cada_activacion_corre_en_el_interprete_del_servicio(tmp_path, activacion):
    # Escenario "Cada activacion corre en el interprete del servicio": el camino
    # de final (_tflite float16 + ai-edge-litert, la version de services/api).
    pytest.importorskip("ai_edge_litert")
    p = {"dropout": 0.3, "capas_ocultas": 1, "unidades": 64, "activacion": activacion}
    m, _ = bc._modelo_completo("MobileNetV3Small", _cabeza_entrenable(p), cargar_config(), p)
    x = np.random.default_rng(1).uniform(0, 255, size=(4, 224, 224, 3)).astype(np.float32)
    contenido = bc._tflite(m, "float16", tmp_path)
    from ai_edge_litert.interpreter import Interpreter

    it = Interpreter(model_content=contenido)
    ent, sal = it.get_input_details()[0], it.get_output_details()[0]
    assert (tuple(ent["shape"]), ent["dtype"], tuple(sal["shape"]), sal["dtype"]) == \
           ((1, 224, 224, 3), np.float32, (1, 9), np.float32)
    dif = np.abs(bc._interprete(contenido)(x) - m.predict(x, verbose=0)).max()
    assert dif <= cargar_config()["busqueda_clinica"]["max_dif_probabilidad"], dif

