FROM python:3.12-slim
WORKDIR /app
ENV NEXORA_HOME=/data PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN --mount=type=secret,id=ca,target=/run/secrets/ca if test -s /run/secrets/ca; then export PIP_CERT=/run/secrets/ca; fi; pip install --no-cache-dir -r requirements.txt && useradd -m nexora && mkdir /data && chown nexora /data
COPY --chown=nexora:nexora app.py engine.py artifacts.py storage.py migrate.py postgres.sql sqlite.sql ./
COPY --chown=nexora:nexora web web
USER nexora
EXPOSE 8000
CMD ["uvicorn","app:app","--host","0.0.0.0","--port","8000"]
