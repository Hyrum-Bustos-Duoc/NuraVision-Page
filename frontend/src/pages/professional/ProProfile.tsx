import { useState } from 'react'
import { useToast } from '@/shared/state/Toast'
import { AppImage, Button } from '@/shared/ui/ui'
import { ImageUploader } from '@/shared/components/ImageUploader'
import { TextAreaField } from '@/shared/ui/form'
import type { Encuadre } from '@/shared/types'
import { actualizarMiFicha, LARGO_MAXIMO_RESENA } from '@/modules/profesionales/application'
import type { Profesional } from '@/modules/profesionales/domain/profesional.types'
import { profesionalRepository } from '@/modules/profesionales/infrastructure/supabase-profesional.repository'
import { useMiFichaProfesional } from '@/modules/profesionales/ui/useMiFichaProfesional'
import { FichaActiva, SelectorDeFicha } from '@/modules/profesionales/ui/SelectorDeFicha'

export default function ProProfile() {
  // La ficha sale de la base: antes se buscaba en los datos de ejemplo con el
  // `professionalId` del usuario de demostracion y, con el modo "solo
  // Supabase" activo, no habia nada que encontrar.
  const mia = useMiFichaProfesional()
  const professional = mia.ficha
  const ficha = mia.profesional

  if (!professional || !ficha) {
    return (
      <SelectorDeFicha
        equipo={mia.equipo}
        cargando={mia.cargando}
        error={mia.error}
        onElegir={mia.elegir}
      />
    )
  }

  return (
    <div className="mx-auto max-w-2xl px-5 py-8 sm:px-8 sm:py-10">
      {!mia.vinculoDeclarado && <FichaActiva nombre={ficha.nombre} onCambiar={() => mia.elegir(null)} />}

      <h1 className="font-serif-display text-4xl text-ink">Mi perfil</h1>

      <div className="mt-6 flex items-center gap-4">
        {professional.imageUrl ? (
          <AppImage
            src={professional.imageUrl}
            encuadre={professional.imageEncuadre}
            alt={professional.name}
            className="h-14 w-14 rounded-full"
          />
        ) : (
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-ink text-sm text-white">
            {professional.name.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div>
          <p className="font-medium text-ink">{professional.name}</p>
          <p className="text-sm text-muted">
            {professional.role} · {professional.experienceYears} años de experiencia
          </p>
        </div>
      </div>

      {/* QUE SE PUEDE EDITAR AQUI Y QUE NO, dicho en la pantalla.
          El nombre, la especialidad, los años y si la ficha esta activa los
          decide el estudio: desactivarse a si misma sacaria a esta persona del
          catalogo de reservas sin que nadie mas lo supiera. La base lo garantiza
          —`actualizar_mi_ficha` escribe tres columnas y ninguna mas—, pero
          conviene que no parezca un olvido. */}
      <p className="mt-6 rounded-xl border border-line-soft bg-ivory px-4 py-3 text-xs text-muted">
        Puedes cambiar tu reseña y tu fotografía. El nombre, la especialidad y los años de
        experiencia los mantiene el estudio: pídeselo si hay algo que corregir.
      </p>

      {/**
       * EL FORMULARIO ES UN HIJO, Y NO ES ORGANIZACION: ES CORRECCION.
       *
       * Estando en el componente de arriba, sus `useState` se evaluaban en el
       * PRIMER render, y en ese momento `useMiFichaProfesional` todavia devuelve
       * `undefined` —el equipo arranca vacio y lo llena un efecto—. El valor
       * inicial de `useState` se ignora en los renders siguientes, asi que el
       * formulario se quedaba clavado en reseña vacia y sin foto aunque la ficha
       * llegara despues. Y como `actualizar_mi_ficha` reemplaza las tres
       * columnas, el primer «Guardar» escribia null en las tres: la profesional
       * perdia su reseña y el vinculo a su retrato, sin ningun error, porque la
       * base confirmaba esos nulos y la pantalla los adoptaba.
       *
       * Aqui el hijo se monta SOLO con la ficha ya resuelta, asi que su estado
       * nace con los valores guardados. El `key` lo remonta al cambiar de ficha,
       * que es lo que pasa con el selector manual: sin el, la ficha nueva
       * heredaria el borrador de la anterior.
       */}
      <FormularioFicha key={ficha.id} ficha={ficha} />
    </div>
  )
}

/** La parte editable: reseña, fotografia y encuadre. Nada mas. */
function FormularioFicha({ ficha }: { ficha: Profesional }) {
  const { toast } = useToast()
  const [bio, setBio] = useState(ficha.biografia ?? '')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(ficha.avatarUrl)
  const [encuadre, setEncuadre] = useState<Encuadre | null>(ficha.avatarEncuadre)
  const [guardando, setGuardando] = useState(false)

  const demasiadoLarga = bio.trim().length > LARGO_MAXIMO_RESENA

  /**
   * Guarda contra la base, no contra el estado en memoria.
   *
   * Antes esto llamaba a `updateProfessional` de `useAppState`, que es el estado
   * del prototipo: el cambio se veia en pantalla y se perdia al recargar. Nadie
   * recibia un error, porque no habia escritura que pudiera fallar.
   */
  async function guardar() {
    if (demasiadoLarga) return

    setGuardando(true)
    try {
      const guardado = await actualizarMiFicha(profesionalRepository, {
        biografia: bio,
        avatarUrl,
        avatarEncuadre: encuadre,
      })

      // Se adopta lo que devolvio la base y no el borrador: incluye lo que la
      // base haya normalizado (la resena vacia convertida en null, por ejemplo).
      setBio(guardado.biografia ?? '')
      setAvatarUrl(guardado.avatarUrl)
      setEncuadre(guardado.avatarEncuadre)

      toast({
        title: 'Perfil actualizado',
        description: 'Tu reseña y tu foto ya se ven en la ficha pública.',
        tone: 'success',
      })
    } catch (e: unknown) {
      /**
       * El mensaje de la base tal cual cuando es un P0001: ya esta redactado
       * para esta persona («Tu cuenta no tiene una ficha del equipo
       * vinculada…»), y es el caso que de verdad pasa cuando alguien entra al
       * panel profesional con una eleccion local en vez de un vinculo real.
       */
      toast({
        title: 'No se guardó tu perfil',
        description: e instanceof Error ? e.message : 'Inténtalo de nuevo.',
        tone: 'error',
      })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form
      className="mt-8 space-y-6"
      onSubmit={(e) => {
        e.preventDefault()
        void guardar()
      }}
    >
      {/**
        * LA CARPETA LLEVA EL ID DE LA FICHA, Y NO ES ORDEN: ES EL ALCANCE DEL
        * PERMISO.
        *
        * Las tres politicas del bucket `contenido` exigian `es_staff()`, asi que
        * una profesional sin personal recibia un 403 de Storage al elegir una
        * foto: podia guardar `avatar_url` pero no tenia como subir nada. 0030
        * le concede el `insert` acotado al prefijo de SU ficha, y `subirFoto`
        * arma la ruta como `${carpeta}-${hora}-${azar}.${ext}`, de modo que
        * esto produce `profesionales/<id>-...` y la ficha 7 no puede escribir
        * en la de la 17.
        *
        * Las fotos que ya subio el estudio estan en `profesionales-*` (plano,
        * con guion). No hay que moverlas: su URL publica sigue sirviendo.
        */}
      <ImageUploader
        carpeta={`profesionales/${ficha.id}`}
        label="Fotografía"
        value={avatarUrl ?? undefined}
        onChange={(url) => setAvatarUrl(url ?? null)}
        encuadre={encuadre}
        onEncuadreChange={setEncuadre}
        aspectClass="aspect-[3/4]"
        placeholderLabel="Retrato"
      />

      <TextAreaField
        label="Reseña visible para clientas"
        value={bio}
        onChange={setBio}
        rows={4}
        hint={`${bio.trim().length.toLocaleString('es-CL')} de ${LARGO_MAXIMO_RESENA.toLocaleString('es-CL')} caracteres`}
      />

      {/* Se avisa mientras se escribe y no al guardar: pasarse del tope y
          perder el texto es peor que no poder enviarlo. */}
      {demasiadoLarga && (
        <p role="alert" className="text-xs text-red-700">
          La reseña admite hasta {LARGO_MAXIMO_RESENA.toLocaleString('es-CL')} caracteres.
        </p>
      )}

      <div className="flex items-center gap-4">
        <Button type="submit" disabled={guardando || demasiadoLarga}>
          {guardando ? 'Guardando…' : 'Guardar cambios'}
        </Button>
      </div>
    </form>
  )
}
