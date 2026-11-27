#!/bin/sh
# Baja los modelos pesados que no van a git y arranca la API.
# Variables requeridas en Render:
#   URL_SEGMENTADOR  -> segmentador_unas.xml (72 MB)
#   URL_LANDMARKER   -> hand_landmarker.task (7,5 MB)
set -e

mkdir -p models
if [ ! -f models/segmentador_unas.xml ]; then
  curl -fsSL "$URL_SEGMENTADOR" -o models/segmentador_unas.xml
fi
if [ ! -f models/hand_landmarker.task ]; then
  curl -fsSL "$URL_LANDMARKER" -o models/hand_landmarker.task
fi

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
