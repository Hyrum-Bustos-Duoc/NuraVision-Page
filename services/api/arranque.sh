#!/bin/sh
# Baja los modelos (no van a git) y arranca la API.
# Variable requerida en Render:
#   URL_MODELOS -> modelos.tar.gz con segmentador_unas.xml,
#                  hand_landmarker.task y estado_clinico/
set -e

if [ ! -f models/segmentador_unas.xml ]; then
  mkdir -p models
  curl -fsSL "$URL_MODELOS" -o /tmp/modelos.tar.gz
  tar -xzf /tmp/modelos.tar.gz -C models
  rm -f /tmp/modelos.tar.gz
fi

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
