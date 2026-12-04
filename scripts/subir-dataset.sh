#!/usr/bin/env bash
# Sube o descarga un archivo del bucket privado `datasets` (migracion 0025).
#
# Los datasets son fotos de manos: dato BIOMETRICO. No se versionan en el repo
# y el bucket no tiene URL publica. Este script usa la service_role key, que
# salta la RLS: correlo solo en una maquina de confianza, nunca en CI publico.
#
# Uso:
#   scripts/subir-dataset.sh [--upsert] [ARCHIVO_LOCAL] [RUTA_EN_BUCKET]
#   scripts/subir-dataset.sh --descargar [RUTA_EN_BUCKET] [ARCHIVO_LOCAL]
#
#   ARCHIVO_LOCAL   por defecto: etiquetas.rar
#   RUTA_EN_BUCKET  por defecto: etiquetas/etiquetas.rar
#   --upsert        reemplaza el objeto si ya existe (sin el, falla con 409)
#
# Variables de entorno obligatorias:
#   SUPABASE_URL               https://<proyecto>.supabase.co
#   SUPABASE_SERVICE_ROLE_KEY  la clave service_role (nunca se imprime)
set -euo pipefail

BUCKET="datasets"
modo="subir"
upsert="false"

while [[ $# -gt 0 && "$1" == --* ]]; do
  case "$1" in
    --upsert) upsert="true" ;;
    --descargar) modo="descargar" ;;
    *) echo "Opcion desconocida: $1" >&2; exit 2 ;;
  esac
  shift
done

faltan=()
[[ -n "${SUPABASE_URL:-}" ]] || faltan+=("SUPABASE_URL")
[[ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]] || faltan+=("SUPABASE_SERVICE_ROLE_KEY")
if [[ ${#faltan[@]} -gt 0 ]]; then
  echo "Faltan variables de entorno: ${faltan[*]}" >&2
  exit 1
fi

base="${SUPABASE_URL%/}/storage/v1/object"

# La clave va a curl por stdin (-K -) y no como argumento: asi no aparece en
# `ps` ni en el historial de la shell.
cabeceras() {
  printf 'header = "Authorization: Bearer %s"\n' "$SUPABASE_SERVICE_ROLE_KEY"
  printf 'header = "apikey: %s"\n' "$SUPABASE_SERVICE_ROLE_KEY"
}

if [[ "$modo" == "subir" ]]; then
  local_path="${1:-etiquetas.rar}"
  destino="${2:-etiquetas/etiquetas.rar}"
  [[ -f "$local_path" ]] || { echo "No existe el archivo: $local_path" >&2; exit 1; }

  # octet-stream: el bucket lo admite y evita adivinar el MIME de un .rar.
  respuesta=$(cabeceras | curl -sS -K - -X POST \
    -H "Content-Type: application/octet-stream" \
    -H "x-upsert: $upsert" \
    --data-binary "@$local_path" \
    -w $'\n%{http_code}' \
    "$base/$BUCKET/$destino")
  codigo="${respuesta##*$'\n'}"
  if [[ "$codigo" != 2* ]]; then
    echo "Error $codigo al subir: ${respuesta%$'\n'*}" >&2
    [[ "$codigo" == "409" ]] && echo "El objeto ya existe. Repite con --upsert para reemplazarlo." >&2
    exit 1
  fi
  echo "Subido: $local_path -> $BUCKET/$destino"
else
  origen="${1:-etiquetas/etiquetas.rar}"
  local_path="${2:-$(basename "$origen")}"

  # Se descarga a un temporal y se mueve solo si salio bien: un error HTTP no
  # debe pisar un archivo local valido con el JSON del error.
  tmp=$(mktemp)
  trap 'rm -f "$tmp"' EXIT
  codigo=$(cabeceras | curl -sS -K - -o "$tmp" -w '%{http_code}' \
    "$base/authenticated/$BUCKET/$origen")
  if [[ "$codigo" != 2* ]]; then
    echo "Error $codigo al descargar: $(cat "$tmp")" >&2
    exit 1
  fi
  mv "$tmp" "$local_path"
  echo "Descargado: $BUCKET/$origen -> $local_path"
fi
