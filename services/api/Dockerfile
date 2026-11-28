# API de vision para Render (plan Free: 512 MB de RAM).
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Librerias del sistema que necesita OpenCV/MediaPipe.
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates libxcb1 libgl1 libegl1 libgles2 libglx-mesa0 libglib2.0-0 libsm6 libxext6 libxrender1 \
 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app
COPY scripts ./scripts
COPY arranque.sh ./arranque.sh
RUN chmod +x arranque.sh

# Los modelos no van a git: arranque.sh los baja desde URL_MODELOS.
CMD ["./arranque.sh"]
