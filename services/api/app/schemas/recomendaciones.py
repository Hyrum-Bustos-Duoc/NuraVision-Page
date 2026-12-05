"""Contrato de GET /recomendaciones/diseno y del artefacto de reglas que lo alimenta.

Shape acordado en openspec/changes/recomendaciones-diseno-unas/design.md y
espejado en frontend/src/modules/analisis/domain/recomendaciones.ts. Si cambia
un campo aqui, hay que cambiarlo alla.
"""

from typing import Annotated, Literal, get_args

from pydantic import AfterValidator, BaseModel, Field, StringConstraints, model_validator

from ..vision.esquemas import Forma, Texto

# Texto exacto de design.md. Lleva tildes porque se muestra tal cual.
AVISO_DISENO = (
    "Sugerencias orientativas según los diseños más frecuentes en publicaciones de uñas. "
    "Las fotos son ejemplos publicados en redes sociales, no trabajos del estudio. "
    "No evalúan el estado de tus uñas ni reemplazan la asesoría de tu manicurista."
)

# "otro" existe en las etiquetas pero nunca se recomienda: queda fuera por tipo,
# asi que un artefacto que lo traiga no valida.
CategoriaRecomendable = Literal[
    "color_solido", "francesa", "degradado", "glitter", "cromado", "arte_a_mano", "pedreria_3d",
]
# \z y no $: $ acepta un salto de linea final, y el sha256 acaba en una ruta de Storage.
Sha256 = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}\z")]
MAX_RECOMENDACIONES = 3
MAX_FOTOS = 6


class _RecomendacionBase(BaseModel):
    categoria: CategoriaRecomendable
    frecuencia: float = Field(ge=0, le=1)
    afinidad: float = Field(ge=0)
    # Soporte minimo de la agregacion: con menos de 5 la categoria no se recomienda.
    imagenes: int = Field(ge=5)


def _sin_repetir(fotos: list[str]) -> list[str]:
    if len(set(fotos)) != len(fotos):
        raise ValueError("una foto repetida en la misma recomendacion")
    return fotos


class Recomendacion(_RecomendacionBase):
    """Recomendacion tal como la escribe la agregacion: fotos como sha256 del bucket."""

    fotos: Annotated[list[Sha256], Field(max_length=MAX_FOTOS), AfterValidator(_sin_repetir)]


def _lista_sin_repetidos(lista: list[Recomendacion]) -> list[Recomendacion]:
    if len({r.categoria for r in lista}) != len(lista):
        raise ValueError("una categoria repetida en la misma lista")
    # design.md «Seleccion de fotos»: una foto puede repetirse entre listas, nunca dentro de la misma.
    fotos = [f for r in lista for f in r.fotos]
    if len(set(fotos)) != len(fotos):
        raise ValueError("una foto repetida entre recomendaciones de la misma lista")
    return lista


ListaRecomendaciones = Annotated[
    list[Recomendacion], Field(max_length=MAX_RECOMENDACIONES), AfterValidator(_lista_sin_repetidos)
]


class TextosCategoria(BaseModel):
    nombre: Texto
    descripcion: Texto


class ReglasForma(BaseModel):
    imagenes_con_diseno: int = Field(ge=0)
    # Vacia si la forma tiene pocos datos o se excluyo por rara.
    recomendaciones: ListaRecomendaciones


class ConteoImagenes(BaseModel):
    etiquetadas: int = Field(ge=0)
    aptas: int = Field(ge=0)
    con_diseno: int = Field(ge=0)


class ReglasDiseno(BaseModel):
    """app/vision/reglas_diseno.json, generado por la agregacion (tarea 2.4)."""

    version: Texto
    imagenes: ConteoImagenes
    categorias: dict[CategoriaRecomendable, TextosCategoria]
    por_forma: dict[Forma, ReglasForma]
    general: ListaRecomendaciones

    @model_validator(mode="after")
    def _completo(self) -> "ReglasDiseno":
        # Exigir las 7 y las 5 aqui evita un KeyError al responder.
        if set(self.categorias) != set(get_args(CategoriaRecomendable)):
            raise ValueError("categorias debe traer exactamente las 7 recomendables")
        if set(self.por_forma) != set(get_args(Forma)):
            raise ValueError("por_forma debe traer exactamente las 5 formas")
        return self


class FotoDiseno(BaseModel):
    sha256: Sha256
    url: Annotated[str, StringConstraints(pattern=r"^https://")]


class RecomendacionPublica(_RecomendacionBase):
    nombre: Texto
    descripcion: Texto
    # En el orden del artefacto; sin las que Storage no pudo firmar.
    fotos: list[FotoDiseno] = Field(max_length=MAX_FOTOS)


class RecomendacionesDiseno(BaseModel):
    estado: Literal["ok", "sin_datos"]
    base: Literal["forma", "general"] | None
    motivo_general: Literal["sin_forma", "pocos_datos_forma"] | None
    # Eco de la entrada, tambien en sin_datos.
    forma: Forma | None
    recomendaciones: list[RecomendacionPublica] = Field(max_length=MAX_RECOMENDACIONES)
    aviso: Texto = AVISO_DISENO  # no vacio tras recortar
    # None solo si no hay reglas cargadas.
    version_reglas: str | None

    @model_validator(mode="after")
    def _regla_de_seleccion(self) -> "RecomendacionesDiseno":
        # Solo las filas de la tabla «Regla de seleccion» de design.md son construibles.
        if self.estado == "sin_datos":
            if self.base is not None or self.motivo_general is not None or self.recomendaciones:
                raise ValueError("sin_datos no lleva base, motivo_general ni recomendaciones")
            return self
        if not self.recomendaciones or self.version_reglas is None:
            raise ValueError("ok exige recomendaciones y version_reglas")
        if self.base == "forma":
            if self.motivo_general is not None or self.forma is None:
                raise ValueError("base forma exige forma y no lleva motivo_general")
        elif self.base == "general":
            if self.motivo_general is None or (self.motivo_general == "sin_forma") != (self.forma is None):
                raise ValueError("sin_forma va sin forma; pocos_datos_forma, con ella")
        else:
            raise ValueError("ok exige base")
        return self
